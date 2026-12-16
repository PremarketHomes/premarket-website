// New Zealand phone numbers: normalising (only with an explicit New Zealand hint for local formats), display, the
// /join form and contact de-duplication. Australian results: nz-compat-au-baseline.test.js (unchanged).
// Fictional numbers only.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({}) }));
const P = await import('../../src/app/utils/phone');
const { normalizePhone, contactKey } = await import('../../src/app/api/v1/contactComputation');

const NZ = { country: 'NZ' };

describe('normalizeE164', () => {
  it.each([
    ['021 123 4567', '+64211234567'], ['0211234567', '+64211234567'], ['022 123 4567', '+64221234567'], ['027 123 4567', '+64271234567'],
    ['020 1234 5678', '+642012345678'], ['028 123 456', '+6428123456'], ['029 123 4567', '+64291234567'], ['(09) 123-4567', '+6491234567'],
    ['03 123 4567', '+6431234567'], ['04 123 4567', '+6441234567'], ['06 123 4567', '+6461234567'], ['07 123 4567', '+6471234567'],
    ['64 21 123 4567', '+64211234567'], ['211234567', '+64211234567'], ['+64 21 123 4567', '+64211234567'], ['+64 021 123 4567', '+64211234567'],
  ])('New Zealand hint: %j -> %j', (raw, out) => {
    expect(P.normalizeE164(raw, NZ)).toBe(out);
  });
  it.each([['023 123 4567'], ['05 123 4567'], ['08 123 4567'], ['021 12'], ['0800 123 456']])('New Zealand hint: %j is not a valid New Zealand number', (raw) => {
    expect(P.normalizeE164(raw, NZ)).toBeNull();
  });
  it('without a hint, local New Zealand numbers are NOT assumed (never AU -> NZ); +64 numbers work for everyone', () => {
    expect(P.normalizeE164('021 123 4567')).toBeNull();
    expect(P.normalizeE164('0298765432')).toBeNull(); // could be a Sydney landline: never turned into +64
    expect(P.normalizeE164('+64 21 123 4567')).toBe('+64211234567');
    expect(P.normalizeE164('+64 021 123 4567')).toBe('+64211234567'); // the national 0 is never dialled after +64
    expect(P.normalizeE164('0064 21 123 4567')).toBe('+64211234567');
  });
  it('an Australian mobile with the New Zealand hint is still Australian (the formats never overlap)', () => {
    expect(P.normalizeE164('0412 345 678', NZ)).toBe('+61412345678');
    expect(P.normalizeE164('+61 412 345 678', NZ)).toBe('+61412345678');
  });
});

describe('display', () => {
  it.each([
    ['+64211234567', '+64 21 123 4567'], ['+642012345678', '+64 20 1234 5678'], ['+6428123456', '+64 28 123 456'], ['+6491234567', '+64 9 123 4567'],
    ['+640211234567', '+64 21 123 4567'], ['+64800123456', '+64800123456'],
    ['+61412345678', '+61 412 345 678'],
  ])('formatDisplayPhone(%j) -> %j', (raw, out) => {
    expect(P.formatDisplayPhone(raw)).toBe(out);
  });
  it('typing a New Zealand number on /join', () => {
    expect(P.formatNzPhoneInput('0211234567')).toBe('021 123 4567');
    expect(P.formatNzPhoneInput('091234567')).toBe('09 123 4567');
    expect(P.formatNzPhoneInput('211234567')).toBe('21 123 4567');
    expect(P.formatNzPhoneInput('02012345678999')).toBe('020 123 45678'); // capped at 11 digits
    expect(P.nzNationalDigits('021 123 4567')).toBe('211234567');
    expect(P.nzNationalDigits('09 123 4567')).toBe('91234567');
    expect(P.nzNationalDigits('412 345 678')).toBeNull();
  });
  it('/join saves +64 without the national 0, and keeps every other country exactly as before', () => {
    const src = readFileSync('src/app/join/page.js', 'utf8');
    expect(src).toContain("if (countryCode === NZ_CODE) return formatNzPhoneInput(value);");
    expect(src).toContain("const phoneDigitsFor = (phone, countryCode) => (countryCode === NZ_CODE ? (nzNationalDigits(phone) || '') : phone.replace(/\\D/g, ''));");
    expect(src).toContain('const phoneDigitsInvalid = (digits, countryCode) => (countryCode === NZ_CODE ? !digits : digits.length < 9);');
    // the Australian formatter itself is untouched
    expect(src).toContain('return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;');
    expect((src.match(/const fullPhone = `\$\{(formData|officeFormData)\.countryCode\}\$\{phoneDigits\}`;/g) || []).length).toBe(2);
  });
  it('the dashboard mobile prompt accepts local New Zealand numbers only for an agent whose number is already +64', () => {
    const src = readFileSync('src/app/dashboard/page.js', 'utf8');
    expect(src).toContain("normalizeE164(value, { country: String(userData?.phone || '').startsWith('+64') ? 'NZ' : undefined })");
  });
});

describe('contact de-duplication', () => {
  it('one key per New Zealand number however it was written; never the same key as an Australian number', () => {
    const keys = ['+64 21 123 4567', '+64 021 123 4567', '0064 21 123 4567', '64211234567'].map(normalizePhone);
    expect(new Set(keys)).toEqual(new Set(['+64211234567']));
    expect(contactKey('', '+64 021 123 4567')).toBe('phone_+64211234567');
    // a local 0… number has no country: left as it is (AU behaviour), so a Sydney landline is never merged with +64
    expect(normalizePhone('0211234567')).toBe('0211234567');
    expect(normalizePhone('+61 2 1123 4567')).toBe('0211234567');
    expect(normalizePhone('+64 21 123 4567')).not.toBe(normalizePhone('+61 2 1123 4567'));
  });
});
