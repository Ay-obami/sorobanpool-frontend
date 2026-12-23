// Usage: node scripts/precompress-assets.mjs [dir ...]
// Generates `.br` Brotli-precompressed sidecar files for static build output (`.next/static`, `public`).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

export const COMPRESSIBLE_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.css',
  '.svg',
  '.json',
  '.webmanifest',
  '.html',
  '.txt',
  '.xml',
]);

export const DEFAULT_MIN_BYTES = 512;
export const DEFAULT_BROTLI_QUALITY = 11;
const EXCLUDED_FILENAMES = new Set(['sw.js']);

export function isCompressibleAsset(filePath) {
  const base = path.basename(filePath);
  if (base.endsWith('.br') || base.endsWith('.gz')) return false;
  if (EXCLUDED_FILENAMES.has(base)) return false;
  return COMPRESSIBLE_EXTENSIONS.has(path.extname(base).toLowerCase());
}

export function precompressFile(
  filePath,
  { minBytes = DEFAULT_MIN_BYTES, quality = DEFAULT_BROTLI_QUALITY } = {},
) {
  const buf = fs.readFileSync(filePath);
  const originalBytes = buf.byteLength;
  const brotliPath = `${filePath}.br`;

  if (originalBytes < minBytes) {
    return {
      sourcePath: filePath,
      brotliPath,
      originalBytes,
      compressedBytes: originalBytes,
      skipped: true,
      reason: 'below-threshold',
    };
  }

  const compressed = zlib.brotliCompressSync(buf, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: quality,
      [zlib.constants.BROTLI_PARAM_SIZE_HINT]: originalBytes,
    },
  });

  if (compressed.byteLength >= originalBytes) {
    return {
      sourcePath: filePath,
      brotliPath,
      originalBytes,
      compressedBytes: compressed.byteLength,
      skipped: true,
      reason: 'no-savings',
    };
  }

  fs.writeFileSync(brotliPath, compressed);
  return {
    sourcePath: filePath,
    brotliPath,
    originalBytes,
    compressedBytes: compressed.byteLength,
    skipped: false,
  };
}

function* walkFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walkFiles(full);
    else if (entry.isFile()) yield full;
  }
}

export function precompressDirectory(dir, options = {}) {
  if (!fs.existsSync(dir)) {
    return {
      dir,
      exists: false,
      filesScanned: 0,
      filesCompressed: 0,
      totalOriginalBytes: 0,
      totalCompressedBytes: 0,
      results: [],
    };
  }

  const results = [];
  let filesScanned = 0;
  let filesCompressed = 0;
  let totalOriginalBytes = 0;
  let totalCompressedBytes = 0;

  for (const file of walkFiles(dir)) {
    if (!isCompressibleAsset(file)) continue;
    filesScanned++;
    const res = precompressFile(file, options);
    results.push(res);
    if (!res.skipped) {
      filesCompressed++;
      totalOriginalBytes += res.originalBytes;
      totalCompressedBytes += res.compressedBytes;
    }
  }

  return {
    dir,
    exists: true,
    filesScanned,
    filesCompressed,
    totalOriginalBytes,
    totalCompressedBytes,
    results,
  };
}

export function precompressBuildOutput(rootDir = process.cwd(), options = {}) {
  const targets = options.dirs ?? [path.join(rootDir, '.next', 'static'), path.join(rootDir, 'public')];
  const summaries = targets.map((dir) => precompressDirectory(dir, options));
  const filesCompressed = summaries.reduce((n, s) => n + s.filesCompressed, 0);
  const totalOriginalBytes = summaries.reduce((n, s) => n + s.totalOriginalBytes, 0);
  const totalCompressedBytes = summaries.reduce((n, s) => n + s.totalCompressedBytes, 0);
  const savingsPct =
    totalOriginalBytes > 0 ? ((totalOriginalBytes - totalCompressedBytes) / totalOriginalBytes) * 100 : 0;

  return {
    summaries,
    filesCompressed,
    totalOriginalBytes,
    totalCompressedBytes,
    savingsPct,
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const cliDirs = process.argv.slice(2).map((d) => path.resolve(d));
  const summary = precompressBuildOutput(process.cwd(), cliDirs.length ? { dirs: cliDirs } : {});
  console.log(
    `[precompress] Brotli compressed ${summary.filesCompressed} static asset(s): ` +
      `${summary.totalOriginalBytes} B -> ${summary.totalCompressedBytes} B (${summary.savingsPct.toFixed(1)}% saved)`,
  );
}
