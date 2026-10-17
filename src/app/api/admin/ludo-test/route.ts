import { NextResponse } from 'next/server';
import { getLudoProvider } from '@/lib/ludo/provider';

export async function GET() {
  return handleTest();
}

export async function POST() {
  return handleTest();
}

async function handleTest() {
  try {
    const provider = getLudoProvider();
    const apiKey = process.env.LUDO_API_KEY || '';
    const maskedKey = apiKey ? `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}` : 'NOT_SET';
    const host = process.env.LUDO_API_HOST || 'ludo-king-room-code-api.p.rapidapi.com';
    const mode = process.env.LUDO_PROVIDER || 'mock';

    let testResult: any = null;

    if (provider.testConnection) {
      testResult = await provider.testConnection();
    } else {
      const room = await provider.createRoom(100);
      testResult = {
        success: true,
        status: 200,
        message: 'Room generated successfully',
        data: room
      };
    }

    return NextResponse.json({
      success: testResult.success,
      mode,
      apiKey: maskedKey,
      host,
      details: testResult,
      hint: testResult.status === 403
        ? 'RapidAPI 403 Forbidden: You must click "Subscribe to Test" or select a plan on rapidapi.com for this specific API using your RapidAPI account.'
        : undefined
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error: err.message,
        hint: 'Check your LUDO_API_KEY and LUDO_API_HOST in .env.local.'
      },
      { status: 500 }
    );
  }
}
