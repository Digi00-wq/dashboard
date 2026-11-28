// Tablet mode switch: `?mode=tablet` turns the touch layout (components/tablet/) on for this
// device, `?mode=normal` turns it off. Remembered in localStorage so a home-screen web app or
// a kiosk browser keeps it without the query string. Read by App.tsx to pick the shell.

import { createSignal } from "solid-js";

const KEY = "dashboard.tablet";

function initial(): boolean {
  const mode = new URLSearchParams(location.search).get("mode");
  try {
    if (mode === "tablet") localStorage.setItem(KEY, "1");
    if (mode === "normal") localStorage.removeItem(KEY);
    return localStorage.getItem(KEY) === "1";
  } catch {
    return mode === "tablet";
  }
}

const [tabletMode, setTablet] = createSignal(initial());
export { tabletMode };

// Leave/enter tablet mode on this device (e.g. from the account menu).
export function setTabletMode(on: boolean) {
  setTablet(on);
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* only for this session */
  }
}

// Keeps the screen awake while the page is visible (Screen Wake Lock API; ignored where missing).
export function keepAwake(): () => void {
  let lock: { release(): Promise<void> } | null = null;
  const nav = navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } };
  const request = () => {
    if (!nav.wakeLock || document.visibilityState !== "visible") return;
    nav.wakeLock.request("screen").then((l) => (lock = l)).catch(() => {});
  };
  const onVis = () => document.visibilityState === "visible" && request();
  request();
  document.addEventListener("visibilitychange", onVis);
  return () => {
    document.removeEventListener("visibilitychange", onVis);
    lock?.release().catch(() => {});
  };
}
