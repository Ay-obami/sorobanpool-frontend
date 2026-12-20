export interface ThirdPartyResource {
  name: string;
  origin: string;
  category: 'api' | 'explorer' | 'messaging';
  sriSupported: boolean;
  control: string;
}

/**
 * Inventory of external origins referenced by the app.
 * Dynamic Next.js chunks and API responses cannot use static HTML SRI attributes;
 * integrity is enforced via CSP directives, origin allowlisting, and lockfile/build checks.
 */
export const THIRD_PARTY_RESOURCES: readonly ThirdPartyResource[] = [
  {
    name: 'SorobanPool API',
    origin: 'NEXT_PUBLIC_API_URL',
    category: 'api',
    sriSupported: false,
    control: 'Scoped connect-src and next/image remotePatterns to configured API origin',
  },
  {
    name: 'Stellar Expert Explorer',
    origin: 'https://stellar.expert',
    category: 'explorer',
    sriSupported: false,
    control: 'Outbound anchor-only reference; excluded from script-src and connect-src',
  },
  {
    name: 'WhatsApp Share Intent',
    origin: 'https://wa.me',
    category: 'messaging',
    sriSupported: false,
    control: 'Outbound user-initiated link only; excluded from script-src and connect-src',
  },
];

export interface CspBuildOptions {
  apiOrigin: string;
  nonce?: string;
  isDevelopment?: boolean;
  enforce?: boolean;
}

export function buildContentSecurityPolicy(options: CspBuildOptions): string {
  const { apiOrigin, nonce, isDevelopment = false } = options;
  const scriptParts = ["'self'"];
  if (nonce) {
    scriptParts.push(`'nonce-${nonce}'`, "'strict-dynamic'");
  }
  if (isDevelopment) {
    scriptParts.push("'unsafe-eval'");
  }

  const directives = [
    "default-src 'self'",
    `script-src ${scriptParts.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${apiOrigin}`,
    `connect-src 'self' ${apiOrigin}`,
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ];

  return directives.join('; ');
}

export function buildCspHeader(options: CspBuildOptions): { key: string; value: string } {
  const shouldEnforce = options.enforce ?? !options.isDevelopment;
  return {
    key: shouldEnforce ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only',
    value: buildContentSecurityPolicy(options),
  };
}
