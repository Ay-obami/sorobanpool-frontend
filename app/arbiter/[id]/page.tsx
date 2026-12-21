'use client';
import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ArbiterShortcutsHelp } from '@/components/arbiter/ArbiterShortcutsHelp';
import { useConfirm } from '@/components/ConfirmDialog';
import { CaseContext } from '@/components/dispute/CaseContext';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { UserText } from '@/components/ui/UserText';
import { api } from '@/lib/api';
import { isEditableTarget } from '@/lib/arbiter-shortcuts';
import { useRequireAuth } from '@/lib/auth';
import { clearArbiterDraft, outcomePreview, readArbiterDraft, sha256Hex, sortAndFilterQueue, writeArbiterDraft, type CaseEvent, type CaseStatement, type CaseTerms, type EvidenceItem, type OutcomeInput, type OutcomeKind } from '@/lib/disputes';
import { formatUsdc, toStroops } from '@/lib/format';
import { runAction, type Prepared } from '@/lib/tx';
import type { DisputeView } from '@/lib/types';
import { copyText } from '@/lib/clipboard';

const EvidenceGallery = dynamic(
  () => import('@/components/evidence/EvidenceGallery').then((m) => m.EvidenceGallery),
  {
    loading: () => (
      <div
        role="status"
        aria-label="Loading evidence gallery"
        className="min-h-[6rem] rounded-xl border border-neutral-200 bg-neutral-50 p-6 text-center text-sm text-neutral-600"
      >
        <span className="sr-only">Loading evidence gallery</span>
        <p>Loading evidence…</p>
      </div>
    ),
  },
);

interface Workspace {
  dispute: DisputeView;
  pool: { id: string; state: string; totalUnits: number; finalUnitPrice: string | null } | null;
  evidence: EvidenceItem[];
  terms?: CaseTerms | null;
  timeline?: CaseEvent[];
  statements?: CaseStatement[];
}

/** Terms, case timeline, statements, evidence, a payout preview that matches the contract's maths, a reasoning note (hashed on-chain), and a signed decision. */
export default function ArbiterWorkspace() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations('arbiter');
  const common = useTranslations('common');
  const router = useRouter();
  const { ready } = useRequireAuth();
  const { ask, dialog } = useConfirm();
  const q = useQuery({ queryKey: ['arbiter', id], queryFn: () => api<Workspace>(`/arbiter/disputes/${id}`), enabled: ready });
  const queueQuery = useQuery({ queryKey: ['arbiter', 'queue'], queryFn: () => api<DisputeView[]>('/arbiter/queue'), enabled: ready });
  const [kind, setKind] = useState<OutcomeKind>('ReleaseToSupplier');
  const [units, setUnits] = useState(1);
  const [pct, setPct] = useState(50);
  const [reasoning, setReasoning] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [hashed, setHashed] = useState({ text: '', hash: '' });
  const [helpOpen, setHelpOpen] = useState(false);
  // Only show a hash that belongs to the text currently in the box.
  const hash = reasoning && hashed.text === reasoning ? hashed.hash : '';
  const [copied, setCopied] = useState(false);

  const sortedQueue = queueQuery.data ? sortAndFilterQueue(queueQuery.data, { sort: 'sla' }) : [];
  const currentIndex = sortedQueue.findIndex((d) => d.id === id);
  const prevDispute = currentIndex > 0 ? sortedQueue[currentIndex - 1] : null;
  const nextDispute = currentIndex >= 0 && currentIndex < sortedQueue.length - 1 ? sortedQueue[currentIndex + 1] : null;

  useEffect(() => {
    const saved = readArbiterDraft(id);
    if (saved) {
      if (saved.kind) setKind(saved.kind);
      if (typeof saved.units === 'number') setUnits(saved.units);
      if (typeof saved.pct === 'number') setPct(saved.pct);
      if (typeof saved.reasoning === 'string') setReasoning(saved.reasoning);
      const hasContent =
        Boolean(saved.reasoning) ||
        (saved.kind !== undefined && saved.kind !== 'ReleaseToSupplier') ||
        (saved.units !== undefined && saved.units !== 1) ||
        (saved.pct !== undefined && saved.pct !== 50);
      setDraftRestored(hasContent);
      setDraftSavedAt(typeof saved.updatedAt === 'number' ? saved.updatedAt : null);
    } else {
      setDraftRestored(false);
      setDraftSavedAt(null);
    }
    setHydratedId(id);
  }, [id]);

  useEffect(() => {
    if (hydratedId !== id || done) return;
    const isDefault =
      reasoning === '' && kind === 'ReleaseToSupplier' && units === 1 && pct === 50;
    if (isDefault) {
      clearArbiterDraft(id);
      setDraftSavedAt(null);
      return;
    }
    const updatedAt = Date.now();
    writeArbiterDraft(id, { kind, units, pct, reasoning, updatedAt });
    setDraftSavedAt(updatedAt);
  }, [id, hydratedId, kind, units, pct, reasoning, done]);

  useEffect(() => {
    let live = true;
    if (reasoning) void sha256Hex(reasoning).then((h) => { if (live) setHashed({ text: reasoning, hash: h }); });
    return () => { live = false; };
  }, [reasoning]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === '?') {
        e.preventDefault();
        setHelpOpen((prev) => !prev);
        return;
      }

      if (helpOpen) return;

      if (e.key === 'j' || e.key === 'J') {
        if (nextDispute) {
          e.preventDefault();
          router.push(`/arbiter/${nextDispute.id}`);
        }
      } else if (e.key === 'k' || e.key === 'K') {
        if (prevDispute) {
          e.preventDefault();
          router.push(`/arbiter/${prevDispute.id}`);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [helpOpen, nextDispute, prevDispute, router]);

  if (!ready || q.isLoading) return <p>{common('loading')}</p>;
  if (q.error) return <ErrorExplainer error={q.error} onRetry={() => void q.refetch()} />;
  const w = q.data!;
  const claimed = toStroops(w.dispute.claimedAmount);
  const price = w.pool?.finalUnitPrice ? toStroops(w.pool.finalUnitPrice) : 0n;
  const optionInput = (k: OutcomeKind): OutcomeInput => (k === 'RefundMember' ? { kind: k, units } : k === 'Split' ? { kind: k, bp: pct * 100 } : { kind: k });
  const preview = outcomePreview(claimed, price, optionInput(kind));
  const outcome = kind === 'RefundMember' ? { kind, units } : kind === 'Split' ? { kind, bp: pct * 100 } : { kind };

  async function copyHash() {
    try {
      setCopied((await copyText(hash)) !== 'failed');
    } catch {
      setCopied(false);
    }
  }

  function discardDraft() {
    clearArbiterDraft(id);
    setKind('ReleaseToSupplier');
    setUnits(1);
    setPct(50);
    setReasoning('');
    setDraftRestored(false);
    setDraftSavedAt(null);
  }

  async function resolve() {
    setBusy(true);
    setError(null);
    try {
      const reasoningHash = await sha256Hex(reasoning);
      await runAction(() => api<Prepared>(`/arbiter/disputes/${id}/resolve/prepare`, { body: { outcome, reasoning, reasoningHash } }), ask);
      clearArbiterDraft(id);
      setDraftRestored(false);
      setDraftSavedAt(null);
      setDone(true);
      setTimeout(() => router.replace('/arbiter'), 2000);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/arbiter" className="inline-flex min-h-10 items-center text-sm font-semibold text-emerald-900 underline underline-offset-4">
          {t('shortcuts.backToQueue')}
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!prevDispute}
            onClick={() => prevDispute && router.push(`/arbiter/${prevDispute.id}`)}
            aria-keyshortcuts="k"
            className="min-h-10 rounded-lg border border-neutral-400 bg-white px-3 text-sm font-semibold text-neutral-900 hover:bg-neutral-50 disabled:opacity-50"
          >
            {t('shortcuts.previousButton')}
          </button>
          <button
            type="button"
            disabled={!nextDispute}
            onClick={() => nextDispute && router.push(`/arbiter/${nextDispute.id}`)}
            aria-keyshortcuts="j"
            className="min-h-10 rounded-lg border border-neutral-400 bg-white px-3 text-sm font-semibold text-neutral-900 hover:bg-neutral-50 disabled:opacity-50"
          >
            {t('shortcuts.nextButton')}
          </button>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            aria-keyshortcuts="?"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-neutral-400 bg-white px-3 text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
          >
            <kbd className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs">?</kbd>
            <span>{t('shortcuts.button')}</span>
          </button>
        </div>
      </div>
      <h1 className="text-2xl font-bold">#{w.dispute.id}{w.dispute.poolTitle && <> · <UserText value={w.dispute.poolTitle} /></>}</h1>
      <p><span className="text-sm text-neutral-700">{t('claimed')}: </span><strong>{w.dispute.claimedAmount} USD</strong></p>
      <CaseContext terms={w.terms ?? (w.dispute.poolTitle ? { title: w.dispute.poolTitle, totalUnits: w.pool?.totalUnits, finalUnitPrice: w.pool?.finalUnitPrice } : null)} events={w.timeline} statements={w.statements} reasonCode={w.dispute.reasonCode} />
      <section aria-labelledby="ev-h" className="space-y-2"><h2 id="ev-h" className="font-semibold">{t('evidence')}</h2>
        <EvidenceGallery items={w.evidence} />
      </section>
      <fieldset className="space-y-2">
        <legend className="font-semibold">{t('outcome')}</legend>
        {(['ReleaseToSupplier', 'RefundMember', 'Split', 'RefundPool'] as const).map((k) => {
          const p = outcomePreview(claimed, price, optionInput(k));
          return (
            <label key={k} className={`flex min-h-12 items-center gap-3 rounded-xl border p-3 ${kind === k ? 'border-emerald-800 bg-emerald-50' : 'border-neutral-300'}`}>
              <input type="radio" name="outcome" checked={kind === k} onChange={() => setKind(k)} />
              <span className="flex-1">
                {t(`outcomes.${k}`)}
                <span className="block text-sm text-neutral-700" data-testid={`option-preview-${k}`}>{t('preview', { buyer: `${formatUsdc(p.buyer)} USD`, supplier: `${formatUsdc(p.supplier)} USD` })}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      {kind === 'RefundMember' && <><label htmlFor="u" className="block font-medium">{t('unitsToRefund')}</label><input id="u" inputMode="numeric" value={units} onChange={(e) => setUnits(Number(e.target.value.replace(/\D/g, '')) || 0)} className="h-12 w-24 rounded-lg border border-neutral-500 px-3 text-center text-lg" /></>}
      {kind === 'Split' && <><label htmlFor="p" className="block font-medium">{t('memberShare')}</label><input id="p" type="range" min={0} max={100} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="w-full" /><p>{pct}%</p></>}
      {draftRestored && !done && (
        <div role="status" data-testid="arbiter-draft-restored" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <span>{t('draftRestored')}</span>
          <button type="button" onClick={discardDraft} className="min-h-9 rounded-lg border border-amber-700 px-3 text-xs font-semibold">
            {t('draftDiscard')}
          </button>
        </div>
      )}
      <label htmlFor="why" className="block font-medium">{t('reasoning')}</label>
      <textarea id="why" rows={4} value={reasoning} onChange={(e) => setReasoning(e.target.value)} aria-describedby="why-count why-hash" className="w-full rounded-lg border border-neutral-500 p-3 text-lg" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id="why-count" className="text-sm text-neutral-700">{t('chars', { count: reasoning.length })}</p>
        {draftSavedAt !== null && !done && (
          <p role="status" data-testid="arbiter-draft-saved" className="text-xs text-emerald-800">{t('draftSaved')}</p>
        )}
      </div>
      <div id="why-hash" className="space-y-1">
        <p className="text-sm font-medium">{t('hashLabel')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <code data-testid="reasoning-hash" className="break-all rounded bg-neutral-100 p-2 text-xs">{hash || '-'}</code>
          <button type="button" disabled={!hash} onClick={() => void copyHash()} className="min-h-12 rounded-lg border border-neutral-500 px-3 disabled:opacity-60">{copied ? t('copied') : t('copyHash')}</button>
        </div>
      </div>
      <p role="status" className="rounded-xl bg-neutral-100 p-3 text-sm" data-testid="payout-preview">{t('preview', { buyer: `${formatUsdc(preview.buyer)} USD`, supplier: `${formatUsdc(preview.supplier)} USD` })}</p>
      <button type="button" disabled={busy || reasoning.trim().length < 10 || done} onClick={() => void resolve()} className="min-h-12 w-full rounded-xl bg-emerald-800 text-lg font-bold text-white disabled:opacity-60">{t('resolve')}</button>
      {done && <p role="status" className="rounded-xl bg-emerald-50 p-4 font-bold text-emerald-900">{t('resolved')}</p>}
      {error !== null && <ErrorExplainer error={error} />}
      {dialog}
      <ArbiterShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
