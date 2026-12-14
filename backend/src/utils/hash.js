import crypto from 'crypto';

/**
 * Generates a deterministic SHA-256 hash for an attendance transaction
 * so duplicate or replayed device events can be safely detected without
 * rejecting legitimate multiple punches at different timestamps/methods/payloads.
 */
export function computeTransactionHash({
  deviceId,
  deviceUserId,
  punchTimestampISO,
  punchType = 'UNKNOWN',
  verificationMethod = 'Unknown',
  eventSequenceId = null,
}) {
  const canonical = JSON.stringify({
    deviceId: String(deviceId || '').trim(),
    deviceUserId: String(deviceUserId || '').trim(),
    punchTimestampISO: String(punchTimestampISO || '').trim(),
    punchType: String(punchType || 'UNKNOWN').trim().toUpperCase(),
    verificationMethod: String(verificationMethod || 'Unknown').trim(),
    eventSequenceId: eventSequenceId !== null && eventSequenceId !== undefined ? String(eventSequenceId) : null,
  });

  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function generateSecureToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateReadablePassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const pick = (pool) => pool[crypto.randomInt(pool.length)];
  const chars = [
    pick(upper),
    pick(upper),
    pick(lower),
    pick(lower),
    pick(lower),
    pick(digits),
    pick(digits),
    pick(digits),
  ];
  // Shuffle deterministically with crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return `Kb@${chars.join('')}`;
}

export function computeHmacSignature(payload, secret, timestamp) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  const data = `${timestamp}.${body}`;
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

export function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function deriveCipherKey(secret) {
  return crypto
    .createHash('sha256')
    .update(`klubhrms-issued-cred-v1:${String(secret || '')}`)
    .digest();
}

export function encryptText(plainText, secret) {
  if (!plainText || !secret) return null;
  const key = deriveCipherKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptText(payload, secret) {
  if (!payload || !secret || typeof payload !== 'string') return null;
  const parts = payload.split('.');
  if (parts.length !== 3) return null;
  try {
    const key = deriveCipherKey(secret);
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}
