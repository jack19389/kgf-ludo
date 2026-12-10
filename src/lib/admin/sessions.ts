import crypto from 'crypto';

export const ADMIN_SESSION_COOKIE = 'kgf_admin_sid';
export const ADMIN_SESSION_HEADER = 'x-admin-session-id';
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const ADMIN_SESSION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const ADMIN_LOGIN_FRESH_WINDOW_MS = 5 * 60 * 1000; // 5 minutes for fresh password sign-in

export const PRIMARY_SUPER_ADMIN_EMAIL = 'jack19389672@gmail.com';

export type AdminSessionStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED';
export type AdminDeviceType = 'Desktop' | 'Laptop' | 'Tablet' | 'Mobile';
export type AdminLoginEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'REMOTE_LOGOUT'
  | 'SESSION_EXPIRED';

export interface AdminSessionRecord {
  id: string;
  sessionId: string;
  adminUid: string;
  adminName: string;
  adminEmail: string;
  adminRole: string;
  deviceId: string;
  deviceType: AdminDeviceType;
  os: string;
  browser: string;
  userAgent: string;
  ipAddress: string;
  approximateLocation: string;
  loginAt: number;
  lastActiveAt: number;
  expiresAt: number;
  status: AdminSessionStatus;
  firebaseAuthTime?: number | null;
  revokedAt?: number | null;
  revokedByUid?: string | null;
  revokedByEmail?: string | null;
  revokeReason?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface AdminLoginHistoryRecord {
  id: string;
  eventType: AdminLoginEventType;
  adminUid?: string | null;
  adminName?: string | null;
  adminEmail: string;
  adminRole?: string | null;
  sessionId?: string | null;
  deviceId?: string | null;
  deviceType: AdminDeviceType;
  os: string;
  browser: string;
  ipAddress: string;
  approximateLocation: string;
  details?: string | null;
  actorUid?: string | null;
  actorEmail?: string | null;
  timestamp: number;
}

export interface ClientDeviceHint {
  deviceTypeHint?: string | null;
  screenWidth?: number | null;
  platform?: string | null;
  touchPoints?: number | null;
  userAgent?: string | null;
}

export function isAdminPanelRole(role?: string | null): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

export function isSuperAdminAccount(
  user?: {
    role?: string | null;
    email?: string | null;
    status?: string | null;
  } | null
): boolean {
  if (!user || user.status === 'BANNED') {
    return false;
  }
  if (user.role === 'SUPER_ADMIN') {
    return true;
  }
  return (
    user.role === 'ADMIN' &&
    String(user.email || '').trim().toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL
  );
}

export function generateAdminSessionId(): string {
  return `ADM_SES_${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
}

export function generateLoginHistoryId(): string {
  return `ADM_LOG_${Date.now()}_${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

export function extractClientIpFromHeaders(headers: Headers): string {
  const candidates = [
    headers.get('x-vercel-forwarded-for'),
    headers.get('x-forwarded-for'),
    headers.get('x-real-ip'),
    headers.get('cf-connecting-ip'),
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const first = raw.split(',')[0]?.trim();
    if (first && first !== '::1' && first !== '127.0.0.1') {
      return first;
    }
    if (first) {
      return first;
    }
  }
  return 'Unavailable';
}

export function extractApproximateLocationFromHeaders(headers: Headers): string {
  const decodeSafe = (val: string | null) => {
    if (!val) return '';
    try {
      return decodeURIComponent(val).trim();
    } catch {
      return val.trim();
    }
  };

  const city = decodeSafe(headers.get('x-vercel-ip-city'));
  const region = decodeSafe(headers.get('x-vercel-ip-country-region'));
  const country = decodeSafe(headers.get('x-vercel-ip-country'));

  const parts = [city, region, country].filter(Boolean);
  if (parts.length > 0) {
    return parts.join(', ');
  }
  return 'Approximate location unavailable';
}

export function detectOperatingSystem(userAgent: string): string {
  const ua = userAgent || '';
  if (/Windows NT/i.test(ua)) return 'Windows';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPad/i.test(ua)) return 'iPadOS';
  if (/iPhone|iPod/i.test(ua)) return 'iOS';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
  if (/CrOS/i.test(ua)) return 'ChromeOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Unknown OS';
}

export function detectBrowser(userAgent: string): string {
  const ua = userAgent || '';
  if (/Edg\//i.test(ua) || /Edge\//i.test(ua)) return 'Edge';
  if (/OPR\//i.test(ua) || /Opera/i.test(ua)) return 'Opera';
  if (/SamsungBrowser\//i.test(ua)) return 'Samsung Internet';
  if (/Firefox\//i.test(ua) || /FxiOS\//i.test(ua)) return 'Firefox';
  if (/CriOS\//i.test(ua) || (/Chrome\//i.test(ua) && !/Edg\//i.test(ua))) return 'Chrome';
  if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) return 'Safari';
  return 'Unknown Browser';
}

export function detectDeviceType(
  userAgent: string,
  clientHint?: ClientDeviceHint | null
): AdminDeviceType {
  const hint = String(clientHint?.deviceTypeHint || '').trim();
  if (hint === 'Desktop' || hint === 'Laptop' || hint === 'Tablet' || hint === 'Mobile') {
    return hint;
  }

  const ua = userAgent || '';
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    return 'Tablet';
  }
  if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) {
    return 'Mobile';
  }
  // Distinguish likely laptops vs larger desktop displays when screenWidth hint is available
  const width = Number(clientHint?.screenWidth || 0);
  if (width > 0 && width <= 1536) {
    return 'Laptop';
  }
  if (/Macintosh|CrOS/i.test(ua) && width === 0) {
    return 'Laptop';
  }
  return 'Desktop';
}

export function parseDeviceMetadata(headers: Headers, clientHint?: ClientDeviceHint | null) {
  const userAgent =
    headers.get('user-agent') || String(clientHint?.userAgent || '').slice(0, 400) || 'Unknown';
  return {
    userAgent: userAgent.slice(0, 500),
    deviceType: detectDeviceType(userAgent, clientHint),
    os: detectOperatingSystem(userAgent),
    browser: detectBrowser(userAgent),
    ipAddress: extractClientIpFromHeaders(headers),
    approximateLocation: extractApproximateLocationFromHeaders(headers),
  };
}

export function readCookieValue(headers: Headers, name: string): string | null {
  const cookieHeader = headers.get('cookie');
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const rawVal = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

export function extractAdminSessionIdFromRequest(req: Request): string | null {
  const fromHeader = req.headers.get(ADMIN_SESSION_HEADER)?.trim();
  if (fromHeader) return fromHeader;
  return readCookieValue(req.headers, ADMIN_SESSION_COOKIE);
}

export function shouldRejectSessionOnValidation(
  sessionData: Partial<AdminSessionRecord> | null | undefined,
  expectedUid: string,
  now: number = Date.now()
): { valid: boolean; reason?: string; code?: string } {
  if (!sessionData) {
    return { valid: false, reason: 'Admin session not found.', code: 'SESSION_NOT_FOUND' };
  }
  if (sessionData.adminUid !== expectedUid) {
    return { valid: false, reason: 'Session does not belong to caller.', code: 'SESSION_MISMATCH' };
  }
  if (sessionData.status === 'REVOKED') {
    return {
      valid: false,
      reason: 'This device session has been remotely logged out.',
      code: 'SESSION_REVOKED',
    };
  }
  if (sessionData.status === 'EXPIRED' || Number(sessionData.expiresAt || 0) <= now) {
    return {
      valid: false,
      reason: 'Admin session expired. Please sign in again.',
      code: 'SESSION_EXPIRED',
    };
  }
  if (sessionData.status !== 'ACTIVE') {
    return { valid: false, reason: 'Admin session is inactive.', code: 'SESSION_INACTIVE' };
  }
  return { valid: true };
}
