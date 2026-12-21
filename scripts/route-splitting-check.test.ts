import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TRADER_ROUTES } from './lighthouse-budget.mjs';
import {
  checkRouteBudgets,
  DEFAULT_BASELINE_PATH,
  formatRouteReport,
  measureRouteSizes,
  runRouteSplittingCheck,
} from './route-splitting-check.mjs';

const tempDirs: string[] = [];

function makeNextFixture(chunksByRoute: Record<string, Array<{ name: string; content: string }>>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-routes-'));
  tempDirs.push(root);
  const nextDir = path.join(root, '.next');
  const chunksDir = path.join(nextDir, 'static', 'chunks');
  fs.mkdirSync(chunksDir, { recursive: true });

  const pages: Record<string, string[]> = {};
  for (const [route, chunks] of Object.entries(chunksByRoute)) {
    const key = route === '/' ? '/page' : `${route}/page`;
    pages[key] = [];
    for (const chunk of chunks) {
      const rel = `static/chunks/${chunk.name}`;
      fs.writeFileSync(path.join(nextDir, rel), chunk.content, 'utf8');
      pages[key].push(rel);
    }
  }

  fs.writeFileSync(path.join(nextDir, 'app-build-manifest.json'), JSON.stringify({ pages }, null, 2));
  return { root, nextDir };
}

function makeIncompressibleJs(bytes: number, seed = 1) {
  let out = '';
  let x = seed >>> 0;
  while (out.length < bytes) {
    x = (x * 1664525 + 1013904223) >>> 0;
    out += x.toString(36);
  }
  return `export const payload = "${out.slice(0, bytes)}";`;
}

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('route-splitting-check', () => {
  it('commits a baseline file covering every trader route', () => {
    const baseline = JSON.parse(fs.readFileSync(DEFAULT_BASELINE_PATH, 'utf8'));
    expect(baseline.maxRegressionKb).toBeGreaterThan(0);
    for (const spec of TRADER_ROUTES) {
      const route = spec.slice(0, spec.lastIndexOf(':'));
      expect(baseline.routes[route]).toBeDefined();
      expect(baseline.routes[route].maxKb).toBeGreaterThan(0);
    }
  });

  it('reports per-route sizes and passes when routes stay within baseline and threshold', () => {
    const { root, nextDir } = makeNextFixture({
      '/': [{ name: 'home.js', content: makeIncompressibleJs(20_000, 11) }],
      '/explore': [{ name: 'explore.js', content: makeIncompressibleJs(22_000, 22) }],
    });
    const baselinePath = path.join(root, 'baseline.json');
    fs.writeFileSync(
      baselinePath,
      JSON.stringify({
        maxRegressionKb: 15,
        maxRegressionPct: 0.1,
        routes: {
          '/': { baselineKb: 20, maxKb: 170 },
          '/explore': { baselineKb: 22, maxKb: 170 },
        },
      }),
    );

    const { measured, report } = runRouteSplittingCheck({ nextDir, baselinePath });
    expect(measured['/']?.gzipKb).toBeGreaterThan(10);
    expect(measured['/explore']?.gzipKb).toBeGreaterThan(10);
    expect(report.passed).toBe(true);

    const formatted = formatRouteReport(report);
    expect(formatted).toContain('[PASS] /');
    expect(formatted).toContain('[PASS] /explore');
    expect(formatted).toContain('Overall result: PASSED');
  });

  it('fails on a deliberately large import that regresses route size above threshold', () => {
    const { nextDir } = makeNextFixture({
      '/': [{ name: 'home.js', content: makeIncompressibleJs(20_000, 1) }],
      '/explore': [
        { name: 'explore.js', content: makeIncompressibleJs(20_000, 2) },
        { name: 'heavy-accidental-import.js', content: makeIncompressibleJs(240_000, 3) },
      ],
    });

    const measured = measureRouteSizes(nextDir);
    const baseline = {
      maxRegressionKb: 15,
      maxRegressionPct: 0.1,
      routes: {
        '/': { baselineKb: 20, maxKb: 170 },
        '/explore': { baselineKb: 20, maxKb: 170 },
      },
    };

    const report = checkRouteBudgets(measured, baseline);
    expect(report.passed).toBe(false);

    const exploreEntry = report.entries.find((e) => e.route === '/explore');
    expect(exploreEntry?.passed).toBe(false);
    expect(exploreEntry?.deltaKb).toBeGreaterThan(100);
    expect(exploreEntry?.reasons.length).toBeGreaterThan(0);

    const formatted = formatRouteReport(report);
    expect(formatted).toContain('[FAIL] /explore');
    expect(formatted).toContain('Overall result: FAILED');
  });
});
