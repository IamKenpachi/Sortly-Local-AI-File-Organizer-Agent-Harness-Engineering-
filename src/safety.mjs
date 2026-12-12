import { link, lstat, realpath, unlink } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isBlockedReadName } from '../privacy.mjs';

/**
 * Wrap a tool executor so failures return structured results instead of throwing into the harness.
 */
export const safe = (execute) => async (args, context) => {
  try {
    context?.signal?.throwIfAborted?.();
    return await execute(args, context);
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
};

/**
 * Resolve a forward-slash relative path inside `workspace`, rejecting traversal, drive prefixes, and symlinks.
 */
export async function scopedPath(workspace, value, { missingLeaf = false } = {}) {
  const root = await realpath(workspace);
  if (typeof value !== 'string' || !value || value.includes('\0') || isAbsolute(value)
      || /^[A-Za-z]:/.test(value) || value.includes('\\')
      || value.split('/').some((part) => part === '..' || part === '' || (part === '.' && value !== '.'))) {
    throw new Error('Use a relative path inside the selected folder.');
  }
  const target = resolve(root, value);
  const rel = relative(root, target);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error('Path is outside the selected folder.');
  }
  let current = root;
  const parts = rel ? rel.split(sep) : [];
  for (let index = 0; index < parts.length; index += 1) {
    current = join(current, parts[index]);
    try {
      const stat = await lstat(current);
      if (stat.isSymbolicLink()) throw new Error('Symbolic links are not supported.');
      if (index < parts.length - 1 && !stat.isDirectory()) throw new Error('A parent path is not a directory.');
    } catch (error) {
      if (error.code === 'ENOENT' && missingLeaf && index === parts.length - 1) return target;
      throw error;
    }
  }
  return target;
}

/**
 * Move a regular file into a subdirectory without overwriting, enforcing approval gating for confidential files.
 */
export async function moveConfinedFile(
  { from, to },
  context,
  { confidentialMove = false, isConfidential = () => false, onMoved } = {},
) {
  const fileName = from.split('/').at(-1);
  const confidential = isBlockedReadName(fileName) || Boolean(isConfidential(context.sessionId, from));
  if (confidentialMove && !confidential) {
    throw new Error('Only files flagged confidential may use this approval-gated tool.');
  }
  if (!confidentialMove && confidential) {
    throw new Error('This file is confidential. Use move_confidential_file and obtain approval.');
  }
  if (confidentialMove && to !== `Confidential/${fileName}`) {
    throw new Error('Confidential files must keep their original filename inside Confidential/.');
  }
  if (!confidentialMove && to.startsWith('Confidential/')) {
    throw new Error('Use move_confidential_file to move anything into Confidential/.');
  }

  const root = await realpath(context.workspace);
  const source = await scopedPath(context.workspace, from);
  const destination = await scopedPath(context.workspace, to, { missingLeaf: true });
  if (!relative(root, destination).includes(sep)) {
    throw new Error('Files must be moved into a subdirectory, not left at the selected root.');
  }
  if (!(await lstat(source)).isFile()) throw new Error('The source must be a regular file.');
  const parent = await lstat(join(destination, '..'));
  if (!parent.isDirectory()) throw new Error('The destination parent must be a directory.');
  await link(source, destination);
  try {
    await unlink(source);
  } catch {
    return {
      ok: false,
      error: 'The destination was created but the source could not be removed. Inspect both paths before retrying.',
    };
  }
  onMoved?.(context.sessionId, from);
  return { moved: { from, to }, confidential };
}

/**
 * Fallback deterministic category when the model finishes with unsorted root files.
 */
export function fallbackCategory(name, grouping) {
  const extension = extname(name).toLowerCase();
  if (isBlockedReadName(name)) return 'Confidential';
  const lowered = name.toLowerCase();
  if (/receipt|invoice|payment|order|statement/.test(lowered)) return 'Receipts & invoices';
  if (grouping === 'by_topic') {
    if (/recipe|food|carrot|pasta|soup/.test(lowered)) return 'Recipes & cooking';
    if (/meeting|agenda|onboarding|team|offsite|whiteboard|call|notes/.test(lowered)) return 'Work & notes';
    if (/project|dashboard|architecture|mockup|demo|layout/.test(lowered)) return 'Projects';
    if (/flight|transit|boarding|travel|taxi|hotel|map/.test(lowered)) return 'Travel';
    if (/\.(?:png|jpe?g|gif|webp|heic|svg|bmp|tiff?)$/.test(extension)) return 'Images & media';
    if (/\.(?:pdf|doc|docx|rtf|odt)$/.test(extension)) return 'Documents';
    return 'Other files';
  }
  if (/\.(?:png|jpe?g|gif|webp|heic|svg|bmp|tiff?)$/.test(extension)) return 'Images';
  if (/\.(?:mp4|mov|m4v|avi|mkv|webm)$/.test(extension)) return 'Videos';
  if (/\.(?:mp3|wav|m4a|aac|flac|ogg)$/.test(extension)) return 'Audio';
  if (/\.(?:zip|tar|gz|bz2|7z|rar|dmg|iso)$/.test(extension)) return 'Archives & installers';
  if (/\.(?:csv|tsv|xls|xlsx|ods)$/.test(extension)) return 'Spreadsheets';
  if (/\.(?:ppt|pptx|keynote)$/.test(extension)) return 'Presentations';
  if (/\.(?:pdf|doc|docx|rtf|odt)$/.test(extension)) return 'Documents';
  if (/\.(?:md|txt|text|rst)$/.test(extension)) return 'Notes';
  if (/\.(?:js|mjs|cjs|ts|tsx|jsx|py|rs|go|java|c|cpp|sh|json|toml|yaml|yml|xml|html|css)$/.test(extension)) {
    return 'Code & configuration';
  }
  return 'Other files';
}
