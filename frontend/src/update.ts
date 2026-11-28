// Auto-update: a home-screen web app (iPad, kiosk tablet) never reloads by itself, so after a
// deploy it would keep running the old bundle. Every minute and whenever the app comes back to
// the foreground, fetch index.html (no cache) and compare its main script with the one this page
// loaded (Vite gives each build a new hashed file name). If it changed, reload - but not while
// the user is typing. Started once from index.tsx.

const SCRIPT_RE = /\/assets\/index-[\w-]+\.js/;

function loadedScript(): string | null {
  for (const s of Array.from(document.scripts)) {
    const m = s.src.match(SCRIPT_RE);
    if (m) return m[0];
  }
  return null;
}

function busy(): boolean {
  const el = document.activeElement;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");
}

export function startAutoUpdate() {
  const current = loadedScript();
  if (!current) return; // dev server: no hashed bundle
  let pending = false;
  const check = async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const res = await fetch("/", { cache: "no-store", credentials: "same-origin" });
      const latest = (await res.text()).match(SCRIPT_RE)?.[0];
      if (latest && latest !== current) pending = true;
    } catch {
      return; // offline: try again later
    }
    if (pending && !busy()) location.reload();
  };
  setInterval(check, 60_000);
  document.addEventListener("visibilitychange", () => void check());
}
