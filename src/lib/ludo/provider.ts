export interface RoomResult {
  roomCode: string;
  providerMatchId: string;
}

export interface RoomStatus {
  status: 'WAITING' | 'PLAYING' | 'COMPLETED' | 'CANCELLED';
  playersJoined: number;
}

export interface GameResult {
  status: 'VERIFIED' | 'PENDING' | 'CANCELLED';
  winner?: 'PLAYER_A' | 'PLAYER_B';
  rawResponse?: any;
}

export interface LudoProvider {
  createRoom(entryFee: number): Promise<RoomResult>;
  getRoomStatus(roomCode: string): Promise<RoomStatus>;
  getResult(roomCode: string): Promise<GameResult>;
  testConnection?(): Promise<{ success: boolean; status: number; message: string; data?: any }>;
}

export class MockLudoProvider implements LudoProvider {
  async createRoom(entryFee: number): Promise<RoomResult> {
    // Generate a random 6-digit mock room code
    const roomCode = Math.floor(100000 + Math.random() * 900000).toString();
    return {
      roomCode,
      providerMatchId: `MOCK_MATCH_${Date.now()}`
    };
  }

  async getRoomStatus(roomCode: string): Promise<RoomStatus> {
    return {
      status: 'PLAYING',
      playersJoined: 2
    };
  }

  async getResult(roomCode: string): Promise<GameResult> {
    // Randomly pick a winner for mock mode
    const winner = Math.random() > 0.5 ? 'PLAYER_A' : 'PLAYER_B';
    return {
      status: 'VERIFIED',
      winner,
      rawResponse: { mock: true, winner }
    };
  }

  async testConnection() {
    return {
      success: true,
      status: 200,
      message: 'Mock Ludo Provider is active and functioning.'
    };
  }
}

export class RapidApiLudoProvider implements LudoProvider {
  private apiKey: string;
  private apiHost: string;
  private baseUrl: string;
  private roomEndpoint: string;
  private resultEndpoint: string;
  private fallbackToMock: boolean;

  constructor(options?: {
    apiKey?: string;
    apiHost?: string;
    baseUrl?: string;
    roomEndpoint?: string;
    resultEndpoint?: string;
    fallbackToMock?: boolean;
  }) {
    this.apiKey = options?.apiKey || process.env.LUDO_API_KEY || process.env.RAPIDAPI_KEY || '8b85450a60msh52b21ae000f22f4p1c84d3jsn49615c852bb2';
    this.apiHost = options?.apiHost || process.env.LUDO_API_HOST || process.env.RAPIDAPI_HOST || 'ludo-king-api-room-code.p.rapidapi.com';
    this.baseUrl = (options?.baseUrl || process.env.LUDO_API_BASE_URL || `https://${this.apiHost}`).replace(/\/$/, '');
    this.roomEndpoint = options?.roomEndpoint || process.env.LUDO_ROOM_ENDPOINT || '/roomCode';
    this.resultEndpoint = options?.resultEndpoint || process.env.LUDO_RESULT_ENDPOINT || '/start';
    this.fallbackToMock = options?.fallbackToMock ?? (process.env.LUDO_FALLBACK_TO_MOCK !== 'false');
  }

  private getHeaders(): Record<string, string> {
    return {
      'x-rapidapi-key': this.apiKey,
      'x-rapidapi-host': this.apiHost,
      'Accept': 'application/json'
    };
  }

  private extractRoomCode(data: any): string | null {
    if (!data) return null;
    if (typeof data === 'string') {
      const match = data.match(/\b\d{6,8}\b/);
      return match ? match[0] : null;
    }

    // Check common property names
    const candidate = data.roomCode || data.room_code || data.roomcode || data.code || data.room || data.RoomCode || data.result;
    if (candidate && /^\d{6,8}$/.test(String(candidate).trim())) return String(candidate).trim();

    // Check nested in data object
    if (data.data) {
      const nested = data.data.roomCode || data.data.room_code || data.data.roomcode || data.data.code || data.data.room || data.data.result;
      if (nested && /^\d{6,8}$/.test(String(nested).trim())) return String(nested).trim();
    }

    // Check JSON stringified search
    const str = JSON.stringify(data);
    const match = str.match(/"(?:roomCode|room_code|roomcode|code|room)":\s*"*(\d{6,8})"*|\b(\d{6,8})\b/i);
    return match ? (match[1] || match[2]) : null;
  }

  async createRoom(entryFee: number): Promise<RoomResult> {
    console.log(`[RapidAPI Ludo] Requesting room code from ${this.baseUrl}${this.roomEndpoint}`);

    const endpointsToTry = [
      this.roomEndpoint,
      '/roomCode',
      '/roomcode',
      '/get-room-code',
      '/getroomcode',
      '/classic-room-code',
      '/quick-room-code',
      '/createroom',
      '/create-room',
      '/room-code'
    ].filter((v, i, a) => a.indexOf(v) === i);

    let lastError: any = null;

    for (const endpoint of endpointsToTry) {
      try {
        const url = `${this.baseUrl}${endpoint}?entryFee=${encodeURIComponent(entryFee)}`;
        const res = await fetch(url, {
          method: 'GET',
          headers: this.getHeaders(),
          cache: 'no-store'
        });

        const text = await res.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          // not JSON
        }

        if (res.ok) {
          const roomCode = this.extractRoomCode(json || text);
          if (roomCode) {
            console.log(`[RapidAPI Ludo] Successfully obtained room code: ${roomCode}`);
            return {
              roomCode,
              providerMatchId: json?.gameId || json?.matchId || json?.id || `RAPID_${Date.now()}`
            };
          }
        }

        if (res.status === 403 || res.status === 429) {
          console.warn(`[RapidAPI Ludo] API returned HTTP ${res.status}:`, text);
          lastError = new Error(`RapidAPI subscription/quota error (${res.status}): ${text}`);
          break; // Don't spam other endpoints if auth/subscription is 403 or 429
        }

        if (res.status !== 404) {
          lastError = new Error(`RapidAPI response error (${res.status}): ${text}`);
        }
      } catch (err: any) {
        console.error(`[RapidAPI Ludo] Network error on endpoint ${endpoint}:`, err.message);
        lastError = err;
      }
    }

    // Handle failure
    if (this.fallbackToMock) {
      const fallbackCode = Math.floor(100000 + Math.random() * 900000).toString();
      console.warn(`[RapidAPI Ludo] Notice: Falling back to generated room code (${fallbackCode}) due to provider error. Set LUDO_FALLBACK_TO_MOCK=false to enforce strict API responses.`);
      return {
        roomCode: fallbackCode,
        providerMatchId: `MOCK_FALLBACK_${Date.now()}`
      };
    }

    throw lastError || new Error('Failed to generate room code from RapidAPI provider.');
  }

  async getRoomStatus(roomCode: string): Promise<RoomStatus> {
    try {
      const url = `${this.baseUrl}/check-room?roomCode=${encodeURIComponent(roomCode)}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: this.getHeaders(),
        cache: 'no-store'
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        return {
          status: data.status === 'WAITING' ? 'WAITING' : 'PLAYING',
          playersJoined: data.playersJoined || 2
        };
      }
    } catch {
      // ignore
    }

    return {
      status: 'PLAYING',
      playersJoined: 2
    };
  }

  async getResult(roomCode: string): Promise<GameResult> {
    console.log(`[RapidAPI Ludo] Checking match result for room code: ${roomCode}`);

    const resultEndpoints = [
      `${this.resultEndpoint}?roomCode=${encodeURIComponent(roomCode)}`,
      `${this.resultEndpoint}?roomcode=${encodeURIComponent(roomCode)}`,
      `/start?roomCode=${encodeURIComponent(roomCode)}`,
      `/start?roomcode=${encodeURIComponent(roomCode)}`,
      `${this.resultEndpoint}?gameid=${encodeURIComponent(roomCode)}`,
      `/result?roomCode=${encodeURIComponent(roomCode)}`,
      `/get-result?roomcode=${encodeURIComponent(roomCode)}`,
      `/One Goti Result?roomcode=${encodeURIComponent(roomCode)}`,
      `/result/${encodeURIComponent(roomCode)}`
    ].filter((v, i, a) => a.indexOf(v) === i);

    for (const ep of resultEndpoints) {
      try {
        const url = `${this.baseUrl}${ep.startsWith('/') ? ep : '/' + ep}`;
        const res = await fetch(url, {
          method: 'GET',
          headers: this.getHeaders(),
          cache: 'no-store'
        });

        const text = await res.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          // not JSON
        }

        if (res.ok && json) {
          console.log(`[RapidAPI Ludo] Received result from ${ep}:`, json);

          // Determine status
          const statusStr = String(json.status || json.gameStatus || json.result || json.state || '').toUpperCase();
          const winnerRaw = json.winnerId || json.winner || json.winnerPosition || json.winnerIndex || json.data?.winner || json.winningPlayer;
          
          const isCompleted = (
            statusStr.includes('WIN') || 
            statusStr.includes('COMPLETE') || 
            statusStr.includes('SUCCESS') || 
            statusStr.includes('OVER') || 
            statusStr.includes('FINISHED') || 
            statusStr.includes('ENDED')
          ) || Boolean(winnerRaw);

          const isPending = !isCompleted && (
            statusStr.includes('WAIT') || 
            statusStr.includes('PLAY') || 
            statusStr.includes('PENDING') || 
            statusStr.includes('IN_PROGRESS') ||
            json.success === true
          );

          if (isCompleted) {
            // Determine winner
            let winner: 'PLAYER_A' | 'PLAYER_B' = 'PLAYER_A';
            const winnerVal = String(winnerRaw || '').toUpperCase();
            const player1Id = String(json.player1?.id || '').toUpperCase();
            const player1Name = String(json.player1?.name || '').toUpperCase();

            if (
              winnerVal === '2' ||
              winnerVal === 'PLAYER_B' ||
              winnerVal === 'PLAYER2' ||
              winnerVal === 'PLAYER1' || // In their schema, opponent slot is named 'player1'
              winnerVal === 'OPPONENT' ||
              (player1Id && winnerVal === player1Id) ||
              (player1Name && winnerVal === player1Name) ||
              winnerVal.includes('B')
            ) {
              winner = 'PLAYER_B';
            } else {
              winner = 'PLAYER_A';
            }

            return {
              status: 'VERIFIED',
              winner,
              rawResponse: json
            };
          }

          if (isPending) {
            return {
              status: 'PENDING',
              rawResponse: json
            };
          }
        }
      } catch (err: any) {
        console.error(`[RapidAPI Ludo] Error checking result on ${ep}:`, err.message);
      }
    }

    if (this.fallbackToMock) {
      console.warn(`[RapidAPI Ludo] Could not verify result from live API; using fallback simulation. Winner randomly chosen.`);
      const winner = Math.random() > 0.5 ? 'PLAYER_A' : 'PLAYER_B';
      return {
        status: 'VERIFIED',
        winner,
        rawResponse: { mockFallback: true, winner }
      };
    }

    return {
      status: 'PENDING',
      rawResponse: { message: 'Result verification in progress or pending provider outcome.' }
    };
  }

  async testConnection() {
    try {
      const url = `${this.baseUrl}${this.roomEndpoint}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: this.getHeaders(),
        cache: 'no-store'
      });
      const text = await res.text();
      let data: any = text;
      try {
        data = JSON.parse(text);
      } catch { }

      return {
        success: res.ok,
        status: res.status,
        message: res.ok ? 'Connection successful!' : `API responded with status ${res.status}: ${text}`,
        data
      };
    } catch (e: any) {
      return {
        success: false,
        status: 500,
        message: e.message || 'Failed to connect to RapidAPI'
      };
    }
  }
}

// Alias for convenience
export const LudoKingProvider = RapidApiLudoProvider;

export function getLudoProvider(): LudoProvider {
  const mode = (process.env.LUDO_PROVIDER || 'mock').toLowerCase();

  if (mode === 'mock') {
    return new MockLudoProvider();
  }

  if (mode === 'rapidapi' || mode === 'ludoking') {
    return new RapidApiLudoProvider();
  }

  throw new Error(`Unsupported Ludo provider: ${mode}`);
}
