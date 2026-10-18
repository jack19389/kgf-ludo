import { NextRequest, NextResponse } from 'next/server';
import { getLudoProvider, RapidApiLudoProvider } from '@/lib/ludo/provider';

export async function GET(req: NextRequest) {
  return handleTest(req);
}

export async function POST(req: NextRequest) {
  return handleTest(req);
}

async function handleTest(req: NextRequest) {
  try {
    let body: any = {};
    if (req.method === 'POST') {
      try {
        body = await req.json();
      } catch {
        // empty body
      }
    }

    const customKey = body.apiKey || process.env.LUDO_API_KEY || process.env.RAPIDAPI_KEY || '';
    const customHost = body.host || process.env.LUDO_API_HOST || process.env.RAPIDAPI_HOST || 'ludo-king-api-room-code.p.rapidapi.com';
    const action = body.action || 'TEST_CONNECTION';
    const testRoomCode = body.roomCode || '12345678';

    const provider = customKey 
      ? new RapidApiLudoProvider({ apiKey: customKey, apiHost: customHost })
      : getLudoProvider();

    const maskedKey = customKey ? `${customKey.slice(0, 4)}...${customKey.slice(-4)}` : 'NOT_SET';
    const mode = process.env.LUDO_PROVIDER || 'rapidapi';

    let testResult: any = null;

    if (action === 'VERIFY_RESULT') {
      try {
        const result = await provider.getResult(testRoomCode);
        testResult = {
          success: result.status === 'VERIFIED',
          action: 'VERIFY_RESULT',
          roomCode: testRoomCode,
          result
        };
      } catch (err: any) {
        testResult = {
          success: false,
          action: 'VERIFY_RESULT',
          roomCode: testRoomCode,
          error: err.message
        };
      }
    } else if (action === 'CREATE_ROOM') {
      try {
        const room = await provider.createRoom(100);
        testResult = {
          success: true,
          action: 'CREATE_ROOM',
          status: 200,
          message: 'Room generated successfully!',
          data: room
        };
      } catch (err: any) {
        testResult = {
          success: false,
          action: 'CREATE_ROOM',
          error: err.message
        };
      }
    } else {
      // Default connection test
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
    }

    let hint = undefined;
    if (testResult.status === 403 || String(testResult.message || '').includes('403') || String(testResult.message || '').includes('not subscribed')) {
      hint = 'RapidAPI 403 Forbidden: Your API key is set, but you must click "Subscribe to Test" (or select a plan) on rapidapi.com for this specific API using your RapidAPI account.';
    } else if (testResult.status === 429 || String(testResult.message || '').includes('429') || String(testResult.message || '').includes('exceeded') || String(testResult.message || '').includes('quota')) {
      hint = 'RapidAPI 429 Quota Exceeded: Your key is valid and connected to "ludo-king-api-room-code", but the Free/Basic plan quota (10 requests/mo) has been exhausted. Upgrade your plan on RapidAPI or use a secondary free RapidAPI account to continue live testing.';
    }

    return NextResponse.json({
      success: testResult.success,
      mode,
      apiKey: maskedKey,
      host: customHost,
      action,
      details: testResult,
      hint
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
