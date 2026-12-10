import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_SESSION_RETENTION_MS,
  isSuperAdminAccount,
  parseDeviceMetadata,
  shouldRejectSessionOnValidation,
} from '@/lib/admin/sessions';
import {
  cleanupExpiredAdminSessions,
  clearAdminLoginHistoryInBackend,
  registerOrVerifyAdminSession,
  revokeAdminSessionsInBackend,
} from '@/lib/admin/sessionServer';

function createMemoryFirestore(initial?: Record<string, Record<string, any>>) {
  const cols: Record<string, Map<string, any>> = {};
  if (initial) {
    for (const [colName, docs] of Object.entries(initial)) {
      cols[colName] = new Map(Object.entries(docs).map(([k, v]) => [k, structuredClone(v)]));
    }
  }

  function ensureCol(name: string) {
    if (!cols[name]) cols[name] = new Map();
    return cols[name];
  }

  function makeDocSnapshot(colName: string, id: string, data: any) {
    return {
      id,
      exists: data !== undefined,
      data: () => (data !== undefined ? structuredClone(data) : undefined),
      ref: makeDocRef(colName, id),
    };
  }

  function makeDocRef(colName: string, id: string) {
    return {
      id,
      get: async () => makeDocSnapshot(colName, id, ensureCol(colName).get(id)),
      set: async (data: any, opts?: { merge?: boolean }) => {
        const col = ensureCol(colName);
        if (opts?.merge && col.has(id)) {
          col.set(id, { ...col.get(id), ...structuredClone(data) });
        } else {
          col.set(id, structuredClone(data));
        }
      },
      delete: async () => {
        ensureCol(colName).delete(id);
      },
    };
  }

  function makeQuery(colName: string, filters: Array<{ field: string; op: string; val: any }> = [], limitN?: number) {
    return {
      where: (field: string, op: string, val: any) =>
        makeQuery(colName, [...filters, { field, op, val }], limitN),
      limit: (n: number) => makeQuery(colName, filters, n),
      get: async () => {
        const col = ensureCol(colName);
        let docs = Array.from(col.entries())
          .filter(([, d]) =>
            filters.every((f) => {
              if (f.op === '==') return d?.[f.field] === f.val;
              if (f.op === '<') return Number(d?.[f.field] ?? 0) < Number(f.val);
              return true;
            })
          )
          .map(([id, d]) => makeDocSnapshot(colName, id, d));
        if (typeof limitN === 'number') {
          docs = docs.slice(0, limitN);
        }
        return {
          empty: docs.length === 0,
          size: docs.length,
          docs,
        };
      },
    };
  }

  return {
    cols,
    collection: (name: string) => ({
      doc: (id: string) => makeDocRef(name, id),
      where: (field: string, op: string, val: any) => makeQuery(name, [{ field, op, val }]),
      limit: (n: number) => makeQuery(name, [], n),
      get: async () => makeQuery(name).get(),
    }),
    batch: () => {
      const ops: Array<() => Promise<void>> = [];
      return {
        set: (ref: any, data: any, opts?: { merge?: boolean }) => {
          ops.push(() => ref.set(data, opts));
        },
        delete: (ref: any) => {
          ops.push(() => ref.delete());
        },
        commit: async () => {
          for (const op of ops) await op();
        },
      };
    },
  } as any;
}

test('parseDeviceMetadata classifies device type, OS, browser, IP, and approximate geo headers', () => {
  const laptopHeaders = new Headers({
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'x-forwarded-for': '203.0.113.10, 10.0.0.1',
    'x-vercel-ip-city': 'Jaipur',
    'x-vercel-ip-country-region': 'RJ',
    'x-vercel-ip-country': 'IN',
  });
  const laptop = parseDeviceMetadata(laptopHeaders, { deviceTypeHint: 'Laptop', screenWidth: 1440 });
  assert.equal(laptop.deviceType, 'Laptop');
  assert.equal(laptop.os, 'Windows');
  assert.equal(laptop.browser, 'Chrome');
  assert.equal(laptop.ipAddress, '203.0.113.10');
  assert.equal(laptop.approximateLocation, 'Jaipur, RJ, IN');

  const phoneHeaders = new Headers({
    'user-agent':
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  });
  const phone = parseDeviceMetadata(phoneHeaders);
  assert.equal(phone.deviceType, 'Mobile');
  assert.equal(phone.os, 'Android');
  assert.equal(phone.browser, 'Chrome');
  assert.equal(phone.approximateLocation, 'Approximate location unavailable');

  const edgeDesktopHeaders = new Headers({
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
  });
  const edgeDesktop = parseDeviceMetadata(edgeDesktopHeaders, { screenWidth: 1920 });
  assert.equal(edgeDesktop.deviceType, 'Desktop');
  assert.equal(edgeDesktop.browser, 'Edge');
});

test('isSuperAdminAccount restricts device management to Super Admin and blocks normal or banned admins', () => {
  assert.equal(isSuperAdminAccount({ role: 'SUPER_ADMIN', email: 'other@kgfludo.com', status: 'ACTIVE' }), true);
  assert.equal(isSuperAdminAccount({ role: 'ADMIN', email: 'jack19389672@gmail.com', status: 'ACTIVE' }), true);
  assert.equal(isSuperAdminAccount({ role: 'ADMIN', email: 'moderator-admin@kgfludo.com', status: 'ACTIVE' }), false);
  assert.equal(isSuperAdminAccount({ role: 'SUPER_ADMIN', email: 'jack19389672@gmail.com', status: 'BANNED' }), false);
  assert.equal(isSuperAdminAccount({ role: 'USER', email: 'player@kgfludo.com', status: 'ACTIVE' }), false);
});

test('shouldRejectSessionOnValidation enforces REVOKED, EXPIRED, and UID mismatch guards', () => {
  const now = 1_700_000_000_000;
  assert.equal(
    shouldRejectSessionOnValidation(
      { adminUid: 'u1', status: 'ACTIVE', expiresAt: now + 10_000 },
      'u1',
      now
    ).valid,
    true
  );
  const revoked = shouldRejectSessionOnValidation(
    { adminUid: 'u1', status: 'REVOKED', expiresAt: now + 10_000 },
    'u1',
    now
  );
  assert.equal(revoked.valid, false);
  assert.equal(revoked.code, 'SESSION_REVOKED');

  const expired = shouldRejectSessionOnValidation(
    { adminUid: 'u1', status: 'ACTIVE', expiresAt: now - 1 },
    'u1',
    now
  );
  assert.equal(expired.valid, false);
  assert.equal(expired.code, 'SESSION_EXPIRED');

  const wrongUser = shouldRejectSessionOnValidation(
    { adminUid: 'u1', status: 'ACTIVE', expiresAt: now + 10_000 },
    'u2',
    now
  );
  assert.equal(wrongUser.valid, false);
  assert.equal(wrongUser.code, 'SESSION_MISMATCH');
});

test('multi-device selective remote logout revokes only target device, blocks refresh bypass, and keeps history', async () => {
  const db = createMemoryFirestore({
    users: {
      super1: { email: 'jack19389672@gmail.com', displayName: 'Super Admin', role: 'SUPER_ADMIN', status: 'ACTIVE' },
      norm1: { email: 'helper@kgfludo.com', displayName: 'Helper Admin', role: 'ADMIN', status: 'ACTIVE' },
    },
  });

  let refreshRevokedCount = 0;
  const mockAuth = {
    revokeRefreshTokens: async () => {
      refreshRevokedCount += 1;
    },
  } as any;

  // Sign in on 3 separate devices under super1
  const d1 = await registerOrVerifyAdminSession({
    uid: 'super1',
    tokenAuthTimeSec: 1700000100,
    deviceId: 'DEV_LAPTOP',
    explicitLogin: true,
    headers: new Headers({ 'user-agent': 'Windows Chrome', 'x-vercel-ip-city': 'Jaipur' }),
    clientHint: { deviceTypeHint: 'Laptop' },
    db,
  });
  const d2 = await registerOrVerifyAdminSession({
    uid: 'super1',
    tokenAuthTimeSec: 1700000200,
    deviceId: 'DEV_PHONE',
    explicitLogin: true,
    headers: new Headers({ 'user-agent': 'Android Mobile Chrome', 'x-vercel-ip-city': 'Jaipur' }),
    db,
  });
  const d3 = await registerOrVerifyAdminSession({
    uid: 'super1',
    tokenAuthTimeSec: 1700000300,
    deviceId: 'DEV_DESKTOP',
    explicitLogin: true,
    headers: new Headers({ 'user-agent': 'Windows Edge', 'x-vercel-ip-city': 'Delhi' }),
    clientHint: { deviceTypeHint: 'Desktop' },
    db,
  });

  assert.equal(d1.ok && d2.ok && d3.ok, true);
  if (!d1.ok || !d2.ok || !d3.ok) return;

  // Normal admin cannot revoke sessions
  await assert.rejects(
    () =>
      revokeAdminSessionsInBackend({
        callerUid: 'norm1',
        callerEmail: 'helper@kgfludo.com',
        callerSessionId: d3.session.sessionId,
        action: 'REVOKE_ONE',
        targetSessionId: d1.session.sessionId,
        db,
        authInstance: mockAuth,
      }),
    /FORBIDDEN/
  );

  // Super Admin remotely logs out Windows Desktop (d3) from Laptop (d1)
  const revokeRes = await revokeAdminSessionsInBackend({
    callerUid: 'super1',
    callerEmail: 'jack19389672@gmail.com',
    callerSessionId: d1.session.sessionId,
    action: 'REVOKE_ONE',
    targetSessionId: d3.session.sessionId,
    db,
    authInstance: mockAuth,
  });

  assert.equal(revokeRes.revokedCount, 1);
  assert.deepEqual(revokeRes.revokedSessionIds, [d3.session.sessionId]);
  // Sibling devices remain active, so Firebase global refresh tokens were NOT revoked
  assert.equal(refreshRevokedCount, 0);

  // Refreshing Windows Desktop with old sessionId or cleared storage (same auth_time) is rejected
  const refreshWithSid = await registerOrVerifyAdminSession({
    uid: 'super1',
    tokenAuthTimeSec: 1700000300,
    deviceId: 'DEV_DESKTOP',
    existingSessionId: d3.session.sessionId,
    explicitLogin: false,
    headers: new Headers({ 'user-agent': 'Windows Edge' }),
    db,
  });
  assert.equal(refreshWithSid.ok, false);
  if (!refreshWithSid.ok) assert.equal(refreshWithSid.code, 'SESSION_REVOKED');

  const refreshWithoutSid = await registerOrVerifyAdminSession({
    uid: 'super1',
    tokenAuthTimeSec: 1700000300,
    deviceId: 'DEV_DESKTOP',
    explicitLogin: false,
    headers: new Headers({ 'user-agent': 'Windows Edge' }),
    db,
  });
  assert.equal(refreshWithoutSid.ok, false);
  if (!refreshWithoutSid.ok) assert.equal(refreshWithoutSid.code, 'SESSION_REVOKED');

  // Laptop (d1) and Phone (d2) remain ACTIVE
  const d1Check = await registerOrVerifyAdminSession({
    uid: 'super1',
    tokenAuthTimeSec: 1700000100,
    deviceId: 'DEV_LAPTOP',
    existingSessionId: d1.session.sessionId,
    explicitLogin: false,
    headers: new Headers({ 'user-agent': 'Windows Chrome' }),
    db,
  });
  assert.equal(d1Check.ok, true);

  // REVOKE_ALL_OTHER from Laptop (d1) revokes Phone (d2) while keeping Laptop (d1) active
  const revokeOthers = await revokeAdminSessionsInBackend({
    callerUid: 'super1',
    callerEmail: 'jack19389672@gmail.com',
    callerSessionId: d1.session.sessionId,
    action: 'REVOKE_ALL_OTHER',
    db,
    authInstance: mockAuth,
  });
  assert.deepEqual(revokeOthers.revokedSessionIds, [d2.session.sessionId]);
  assert.equal(db.cols.adminSessions.get(d1.session.sessionId).status, 'ACTIVE');
  assert.equal(db.cols.adminSessions.get(d2.session.sessionId).status, 'REVOKED');

  // History retained all LOGIN_SUCCESS + REMOTE_LOGOUT events
  const historyList = Array.from(db.cols.adminLoginHistory.values()) as any[];
  assert.equal(historyList.filter((h) => h.eventType === 'LOGIN_SUCCESS').length, 3);
  assert.equal(historyList.filter((h) => h.eventType === 'REMOTE_LOGOUT').length, 2);
});

test('cleanupExpiredAdminSessions expires overdue active sessions and purges expired sessions past retention while preserving history', async () => {
  const now = 2_000_000_000_000;
  const db = createMemoryFirestore({
    adminSessions: {
      SES_OVERDUE: {
        sessionId: 'SES_OVERDUE',
        adminUid: 'u1',
        adminName: 'Admin',
        adminEmail: 'a@kgfludo.com',
        adminRole: 'ADMIN',
        deviceId: 'D1',
        deviceType: 'Desktop',
        os: 'Windows',
        browser: 'Chrome',
        userAgent: 'UA',
        ipAddress: '1.2.3.4',
        approximateLocation: 'Jaipur, IN',
        loginAt: now - 50_000,
        lastActiveAt: now - 20_000,
        expiresAt: now - 1_000,
        status: 'ACTIVE',
        updatedAt: now - 20_000,
      },
      SES_ANCIENT_REVOKED: {
        sessionId: 'SES_ANCIENT_REVOKED',
        adminUid: 'u1',
        status: 'REVOKED',
        expiresAt: now - ADMIN_SESSION_RETENTION_MS - 5000,
        updatedAt: now - ADMIN_SESSION_RETENTION_MS - 5000,
      },
    },
    adminLoginHistory: {
      LOG_OLD: {
        id: 'LOG_OLD',
        eventType: 'LOGIN_SUCCESS',
        adminEmail: 'a@kgfludo.com',
        timestamp: now - ADMIN_SESSION_RETENTION_MS - 10_000,
      },
    },
  });

  const summary = await cleanupExpiredAdminSessions(db, now);
  assert.equal(summary.expiredMarked, 1);
  assert.equal(summary.purgedOldSessions, 1);
  assert.equal(db.cols.adminSessions.get('SES_OVERDUE').status, 'EXPIRED');
  assert.equal(db.cols.adminSessions.has('SES_ANCIENT_REVOKED'), false);
  assert.equal(db.cols.adminLoginHistory.has('LOG_OLD'), true);
});

test('clearAdminLoginHistoryInBackend allows only Super Admin, keeps ACTIVE sessions intact, and records audit log', async () => {
  const db = createMemoryFirestore({
    users: {
      super1: { email: 'jack19389672@gmail.com', displayName: 'Super Admin', role: 'SUPER_ADMIN', status: 'ACTIVE' },
      norm1: { email: 'helper@kgfludo.com', displayName: 'Helper Admin', role: 'ADMIN', status: 'ACTIVE' },
    },
    adminSessions: {
      SES_ACTIVE: { sessionId: 'SES_ACTIVE', adminUid: 'super1', status: 'ACTIVE', expiresAt: 9_999_999_999_999 },
      SES_REVOKED: { sessionId: 'SES_REVOKED', adminUid: 'super1', status: 'REVOKED', expiresAt: 9_999_999_999_999 },
    },
    adminLoginHistory: {
      LOG_1: { id: 'LOG_1', eventType: 'LOGIN_SUCCESS', adminEmail: 'jack19389672@gmail.com', timestamp: 1000 },
      LOG_2: { id: 'LOG_2', eventType: 'LOGIN_FAILED', adminEmail: 'x@test.com', timestamp: 2000 },
    },
  });

  await assert.rejects(
    () =>
      clearAdminLoginHistoryInBackend({
        callerUid: 'norm1',
        callerEmail: 'helper@kgfludo.com',
        includeEndedSessions: true,
        db,
      }),
    /FORBIDDEN/
  );

  const cleared = await clearAdminLoginHistoryInBackend({
    callerUid: 'super1',
    callerEmail: 'jack19389672@gmail.com',
    includeEndedSessions: true,
    db,
  });

  assert.equal(cleared.deletedHistoryCount, 2);
  assert.equal(cleared.deletedEndedSessionsCount, 1);
  assert.equal(db.cols.adminLoginHistory.size, 0);
  assert.equal(db.cols.adminSessions.has('SES_ACTIVE'), true);
  assert.equal(db.cols.adminSessions.has('SES_REVOKED'), false);
  assert.equal(db.cols.auditLogs.size, 1);
});
