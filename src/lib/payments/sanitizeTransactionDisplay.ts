const ORDER_ID_PATTERN = /(?:^|[^A-Za-z0-9]|_)ORD_[A-Za-z0-9_-]+/i;
const REPORT_ID_PATTERN = /(?:^|[^A-Za-z0-9]|_)RPT_[A-Za-z0-9_-]+/i;

/**
 * Sanitizes user-visible match/report text so internal report IDs
 * (e.g. "RPT_M_F207CEB9EA77_uVNeurzQLSPvraXsPBxz8i9zVF02") are never exposed to players.
 */
export function sanitizeUserVisibleReportText(
  text?: string | null,
  fallback = ''
): string {
  if (!text || typeof text !== 'string') {
    return fallback;
  }

  const cleaned = text
    .replace(/\(\s*(?:Report\s*#?\s*)?RPT_[A-Za-z0-9_-]+\s*\)/gi, '')
    .replace(/\bReport\s*#?\s*RPT_[A-Za-z0-9_-]+\b/gi, '')
    .replace(/\bRPT_[A-Za-z0-9_-]+\b/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned || fallback;
}

/**
 * Sanitizes a transaction description for user-facing wallet views.
 * Removes internal admin identifiers, report IDs (RPT_...), and internal payment order IDs (e.g. "(Order ORD_...)"),
 * while keeping non-sensitive descriptive text intact.
 */
export function sanitizeUserTransactionDescription(
  desc?: string | null,
  fallback = 'Wallet Transaction'
): string {
  if (!desc || typeof desc !== 'string') {
    return fallback;
  }

  const cleaned = sanitizeUserVisibleReportText(desc, '')
    .replace(/ADMIN_[A-Za-z0-9_-]+/gi, 'Wallet Adjustment')
    .replace(/dev-admin[A-Za-z0-9_-]*/gi, '')
    .replace(/\(\s*Order\s*#?\s*(?:ORD_)?[A-Za-z0-9_-]+\s*\)/gi, '')
    .replace(/[-–—]\s*Order\s*#?\s*(?:ORD_)?[A-Za-z0-9_-]+/gi, '')
    .replace(/\bOrder\s*#?\s*ORD_[A-Za-z0-9_-]+\b/gi, '')
    .replace(/\bORD_[A-Za-z0-9_-]+\b/gi, '')
    .replace(/\s*by Admin\b/gi, '')
    .replace(/\bAdmin Refund\b/gi, 'Refund')
    .replace(/\(Admin Undo\)/gi, '')
    .replace(/\bAdmin\s+/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s*[-–—]\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned || fallback;
}

/**
 * Returns a user-safe transaction reference ID, or null when the reference
 * represents an internal admin identifier, report ID (RPT_...), or payment order ID (ORD_...).
 */
export function getUserVisibleReferenceId(
  ref?: string | null,
  fallbackId?: string | null
): string | null {
  const rawRef = typeof ref === 'string' ? ref.trim() : '';

  if (rawRef && (ORDER_ID_PATTERN.test(rawRef) || REPORT_ID_PATTERN.test(rawRef))) {
    return null;
  }

  const candidate = rawRef || (typeof fallbackId === 'string' ? fallbackId.trim() : '');
  if (!candidate || ORDER_ID_PATTERN.test(candidate) || REPORT_ID_PATTERN.test(candidate)) {
    return null;
  }

  const lower = candidate.toLowerCase();
  if (lower.startsWith('admin_') || lower.includes('admin') || lower.includes('user')) {
    const fallback = typeof fallbackId === 'string' ? fallbackId.trim() : '';
    if (!fallback || ORDER_ID_PATTERN.test(fallback) || REPORT_ID_PATTERN.test(fallback)) {
      return null;
    }
    return `TXN_${fallback.slice(-8).toUpperCase()}`;
  }

  return candidate;
}
