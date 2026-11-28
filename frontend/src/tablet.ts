// Tablet mode switch: `?mode=tablet` turns the touch layout (components/tablet/) on for this
// device, `?mode=normal` turns it off. Remembered in localStorage so a kiosk browser keeps it
// without the query string. In tablet mode the page links public/manifest-tablet.webmanifest
// (start_url /?mode=tablet), because iOS home-screen apps start at the manifest's start_url and
// don't share Safari's localStorage. Read by App.tsx to pick the shell. Also holds the tablet
// style per device: "material" (default) or "paper" (warm newspaper look, tablet.css).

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

// "Add to Home Screen" uses the linked manifest: the tablet one starts in tablet mode.
function linkManifest(on: boolean) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (link) link.href = on ? "/manifest-tablet.webmanifest" : "/manifest.webmanifest";
  document.title = on ? "Home Tablet" : "Dashboard";
}
linkManifest(tabletMode());

// Leave/enter tablet mode on this device (e.g. from the account menu).
export function setTabletMode(on: boolean) {
  setTablet(on);
  linkManifest(on);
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

// Visual style of the tablet layout, remembered per device.
export type TabletStyle = "material" | "paper";
const STYLE_KEY = "dashboard.tabletStyle";
const [tabletStyle, setStyleSignal] = createSignal<TabletStyle>(
  (() => {
    try {
      return localStorage.getItem(STYLE_KEY) === "paper" ? "paper" : "material";
    } catch {
      return "material";
    }
  })(),
);
export { tabletStyle };

export function setTabletStyle(s: TabletStyle) {
  setStyleSignal(s);
  try {
    localStorage.setItem(STYLE_KEY, s);
  } catch {
    /* only for this session */
  }
}
