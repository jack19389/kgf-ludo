import { adminAuth, adminDb, assertAdminReady } from '@/lib/firebase/admin';
import {
  AdminSessionRecord,
  extractAdminSessionIdFromRequest,
  isAdminPanelRole,
  isSuperAdminAccount,
  shouldRejectSessionOnValidation,
} from '@/lib/admin/sessions';
import { recordAdminLoginHistory } from '@/lib/admin/sessionServer';

export class UnauthorizedError extends Error {
  code?: string;
  statusCode: number;

  constructor(message: string, code: string = 'UNAUTHORIZED', statusCode: number = 401) {
    super(message);
    this.name = 'UnauthorizedError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export async function verifyIdTokenWithRevocationCheck(req: Request, checkRevoked: boolean = false) {
  assertAdminReady();

  const header = req.headers.get('authorization') ?? '';
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (!match) {
    throw new UnauthorizedError(
      'Missing credentials. Send the Firebase ID token as "Authorization: Bearer <token>".',
      'MISSING_TOKEN',
      401
    );
  }

  try {
    return await adminAuth.verifyIdToken(match[1], checkRevoked);
  } catch (error: any) {
    if (error?.code === 'auth/id-token-revoked') {
      throw new UnauthorizedError(
        'Your admin authentication has been revoked. Please sign in again.',
        'SESSION_REVOKED',
        401
      );
    }
    console.error('[KGF Ludo] verifyIdToken error:', error);
    throw new UnauthorizedError('Invalid or expired auth token.', 'INVALID_TOKEN', 401);
  }
}

/**
 * Verifies the Firebase ID token sent as `Authorization: Bearer <token>`
 * and returns the authenticated user's UID.
 *
 * The UID ALWAYS comes from the verified token — never from the request
 * body — so callers cannot act on behalf of another user.
 */
export async function verifyRequestUser(req: Request): Promise<string> {
  const decoded = await verifyIdTokenWithRevocationCheck(req, false);
  return decoded.uid;
}

/**
 * Verifies BOTH a non-revoked Firebase ID token AND an active server-side
 * admin device session (`adminSessions/{sessionId}` via cookie or header).
 * Rejects revoked/expired device sessions even if the Firebase ID token JWT
 * has not yet expired locally.
 */
export async function verifyAdminSession(
  req: Request,
  options?: {
    requireSuperAdmin?: boolean;
    allowedRoles?: string[];
    touchActivity?: boolean;
  }
): Promise<{
  uid: string;
  userData: Record<string, any>;
  sessionId: string;
  sessionData: AdminSessionRecord;
  isSuperAdmin: boolean;
}> {
  const decoded = await verifyIdTokenWithRevocationCheck(req, true);
  const uid = decoded.uid;

  const userDoc = await adminDb.collection('users').doc(uid).get();
  if (!userDoc.exists) {
    throw new UnauthorizedError('Admin account not found.', 'FORBIDDEN', 403);
  }

  const userData = userDoc.data()!;
  if (userData.status === 'BANNED') {
    throw new UnauthorizedError('Account is suspended.', 'BANNED', 403);
  }

  const superAdmin = isSuperAdminAccount({
    role: userData.role,
    email: userData.email || decoded.email,
    status: userData.status,
  });

  if (options?.requireSuperAdmin) {
    if (!superAdmin) {
      throw new UnauthorizedError(
        'Access Denied: Only authorized Super Admins can perform this action.',
        'SUPER_ADMIN_REQUIRED',
        403
      );
    }
  } else if (options?.allowedRoles && options.allowedRoles.length > 0) {
    if (!options.allowedRoles.includes(userData.role)) {
      throw new UnauthorizedError('Administrative privileges required.', 'FORBIDDEN', 403);
    }
  } else if (!isAdminPanelRole(userData.role)) {
    throw new UnauthorizedError('Administrative privileges required.', 'FORBIDDEN', 403);
  }

  const sessionId = extractAdminSessionIdFromRequest(req);
  if (!sessionId) {
    throw new UnauthorizedError(
      'Active admin device session required. Please log in again.',
      'SESSION_REQUIRED',
      401
    );
  }

  const sessionRef = adminDb.collection('adminSessions').doc(sessionId);
  const sessionDoc = await sessionRef.get();
  const sessionData = sessionDoc.exists ? (sessionDoc.data() as AdminSessionRecord) : null;
  const now = Date.now();
  const check = shouldRejectSessionOnValidation(sessionData, uid, now);

  if (!check.valid) {
    if (check.code === 'SESSION_EXPIRED' && sessionData && sessionData.status === 'ACTIVE') {
      await sessionRef.set({ status: 'EXPIRED', updatedAt: now }, { merge: true });
      await recordAdminLoginHistory({
        eventType: 'SESSION_EXPIRED',
        adminUid: uid,
        adminName: sessionData.adminName,
        adminEmail: sessionData.adminEmail,
        adminRole: sessionData.adminRole,
        sessionId: sessionData.sessionId,
        deviceId: sessionData.deviceId,
        deviceMeta: {
          userAgent: sessionData.userAgent,
          deviceType: sessionData.deviceType,
          os: sessionData.os,
          browser: sessionData.browser,
          ipAddress: sessionData.ipAddress,
          approximateLocation: sessionData.approximateLocation,
        },
        details: 'Admin session expired during API request.',
        timestamp: now,
      });
    }
    throw new UnauthorizedError(
      check.reason || 'Admin session is no longer active.',
      check.code || 'SESSION_REVOKED',
      401
    );
  }

  if (options?.touchActivity !== false && now - Number(sessionData!.lastActiveAt || 0) > 60_000) {
    await sessionRef.set({ lastActiveAt: now, updatedAt: now }, { merge: true });
  }

  return {
    uid,
    userData,
    sessionId,
    sessionData: sessionData!,
    isSuperAdmin: superAdmin,
  };
}
