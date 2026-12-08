export const AUTO_LOGIN_SECONDS = 90 * 86400;
export const SESSION_SECONDS = 12 * 3600;
export const sessionExpiry = (remember, now = Date.now()) =>
  now + (remember ? AUTO_LOGIN_SECONDS : SESSION_SECONDS) * 1000;
export function sessionCookie(token, remember, secure) {
  return `jw_session=${token}; HttpOnly; SameSite=Lax; Path=/${remember ? `; Max-Age=${AUTO_LOGIN_SECONDS}` : ''}${secure ? '; Secure' : ''}`;
}
