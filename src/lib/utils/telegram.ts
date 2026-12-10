export const DEFAULT_TELEGRAM_USERNAME = 'KGFLudo24x7';
export const DEFAULT_TELEGRAM_SUPPORT_URL = `https://t.me/${DEFAULT_TELEGRAM_USERNAME}`;
const LEGACY_PLACEHOLDER_TELEGRAM_HANDLES = new Set(['kgfludo_official']);

function resolvePlaceholderFallback(url: string, fallbackUrl: string): string {
  try {
    const parsed = new URL(url);
    const segment = (parsed.pathname.split('/').filter(Boolean)[0] || '').toLowerCase();
    if (LEGACY_PLACEHOLDER_TELEGRAM_HANDLES.has(segment)) {
      return fallbackUrl;
    }
  } catch {
    return fallbackUrl;
  }
  return url;
}

/**
 * Normalizes a Telegram link or handle (`https://t.me/...`, `t.me/...`, `@username`, `username`)
 * into a safe `https://t.me/...` URL. Rejects unsafe schemes (`javascript:`, etc.).
 */
export function normalizeTelegramUrl(
  raw?: string | null,
  fallbackUrl: string = DEFAULT_TELEGRAM_SUPPORT_URL
): string {
  if (!raw || typeof raw !== 'string') {
    return fallbackUrl;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return fallbackUrl;
  }

  // Handle @username or bare username
  if (trimmed.startsWith('@')) {
    const clean = trimmed.slice(1).replace(/[^A-Za-z0-9_]/g, '');
    if (!clean) return fallbackUrl;
    return resolvePlaceholderFallback(`https://t.me/${clean}`, fallbackUrl);
  }

  if (/^[A-Za-z0-9_]{3,}$/.test(trimmed)) {
    return resolvePlaceholderFallback(`https://t.me/${trimmed}`, fallbackUrl);
  }

  // Accept t.me/... without scheme
  const candidate = /^(?:https?:)?\/\//i.test(trimmed)
    ? trimmed.startsWith('//')
      ? `https:${trimmed}`
      : trimmed
    : trimmed.toLowerCase().startsWith('t.me/') ||
      trimmed.toLowerCase().startsWith('telegram.me/') ||
      trimmed.toLowerCase().startsWith('telegram.dog/')
    ? `https://${trimmed}`
    : '';

  if (!candidate) {
    return fallbackUrl;
  }

  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      (host === 't.me' || host === 'www.t.me' || host === 'telegram.me' || host === 'telegram.dog')
    ) {
      const path = parsed.pathname.replace(/\/+$/, '');
      if (!path || path === '/') {
        return fallbackUrl;
      }
      return resolvePlaceholderFallback(`https://t.me${path}${parsed.search || ''}`, fallbackUrl);
    }
  } catch {
    return fallbackUrl;
  }

  return fallbackUrl;
}

/**
 * Extracts a display handle (`@username`) from a Telegram URL or handle string.
 */
export function getTelegramHandle(raw?: string | null): string {
  const normalized = normalizeTelegramUrl(raw);
  try {
    const parsed = new URL(normalized);
    const segment = parsed.pathname.split('/').filter(Boolean)[0] || DEFAULT_TELEGRAM_USERNAME;
    if (segment.startsWith('+')) {
      return 'Telegram Support';
    }
    return `@${segment}`;
  } catch {
    return `@${DEFAULT_TELEGRAM_USERNAME}`;
  }
}
