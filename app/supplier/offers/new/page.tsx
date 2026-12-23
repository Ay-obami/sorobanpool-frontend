'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { formatNaira, formatUsdNumber, formatUsdc } from '@/lib/format';
import { checkOfferBondSufficiency, computeOfferRequiredBondStroops } from '@/lib/pricing';
import { calculateUnitPrice, invalidTierIndexes, validateOfferTiers } from '@/lib/offer-tiers';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, createOffer, deleteOfferDraft, getBond, saveOfferDraft, type NewOfferForm } from '@/lib/api';
import { OFFER_TEXT_LIMITS } from '@/lib/config';
import { fetchFxQuote, hasDiverged, nairaToUsd, FX_DIVERGENCE_LIMIT } from '@/lib/fx';
import { UserText } from '@/components/ui/UserText';
import { useRequireAuth } from '@/lib/auth';
import { AreaPicker } from '@/components/forms/AreaPicker';
import { SelectedArea } from '@/lib/areas';

interface TierRow {
  minUnits: number;
  priceNaira: number;
}

type Tab = 'form' | 'preview';

function OfferPreviewCard({
  title,
  brand,
  unitLabel,
  category,
  description,
  tiers,
  deliveryAreas,
  maxUnits,
  maxPerMember,
  leadTimeHours,
  validDays,
  ngnPerUsd,
}: {
  title: string;
  brand: string;
  unitLabel: string;
  category: string;
  description: string;
  tiers: TierRow[];
  deliveryAreas: SelectedArea[];
  maxUnits: number;
  maxPerMember: number;
  leadTimeHours: number;
  validDays: number;
  ngnPerUsd: number | null;
}) {
  const t = useTranslations('supplier.offer');
  const usd = (naira: number) => {
    const v = nairaToUsd(naira, ngnPerUsd);
    return v === null ? t('fxUnavailableShort') : formatUsdNumber(v, locale);
  };
  const locale = useLocale();

  const lowestTier = tiers.length > 0 ? Math.min(...tiers.map((t) => t.priceNaira)) : 0;
  const highestTier = tiers.length > 0 ? Math.max(...tiers.map((t) => t.priceNaira)) : 0;

  const areaText =
    deliveryAreas.length === 0
      ? t('preview.noAreas')
      : deliveryAreas
          .map((a) => {
            const names: Record<string, string> = {
              AB: 'Abia', AD: 'Adamawa', AK: 'Akwa Ibom', AN: 'Anambra', BA: 'Bauchi',
              BY: 'Bayelsa', BE: 'Benue', BO: 'Borno', CR: 'Cross River', DE: 'Delta',
              EB: 'Ebonyi', ED: 'Edo', EK: 'Ekiti', EN: 'Enugu', FC: 'FCT',
              GO: 'Gombe', IM: 'Imo', JI: 'Jigawa', KD: 'Kaduna', KN: 'Kano',
              KT: 'Katsina', KB: 'Kebbi', KO: 'Kogi', KW: 'Kwara', LA: 'Lagos',
              NA: 'Nasarawa', NI: 'Niger', OG: 'Ogun', ON: 'Ondo', OS: 'Osun',
              OY: 'Oyo', PL: 'Plateau', RI: 'Rivers', SO: 'Sokoto', TA: 'Taraba',
              YO: 'Yobe', ZA: 'Zamfara',
            };
            const stateName = names[a.state] ?? a.state;
            return a.lga ? `${stateName} – ${a.lga}` : stateName;
          })
          .join(', ');

  return (
    <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-sm overflow-hidden">
      <div className="bg-indigo-600 px-6 py-4">
        <div className="flex items-start justify-between">
          <div>
            <UserText as="p" value={category} className="text-xs font-semibold uppercase tracking-wide text-indigo-100" />
            <h2 className="mt-1 text-xl font-bold text-white">{title ? <UserText value={title} /> : t('preview.untitled')}</h2>
            {brand && <UserText as="p" value={brand} className="mt-0.5 text-sm text-indigo-100" />}
          </div>
          {lowestTier > 0 && (
            <div className="text-right">
              <p className="text-xs text-indigo-100">{t('preview.priceFrom')}</p>
              <p className="text-2xl font-bold text-white">{formatNaira(lowestTier, locale)}</p>
              <p className="text-xs text-indigo-100">≈ {usd(lowestTier)} (estimated)</p>
              <p className="text-xs text-indigo-100">/{unitLabel ? <UserText value={unitLabel} /> : t('preview.unit')}</p>
            </div>
          )}
        </div>
      </div>

      <div className="px-6 py-5 space-y-5">
        {description && (
          <UserText as="p" value={description} className="whitespace-pre-line text-sm text-gray-700 dark:text-gray-300" />
        )}

        {tiers.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-400 mb-2">
              {t('preview.tierBreaks')}
            </h3>
            <div className="rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-800">
                  <tr>
                    <th className="text-left px-4 py-2 text-xs font-semibold text-gray-600 dark:text-gray-400">
                      {t('preview.minUnits')}
                    </th>
                    <th className="text-right px-4 py-2 text-xs font-semibold text-gray-600 dark:text-gray-400">
                      {t('preview.pricePerUnit')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {tiers.map((tier, i) => (
                    <tr key={i} className="border-t border-gray-200 dark:border-gray-700">
                      <td className="px-4 py-2 text-gray-700 dark:text-gray-300">
                        {tier.minUnits}+
                      </td>
                      <td className="px-4 py-2 text-right font-semibold text-gray-900 dark:text-gray-100">
                        <>{formatNaira(tier.priceNaira, locale)}<span className="block text-xs font-normal text-gray-500">≈ {usd(tier.priceNaira)}</span></>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {lowestTier !== highestTier && (
              <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                {t('preview.savingsRange', {
                  pct: Math.round(((highestTier - lowestTier) / highestTier) * 100),
                })}
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-xs text-gray-600 dark:text-gray-400">{t('preview.poolCap')}</p>
            <p className="font-semibold text-gray-900 dark:text-gray-100">
              {maxUnits > 0 ? `${maxUnits} ${unitLabel || t('preview.units')}` : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-600 dark:text-gray-400">{t('preview.maxPerMember')}</p>
            <p className="font-semibold text-gray-900 dark:text-gray-100">
              {maxPerMember > 0 ? `${maxPerMember} ${unitLabel || t('preview.units')}` : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-600 dark:text-gray-400">{t('preview.leadTime')}</p>
            <p className="font-semibold text-gray-900 dark:text-gray-100">
              {leadTimeHours > 0 ? `${leadTimeHours}h` : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-600 dark:text-gray-400">{t('preview.validFor')}</p>
            <p className="font-semibold text-gray-900 dark:text-gray-100">
              {validDays > 0 ? `${validDays} days` : '—'}
            </p>
          </div>
        </div>

        <div>
          <p className="text-xs text-gray-600 dark:text-gray-400 mb-1">{t('preview.deliveryAreas')}</p>
          <p className="text-sm text-gray-700 dark:text-gray-300">{areaText}</p>
        </div>

        <div className="rounded-lg bg-indigo-50 dark:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 px-4 py-3 text-xs text-indigo-700 dark:text-indigo-300">
          {t('preview.trustNote')}
        </div>
      </div>
    </div>
  );
}

export default function NewOfferPage() {
  const t = useTranslations('supplier.offer');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { ready } = useRequireAuth();

  const [tab, setTab] = useState<Tab>('form');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [brand, setBrand] = useState('');
  const [unitLabel, setUnitLabel] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [maxUnits, setMaxUnits] = useState(0);
  const [maxPerMember, setMaxPerMember] = useState(0);
  const [leadTimeHours, setLeadTimeHours] = useState(0);
  const [validDays, setValidDays] = useState(7);
  const [calculatorTotal, setCalculatorTotal] = useState('');
  const [calculatorUnits, setCalculatorUnits] = useState('');
  const calculation = calculateUnitPrice(calculatorTotal, calculatorUnits);
  const [tiers, setTiers] = useState<TierRow[]>([{ minUnits: 1, priceNaira: 0 }]);
  const [deliveryAreas, setDeliveryAreas] = useState<SelectedArea[]>([]);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'conflict' | 'error'>('idle');
  const revision = useRef<string | undefined>(undefined);
  const draftId = useRef<string | undefined>(undefined);
  const snapshot: NewOfferForm = { title, brand, unitLabel, category, description, maxUnits, maxPerMember, leadTimeHours, validDays, tiers, deliveryAreas };
  useEffect(() => {
    if (![title, brand, unitLabel, category, description].some((value) => value.trim()) && tiers.length === 1 && tiers[0]?.priceNaira === 0) return;
    let active = true;
    setSaveState('idle');
    const timer = setTimeout(async () => {
      setSaveState('saving');
      try {
        const result = await saveOfferDraft(snapshot, revision.current);
        if (active) { revision.current = result.revision; draftId.current = result.id; setSaveState('saved'); }
      } catch (err) {
        if (active) setSaveState(err instanceof ApiError && err.status === 409 ? 'conflict' : 'error');
      }
    }, 700);
    return () => { active = false; clearTimeout(timer); };
  // The fields are the intended debounce dependencies; snapshot is reconstructed each render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, brand, unitLabel, category, description, maxUnits, maxPerMember, leadTimeHours, validDays, tiers, deliveryAreas]);
  const locale = useLocale();
  // The live rate members see. Prices are shown in dollars, so the editor never falls back to a guessed rate.
  const fx = useQuery({ queryKey: ['fx-quote'], queryFn: fetchFxQuote, refetchInterval: 60_000, staleTime: 30_000, enabled: ready });
  const ngnPerUsd = fx.data?.ngnPerUsd ?? null;
  const bond = useQuery({ queryKey: ['bond'], queryFn: getBond, enabled: ready });
  const freeBondStroops = bond.data ? BigInt(bond.data.total) - BigInt(bond.data.reserved) : null;
  const maxTierPriceNaira = tiers.length > 0 ? Math.max(...tiers.map((tier) => (Number.isFinite(tier.priceNaira) && tier.priceNaira > 0 ? tier.priceNaira : 0))) : 0;
  const requiredBondStroops = computeOfferRequiredBondStroops({
    maxUnits,
    maxUnitPriceNaira: maxTierPriceNaira,
    ngnPerUsd,
  });
  const bondCheck =
    freeBondStroops !== null && requiredBondStroops !== null
      ? checkOfferBondSufficiency(freeBondStroops, requiredBondStroops)
      : null;
  const insufficientBond = Boolean(requiredBondStroops !== null && requiredBondStroops > 0n && bondCheck && !bondCheck.sufficient);
  // The rate the supplier last accepted. Publishing is blocked when the live rate moves too far from it.
  const [acceptedRate, setAcceptedRate] = useState<number | null>(null);
  if (acceptedRate === null && ngnPerUsd !== null) setAcceptedRate(ngnPerUsd);
  const diverged = hasDiverged(acceptedRate, ngnPerUsd);
  const tierValidation = validateOfferTiers(tiers);
  const badTiers = invalidTierIndexes(tiers);
  const usdText = (naira: number) => {
    const v = nairaToUsd(naira, ngnPerUsd);
    return v === null ? null : formatUsdNumber(v, locale);
  };

  if (!ready) return null;

  function addTier() {
    setTiers((prev) => [...prev, { minUnits: 0, priceNaira: 0 }]);
  }

  function updateTier(idx: number, field: keyof TierRow, val: number) {
    setTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, [field]: val } : t)));
  }

  function removeTier(idx: number) {
    setTiers((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    if (!tierValidation.valid) {
      setError(tierValidation.errors.join(' '));
      setSubmitting(false);
      return;
    }
    // Re-check the rate at the moment of publishing, not only on the last poll.
    const latest = (await fx.refetch()).data?.ngnPerUsd ?? null;
    if (latest === null) {
      setError(t('fxUnavailable'));
      setSubmitting(false);
      return;
    }
    if (hasDiverged(acceptedRate, latest)) {
      setError(t('fxBlockedPublish'));
      setSubmitting(false);
      return;
    }
    if (insufficientBond) {
      setError(t('bondInsufficientError'));
      setSubmitting(false);
      return;
    }
    try {
      await createOffer({
        title,
        brand,
        unitLabel,
        category,
        description,
        maxUnits,
        maxPerMember,
        leadTimeHours,
        validDays,
        tiers,
        deliveryAreas,
      });
      if (draftId.current) await deleteOfferDraft(draftId.current).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['supplier-offers'] });
      router.push('/supplier');
    } catch (err) {
      // The server also refuses to publish when its own rate check fails.
      setError(err instanceof ApiError && /FX|RATE|DIVERG/i.test(err.code) ? t('fxBlockedPublish') : err instanceof Error ? err.message : t('submitError'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t('newTitle')}</h1>

      <div role="tablist" className="flex gap-2 border-b border-gray-200 dark:border-gray-700">
        {(['form', 'preview'] as Tab[]).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${
              tab === id
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-gray-600 hover:text-gray-800 dark:hover:text-gray-300'
            }`}
          >
            {id === 'form' ? t('formTab') : t('previewTab')}
          </button>
        ))}
      </div>

      {tab === 'preview' ? (
        <OfferPreviewCard
          title={title}
          brand={brand}
          unitLabel={unitLabel}
          category={category}
          description={description}
          tiers={tiers}
          deliveryAreas={deliveryAreas}
          maxUnits={maxUnits}
          maxPerMember={maxPerMember}
          leadTimeHours={leadTimeHours}
          validDays={validDays}
          ngnPerUsd={ngnPerUsd}
        />
      ) : (
        <>
        <p role="status" aria-live="polite" className="text-sm text-gray-600">{t(`draft.${saveState}` as 'draft.saved')}</p>
        {saveState === 'conflict' && <p role="alert" className="text-sm text-amber-800">{t('draft.conflict')}</p>}
        {saveState === 'error' && <p role="alert" className="text-sm text-red-700">{t('draft.error')}</p>}
        <form onSubmit={handleSubmit} className="space-y-6">
          <fieldset className="space-y-4">
            <legend className="text-sm font-semibold text-gray-700 dark:text-gray-300">{t('productSection')}</legend>

            <div>
              <label htmlFor="offer-title" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('titleLabel')}</label>
              <input id="offer-title"
                required
                maxLength={OFFER_TEXT_LIMITS.title}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="offer-brand" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('brandLabel')}</label>
                <input id="offer-brand"
                  value={brand}
                  maxLength={OFFER_TEXT_LIMITS.brand}
                  onChange={(e) => setBrand(e.target.value)}
                  className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="offer-unit" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('unitLabel')}</label>
                <input id="offer-unit"
                  value={unitLabel}
                  maxLength={OFFER_TEXT_LIMITS.unitLabel}
                  onChange={(e) => setUnitLabel(e.target.value)}
                  placeholder="kg, pcs, bag…"
                  className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="offer-category" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('categoryLabel')}</label>
              <input id="offer-category"
                value={category}
                maxLength={OFFER_TEXT_LIMITS.category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="offer-description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('descriptionLabel')}</label>
              <textarea id="offer-description"
                rows={3}
                maxLength={OFFER_TEXT_LIMITS.description}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
              />
              <p className="text-xs text-gray-600" aria-live={description.length >= OFFER_TEXT_LIMITS.description - 100 ? 'polite' : undefined}>{t('characters', { count: description.length, max: OFFER_TEXT_LIMITS.description })}</p>
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-gray-700 dark:text-gray-300">{t('tiersSection')}</legend>
            <details className="rounded-lg border p-3"><summary>Unit price calculator</summary>
              <label htmlFor="calculator-total">Total price (whole naira)</label><input id="calculator-total" inputMode="numeric" value={calculatorTotal} onChange={e => setCalculatorTotal(e.target.value)} className="w-full rounded border p-2" />
              <label htmlFor="calculator-units">Number of units</label><input id="calculator-units" inputMode="numeric" value={calculatorUnits} onChange={e => setCalculatorUnits(e.target.value)} className="w-full rounded border p-2" />
              {calculation && <p role="status">Rounded price: ₦{calculation.unitPrice.toString()} per unit. Remainder: ₦{calculation.remainder.toString()}.{calculation.remainder > 0n && ' The total does not divide evenly; rounding up increases the combined price.'}</p>}
            </details>
            {tiers.map((tier, idx) => (
              <div key={idx} className="flex gap-3 items-end">
                <div className="flex-1">
                  <label htmlFor={`offer-minUnits-${idx}`} className="block text-xs text-gray-600 dark:text-gray-400 mb-1">{t('minUnitsLabel')}</label>
                  <input id={`offer-minUnits-${idx}`}
                    type="number"
                    min={1}
                    value={tier.minUnits}
                    aria-invalid={badTiers.has(idx) || undefined}
                    onChange={(e) => updateTier(idx, 'minUnits', Number(e.target.value))}
                    className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex-1">
                  <label htmlFor={`offer-priceNaira-${idx}`} className="block text-xs text-gray-600 dark:text-gray-400 mb-1">{t('priceNairaLabel')}</label>
                  <input id={`offer-priceNaira-${idx}`}
                    type="number"
                    min={0}
                    value={tier.priceNaira}
                    aria-invalid={badTiers.has(idx) || undefined}
                    onChange={(e) => updateTier(idx, 'priceNaira', Number(e.target.value))}
                    className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                  />
                  <p className="mt-1 text-xs text-gray-600 dark:text-gray-400" data-testid={`tier-usd-${idx}`} aria-live="polite">
                    {tier.priceNaira > 0 ? (usdText(tier.priceNaira) ? t('tierUsd', { usd: usdText(tier.priceNaira) ?? '' }) : t('fxUnavailableShort')) : '\u00a0'}
                  </p>
                </div>
                {tiers.length > 1 && (
                  <button type="button" onClick={() => removeTier(idx)} className="text-red-700 text-sm pb-2">
                    {t('removeTierButton')}
                  </button>
                )}
              </div>
            ))}
            <p className="text-xs text-gray-600 dark:text-gray-400" data-testid="fx-rate-line">
              {fx.isLoading ? t('fxLoading') : ngnPerUsd === null ? t('fxUnavailable') : t('fxRateLine', { rate: formatNaira(ngnPerUsd, locale) })}
            </p>
            {diverged && ngnPerUsd !== null && acceptedRate !== null && (
              <div role="alert" className="space-y-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                <p>{t('fxDiverged', { shown: formatNaira(acceptedRate, locale), now: formatNaira(ngnPerUsd, locale), pct: Math.round(FX_DIVERGENCE_LIMIT * 100) })}</p>
                <button type="button" onClick={() => setAcceptedRate(ngnPerUsd)} className="min-h-12 rounded-md border border-amber-800 px-3 font-medium">{t('fxAccept')}</button>
              </div>
            )}
            {!tierValidation.valid && <div role="alert" className="space-y-1 rounded-md bg-red-50 p-3 text-sm text-red-700">{tierValidation.errors.map((message) => <p key={message}>{message}</p>)}</div>}
            <button
              type="button"
              onClick={addTier}
              className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              {t('addTierButton')}
            </button>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-gray-700 dark:text-gray-300">{t('deliverySection')}</legend>
            <AreaPicker value={deliveryAreas} onChange={setDeliveryAreas} />
          </fieldset>

          <fieldset className="space-y-4">
            <legend className="text-sm font-semibold text-gray-700 dark:text-gray-300">{t('poolSettingsSection')}</legend>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="offer-maxUnits" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('maxUnitsLabel')}</label>
                <input id="offer-maxUnits"
                  type="number"
                  min={0}
                  value={maxUnits}
                  onChange={(e) => setMaxUnits(Number(e.target.value))}
                  className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="offer-maxPerMember" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('maxPerMemberLabel')}</label>
                <input id="offer-maxPerMember"
                  type="number"
                  min={0}
                  value={maxPerMember}
                  onChange={(e) => setMaxPerMember(Number(e.target.value))}
                  className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="offer-leadTime" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('leadTimeLabel')}</label>
                <input id="offer-leadTime"
                  type="number"
                  min={0}
                  value={leadTimeHours}
                  onChange={(e) => setLeadTimeHours(Number(e.target.value))}
                  className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="offer-validDays" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('validDaysLabel')}</label>
                <input id="offer-validDays"
                  type="number"
                  min={1}
                  max={14}
                  value={validDays}
                  onChange={(e) => setValidDays(Number(e.target.value))}
                  className="w-full rounded-md border border-gray-500 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </fieldset>

          <section
            aria-labelledby="offer-bond-h"
            data-testid="offer-bond-requirement"
            className="space-y-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="offer-bond-h" className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                {t('bondSection')}
              </h2>
              <Link
                href="/supplier/bond"
                data-testid="bond-screen-link"
                className="text-sm font-semibold text-indigo-600 dark:text-indigo-400 underline"
              >
                {t('bondManageLink')}
              </Link>
            </div>
            <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <div className="flex justify-between sm:block" data-testid="offer-required-bond">
                <dt className="text-xs text-gray-600 dark:text-gray-400">{t('bondRequiredLabel')}</dt>
                <dd className="font-semibold text-gray-900 dark:text-gray-100">
                  {requiredBondStroops !== null ? `${formatUsdc(requiredBondStroops, locale)} USD` : t('bondUnavailable')}
                </dd>
              </div>
              <div className="flex justify-between sm:block" data-testid="offer-free-bond">
                <dt className="text-xs text-gray-600 dark:text-gray-400">{t('bondFreeLabel')}</dt>
                <dd className={`font-semibold ${insufficientBond ? 'text-red-700 dark:text-red-400' : 'text-emerald-800 dark:text-emerald-400'}`}>
                  {bond.isLoading
                    ? t('bondLoading')
                    : freeBondStroops !== null
                      ? `${formatUsdc(freeBondStroops, locale)} USD`
                      : t('bondFreeUnavailable')}
                </dd>
              </div>
            </dl>
            {insufficientBond && bondCheck && (
              <div
                role="alert"
                data-testid="insufficient-bond-alert"
                className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
              >
                <p>{t('bondInsufficient', { shortfall: `${formatUsdc(bondCheck.shortfallStroops, locale)} USD` })}</p>
                <Link
                  href="/supplier/bond"
                  data-testid="top-up-bond-link"
                  className="inline-flex min-h-11 items-center font-semibold text-amber-950 underline"
                >
                  {t('bondTopUpLink')}
                </Link>
              </div>
            )}
            {!insufficientBond && requiredBondStroops !== null && requiredBondStroops > 0n && bondCheck?.sufficient && (
              <p className="text-xs text-emerald-800 dark:text-emerald-400" data-testid="sufficient-bond-note">
                {t('bondSufficient')}
              </p>
            )}
          </section>

          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setTab('preview')}
              className="rounded-md border border-gray-500 dark:border-gray-600 px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
            >
              {t('previewButton')}
            </button>
            <button
              type="submit"
              disabled={submitting || !tierValidation.valid || ngnPerUsd === null || diverged || insufficientBond}
              className="rounded-md bg-indigo-600 px-6 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? t('publishing') : t('publishButton')}
            </button>
          </div>
        </form>
        </>
      )}
    </main>
  );
}
