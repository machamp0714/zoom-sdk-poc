import { createHmac, timingSafeEqual } from 'node:crypto';

// Zoom webhook 署名: message = `v0:{timestamp}:{rawBody}`、signature = `v0=` + HMAC-SHA256(message, secretToken)
export function buildSignature(secretToken: string, timestamp: string, rawBody: string): string {
  const message = `v0:${timestamp}:${rawBody}`;
  const hash = createHmac('sha256', secretToken).update(message).digest('hex');
  return `v0=${hash}`;
}

export function verifySignature(
  secretToken: string, timestamp: string, rawBody: string, signature: string,
): boolean {
  const expected = buildSignature(secretToken, timestamp, rawBody);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

// endpoint.url_validation イベントへの応答
export function urlValidationResponse(secretToken: string, plainToken: string) {
  const encryptedToken = createHmac('sha256', secretToken).update(plainToken).digest('hex');
  return { plainToken, encryptedToken };
}
