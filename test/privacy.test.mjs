import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { containsApiKey, fileContainsApiKey, isBlockedReadName, redactApiKeys } from '../privacy.mjs';
import { loadGroupingPreference, saveGroupingPreference } from '../preferences.mjs';

test('detects and redacts multiple provider keys and labeled API-key values', () => {
  const openAiKey = `sk-proj-${'a'.repeat(32)}`;
  const googleKey = `AIza${'B'.repeat(35)}`;
  const labeledKey = 'manual-secret-value-123456';
  const source = `OPENAI_API_KEY=${openAiKey}\nGOOGLE_KEY=${googleKey}\napi-key: "${labeledKey}"`;

  assert.equal(containsApiKey(source), true);
  const redacted = redactApiKeys(source);
  assert.equal(redacted.includes(openAiKey), false);
  assert.equal(redacted.includes(googleKey), false);
  assert.equal(redacted.includes(labeledKey), false);
  assert.equal((redacted.match(/\[REDACTED API KEY\]/g) || []).length, 3);
});

test('blocks only .env and .key filenames from content reads', () => {
  assert.equal(isBlockedReadName('.env'), true);
  assert.equal(isBlockedReadName('signing.key'), true);
  assert.equal(isBlockedReadName('notes.txt'), false);
  assert.equal(isBlockedReadName('certificate.pem'), false);
});

test('scans large files for API-key patterns across stream chunk boundaries', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sortly-privacy-'));
  const file = join(directory, 'large.txt');
  const key = `sk-${'Z'.repeat(40)}`;
  try {
    await writeFile(file, `${'x'.repeat(65533)}\n${key}${'y'.repeat(2048)}`);
    assert.equal(await fileContainsApiKey(file), true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('persists the selected grouping for the next run', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sortly-grouping-'));
  const file = join(directory, 'memory', 'grouping.json');
  try {
    assert.equal(await loadGroupingPreference(file), null);
    await saveGroupingPreference(file, 'by_type');
    assert.equal(await loadGroupingPreference(file), 'by_type');
    await saveGroupingPreference(file, 'by_topic');
    assert.equal(await loadGroupingPreference(file), 'by_topic');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
