import { adminAuth, adminDb, assertAdminReady } from '@/lib/firebase/admin';
import {
  ADMIN_LOGIN_FRESH_WINDOW_MS,
  ADMIN_SESSION_RETENTION_MS,
  ADMIN_SESSION_TTL_MS,
  AdminLoginEventType,
  AdminLoginHistoryRecord,
  AdminSessionRecord,
  ClientDeviceHint,
  generateAdminSessionId,
  generateLoginHistoryId,
  isAdminPanelRole,
  isSuperAdminAccount,
  parseDeviceMetadata,
  shouldRejectSessionOnValidation,
} from './sessions';

export async function recordAdminLoginHistory(
  params: {
    eventType: AdminLoginEventType;
    adminUid?: string | null;
    adminName?: string | null;
    adminEmail: string;
    adminRole?: string | null;
    sessionId?: string | null;
    deviceId?: string | null;
    deviceMeta: ReturnType<typeof parseDeviceMetadata>;
    details?: string | null;
    actorUid?: string | null;
    actorEmail?: string | null;
    timestamp?: number;
  },
  db: FirebaseFirestore.Firestore = adminDb
): Promise<AdminLoginHistoryRecord> {
  const now = params.timestamp ?? Date.now();
  const id = generateLoginHistoryId();
  const record: AdminLoginHistoryRecord = {
    id,
    eventType: params.eventType,
    adminUid: params.adminUid ?? null,
    adminName: params.adminName ?? null,
    adminEmail: String(params.adminEmail || 'unknown').trim().toLowerCase(),
    adminRole: params.adminRole ?? null,
    sessionId: params.sessionId ?? null,
    deviceId: params.deviceId ?? null,
    deviceType: params.deviceMeta.deviceType,
    os: params.deviceMeta.os,
    browser: params.deviceMeta.browser,
    ipAddress: params.deviceMeta.ipAddress,
    approximateLocation: params.deviceMeta.approximateLocation,
    details: params.details ?? null,
    actorUid: params.actorUid ?? null,
    actorEmail: params.actorEmail ?? null,
    timestamp: now,
  };
  await db.collection('adminLoginHistory').doc(id).set(record);
  return record;
}

/**
 * Marks overdue ACTIVE sessions as EXPIRED (recording SESSION_EXPIRED history)
 * and removes EXPIRED/REVOKED session docs older than the 30-day retention window.
 * Never deletes adminLoginHistory entries.
 */
export async function cleanupExpiredAdminSessions(
  db: FirebaseFirestore.Firestore = adminDb,
  now: number = Date.now()
): Promise<{ expiredMarked: number; purgedOldSessions: number }> {
  let expiredMarked = 0;
  let purgedOldSessions = 0;

  try {
    const activeSnap = await db
      .collection('adminSessions')
      .where('status', '==', 'ACTIVE')
      .limit(200)
      .get();

    for (const docSnap of activeSnap.docs) {
      const s = docSnap.data() as AdminSessionRecord;
      if (Number(s.expiresAt || 0) <= now) {
        await docSnap.ref.set(
          {
            status: 'EXPIRED',
            updatedAt: now,
          },
          { merge: true }
        );
        expiredMarked += 1;
        await recordAdminLoginHistory(
          {
            eventType: 'SESSION_EXPIRED',
            adminUid: s.adminUid,
            adminName: s.adminName,
            adminEmail: s.adminEmail,
            adminRole: s.adminRole,
            sessionId: s.sessionId,
            deviceId: s.deviceId,
            deviceMeta: {
              userAgent: s.userAgent,
              deviceType: s.deviceType,
              os: s.os,
              browser: s.browser,
              ipAddress: s.ipAddress,
              approximateLocation: s.approximateLocation,
            },
            details: 'Admin session expired automatically after TTL.',
            timestamp: now,
          },
          db
        );
      }
    }

    const retentionCutoff = now - ADMIN_SESSION_RETENTION_MS;
    const oldSnap = await db
      .collection('adminSessions')
      .where('updatedAt', '<', retentionCutoff)
      .limit(100)
      .get();

    const batch = db.batch();
    let batchCount = 0;
    for (const docSnap of oldSnap.docs) {
      const s = docSnap.data() as Partial<AdminSessionRecord>;
      if (s.status === 'EXPIRED' || s.status === 'REVOKED') {
        batch.delete(docSnap.ref);
        batchCount += 1;
        purgedOldSessions += 1;
      }
    }
    if (batchCount > 0) {
      await batch.commit();
    }
  } catch (err) {
    console.warn('[AdminSessions] Cleanup warning:', err);
  }

  return { expiredMarked, purgedOldSessions };
}

export async function registerOrVerifyAdminSession(params: {
  uid: string;
  tokenAuthTimeSec?: number;
  deviceId: string;
  existingSessionId?: string | null;
  explicitLogin?: boolean;
  headers: Headers;
  clientHint?: ClientDeviceHint | null;
  db?: FirebaseFirestore.Firestore;
}): Promise<
  | { ok: true; session: AdminSessionRecord; created: boolean }
  | { ok: false; statusCode: number; code: string; error: string }
> {
  const db = params.db ?? adminDb;
  const now = Date.now();
  const userDoc = await db.collection('users').doc(params.uid).get();
  if (!userDoc.exists) {
    return { ok: false, statusCode: 403, code: 'FORBIDDEN', error: 'User account not found.' };
  }

  const userData = userDoc.data()!;
  if (userData.status === 'BANNED') {
    return { ok: false, statusCode: 403, code: 'BANNED', error: 'Admin account is suspended.' };
  }
  if (!isAdminPanelRole(userData.role)) {
    return {
      ok: false,
      statusCode: 403,
      code: 'NOT_ADMIN',
      error: 'Administrator privileges required.',
    };
  }

  const cleanDeviceId = String(params.deviceId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
  if (!cleanDeviceId) {
    return { ok: false, statusCode: 400, code: 'DEVICE_ID_REQUIRED', error: 'Device ID is required.' };
  }

  const deviceMeta = parseDeviceMetadata(params.headers, params.clientHint);
  const adminEmail = String(userData.email || '').trim().toLowerCase() || 'admin@kgfludo.com';
  const adminName = String(userData.displayName || userData.fullName || adminEmail.split('@')[0] || 'Admin').slice(0, 100);
  const firebaseAuthTimeMs =
    typeof params.tokenAuthTimeSec === 'number' && Number.isFinite(params.tokenAuthTimeSec)
      ? params.tokenAuthTimeSec * 1000
      : null;

  // Check if an existing sessionId was provided (page refresh / resume flow)
  if (!params.explicitLogin && params.existingSessionId) {
    const existingRef = db.collection('adminSessions').doc(params.existingSessionId);
    const existingDoc = await existingRef.get();
    if (existingDoc.exists) {
      const existingData = existingDoc.data() as AdminSessionRecord;
      const check = shouldRejectSessionOnValidation(existingData, params.uid, now);
      if (!check.valid) {
        if (check.code === 'SESSION_EXPIRED' && existingData.status === 'ACTIVE') {
          await existingRef.set({ status: 'EXPIRED', updatedAt: now }, { merge: true });
          await recordAdminLoginHistory(
            {
              eventType: 'SESSION_EXPIRED',
              adminUid: params.uid,
              adminName,
              adminEmail,
              adminRole: userData.role,
              sessionId: existingData.sessionId,
              deviceId: existingData.deviceId,
              deviceMeta,
              details: 'Session expired on validation check.',
              timestamp: now,
            },
            db
          );
        }
        return {
          ok: false,
          statusCode: 401,
          code: check.code || 'SESSION_REVOKED',
          error: check.reason || 'Admin session is no longer valid.',
        };
      }

      // Valid active session: refresh activity metadata
      await existingRef.set(
        {
          lastActiveAt: now,
          updatedAt: now,
          ipAddress: deviceMeta.ipAddress !== 'Unavailable' ? deviceMeta.ipAddress : existingData.ipAddress,
          approximateLocation:
            deviceMeta.approximateLocation !== 'Approximate location unavailable'
              ? deviceMeta.approximateLocation
              : existingData.approximateLocation,
        },
        { merge: true }
      );
      return {
        ok: true,
        created: false,
        session: {
          ...existingData,
          lastActiveAt: now,
          updatedAt: now,
        },
      };
    }
    return {
      ok: false,
      statusCode: 401,
      code: 'SESSION_NOT_FOUND',
      error: 'Admin session not found. Please log in again.',
    };
  }

  // Prevent refresh bypass on explicit=false bootstrap if this auth_time was already revoked
  if (!params.explicitLogin && firebaseAuthTimeMs) {
    const revokedSnap = await db
      .collection('adminSessions')
      .where('adminUid', '==', params.uid)
      .where('firebaseAuthTime', '==', firebaseAuthTimeMs)
      .get();

    const wasRevokedForAuthTime = revokedSnap.docs.some((d) => {
      const s = d.data() as Partial<AdminSessionRecord>;
      return s.status === 'REVOKED' && (s.deviceId === cleanDeviceId || s.revokeReason === 'REMOTE_LOGOUT_BY_SUPER_ADMIN');
    });
    if (wasRevokedForAuthTime) {
      return {
        ok: false,
        statusCode: 401,
        code: 'SESSION_REVOKED',
        error: 'Your device session was remotely logged out. Please sign in again.',
      };
    }
  }

  // For explicit fresh login, allow creating a new session even if old session existed on same device
  if (params.explicitLogin && firebaseAuthTimeMs && now - firebaseAuthTimeMs > ADMIN_LOGIN_FRESH_WINDOW_MS) {
    // Allow slightly older tokens only if no prior REVOKED session exists for same auth_time
    const revokedSnap = await db
      .collection('adminSessions')
      .where('adminUid', '==', params.uid)
      .where('firebaseAuthTime', '==', firebaseAuthTimeMs)
      .get();
    if (revokedSnap.docs.some((d) => d.data()?.status === 'REVOKED')) {
      return {
        ok: false,
        statusCode: 401,
        code: 'SESSION_REVOKED',
        error: 'Session was revoked. Re-enter password to sign in.',
      };
    }
  }

  // Mark any older ACTIVE session on the exact same browser deviceId as EXPIRED (replaced by new login)
  const sameDeviceActive = await db
    .collection('adminSessions')
    .where('adminUid', '==', params.uid)
    .where('deviceId', '==', cleanDeviceId)
    .where('status', '==', 'ACTIVE')
    .get();

  if (!sameDeviceActive.empty) {
    const batch = db.batch();
    for (const oldDoc of sameDeviceActive.docs) {
      batch.set(
        oldDoc.ref,
        {
          status: 'EXPIRED',
          updatedAt: now,
          revokeReason: 'REPLACED_BY_NEW_LOGIN',
        },
        { merge: true }
      );
    }
    await batch.commit();
  }

  const sessionId = generateAdminSessionId();
  const session: AdminSessionRecord = {
    id: sessionId,
    sessionId,
    adminUid: params.uid,
    adminName,
    adminEmail,
    adminRole: String(userData.role || 'ADMIN'),
    deviceId: cleanDeviceId,
    deviceType: deviceMeta.deviceType,
    os: deviceMeta.os,
    browser: deviceMeta.browser,
    userAgent: deviceMeta.userAgent,
    ipAddress: deviceMeta.ipAddress,
    approximateLocation: deviceMeta.approximateLocation,
    loginAt: now,
    lastActiveAt: now,
    expiresAt: now + ADMIN_SESSION_TTL_MS,
    status: 'ACTIVE',
    firebaseAuthTime: firebaseAuthTimeMs,
    revokedAt: null,
    revokedByUid: null,
    revokedByEmail: null,
    revokeReason: null,
    createdAt: now,
    updatedAt: now,
  };

  await db.collection('adminSessions').doc(sessionId).set(session);
  await recordAdminLoginHistory(
    {
      eventType: 'LOGIN_SUCCESS',
      adminUid: params.uid,
      adminName,
      adminEmail,
      adminRole: String(userData.role || 'ADMIN'),
      sessionId,
      deviceId: cleanDeviceId,
      deviceMeta,
      details: params.explicitLogin
        ? 'Admin signed in successfully.'
        : 'Admin session initialized.',
      timestamp: now,
    },
    db
  );

  // Trigger non-blocking opportunistic cleanup of overdue sessions
  await cleanupExpiredAdminSessions(db, now);

  return { ok: true, created: true, session };
}

export async function revokeAdminSessionsInBackend(params: {
  callerUid: string;
  callerEmail: string;
  callerSessionId: string;
  action: 'REVOKE_ONE' | 'REVOKE_ALL_OTHER';
  targetSessionId?: string;
  db?: FirebaseFirestore.Firestore;
  authInstance?: typeof adminAuth;
}): Promise<{
  revokedSessionIds: string[];
  revokedCount: number;
}> {
  if (!params.db && !params.authInstance) {
    assertAdminReady();
  }
  const db = params.db ?? adminDb;
  const authApi = params.authInstance ?? adminAuth;
  const now = Date.now();

  const callerDoc = await db.collection('users').doc(params.callerUid).get();
  if (
    !callerDoc.exists ||
    !isSuperAdminAccount({
      role: callerDoc.data()?.role,
      email: callerDoc.data()?.email || params.callerEmail,
      status: callerDoc.data()?.status,
    })
  ) {
    throw new Error('FORBIDDEN: Only an authorized Super Admin can revoke device sessions.');
  }

  const activeDocsSnap = await db
    .collection('adminSessions')
    .where('status', '==', 'ACTIVE')
    .get();

  const targets: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  if (params.action === 'REVOKE_ONE') {
    if (!params.targetSessionId) {
      throw new Error('BAD_REQUEST: targetSessionId is required.');
    }
    const found = activeDocsSnap.docs.find((d) => d.id === params.targetSessionId);
    if (!found) {
      const directDoc = await db.collection('adminSessions').doc(params.targetSessionId).get();
      if (!directDoc.exists) {
        throw new Error('NOT_FOUND: Session not found.');
      }
      const dData = directDoc.data() as AdminSessionRecord;
      if (dData.status !== 'ACTIVE') {
        return { revokedSessionIds: [], revokedCount: 0 };
      }
    } else {
      targets.push(found);
    }
  } else {
    for (const d of activeDocsSnap.docs) {
      if (d.id !== params.callerSessionId) {
        targets.push(d);
      }
    }
  }

  if (targets.length === 0) {
    return { revokedSessionIds: [], revokedCount: 0 };
  }

  const batch = db.batch();
  const revokedIds: string[] = [];
  const affectedUids = new Set<string>();

  for (const docSnap of targets) {
    const s = docSnap.data() as AdminSessionRecord;
    revokedIds.push(docSnap.id);
    affectedUids.add(s.adminUid);

    batch.set(
      docSnap.ref,
      {
        status: 'REVOKED',
        revokedAt: now,
        revokedByUid: params.callerUid,
        revokedByEmail: params.callerEmail,
        revokeReason: 'REMOTE_LOGOUT_BY_SUPER_ADMIN',
        updatedAt: now,
      },
      { merge: true }
    );

    const logId = generateLoginHistoryId();
    const logRecord: AdminLoginHistoryRecord = {
      id: logId,
      eventType: 'REMOTE_LOGOUT',
      adminUid: s.adminUid,
      adminName: s.adminName,
      adminEmail: s.adminEmail,
      adminRole: s.adminRole,
      sessionId: s.sessionId,
      deviceId: s.deviceId,
      deviceType: s.deviceType,
      os: s.os,
      browser: s.browser,
      ipAddress: s.ipAddress,
      approximateLocation: s.approximateLocation,
      details: `Remotely logged out by Super Admin (${params.callerEmail}).`,
      actorUid: params.callerUid,
      actorEmail: params.callerEmail,
      timestamp: now,
    };
    batch.set(db.collection('adminLoginHistory').doc(logId), logRecord);
  }

  await batch.commit();

  // Also revoke Firebase refresh tokens ONLY for target UIDs that have ZERO remaining active sessions
  // so sibling active sessions on the same admin account (e.g. Laptop vs Desktop) stay active!
  const remainingActiveByUid = new Set<string>();
  for (const docSnap of activeDocsSnap.docs) {
    if (!revokedIds.includes(docSnap.id)) {
      const s = docSnap.data() as AdminSessionRecord;
      if (Number(s.expiresAt || 0) > now) {
        remainingActiveByUid.add(s.adminUid);
      }
    }
  }

  for (const uid of affectedUids) {
    if (!remainingActiveByUid.has(uid) && authApi?.revokeRefreshTokens) {
      try {
        await authApi.revokeRefreshTokens(uid);
      } catch (revokeErr) {
        console.warn(`[AdminSessions] revokeRefreshTokens warning for ${uid}:`, revokeErr);
      }
    }
  }

  return {
    revokedSessionIds: revokedIds,
    revokedCount: revokedIds.length,
  };
}

export async function clearAdminLoginHistoryInBackend(params: {
  callerUid: string;
  callerEmail: string;
  includeEndedSessions?: boolean;
  db?: FirebaseFirestore.Firestore;
}): Promise<{
  deletedHistoryCount: number;
  deletedEndedSessionsCount: number;
}> {
  if (!params.db) {
    assertAdminReady();
  }
  const db = params.db ?? adminDb;
  const now = Date.now();

  const callerDoc = await db.collection('users').doc(params.callerUid).get();
  if (
    !callerDoc.exists ||
    !isSuperAdminAccount({
      role: callerDoc.data()?.role,
      email: callerDoc.data()?.email || params.callerEmail,
      status: callerDoc.data()?.status,
    })
  ) {
    throw new Error('FORBIDDEN: Only an authorized Super Admin can clear admin login history.');
  }

  let deletedHistoryCount = 0;
  let deletedEndedSessionsCount = 0;

  const deleteInBatches = async (docs: FirebaseFirestore.QueryDocumentSnapshot[]) => {
    for (let i = 0; i < docs.length; i += 400) {
      const chunk = docs.slice(i, i + 400);
      const batch = db.batch();
      for (const d of chunk) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
  };

  const historySnap = await db.collection('adminLoginHistory').get();
  if (!historySnap.empty) {
    await deleteInBatches(historySnap.docs);
    deletedHistoryCount = historySnap.size;
  }

  if (params.includeEndedSessions) {
    const sessionsSnap = await db.collection('adminSessions').get();
    const endedDocs = sessionsSnap.docs.filter((docSnap) => {
      const s = docSnap.data() as Partial<AdminSessionRecord>;
      return (
        s.status === 'REVOKED' ||
        s.status === 'EXPIRED' ||
        (s.status === 'ACTIVE' && Number(s.expiresAt || 0) <= now)
      );
    });
    if (endedDocs.length > 0) {
      await deleteInBatches(endedDocs);
      deletedEndedSessionsCount = endedDocs.length;
    }
  }

  const auditId = `AUD_HIS_${now}_${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  await db.collection('auditLogs').doc(auditId).set({
    id: auditId,
    admin: params.callerUid,
    adminName: callerDoc.data()?.displayName || params.callerEmail,
    action: 'ADMIN_LOGIN_HISTORY_CLEARED',
    target: 'adminLoginHistory',
    details: `Super Admin (${params.callerEmail}) cleared ${deletedHistoryCount} login history event(s) and ${deletedEndedSessionsCount} ended session(s).`,
    timestamp: now,
  });

  return {
    deletedHistoryCount,
    deletedEndedSessionsCount,
  };
}
