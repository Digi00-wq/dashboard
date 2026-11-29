// Tablet mode switch: `?mode=tablet` turns the touch layout (components/tablet/) on for this
// device, `?mode=normal` turns it off. Remembered in localStorage so a kiosk browser keeps it
// without the query string. In tablet mode the page links public/manifest-tablet.webmanifest
// (start_url /?mode=tablet), because iOS home-screen apps start at the manifest's start_url and
// don't share Safari's localStorage. Read by App.tsx to pick the shell. Also holds the tablet
// style per device: "paper" (default, warm newspaper look, tablet.css) or "material", and
// whether the sidebar is collapsed to icons, plus the per-device options of the Settings page
// (components/tablet/Settings.tsx): night mode on/off and hours, record mode + its colours, keep screen awake, swipe, start page.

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
      return localStorage.getItem(STYLE_KEY) === "material" ? "material" : "paper";
    } catch {
      return "paper";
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

// Sidebar collapsed to icons only (paper style, landscape), remembered per device.
const NAV_KEY = "dashboard.tabletNavCollapsed";
const [navCollapsed, setNavSignal] = createSignal(
  (() => {
    try {
      return localStorage.getItem(NAV_KEY) === "1";
    } catch {
      return false;
    }
  })(),
);
export { navCollapsed };

export function setNavCollapsed(v: boolean) {
  setNavSignal(v);
  try {
    localStorage.setItem(NAV_KEY, v ? "1" : "0");
  } catch {
    /* only for this session */
  }
}

// Generic per-device setting stored as JSON in localStorage.
function stored<T>(key: string, fallback: T): [() => T, (v: T) => void] {
  let initial = fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) initial = JSON.parse(raw) as T;
  } catch {
    /* default */
  }
  const [get, set] = createSignal<T>(initial);
  return [
    get,
    (v: T) => {
      set(() => v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* only for this session */
      }
    },
  ];
}

export const [nightEnabled, setNightEnabled] = stored("dashboard.tablet.night", true);
export const [nightFrom, setNightFrom] = stored("dashboard.tablet.nightFrom", 22); // hour
export const [nightTo, setNightTo] = stored("dashboard.tablet.nightTo", 6); // hour
export const [recordOn, setRecordOn] = stored("dashboard.tablet.record", true); // turntable screen while music plays
export const [recordTheme, setRecordTheme] = stored<"auto" | "light" | "dark">("dashboard.tablet.recordTheme", "auto"); // auto = dark in night hours
export const [wakeLockOn, setWakeLockOn] = stored("dashboard.tablet.wakeLock", true);
export const [swipeOn, setSwipeOn] = stored("dashboard.tablet.swipe", true);
export const [startPage, setStartPage] = stored<string>("dashboard.tablet.startPage", "last"); // "last" or a page id
