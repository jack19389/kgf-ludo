export interface AppNotificationPayload {
  userId?: string | null;
  recipientRole: 'USER' | 'ADMIN';
  type:
    | 'MATCH_COMPLETED'
    | 'MATCH_CONFIRMED'
    | 'ROOM_CODE_SUBMITTED'
    | 'LISTING_AUTO_CANCELLED'
    | 'MATCH_CANCELLED'
    | 'JOIN_REJECTED'
    | 'LISTING_EXPIRED'
    | 'EVIDENCE_TIMER_STARTED'
    | 'EVIDENCE_SUBMITTED'
    | 'PROVISIONAL_WINNER'
    | 'MATCH_DISPUTED'
    | 'NO_EVIDENCE'
    | 'MATCH_SETTLED'
    | 'ADMIN_ACTION'
    | 'FRAUD_ALERT'
    | 'ONE_KILL_REPORT_SUBMITTED'
    | 'ONE_KILL_REPORT_RESOLVED'
    | 'ONE_KILL_PENALTY_APPLIED';
  title: string;
  message: string;
  matchId?: string;
  metadata?: Record<string, any>;
}

/**
 * Queue/persist notification documents inside an existing Firestore transaction OR directly via db.
 */
export function writeNotificationInTransaction(
  transaction: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  payload: AppNotificationPayload,
  now: number = Date.now()
): string {
  const ref = db.collection('notifications').doc();
  transaction.set(ref, {
    id: ref.id,
    userId: payload.userId || null,
    recipientRole: payload.recipientRole,
    type: payload.type,
    title: payload.title,
    message: payload.message,
    matchId: payload.matchId || null,
    metadata: payload.metadata || {},
    read: false,
    createdAt: now,
  });
  return ref.id;
}

export async function notifyPlayers(
  db: FirebaseFirestore.Firestore,
  playerIds: (string | null | undefined)[],
  payload: Omit<AppNotificationPayload, 'userId' | 'recipientRole'>,
  now: number = Date.now()
): Promise<string[]> {
  const validIds = Array.from(
    new Set(playerIds.filter((id): id is string => Boolean(id && !id.startsWith('MOCK_'))))
  );
  if (validIds.length === 0) return [];

  const batch = db.batch();
  const ids: string[] = [];
  for (const uid of validIds) {
    const ref = db.collection('notifications').doc();
    ids.push(ref.id);
    batch.set(ref, {
      id: ref.id,
      userId: uid,
      recipientRole: 'USER',
      ...payload,
      matchId: payload.matchId || null,
      metadata: payload.metadata || {},
      read: false,
      createdAt: now,
    });
  }
  await batch.commit();
  return ids;
}

export async function notifyAdmin(
  db: FirebaseFirestore.Firestore,
  payload: Omit<AppNotificationPayload, 'userId' | 'recipientRole'>,
  now: number = Date.now()
): Promise<string> {
  const ref = db.collection('notifications').doc();
  await ref.set({
    id: ref.id,
    userId: null,
    recipientRole: 'ADMIN',
    ...payload,
    matchId: payload.matchId || null,
    metadata: payload.metadata || {},
    read: false,
    createdAt: now,
  });
  return ref.id;
}
