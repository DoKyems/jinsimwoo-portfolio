export function validSubscription(input: any) {
  const url = new URL(input?.endpoint);
  const host = url.hostname;
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !(
      host.endsWith('.push.apple.com') ||
      host === 'web.push.apple.com' ||
      host === 'fcm.googleapis.com' ||
      host.endsWith('.notify.windows.com') ||
      host.endsWith('.push.services.mozilla.com')
    )
  )
    throw new Error('지원하는 알림 주소가 아니에요.');
  if (
    !/^[A-Za-z0-9_-]{80,120}$/.test(input.keys?.p256dh) ||
    !/^[A-Za-z0-9_-]{20,30}$/.test(input.keys?.auth)
  )
    throw new Error('알림 등록 정보를 확인해 주세요.');
  return {
    endpoint: url.href,
    keys: { p256dh: input.keys.p256dh, auth: input.keys.auth },
  };
}
// Device delivery is disconnected in the local portfolio build.
export async function flushPush() {}
