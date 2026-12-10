import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    {
      error: 'Direct match dispute escalation has been disabled.',
      code: 'DISPUTE_ESCALATION_REMOVED',
    },
    { status: 410 }
  );
}
