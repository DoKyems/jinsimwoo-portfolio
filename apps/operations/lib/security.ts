import { createHash, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';
export const secret = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const equal = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
export function passwordHash(value: string) { const salt = randomBytes(16).toString('hex'); return `${salt}:${pbkdf2Sync(value, salt, 100000, 32, 'sha256').toString('hex')}`; }
export function verifyPassword(value: string, stored: string) { const [salt, hash] = (stored || '').split(':'); return !!salt && !!hash && equal(pbkdf2Sync(value, salt, 100000, 32, 'sha256').toString('hex'), hash); }
export function requirePhoneChangePassword(user: { phone?: string; passwordHash: string }, phone: string, password: unknown) {
  if (phone !== (user.phone || '') && (typeof password !== 'string' || password.length > 128 || !verifyPassword(password, user.passwordHash)))
    throw Error('전화번호 변경은 현재 비밀번호를 확인해 주세요.');
}
export function cleanName(value: unknown) { const name = String(value ?? '').normalize('NFKC').trim(); if (!name || name.length > 40 || /[\u0000-\u001f]/.test(name)) throw new Error('이름은 1~40자로 입력해 주세요.'); return name; }
export function cleanPassword(value: unknown) { const password = String(value ?? ''); if (password.length < 8 || password.length > 128) throw new Error('비밀번호는 8~128자로 입력해 주세요.'); return password; }
