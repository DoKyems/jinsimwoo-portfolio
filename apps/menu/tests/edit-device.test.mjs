import test from "node:test";
import assert from "node:assert/strict";
import { canEditInBrowser, canEditRequest, desktopEditHeaders, isDesktopDevice } from "../shared/edit-device.mjs";

const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36";
const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
const linux = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36";

test("desktop computers including touchscreen Windows are eligible", () => {
  for (const userAgent of [windows, mac, linux, "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)"]) {
    assert.equal(isDesktopDevice({userAgent}), true);
  }
  assert.equal(isDesktopDevice({userAgent:windows, maxTouchPoints:10}), true);
});

test("phones, Android tablets, and iPad desktop mode remain read-only", () => {
  for (const userAgent of ["Mozilla/5.0 (Linux; Android 14; SM-X810)", "Mozilla/5.0 (Linux; Android 14; SM-S928B) Mobile", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)"]) {
    assert.equal(isDesktopDevice({userAgent}), false);
  }
  assert.equal(isDesktopDevice({userAgent:mac, platform:"MacIntel", maxTouchPoints:5}), false);
  assert.equal(isDesktopDevice({userAgent:linux, platform:"Android"}), false);
  assert.equal(isDesktopDevice({userAgent:windows, mobile:true}), false);
});

test("unknown devices and missing browser signals fail closed", () => {
  assert.equal(isDesktopDevice(), false);
  assert.equal(isDesktopDevice({userAgent:"node"}), false);
  assert.equal(canEditInBrowser(), false);
});

test("write requests require both browser opt-in and desktop identity", () => {
  const headers = new Headers({"User-Agent":windows, "X-Menu-Device":"desktop"});
  assert.equal(canEditRequest(headers), true);
  for (const [name, value] of [["User-Agent","Mozilla/5.0 (Linux; Android 14; SM-X810)"], ["Sec-CH-UA-Platform",'"Android"'], ["Sec-CH-UA-Mobile","?1"], ["X-Menu-Device",""]]) {
    const blocked = new Headers(headers);
    blocked.set(name,value);
    assert.equal(canEditRequest(blocked), false);
  }
});

test("browser permission uses device and input capabilities, independent of window width", () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  function browser(device, fine = true, hover = true, width = 1280) {
    Object.defineProperty(globalThis, "navigator", {configurable:true, value:device});
    Object.defineProperty(globalThis, "window", {configurable:true, value:{
      innerWidth:width,
      matchMedia:query => ({matches:query === "(any-pointer: fine)" ? fine : hover}),
    }});
  }
  try {
    browser({userAgent:windows, platform:"Win32", maxTouchPoints:10}, true, true, 360);
    assert.equal(canEditInBrowser(), true);
    assert.equal(desktopEditHeaders()["X-Menu-Device"], "desktop");
    browser({userAgent:mac, platform:"MacIntel", maxTouchPoints:5});
    assert.equal(canEditInBrowser(), false, "iPad stays read-only with a connected pointer");
    assert.throws(desktopEditHeaders, /컴퓨터/);
    browser({userAgent:linux, userAgentData:{platform:"Android",mobile:false}}, true, true, 1600);
    assert.equal(canEditInBrowser(), false, "Android desktop view stays read-only");
    browser({userAgent:linux, platform:"Linux armv8l"}, false, false, 1600);
    assert.equal(canEditInBrowser(), false, "touch-only desktop-mode tablet stays read-only");
    browser({userAgent:windows}, true, false);
    assert.equal(canEditInBrowser(), false);
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis,"navigator",originalNavigator);
    else delete globalThis.navigator;
    if (originalWindow) Object.defineProperty(globalThis,"window",originalWindow);
    else delete globalThis.window;
  }
});
