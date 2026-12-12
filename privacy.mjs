import { createReadStream } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';

const API_KEY_PATTERNS = [
  /\bsk-(?:proj-|svcacct-|ant-)?[A-Za-z0-9_-]{16,}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}={0,2}/gi,
  /["']?\b(?:api[\s_-]?(?:key|token)|client[\s_-]?secret|access[\s_-]?(?:token|key)|secret[\s_-]?(?:access[\s_-]?)?key|private[\s_-]?key)\b["']?\s*[:=]\s*["']?[A-Za-z0-9_./+=-]{8,}["']?/gi,
];

export function containsApiKey(contents) {
  return API_KEY_PATTERNS.some((pattern) => new RegExp(pattern.source, pattern.flags.replace('g', '')).test(contents));
}

export function redactApiKeys(contents) {
  return API_KEY_PATTERNS.reduce((result, pattern) => result.replace(pattern, '[REDACTED API KEY]'), contents);
}

export function isBlockedReadName(name) {
  return name === '.env' || name.toLowerCase().endsWith('.key') || /^\.env \(\d+\)$/i.test(name);
}

export async function fileContainsApiKey(file) {
  const stat = await lstat(file);
  if (!stat.isFile()) return false;
  if (stat.size <= 65536) return containsApiKey((await readFile(file)).toString('latin1'));

  let overlap = '';
  for await (const chunk of createReadStream(file)) {
    const window = overlap + chunk.toString('latin1');
    if (containsApiKey(window)) return true;
    overlap = window.slice(-4096);
  }
  return false;
}
