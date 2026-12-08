export const DESKTOP_EDIT_MESSAGE = "메뉴 추가·수정·삭제는 컴퓨터에서만 가능합니다.";

/** Device gating is a convenience restriction, not administrator authentication. */
export function isDesktopDevice({ userAgent = "", platform = "", mobile = false, maxTouchPoints = 0 } = {}) {
  if (mobile || /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle|Windows Phone/i.test(userAgent)) return false;
  if (/Android|iOS|iPadOS/i.test(platform)) return false;
  // iPadOS can identify as a Mac even in its default browser mode.
  if (/Mac/i.test(platform + " " + userAgent) && maxTouchPoints > 1) return false;
  return /Windows NT|Macintosh|X11|CrOS/i.test(userAgent);
}

export function canEditInBrowser() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const hints = /** @type {Navigator & {userAgentData?: {mobile?: boolean, platform?: string}}} */ (navigator).userAgentData;
  return isDesktopDevice({
    userAgent: navigator.userAgent,
    platform: hints?.platform || navigator.platform,
    mobile: hints?.mobile,
    maxTouchPoints: navigator.maxTouchPoints,
  }) && window.matchMedia("(any-pointer: fine)").matches && window.matchMedia("(any-hover: hover)").matches;
}

/** @param {Headers} headers */
export function canEditRequest(headers) {
  return headers.get("X-Menu-Device") === "desktop" && isDesktopDevice({
    userAgent: headers.get("User-Agent") || "",
    platform: headers.get("Sec-CH-UA-Platform") || "",
    mobile: headers.get("Sec-CH-UA-Mobile") === "?1",
  });
}

export function desktopEditHeaders() {
  if (!canEditInBrowser()) throw new Error(DESKTOP_EDIT_MESSAGE);
  return { "X-Menu-Request": "1", "X-Menu-Device": "desktop" };
}
