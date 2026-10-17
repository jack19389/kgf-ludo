const rateLimitMap = new Map<string, { count: number; timestamp: number }>();

export function checkRateLimit(ip: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const record = rateLimitMap.get(ip);

  if (record) {
    if (now - record.timestamp < windowMs) {
      if (record.count >= limit) {
        return false; // Rate limit exceeded
      }
      record.count += 1;
      return true;
    }
  }

  // Set new record
  rateLimitMap.set(ip, { count: 1, timestamp: now });
  return true;
}
