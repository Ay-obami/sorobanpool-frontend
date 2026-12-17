import type { SupplierProfile } from './types';

export type KybStage = 'none' | 'submitted' | 'under_review' | 'approved' | 'rejected';

/** Where a supplier is in verification. `PENDING` is "submitted" until a reviewer picks it up, then "under review". */
export function kybStage(profile: SupplierProfile | null | undefined): KybStage {
  if (!profile?.kybStatus) return 'none';
  if (profile.kybStatus === 'APPROVED') return 'approved';
  if (profile.kybStatus === 'REJECTED') return 'rejected';
  return profile.reviewStartedAt ? 'under_review' : 'submitted';
}

export interface DirectorInput {
  fullName: string;
  role: 'Director' | 'Owner';
  email: string;
  phone: string;
}

export interface BusinessInput {
  businessName: string;
  cacNumber: string;
  address: string;
  state: string;
  lga: string;
  categories: string;
}

/** Codes map to `supplier.onboarding.errors.*` messages. */
export type FieldError = 'required' | 'tooShort' | 'email' | 'phone';

export const emptyDirector = (): DirectorInput => ({ fullName: '', role: 'Director', email: '', phone: '' });
export const emptyBusiness = (): BusinessInput => ({ businessName: '', cacNumber: '', address: '', state: 'FCT', lga: '', categories: '' });

const text = (value: string, min: number): FieldError | null => {
  const v = value.trim();
  if (!v) return 'required';
  return v.length < min ? 'tooShort' : null;
};

/** Errors by field. An empty object means the step can move on. */
export function validateBusiness(b: BusinessInput): Partial<Record<keyof BusinessInput, FieldError>> {
  const errors: Partial<Record<keyof BusinessInput, FieldError>> = {};
  const checks: [keyof BusinessInput, number][] = [['businessName', 2], ['cacNumber', 5], ['address', 5], ['state', 2], ['lga', 2], ['categories', 2]];
  for (const [field, min] of checks) {
    const e = text(b[field], min);
    if (e) errors[field] = e;
  }
  return errors;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** Nigerian mobile numbers: 08012345678 or +2348012345678. */
const PHONE = /^(?:\+234|0)[789][01]\d{8}$/;

/** One entry per director, in order. Entries with no errors are empty objects. */
export function validateDirectors(directors: readonly DirectorInput[]): Partial<Record<keyof DirectorInput, FieldError>>[] {
  return directors.map((d) => {
    const errors: Partial<Record<keyof DirectorInput, FieldError>> = {};
    const name = text(d.fullName, 3);
    if (name) errors.fullName = name;
    if (!d.email.trim()) errors.email = 'required';
    else if (!EMAIL.test(d.email.trim())) errors.email = 'email';
    const phone = d.phone.replace(/[\s-]/g, '');
    if (!phone) errors.phone = 'required';
    else if (!PHONE.test(phone)) errors.phone = 'phone';
    return errors;
  });
}

export const hasErrors = (e: object): boolean => Object.keys(e).length > 0;

/** The `POST /suppliers/apply` body. */
export function applicationBody(b: BusinessInput, directors: readonly DirectorInput[]) {
  return {
    businessName: b.businessName.trim(),
    cacNumber: b.cacNumber.trim(),
    address: b.address.trim(),
    state: b.state.trim(),
    lga: b.lga.trim(),
    categories: b.categories.split(',').map((c) => c.trim()).filter(Boolean),
    deliveryAreas: [{ state: b.state.trim() }],
    directors: directors.map((d) => ({ fullName: d.fullName.trim(), role: d.role, email: d.email.trim(), phone: d.phone.replace(/[\s-]/g, '') })),
  };
}

/** Paths in the supplier area any signed-in user may open: the home page (where they apply) and the verification page. */
export function isSupplierOpenPath(pathname: string | null | undefined): boolean {
  const p = (pathname ?? '').replace(/\/+$/, '') || '/';
  return p === '/supplier' || p === '/supplier/kyb';
}
