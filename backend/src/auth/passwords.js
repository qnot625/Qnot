import crypto from 'node:crypto';

/**
 * scrypt via node:crypto — no native build step, no bcrypt dependency.
 */
const KEYLEN = 64;
const SCRYPT_OPTS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(plain, salt, KEYLEN, SCRYPT_OPTS).toString('hex');
  return { passwordSalt: salt, passwordHash: hash };
}

export function verifyPassword(plain, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const actual = crypto.scryptSync(plain, salt, KEYLEN, SCRYPT_OPTS);
  const expected = Buffer.from(expectedHash, 'hex');
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/** Single-use token for invites and password-reset links. */
export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}
