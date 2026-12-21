// Usage: node scripts/route-splitting-check.mjs [--next-dir .next] [--baseline scripts/route-bundle-baseline.json] [--write-baseline]
// Reports per-route gzipped JS chunk sizes from Next.js build output and fails on regressions above threshold.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

export const DEFAULT_BASELINE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  'route-bundle-baseline.json',
);

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function normalizeAppRoute(manifestKey) {
  const route = manifestKey.replace(/\/page$/, '');
  if (route === '' || route === '/page') return '/';
  return route.startsWith('/') ? route : `/${route}`;
}

function extractClientManifestChunks(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const matches = raw.match(/static\/chunks\/[^"'\s\\]+\.js/g) ?? [];
  return [...new Set(matches)];
}

/**
 * Collects per-route client JS chunk paths (relative to `nextDir`) from Next.js build manifests.
 * Supports `.next/app-build-manifest.json`, `.next/server/app-paths-manifest.json` + client-reference manifests,
 * and `.next/build-manifest.json`.
 */
export function collectRouteChunks(nextDir) {
  const routes = new Map();
  const buildManifest = readJsonIfExists(path.join(nextDir, 'build-manifest.json'));
  const rootMainFiles = (buildManifest?.rootMainFiles ?? []).filter((f) => f.endsWith('.js'));

  const appBuildManifest = readJsonIfExists(path.join(nextDir, 'app-build-manifest.json'));
  if (appBuildManifest?.pages) {
    for (const [key, files] of Object.entries(appBuildManifest.pages)) {
      if (!key.endsWith('/page') && key !== '/page') continue;
      const route = normalizeAppRoute(key);
      const jsFiles = [...new Set([...rootMainFiles, ...files.filter((f) => f.endsWith('.js'))])];
      routes.set(route, jsFiles);
    }
  }

  const appPaths = readJsonIfExists(path.join(nextDir, 'server', 'app-paths-manifest.json'));
  if (appPaths) {
    for (const [key, serverEntry] of Object.entries(appPaths)) {
      if (!key.endsWith('/page') && key !== '/page') continue;
      const route = normalizeAppRoute(key);
      if (routes.has(route)) continue;
      const clientManifestPath = path.join(
        nextDir,
        'server',
        serverEntry.replace(/\.js$/, '_client-reference-manifest.js'),
      );
      const entryChunks = extractClientManifestChunks(clientManifestPath);
      routes.set(route, [...new Set([...rootMainFiles, ...entryChunks])]);
    }
  }

  if (routes.size === 0 && buildManifest?.pages) {
    for (const [route, files] of Object.entries(buildManifest.pages)) {
      if (route === '/_app' || route === '/_error' || route === '/_document') continue;
      routes.set(route, [...new Set([...rootMainFiles, ...files.filter((f) => f.endsWith('.js'))])]);
    }
  }

  return Object.fromEntries([...routes.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/** Measures raw and gzipped KB for every route's deduplicated JS chunks in `nextDir`. */
export function measureRouteSizes(nextDir) {
  const routeChunks = collectRouteChunks(nextDir);
  const gzipCache = new Map();
  const measured = {};

  for (const [route, chunks] of Object.entries(routeChunks)) {
    let rawBytes = 0;
    let gzipBytes = 0;
    const files = [];

    for (const rel of chunks) {
      const cleanRel = rel.replace(/^\/?/, '');
      const fullPath = path.join(nextDir, cleanRel);
      if (!fs.existsSync(fullPath)) continue;
      let sizes = gzipCache.get(fullPath);
      if (!sizes) {
        const buf = fs.readFileSync(fullPath);
        sizes = { raw: buf.byteLength, gzip: zlib.gzipSync(buf, { level: 9 }).byteLength };
        gzipCache.set(fullPath, sizes);
      }
      rawBytes += sizes.raw;
      gzipBytes += sizes.gzip;
      files.push({ file: cleanRel, rawKb: sizes.raw / 1024, gzipKb: sizes.gzip / 1024 });
    }

    measured[route] = {
      route,
      rawKb: Number((rawBytes / 1024).toFixed(2)),
      gzipKb: Number((gzipBytes / 1024).toFixed(2)),
      chunkCount: files.length,
      chunks: files,
    };
  }

  return measured;
}

/** Compares measured per-route JS sizes against the committed baseline and thresholds. */
export function checkRouteBudgets(measured, baseline, overrides = {}) {
  const maxRegressionKb = overrides.maxRegressionKb ?? baseline.maxRegressionKb ?? 15;
  const maxRegressionPct = overrides.maxRegressionPct ?? baseline.maxRegressionPct ?? 0.1;
  const baselineRoutes = baseline.routes ?? {};

  const entries = [];
  let passed = true;

  const allRoutes = [...new Set([...Object.keys(baselineRoutes), ...Object.keys(measured)])].sort();
  for (const route of allRoutes) {
    const m = measured[route];
    const b = baselineRoutes[route];

    if (!m && b) {
      entries.push({
        route,
        status: 'missing',
        passed: true,
        gzipKb: 0,
        rawKb: 0,
        baselineKb: b.baselineKb,
        maxKb: b.maxKb,
        deltaKb: 0,
        reasons: [],
      });
      continue;
    }

    if (m && !b) {
      entries.push({
        route,
        status: 'untracked',
        passed: true,
        gzipKb: m.gzipKb,
        rawKb: m.rawKb,
        baselineKb: null,
        maxKb: null,
        deltaKb: 0,
        reasons: [],
      });
      continue;
    }

    const deltaKb = Number((m.gzipKb - b.baselineKb).toFixed(2));
    const allowedFromBaseline = b.baselineKb + Math.max(maxRegressionKb, b.baselineKb * maxRegressionPct);
    const reasons = [];

    if (b.maxKb !== undefined && m.gzipKb > b.maxKb) {
      reasons.push(`exceeds max budget (${m.gzipKb.toFixed(1)} KB > ${b.maxKb} KB)`);
    }
    if (m.gzipKb > allowedFromBaseline) {
      reasons.push(
        `regression above threshold (${m.gzipKb.toFixed(1)} KB > ${allowedFromBaseline.toFixed(1)} KB; baseline ${b.baselineKb} KB, +${deltaKb.toFixed(1)} KB)`,
      );
    }

    const routePassed = reasons.length === 0;
    if (!routePassed) passed = false;

    entries.push({
      route,
      status: routePassed ? 'pass' : 'fail',
      passed: routePassed,
      gzipKb: m.gzipKb,
      rawKb: m.rawKb,
      baselineKb: b.baselineKb,
      maxKb: b.maxKb,
      deltaKb,
      reasons,
    });
  }

  return { passed, maxRegressionKb, maxRegressionPct, entries };
}

export function formatRouteReport(report) {
  const lines = [
    '================================================================================',
    'ROUTE-LEVEL CODE SPLITTING REPORT (gzipped client JS)',
    '================================================================================',
  ];

  for (const e of report.entries) {
    if (e.status === 'missing') {
      lines.push(`[SKIP] ${e.route}  (route not present in build output)`);
      continue;
    }
    if (e.status === 'untracked') {
      lines.push(`[INFO] ${e.route}  gzip=${e.gzipKb.toFixed(1)} KB  raw=${e.rawKb.toFixed(1)} KB  (not in baseline)`);
      continue;
    }
    const deltaSign = e.deltaKb >= 0 ? '+' : '';
    const badge = e.passed ? '[PASS]' : '[FAIL]';
    const maxLabel = e.maxKb !== undefined ? `  max=${e.maxKb} KB` : '';
    lines.push(
      `${badge} ${e.route}  gzip=${e.gzipKb.toFixed(1)} KB  baseline=${e.baselineKb} KB (${deltaSign}${e.deltaKb.toFixed(1)} KB)${maxLabel}`,
    );
    for (const r of e.reasons) {
      lines.push(`       -> ${r}`);
    }
  }

  lines.push('--------------------------------------------------------------------------------');
  lines.push(`Overall result: ${report.passed ? 'PASSED' : 'FAILED'}`);
  lines.push('================================================================================');
  return lines.join('\n');
}

export function runRouteSplittingCheck({
  nextDir = path.resolve(process.cwd(), '.next'),
  baselinePath = DEFAULT_BASELINE_PATH,
  maxRegressionKb,
  maxRegressionPct,
  writeBaseline = false,
} = {}) {
  const measured = measureRouteSizes(nextDir);
  if (Object.keys(measured).length === 0) {
    throw new Error(`No route chunks found in ${nextDir}. Run next build first.`);
  }

  if (writeBaseline) {
    const existing = readJsonIfExists(baselinePath) ?? { maxRegressionKb: 15, maxRegressionPct: 0.1, routes: {} };
    for (const [route, stats] of Object.entries(measured)) {
      const prev = existing.routes[route] ?? {};
      existing.routes[route] = {
        baselineKb: Math.ceil(stats.gzipKb),
        maxKb: prev.maxKb ?? Math.max(170, Math.ceil(stats.gzipKb + 20)),
      };
    }
    fs.writeFileSync(baselinePath, JSON.stringify(existing, null, 2) + '\n');
  }

  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const report = checkRouteBudgets(measured, baseline, { maxRegressionKb, maxRegressionPct });
  return { measured, baseline, report };
}

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--next-dir' && argv[i + 1]) out.nextDir = path.resolve(argv[++i]);
    else if (arg === '--baseline' && argv[i + 1]) out.baselinePath = path.resolve(argv[++i]);
    else if (arg === '--max-regression-kb' && argv[i + 1]) out.maxRegressionKb = Number(argv[++i]);
    else if (arg === '--max-regression-pct' && argv[i + 1]) out.maxRegressionPct = Number(argv[++i]);
    else if (arg === '--write-baseline') out.writeBaseline = true;
  }
  return out;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    const { report } = runRouteSplittingCheck(opts);
    console.log(formatRouteReport(report));
    process.exit(report.passed ? 0 : 1);
  } catch (err) {
    console.error('[route-splitting-check] Error:', err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
