import type { NextConfig } from "next";
import { getStaticCompressionHeaders } from "./lib/compression";
import { buildCspHeader } from "./lib/csp-config";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin({
  requestConfig: "./i18n/request.ts",
  // Messages are compiled at build time, so the browser does not ship an ICU message parser.
  experimental: { messages: { path: "./messages", locales: "infer", format: "json", precompile: true } },
});

const withBundleAnalyzer =
  process.env.ANALYZE === "true"
    ? (() => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          return require("@next/bundle-analyzer")({
            enabled: true,
            openAnalyzer: false,
          });
        } catch {
          return (config: NextConfig) => config;
        }
      })()
    : (config: NextConfig) => config;

const getBuildId = () => {
  if (process.env.BUILD_ID) return process.env.BUILD_ID;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { execSync } = require("child_process");
    return execSync("git rev-parse --short HEAD").toString().trim();
  } catch {
    return "production-build";
  }
};

const currentBuildId = getBuildId();

/** Applied to every route. Documented in docs/decisions/0004-security-headers-and-csp.md. */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Old browsers ignore frame-ancestors in CSP, so frame protection is set here too.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

/** Routes where a photo is captured (delivery proof, supplier product photos, dispute evidence). */
const EVIDENCE_ROUTES = ["/organize/:id/delivery", "/supplier/offers/new", "/pools/:id"];

const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000");
const isDev = process.env.NODE_ENV === "development";
const cspEnforce =
  process.env.CSP_ENFORCE === "1"
    ? true
    : process.env.CSP_ENFORCE === "0"
      ? false
      : !isDev;
const cspHeader = buildCspHeader({
  apiOrigin: apiOrigin.origin,
  isDevelopment: isDev,
  enforce: cspEnforce,
});

const nextConfig: NextConfig = {
  compress: true,
  generateBuildId: async () => currentBuildId,
  env: {
    NEXT_PUBLIC_BUILD_ID: currentBuildId,
  },
  images: {
    // 45 is the Save-Data quality used by ProductImage (#279); 75 is the Next.js default.
    qualities: [45, 75],
    remotePatterns: [
      {
        protocol: apiOrigin.protocol.replace(":", "") as "http" | "https",
        hostname: apiOrigin.hostname,
        port: apiOrigin.port || undefined,
        pathname: "/**",
      },
      ...(apiOrigin.hostname === "localhost" && apiOrigin.port !== "3100"
        ? [
            {
              protocol: "http" as const,
              hostname: "localhost",
              port: "3100",
              pathname: "/**",
            },
          ]
        : []),
    ],
  },
  async redirects() {
    if (process.env.NODE_ENV !== "development") {
      return [
        {
          source: "/gallery",
          destination: "/not-found",
          permanent: false,
        },
        {
          source: "/gallery/:path*",
          destination: "/not-found",
          permanent: false,
        },
      ];
    }
    return [];
  },

    async headers() {
    return [
      { source: "/:path*", headers: [...securityHeaders, cspHeader] },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
        ],
      },
      ...getStaticCompressionHeaders(),
      // Listed after the global rule so the camera is allowed only on these routes.
      ...EVIDENCE_ROUTES.map((source) => ({
        source,
        headers: [
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
        ],
      })),
    ];
  },
};

export default withBundleAnalyzer(withNextIntl(nextConfig));
