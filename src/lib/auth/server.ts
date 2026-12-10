import { adminAuth, assertAdminReady } from '@/lib/firebase/admin';

export class UnauthorizedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnauthorizedError';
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
  // Fails fast with a clear message when server credentials are missing.
  assertAdminReady();

  const header = req.headers.get('authorization') ?? '';
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (!match) {
    throw new UnauthorizedError(
      'Missing credentials. Send the Firebase ID token as "Authorization: Bearer <token>".'
    );
  }

  try {
    const decoded = await adminAuth.verifyIdToken(match[1]);
    return decoded.uid;
  } catch (error) {
    console.error('[KGF Ludo] verifyIdToken error:', error);
    throw new UnauthorizedError('Invalid or expired auth token.');
  }
}
