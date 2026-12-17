'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { UserText } from '@/components/ui/UserText';
import { api } from '@/lib/api';
import {
  applicationBody,
  emptyBusiness,
  emptyDirector,
  hasErrors,
  validateBusiness,
  validateDirectors,
  type BusinessInput,
  type DirectorInput,
  type FieldError,
} from '@/lib/supplier-kyb';

const STEPS = ['business', 'directors', 'review'] as const;
type Step = (typeof STEPS)[number];
const input = 'h-12 w-full rounded-lg border border-neutral-500 px-3 text-lg';

/**
 * Supplier application in three steps: business details, director details, then a review before sending.
 * Each step must be valid before the next opens, and nothing is sent until the last step.
 */
export function OnboardingWizard({ onDone }: { onDone: () => void }) {
  const t = useTranslations('supplier.onboarding');
  const [step, setStep] = useState<Step>('business');
  const [business, setBusiness] = useState<BusinessInput>(emptyBusiness());
  const [directors, setDirectors] = useState<DirectorInput[]>([emptyDirector()]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const businessErrors = validateBusiness(business);
  const directorErrors = validateDirectors(directors);
  const index = STEPS.indexOf(step);
  const stepValid = step === 'business' ? !hasErrors(businessErrors) : step === 'directors' ? directorErrors.every((e) => !hasErrors(e)) : true;

  const setB = (k: keyof BusinessInput) => (e: React.ChangeEvent<HTMLInputElement>) => setBusiness({ ...business, [k]: e.target.value });
  const setD = (i: number, patch: Partial<DirectorInput>) => setDirectors((prev) => prev.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const msg = (e?: FieldError) => (e ? t(`errors.${e}`) : null);

  function next() {
    setTried(true);
    if (!stepValid) return;
    setTried(false);
    setStep(STEPS[index + 1]!);
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api('/suppliers/apply', { body: applicationBody(business, directors) });
      onDone();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  function field(id: string, label: string, value: string, onChange: (e: React.ChangeEvent<HTMLInputElement>) => void, error?: FieldError, type = 'text') {
    const errId = `${id}-error`;
    return (
      <div>
        <label htmlFor={id} className="block font-medium">{label}</label>
        <input id={id} type={type} value={value} onChange={onChange} aria-invalid={tried && !!error ? true : undefined} aria-describedby={tried && error ? errId : undefined} className={input} />
        {tried && error && <p id={errId} role="alert" className="mt-1 text-sm text-red-700">{msg(error)}</p>}
      </div>
    );
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (step === 'review') void submit(); else next(); }} noValidate>
      <p className="text-neutral-700">{t('intro')}</p>
      <ol className="flex gap-2" aria-label={t('progress')}>
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === index ? 'step' : undefined} className={`flex-1 rounded-lg border px-2 py-2 text-center text-sm font-semibold ${i === index ? 'border-emerald-800 bg-emerald-50 text-emerald-900' : i < index ? 'border-emerald-300 text-emerald-800' : 'border-neutral-300 text-neutral-700'}`}>
            {i < index ? '✓ ' : ''}{t(`steps.${s}`)}
          </li>
        ))}
      </ol>
      <p className="text-sm text-neutral-700" role="status">{t('stepOf', { current: index + 1, total: STEPS.length, name: t(`steps.${step}`) })}</p>

      {step === 'business' && (
        <fieldset className="space-y-3">
          <legend className="text-lg font-semibold">{t('business.heading')}</legend>
          {field('biz', t('business.name'), business.businessName, setB('businessName'), businessErrors.businessName)}
          {field('cac', t('business.cac'), business.cacNumber, setB('cacNumber'), businessErrors.cacNumber)}
          {field('addr', t('business.address'), business.address, setB('address'), businessErrors.address)}
          <div className="flex gap-3">
            <div className="flex-1">{field('st', t('business.state'), business.state, setB('state'), businessErrors.state)}</div>
            <div className="flex-1">{field('lg', t('business.lga'), business.lga, setB('lga'), businessErrors.lga)}</div>
          </div>
          {field('cat', t('business.categories'), business.categories, setB('categories'), businessErrors.categories)}
        </fieldset>
      )}

      {step === 'directors' && (
        <fieldset className="space-y-4">
          <legend className="text-lg font-semibold">{t('directors.heading')}</legend>
          <p className="text-sm text-neutral-700">{t('directors.intro')}</p>
          {directors.map((d, i) => (
            <div key={i} className="space-y-3 rounded-xl border border-neutral-200 bg-white p-3" data-testid="director">
              <p className="font-semibold">{t('directors.director', { n: i + 1 })}</p>
              {field(`dn-${i}`, t('directors.fullName'), d.fullName, (e) => setD(i, { fullName: e.target.value }), directorErrors[i]?.fullName)}
              <div>
                <label htmlFor={`dr-${i}`} className="block font-medium">{t('directors.role')}</label>
                <select id={`dr-${i}`} value={d.role} onChange={(e) => setD(i, { role: e.target.value as DirectorInput['role'] })} className={input}>
                  <option value="Director">{t('directors.roleDirector')}</option>
                  <option value="Owner">{t('directors.roleOwner')}</option>
                </select>
              </div>
              {field(`de-${i}`, t('directors.email'), d.email, (e) => setD(i, { email: e.target.value }), directorErrors[i]?.email, 'email')}
              {field(`dp-${i}`, t('directors.phone'), d.phone, (e) => setD(i, { phone: e.target.value }), directorErrors[i]?.phone, 'tel')}
              {directors.length > 1 && (
                <button type="button" onClick={() => setDirectors((prev) => prev.filter((_, j) => j !== i))} className="min-h-12 text-sm font-semibold text-red-800">
                  {t('directors.remove', { n: i + 1 })}
                </button>
              )}
            </div>
          ))}
          <button type="button" onClick={() => setDirectors((prev) => [...prev, emptyDirector()])} className="min-h-12 w-full rounded-lg border border-neutral-500 font-semibold">
            {t('directors.add')}
          </button>
        </fieldset>
      )}

      {step === 'review' && (
        <div className="space-y-4" data-testid="review">
          <h2 className="text-lg font-semibold">{t('review.heading')}</h2>
          <section aria-labelledby="rv-biz" className="space-y-1 rounded-xl border border-neutral-200 bg-white p-3">
            <h3 id="rv-biz" className="font-semibold">{t('steps.business')}</h3>
            <UserText as="p" value={business.businessName} className="font-medium" />
            <p className="text-sm text-neutral-700">{t('business.cac')}: <UserText value={business.cacNumber} /></p>
            <UserText as="p" value={`${business.address}, ${business.lga}, ${business.state}`} className="text-sm text-neutral-700" />
            <UserText as="p" value={business.categories} className="text-sm text-neutral-700" />
          </section>
          <section aria-labelledby="rv-dir" className="space-y-2 rounded-xl border border-neutral-200 bg-white p-3">
            <h3 id="rv-dir" className="font-semibold">{t('steps.directors')}</h3>
            <ul className="space-y-1">
              {directors.map((d, i) => (
                <li key={i} className="text-sm"><UserText value={d.fullName} className="font-medium" /> · {t(d.role === 'Owner' ? 'directors.roleOwner' : 'directors.roleDirector')} · <UserText value={d.email} /> · <UserText value={d.phone} /></li>
              ))}
            </ul>
          </section>
          <p className="rounded-xl bg-amber-50 p-3 text-sm">{t('review.note')}</p>
        </div>
      )}

      <div className="flex gap-3">
        {index > 0 && (
          <button type="button" disabled={busy} onClick={() => { setTried(false); setStep(STEPS[index - 1]!); }} className="min-h-12 flex-1 rounded-xl border border-neutral-500 font-bold disabled:opacity-60">{t('back')}</button>
        )}
        <button type="submit" disabled={busy} className="min-h-12 flex-1 rounded-xl bg-emerald-800 text-lg font-bold text-white disabled:opacity-60">
          {step === 'review' ? (busy ? t('submitting') : t('submit')) : t('next')}
        </button>
      </div>
      {error !== null && <ErrorExplainer error={error} />}
    </form>
  );
}
