export function normalizeLocalPhone(value: string): string {
  return value.replace(/\D/g, '').replace(/^0+/, '');
}

/** A student's support code (12 digits starting with 9), typed by staff where the phone goes. */
export function isSupportCode(value: string): boolean {
  return /^9\d{11}$/.test(value.replace(/\D/g, ''));
}

export function isValidLocalPhone(countryIso: string, value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (isSupportCode(digits)) return true;

  return countryIso !== 'EG' || /^01[0125]\d{8}$/.test(digits);
}
