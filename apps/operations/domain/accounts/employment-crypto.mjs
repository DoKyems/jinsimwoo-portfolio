const encoder = new TextEncoder();
const base64 = (bytes) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};
const unbase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
async function key(secret) {
  if (typeof secret !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(secret))
    throw Error('직원 정보 저장소 설정이 필요합니다.');
  return crypto.subtle.importKey('raw', unbase64(secret), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}
export async function sealBytes(bytes, secret, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(context) },
    await key(secret),
    bytes,
  );
  const packed = new Uint8Array(12 + encrypted.byteLength);
  packed.set(iv);
  packed.set(new Uint8Array(encrypted), 12);
  return packed;
}
export async function openBytes(packed, secret, context) {
  const bytes = new Uint8Array(packed);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bytes.slice(0, 12),
        additionalData: encoder.encode(context),
      },
      await key(secret),
      bytes.slice(12),
    ),
  );
}
export async function sealProfile(profile, secret, userId) {
  return {
    version: 1,
    ciphertext: base64(
      await sealBytes(
        encoder.encode(JSON.stringify(profile)),
        secret,
        `employee:${userId}`,
      ),
    ),
    revision: crypto.randomUUID(),
  };
}
export async function openProfile(envelope, secret, userId) {
  if (!envelope) return null;
  if (envelope.version !== 1) throw Error('직원 정보 형식을 확인하세요.');
  const bytes = await openBytes(
    unbase64(envelope.ciphertext),
    secret,
    `employee:${userId}`,
  );
  return JSON.parse(new TextDecoder().decode(bytes));
}
