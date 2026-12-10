export const ADMIN_DEVICE_ID_KEY = 'kgf_admin_device_id';
export const ADMIN_SESSION_ID_KEY = 'kgf_admin_session_id';

export function getOrCreateAdminDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    const existing = window.localStorage.getItem(ADMIN_DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) {
      return existing;
    }
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    const nextId = `DEV_${randomPart}`;
    window.localStorage.setItem(ADMIN_DEVICE_ID_KEY, nextId);
    return nextId;
  } catch {
    return `DEV_${Date.now().toString(36)}`;
  }
}

export function getStoredAdminSessionId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ADMIN_SESSION_ID_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredAdminSessionId(sessionId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ADMIN_SESSION_ID_KEY, sessionId);
  } catch {
    // ignore storage quota failures
  }
}

export function clearStoredAdminSessionId(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ADMIN_SESSION_ID_KEY);
  } catch {
    // ignore
  }
}

export function buildClientDeviceHint() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return null;
  }
  const ua = navigator.userAgent || '';
  const touchPoints = Number(navigator.maxTouchPoints || 0);
  const screenWidth = Number(window.screen?.width || window.innerWidth || 0);

  let deviceTypeHint: 'Mobile' | 'Tablet' | 'Laptop' | 'Desktop' = 'Desktop';
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    deviceTypeHint = 'Tablet';
  } else if (/Mobi|iPhone|iPod|Android.*Mobile/i.test(ua)) {
    deviceTypeHint = 'Mobile';
  } else if (screenWidth > 0 && screenWidth <= 1536) {
    deviceTypeHint = 'Laptop';
  } else if (/Macintosh/i.test(ua) && screenWidth <= 1728) {
    deviceTypeHint = 'Laptop';
  }

  return {
    deviceTypeHint,
    screenWidth,
    platform: navigator.platform || null,
    touchPoints,
    userAgent: ua.slice(0, 400),
  };
}

export async function registerAdminSessionWithServer(params: {
  idToken: string;
  explicitLogin?: boolean;
}): Promise<
  | { ok: true; sessionId: string; session: any }
  | { ok: false; status: number; code?: string; error: string }
> {
  const deviceId = getOrCreateAdminDeviceId();
  const existingSessionId = params.explicitLogin ? null : getStoredAdminSessionId();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${params.idToken}`,
  };
  if (existingSessionId) {
    headers['x-admin-session-id'] = existingSessionId;
  }

  const res = await fetch('/api/admin/sessions/register', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      deviceId,
      existingSessionId,
      explicitLogin: Boolean(params.explicitLogin),
      clientHint: buildClientDeviceHint(),
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.sessionId) {
    return {
      ok: false,
      status: res.status,
      code: data?.code,
      error: data?.error || 'Session validation failed',
    };
  }

  setStoredAdminSessionId(data.sessionId);
  return { ok: true, sessionId: data.sessionId, session: data.session };
}

export async function sendAdminSessionHeartbeat(idToken: string): Promise<{
  active: boolean;
  code?: string;
  error?: string;
}> {
  const sessionId = getStoredAdminSessionId();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };
  if (sessionId) {
    headers['x-admin-session-id'] = sessionId;
  }

  const res = await fetch('/api/admin/sessions/heartbeat', {
    method: 'POST',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.active === false) {
    return {
      active: false,
      code: data?.code,
      error: data?.error || 'Session ended',
    };
  }
  return { active: true };
}

export async function logoutAdminSessionWithServer(idToken?: string | null): Promise<void> {
  const sessionId = getStoredAdminSessionId();
  clearStoredAdminSessionId();
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    if (sessionId) {
      headers['x-admin-session-id'] = sessionId;
    }
    await fetch('/api/admin/sessions/logout', {
      method: 'POST',
      headers,
      body: JSON.stringify({ sessionId }),
    });
  } catch {
    // Non-blocking
  }
}

export async function reportFailedAdminLogin(params: {
  email: string;
  reason: string;
  uid?: string | null;
}): Promise<void> {
  try {
    await fetch('/api/admin/sessions/failed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: params.email,
        reason: params.reason,
        uid: params.uid || null,
        deviceId: getOrCreateAdminDeviceId(),
        clientHint: buildClientDeviceHint(),
      }),
    });
  } catch {
    // Non-blocking audit log
  }
}
