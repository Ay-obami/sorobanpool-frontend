// Usage: node scripts/check-bundle-secrets.mjs [dir ...]   (default: .next/static)
// Fails when a secret-like string appears in the files the browser downloads. Run after `pnpm build`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Shapes of real credentials. Kept narrow on purpose, so a minified library does not trip the build. */
export const SECRET_PATTERNS = [
  { name: 'Stellar secret key', re: /\bS[A-D][A-Z2-7]{54}\b/ },
  { name: 'Private key block', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/ },
  { name: 'Live payment secret key', re: /\b[sr]k_live_[0-9A-Za-z]{16,}\b/ },
  { name: 'AWS access key id', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'JSON web token', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
];

/** Returns the kinds of secret found in a text, never the secret itself. */
export function findSecrets(text) {
  return SECRET_PATTERNS.filter(({ re }) => re.test(text)).map(({ name }) => name);
}

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(js|mjs|css|html|json|map|txt)$/.test(entry.name)) yield full;
  }
}

/** Scans directories and returns `{ file, kinds }` for every file with a match. */
export function scanDirs(dirs) {
  const hits = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) throw new Error(`${dir} does not exist. Run the build first.`);
    for (const file of walk(dir)) {
      const kinds = findSecrets(fs.readFileSync(file, 'utf8'));
      if (kinds.length) hits.push({ file, kinds });
    }
  }
  return hits;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const dirs = process.argv.length > 2 ? process.argv.slice(2) : ['.next/static'];
  try {
    const hits = scanDirs(dirs);
    if (hits.length) {
      for (const { file, kinds } of hits) console.error(`[secrets] ${file}: ${kinds.join(', ')}`);
      console.error('[secrets] A secret-like string is in the client bundle. Remove it and rotate the key.');
      process.exit(1);
    }
    console.log(`[secrets] No secret-like strings in ${dirs.join(', ')}`);
  } catch (err) {
    console.error('[secrets]', err.message);
    process.exit(1);
  }
}
