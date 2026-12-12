import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const GROUPING_CHOICES = new Set(['by_type', 'by_topic', 'balanced']);

export async function loadGroupingPreference(file) {
  try {
    const value = JSON.parse(await readFile(file, 'utf8'));
    return GROUPING_CHOICES.has(value?.grouping) ? value.grouping : null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function saveGroupingPreference(file, grouping) {
  if (!GROUPING_CHOICES.has(grouping)) throw new Error('Choose a valid grouping style.');
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify({ grouping }), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
  return grouping;
}
