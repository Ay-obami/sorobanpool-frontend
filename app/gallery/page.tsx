/**
 * Component gallery — development only.
 *
 * This route is redirected to 404 in production via next.config.ts, so it
 * is never reachable by end-users and is excluded from the production bundle
 * by Next.js tree-shaking (the redirect short-circuits before the page module
 * is loaded).
 *
 * Usage: `pnpm dev` → visit /gallery
 */
'use client';

import Link from 'next/link';
import { OfflineBanner } from '@/components/OfflineBanner';
import { InstallCard } from '@/components/InstallCard';
import { useConfirm } from '@/components/ConfirmDialog';

/** Thin section wrapper used only inside this gallery page. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-12">
      <h2 className="mb-4 text-lg font-semibold text-neutral-700 border-b border-neutral-200 pb-2">
        {title}
      </h2>
      <div className="flex flex-wrap gap-6 items-start">{children}</div>
    </section>
  );
}

function Variant({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-neutral-500 font-mono">{label}</span>
      {children}
    </div>
  );
}

function ConfirmDialogDemo() {
  const { ask, dialog } = useConfirm();
  return (
    <Variant label="useConfirm — click to open">
      <button
        type="button"
        onClick={() => void ask()}
        className="min-h-10 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white"
      >
        Open confirm dialog
      </button>
      {dialog}
    </Variant>
  );
}

export default function GalleryPage() {
  return (
    <main className="max-w-4xl mx-auto px-6 py-10">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Component Gallery</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Development only — not reachable in production.
          </p>
        </div>
        <Link href="/" className="text-sm text-emerald-800 hover:underline">
          ← Back to app
        </Link>
      </div>

      <Section title="OfflineBanner">
        <Variant label="renders only when offline — go offline to see it">
          <div className="w-full">
            <OfflineBanner />
          </div>
        </Variant>
      </Section>

      <Section title="InstallCard">
        <Variant label="renders only when install prompt is available">
          <InstallCard />
        </Variant>
      </Section>

      <Section title="ConfirmDialog (via useConfirm)">
        <ConfirmDialogDemo />
      </Section>
    </main>
  );
}
