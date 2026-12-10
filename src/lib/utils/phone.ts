/**
 * Sanitizes phone number input strictly to digits (max 10 digits).
 * Handles pasted +91 or 12-digit 91-prefixed numbers without affecting normal 10-digit typing.
 */
export function sanitizePhoneInput(raw: string): string {
  const trimmed = String(raw || '').trim();
  const withoutPlus91 = trimmed.startsWith('+91') ? trimmed.slice(3) : trimmed;
  const digits = withoutPlus91.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2, 12);
  }
  return digits.slice(0, 10);
}

/**
 * Normalizes a valid 10-digit Indian mobile number into E.164 format (+91XXXXXXXXXX),
 * or returns null when the input does not resolve to exactly 10 digits.
 */
export function toIndiaE164Phone(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  const withoutPlus91 = trimmed.startsWith('+91') ? trimmed.slice(3) : trimmed;
  const digits = withoutPlus91.replace(/\D/g, '');
  const tenDigits = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^\d{10}$/.test(tenDigits) ? `+91${tenDigits}` : null;
}

export function isValidTenDigitPhone(raw: string): boolean {
  return /^\d{10}$/.test(sanitizePhoneInput(raw));
}
