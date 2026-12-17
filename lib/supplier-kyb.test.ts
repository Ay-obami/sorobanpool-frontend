import { describe, expect, it } from 'vitest';
import { applicationBody, emptyBusiness, emptyDirector, hasErrors, isSupplierOpenPath, kybStage, validateBusiness, validateDirectors } from './supplier-kyb';

describe('kybStage', () => {
  it('is none before an application', () => {
    expect(kybStage(null)).toBe('none');
    expect(kybStage(undefined)).toBe('none');
  });
  it('is submitted until a reviewer starts, then under review', () => {
    expect(kybStage({ businessName: 'A', kybStatus: 'PENDING' })).toBe('submitted');
    expect(kybStage({ businessName: 'A', kybStatus: 'PENDING', reviewStartedAt: '2026-11-10T10:00:00Z' })).toBe('under_review');
  });
  it('shows the decision once made', () => {
    expect(kybStage({ businessName: 'A', kybStatus: 'APPROVED' })).toBe('approved');
    expect(kybStage({ businessName: 'A', kybStatus: 'REJECTED', reviewStartedAt: '2026-11-10T10:00:00Z' })).toBe('rejected');
  });
});

describe('validateBusiness', () => {
  it('requires every field', () => {
    const errors = validateBusiness(emptyBusiness());
    expect(Object.keys(errors).sort()).toEqual(['address', 'businessName', 'cacNumber', 'categories', 'lga']);
    expect(errors.businessName).toBe('required');
  });
  it('flags values that are too short and accepts complete details', () => {
    expect(validateBusiness({ ...emptyBusiness(), businessName: 'Ade Foods', cacNumber: 'RC1', address: '12 Market Road', lga: 'Garki', categories: 'rice' }).cacNumber).toBe('tooShort');
    expect(hasErrors(validateBusiness({ businessName: 'Ade Foods', cacNumber: 'RC123456', address: '12 Market Road', state: 'FCT', lga: 'Garki', categories: 'rice, beans' }))).toBe(false);
  });
});

describe('validateDirectors', () => {
  const good = { ...emptyDirector(), fullName: 'Ade Bello', email: 'ade@example.com', phone: '08012345678' };
  it('accepts a complete director, including +234 and spaced numbers', () => {
    expect(validateDirectors([good, { ...good, phone: '+234 801 234 5678' }]).every((e) => !hasErrors(e))).toBe(true);
  });
  it('reports errors per director in order', () => {
    const [first, second] = validateDirectors([good, { ...good, email: 'nope', phone: '12345' }]);
    expect(hasErrors(first)).toBe(false);
    expect(second).toEqual({ email: 'email', phone: 'phone' });
  });
  it('requires a name, email and phone', () => {
    expect(validateDirectors([emptyDirector()])[0]).toEqual({ fullName: 'required', email: 'required', phone: 'required' });
  });
});

describe('applicationBody', () => {
  it('trims values, splits categories and keeps every director', () => {
    const body = applicationBody(
      { businessName: ' Ade Foods ', cacNumber: 'RC123456', address: '12 Market Road', state: 'FCT', lga: 'Garki', categories: 'rice, , beans ' },
      [{ fullName: ' Ade Bello ', role: 'Owner', email: 'ade@example.com ', phone: '0801 234 5678' }],
    );
    expect(body.businessName).toBe('Ade Foods');
    expect(body.categories).toEqual(['rice', 'beans']);
    expect(body.deliveryAreas).toEqual([{ state: 'FCT' }]);
    expect(body.directors).toEqual([{ fullName: 'Ade Bello', role: 'Owner', email: 'ade@example.com', phone: '08012345678' }]);
  });
});

describe('isSupplierOpenPath', () => {
  it('opens the home and verification pages to any signed-in user', () => {
    expect(isSupplierOpenPath('/supplier')).toBe(true);
    expect(isSupplierOpenPath('/supplier/')).toBe(true);
    expect(isSupplierOpenPath('/supplier/kyb')).toBe(true);
  });
  it('keeps offers, bond, statement and the rest for supplier accounts', () => {
    for (const p of ['/supplier/offers', '/supplier/offers/new', '/supplier/bond', '/supplier/statement', '/supplier/disputes', '/supplier/kybx', null]) expect(isSupplierOpenPath(p)).toBe(false);
  });
});
