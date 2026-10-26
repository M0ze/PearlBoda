/**
 * Uganda-specific phone handling. People type 0772 123 456, 772123456,
 * +256 772 123 456 or 256772123456. All of them mean the same line.
 */
const UG_MOBILE = /^\+2567\d{8}$/;

export function normalizePhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('256')) return `+${digits}`;
  if (digits.startsWith('0')) return `+256${digits.slice(1)}`;
  if (/^7\d{8}$/.test(digits)) return `+256${digits}`;
  return `+${digits}`;
}

export function isValidUgandanMobile(raw: string): boolean {
  return UG_MOBILE.test(normalizePhone(raw));
}

/** +256772123456 -> "+256 772 123 456" */
export function formatPhone(phone: string): string {
  const normalized = normalizePhone(phone);
  if (!UG_MOBILE.test(normalized)) return phone;
  const rest = normalized.slice(4);
  return `+256 ${rest.slice(0, 3)} ${rest.slice(3, 6)} ${rest.slice(6)}`;
}

/** For tel: links. */
export function telHref(phone: string): string {
  return `tel:${normalizePhone(phone)}`;
}
