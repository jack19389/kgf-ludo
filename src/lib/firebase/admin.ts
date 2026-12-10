import * as admin from 'firebase-admin';

export class ServerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerConfigError';
  }
}

function initAdmin(): boolean {
  if (admin.apps.length > 0) return true;

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;

  if (process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === 'true') {
    try {
      admin.initializeApp({ projectId: 'demo-ludox' });
      return true;
    } catch (e) {
      console.error('[KGF Ludo] Firebase Admin emulator initialization error', e);
      return false;
    }
  }

  if (!projectId || !clientEmail || !privateKey) {
    console.error(
      '[KGF Ludo] Firebase Admin not initialized. Set NEXT_PUBLIC_FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY in .env.local.'
    );
    return false;
  }

  try {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId,
        clientEmail,
        // Handle newline characters in the private key correctly
        privateKey: privateKey.replace(/\\n/g, '\n'),
      }),
      storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    });
    return true;
  } catch (error) {
    console.error('[KGF Ludo] Firebase Admin initialization error', error);
    return false;
  }
}

export const adminReady = initAdmin();

const g = globalThis as typeof globalThis & { __kgfFirestoreConfigured?: boolean };
if (adminReady && !g.__kgfFirestoreConfigured) {
  try {
    admin.firestore().settings({ ignoreUndefinedProperties: true });
    g.__kgfFirestoreConfigured = true;
  } catch {
    // Firestore instance was already initialized in this process
    g.__kgfFirestoreConfigured = true;
  }
}

const CONFIG_MESSAGE =
  'Firebase Admin is not configured on the server. Set FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY in .env.local and restart the server.';

/** Throws a clear, user-facing error when server credentials are missing. */
export function assertAdminReady(): void {
  if (!adminReady) throw new ServerConfigError(CONFIG_MESSAGE);
}

/**
 * Safety net: if Admin SDK was never initialized, any property access on the
 * exported handles throws a descriptive ServerConfigError instead of crashing
 * at module load time (which previously took down every API route with an
 * opaque 500).
 */
function unconfiguredProxy<T>(): T {
  return new Proxy(
    {},
    {
      get() {
        throw new ServerConfigError(CONFIG_MESSAGE);
      },
    }
  ) as unknown as T;
}

export const adminDb = adminReady
  ? admin.firestore()
  : unconfiguredProxy<ReturnType<typeof admin.firestore>>();

export const adminAuth = adminReady
  ? admin.auth()
  : unconfiguredProxy<ReturnType<typeof admin.auth>>();

export const adminStorage = adminReady
  ? admin.storage()
  : unconfiguredProxy<ReturnType<typeof admin.storage>>();
