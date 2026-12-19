import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';

export interface PublicUser {
  id: string;
  email: string;
  createdAt: string;
  isAdmin: boolean;
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isAdminEmail(email: string): boolean {
  const configured = (process.env.VPSCOPE_ADMIN_EMAILS ?? '').split(',').map(normalizeEmail).filter(Boolean);
  return configured.includes(normalizeEmail(email));
}

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 64, { N: 16_384, r: 8, p: 1 }, (error, derived) => {
      if (error) reject(error);
      else resolve(derived as Buffer);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await derivePassword(password, salt);
  return `scrypt$16384$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [algorithm, cost, saltText, digestText, extra] = encoded.split('$');
  if (algorithm !== 'scrypt' || cost !== '16384' || !saltText || !digestText || extra !== undefined) return false;
  const salt = Buffer.from(saltText, 'base64');
  const expected = Buffer.from(digestText, 'base64');
  if (salt.length !== 16 || expected.length !== 64) return false;
  const actual = await derivePassword(password, salt);
  return timingSafeEqual(actual, expected);
}

export function createSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function matchesSecret(candidate: string, expected: string): boolean {
  const candidateDigest = createHash('sha256').update(candidate).digest();
  const expectedDigest = createHash('sha256').update(expected).digest();
  return candidate.length === expected.length && timingSafeEqual(candidateDigest, expectedDigest);
}

export function readSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== 'vpscope_session') continue;
    const value = part.slice(separator + 1).trim();
    return /^[A-Za-z0-9_-]{40,64}$/.test(value) ? value : null;
  }
  return null;
}

export function sessionCookie(token: string, expires: Date): string {
  const secureSetting = process.env.VPSCOPE_COOKIE_SECURE?.trim().toLowerCase();
  const secure = secureSetting === 'true' || (secureSetting !== 'false' && process.env.NODE_ENV === 'production');
  return [
    `vpscope_session=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${expires.toUTCString()}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function clearSessionCookie(): string {
  const secureSetting = process.env.VPSCOPE_COOKIE_SECURE?.trim().toLowerCase();
  const secure = secureSetting === 'true' || (secureSetting !== 'false' && process.env.NODE_ENV === 'production');
  return ['vpscope_session=', 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0', ...(secure ? ['Secure'] : [])].join('; ');
}
