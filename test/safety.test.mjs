import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fallbackCategory, moveConfinedFile, safe, scopedPath } from '../src/safety.mjs';

test('scopedPath resolves valid relative paths and rejects traversal, drive letters, and backslashes', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'sortly-scope-'));
  try {
    await mkdir(join(workspace, 'Documents'));
    await writeFile(join(workspace, 'Documents', 'notes.txt'), 'hello', 'utf8');

    const rootResolved = await scopedPath(workspace, '.');
    assert.equal(rootResolved.toLowerCase().endsWith(workspace.split(/[\\/]/).at(-1).toLowerCase()), true);

    const fileResolved = await scopedPath(workspace, 'Documents/notes.txt');
    assert.equal(fileResolved.endsWith(join('Documents', 'notes.txt')), true);

    const missingLeaf = await scopedPath(workspace, 'Documents/new.txt', { missingLeaf: true });
    assert.equal(missingLeaf.endsWith(join('Documents', 'new.txt')), true);

    for (const invalid of ['', '../secret.txt', 'Documents/../notes.txt', '/etc/passwd', 'C:\\Windows\\win.ini', 'Documents\\notes.txt', 'a\0b']) {
      await assert.rejects(() => scopedPath(workspace, invalid), /relative path|outside/i);
    }
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test('scopedPath rejects symbolic links inside workspace', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'sortly-symlink-'));
  const outside = await mkdtemp(join(tmpdir(), 'sortly-outside-'));
  try {
    await symlink(outside, join(workspace, 'linked-dir'), process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(() => scopedPath(workspace, 'linked-dir'), /Symbolic links are not supported/);
  } finally {
    await rm(workspace, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('moveConfinedFile enforces confidential gating, original filename, and no-overwrite', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'sortly-move-'));
  const sessionConfidential = new Set(['leaked.txt']);
  const opts = (confidentialMove) => ({
    confidentialMove,
    isConfidential: (_sessionId, relPath) => sessionConfidential.has(relPath),
    onMoved: (_sessionId, relPath) => sessionConfidential.delete(relPath),
  });
  const context = { workspace, sessionId: 'sess-1' };

  try {
    await mkdir(join(workspace, 'Notes'));
    await mkdir(join(workspace, 'Confidential'));
    await writeFile(join(workspace, 'plain.txt'), 'hello', 'utf8');
    await writeFile(join(workspace, 'leaked.txt'), 'contains secret', 'utf8');
    await writeFile(join(workspace, '.env'), 'SECRET=1', 'utf8');
    await writeFile(join(workspace, 'Notes', 'existing.txt'), 'keep me', 'utf8');

    // Confidential file cannot use move_file or target a non-Confidential directory
    await assert.rejects(() => moveConfinedFile({ from: '.env', to: 'Notes/.env' }, context, opts(false)), /confidential/i);
    await assert.rejects(() => moveConfinedFile({ from: 'leaked.txt', to: 'Notes/leaked.txt' }, context, opts(false)), /confidential/i);
    await assert.rejects(() => moveConfinedFile({ from: 'plain.txt', to: 'Confidential/plain.txt' }, context, opts(true)), /Only files flagged confidential/i);
    await assert.rejects(() => moveConfinedFile({ from: 'leaked.txt', to: 'Confidential/renamed.txt' }, context, opts(true)), /original filename/i);

    // Approved confidential move succeeds and clears session tracking
    const movedSecret = await moveConfinedFile({ from: 'leaked.txt', to: 'Confidential/leaked.txt' }, context, opts(true));
    assert.deepEqual(movedSecret, { moved: { from: 'leaked.txt', to: 'Confidential/leaked.txt' }, confidential: true });
    assert.equal(existsSync(join(workspace, 'leaked.txt')), false);
    assert.equal(await readFile(join(workspace, 'Confidential', 'leaked.txt'), 'utf8'), 'contains secret');
    assert.equal(sessionConfidential.has('leaked.txt'), false);

    // Non-confidential move works and never overwrites an existing file
    const movedPlain = await moveConfinedFile({ from: 'plain.txt', to: 'Notes/plain.txt' }, context, opts(false));
    assert.deepEqual(movedPlain, { moved: { from: 'plain.txt', to: 'Notes/plain.txt' }, confidential: false });

    await writeFile(join(workspace, 'existing.txt'), 'new file', 'utf8');
    await assert.rejects(() => moveConfinedFile({ from: 'existing.txt', to: 'Notes/existing.txt' }, context, opts(false)), /EEXIST/);
    assert.equal(await readFile(join(workspace, 'Notes', 'existing.txt'), 'utf8'), 'keep me');
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test('safe wraps thrown errors and fallbackCategory classifies consistently', async () => {
  const failing = safe(async () => {
    throw new Error('disk full');
  });
  assert.deepEqual(await failing({}, {}), { ok: false, error: 'disk full' });

  assert.equal(fallbackCategory('.env', 'by_type'), 'Confidential');
  assert.equal(fallbackCategory('budget.csv', 'by_type'), 'Spreadsheets');
  assert.equal(fallbackCategory('lemon-pasta-recipe.md', 'by_topic'), 'Recipes & cooking');
  assert.equal(fallbackCategory('team-offsite-agenda.txt', 'by_topic'), 'Work & notes');
  assert.equal(fallbackCategory('cafe-payment-receipt.txt', 'balanced'), 'Receipts & invoices');
});
