import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  acceptsBrotli,
  getStaticCompressionHeaders,
  resolveStaticBrotliHeaders,
} from '../lib/compression';
import {
  isCompressibleAsset,
  precompressBuildOutput,
  precompressDirectory,
} from './precompress-assets.mjs';

const tempDirs: string[] = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-brotli-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('precompress-assets (size and output tests)', () => {
  it('precompresses static JS, CSS, and SVG assets with meaningful Brotli size reduction', () => {
    const root = makeTempDir();
    const staticDir = path.join(root, '.next', 'static', 'chunks');
    const publicDir = path.join(root, 'public');
    fs.mkdirSync(staticDir, { recursive: true });
    fs.mkdirSync(publicDir, { recursive: true });

    const jsContent = 'export function helloWorld() { return "SorobanPool group buy pricing tier ".repeat(40); }\n'.repeat(10);
    const cssContent = '.pool-card { display: flex; flex-direction: column; gap: 0.75rem; padding: 1rem; }\n'.repeat(25);
    const svgContent = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' + '<circle cx="12" cy="12" r="10"/>'.repeat(30) + '</svg>';

    const jsPath = path.join(staticDir, 'app-main.js');
    const cssPath = path.join(staticDir, 'styles.css');
    const svgPath = path.join(publicDir, 'logo.svg');
    const pngPath = path.join(publicDir, 'icon.png');
    const swPath = path.join(publicDir, 'sw.js');

    fs.writeFileSync(jsPath, jsContent, 'utf8');
    fs.writeFileSync(cssPath, cssContent, 'utf8');
    fs.writeFileSync(svgPath, svgContent, 'utf8');
    fs.writeFileSync(pngPath, Buffer.alloc(2048, 0xff));
    fs.writeFileSync(swPath, jsContent, 'utf8');

    const report = precompressBuildOutput(root);

    expect(report.filesCompressed).toBe(3);
    expect(report.totalCompressedBytes).toBeLessThan(report.totalOriginalBytes);
    expect(report.savingsPct).toBeGreaterThan(50);

    for (const [src, raw] of [
      [jsPath, jsContent],
      [cssPath, cssContent],
      [svgPath, svgContent],
    ]) {
      const brPath = `${src}.br`;
      expect(fs.existsSync(brPath)).toBe(true);
      const compressed = fs.readFileSync(brPath);
      expect(compressed.byteLength).toBeLessThan(Buffer.byteLength(raw));
      expect(zlib.brotliDecompressSync(compressed).toString('utf8')).toBe(raw);
    }

    // Binary PNG and mutable service worker are skipped
    expect(fs.existsSync(`${pngPath}.br`)).toBe(false);
    expect(fs.existsSync(`${swPath}.br`)).toBe(false);
    expect(isCompressibleAsset(`${jsPath}.br`)).toBe(false);
  });

  it('skips tiny files below the minimum byte threshold', () => {
    const dir = makeTempDir();
    const tinyJs = path.join(dir, 'tiny.js');
    fs.writeFileSync(tinyJs, 'export const a = 1;', 'utf8');

    const summary = precompressDirectory(dir);
    expect(summary.filesScanned).toBe(1);
    expect(summary.filesCompressed).toBe(0);
    expect(fs.existsSync(`${tinyJs}.br`)).toBe(false);
  });
});

describe('Brotli static asset headers', () => {
  it('defines Next.js header rules for .br assets and Vary: Accept-Encoding', () => {
    const rules = getStaticCompressionHeaders();

    const staticRule = rules.find((r) => r.source === '/_next/static/:path*');
    expect(staticRule?.headers).toContainEqual({ key: 'Vary', value: 'Accept-Encoding' });

    const brStaticRule = rules.find((r) => r.source === '/_next/static/:path*.br');
    expect(brStaticRule?.headers).toEqual(
      expect.arrayContaining([
        { key: 'Content-Encoding', value: 'br' },
        { key: 'Vary', value: 'Accept-Encoding' },
        { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
      ]),
    );

    const jsBrRule = rules.find((r) => r.source === '/:path*.js.br');
    expect(jsBrRule?.headers).toContainEqual({
      key: 'Content-Type',
      value: 'application/javascript; charset=utf-8',
    });
    expect(jsBrRule?.headers).toContainEqual({ key: 'Content-Encoding', value: 'br' });

    const cssBrRule = rules.find((r) => r.source === '/:path*.css.br');
    expect(cssBrRule?.headers).toContainEqual({
      key: 'Content-Type',
      value: 'text/css; charset=utf-8',
    });
  });

  it('negotiates Brotli headers from Accept-Encoding', () => {
    expect(acceptsBrotli('gzip, deflate, br')).toBe(true);
    expect(acceptsBrotli('br;q=0')).toBe(false);
    expect(acceptsBrotli('gzip')).toBe(false);

    expect(resolveStaticBrotliHeaders('/_next/static/chunks/main.js.br', 'gzip, br')).toEqual({
      'Content-Encoding': 'br',
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
      Vary: 'Accept-Encoding',
    });

    expect(resolveStaticBrotliHeaders('/_next/static/chunks/main.js.br', 'gzip')).toEqual({
      Vary: 'Accept-Encoding',
    });
  });
});
