// Tablet mode shell (enabled per device via tablet.ts, chosen in App.tsx): touch-first layout with
// an M3 navigation rail (landscape, e.g. docked) or a bottom navigation bar (portrait, in hand),
// horizontal swipe between pages, screen wake lock, night mode (NightMode.tsx).
// Style "paper" (tablet.ts) restyles it via the
// .tablet.paper rules in tablet.css: warm paper colours, serif headings (whole Today page serif),
// wide sidebar (collapsible); the Home page then uses PaperHome.tsx.
// Pages reuse the normal cards
// (Lamps, MediaCard, Room ...) plus Today (Briefing.tsx), Tasks (TabletTasks.tsx), Homelab
// (Homelab.tsx), Media quick start (MediaStart.tsx) and Assistant (Assistant.tsx).
// Live data comes from the same connection as the normal dashboard (connection.ts).

import { createEffect, createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { can, me } from "../../auth";
import { dashboard, status } from "../../connection";
import { clock, longDate } from "../../format";
import { t, type Key } from "../../i18n";
import { keepAwake, navCollapsed, setNavCollapsed, startPage, swipeOn, tabletStyle, wakeLockOn } from "../../tablet";
import { Icon, type IconName } from "../Icon";
import { Lamps } from "../Lamps";
import { Room } from "../Room";
import { isActive, MediaCard } from "../MediaCard";
import { Assistant } from "./Assistant";
import { Homelab } from "./Homelab";
import { MediaStart } from "./MediaStart";
import { PaperHome } from "./PaperHome";
import { NightMode } from "./NightMode";
import { Settings } from "./Settings";
import { Scenes } from "./Scenes";
import { TabletTasks } from "./TabletTasks";
import { Today } from "./Briefing";
import "@fontsource/inter-tight/400.css";
import "@fontsource/inter-tight/500.css";
import "@fontsource/inter-tight/600.css";
import "@fontsource/newsreader/400.css";
import "@fontsource/newsreader/500.css";
import "@fontsource/newsreader/600.css";
import "./tablet.css";

type Page = "today" | "home" | "tasks" | "homelab" | "assistant" | "settings";

// Pages in rail order; a page is only listed if the user may see something on it.
const PAGES: { id: Page; icon: IconName; visible: () => boolean }[] = [
  { id: "today", icon: "today", visible: () => true },
  { id: "home", icon: "home", visible: () => can("lights") || can("media") || can("room") },
  { id: "tasks", icon: "checklist", visible: () => can("tasks") },
  { id: "homelab", icon: "dns", visible: () => can("server") },
  { id: "assistant", icon: "smart_toy", visible: () => !!me()?.admin },
];

const PAGE_KEY = "dashboard.tabletPage";

export function Tablet() {
  const [now, setNow] = createSignal(Date.now());
  const saved = (() => {
    try {
      return localStorage.getItem(PAGE_KEY) as Page | null;
    } catch {
      return null;
    }
  })();
  const pages = () => PAGES.filter((p) => p.visible());
  const first = startPage() === "last" ? (saved ?? "today") : (startPage() as Page);
  const [page, setPageSignal] = createSignal<Page>(first === "settings" ? "today" : first);
  const current = () => (page() === "settings" || pages().some((p) => p.id === page()) ? page() : "today");
  // Slide direction of the last page change (CSS animation in tablet.css).
  const [dir, setDir] = createSignal<"next" | "prev" | "none">("none");
  let main: HTMLElement | undefined;
  const setPage = (p: Page) => {
    const list = pages().map((x) => x.id as Page);
    const a = list.indexOf(current()), b = list.indexOf(p);
    setDir(a < 0 || b < 0 ? "none" : b > a ? "next" : "prev");
    setPageSignal(p);
    main?.scrollTo({ top: 0 });
    try {
      localStorage.setItem(PAGE_KEY, p);
    } catch {
      /* not remembered */
    }
  };

  onMount(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    onCleanup(() => clearInterval(timer));
  });
  createEffect(() => {
    if (!wakeLockOn()) return;
    const release = keepAwake();
    onCleanup(release);
  });

  // Horizontal swipe = previous/next page. The page follows the finger (with resistance) and
  // slides in from the side. Ignored on controls (sliders, inputs, [data-noswipe]) and when the
  // gesture is mostly vertical (scrolling). Can be switched off in Settings.
  let start: { x: number; y: number; t: number; axis?: "x" | "y" } | null = null;
  const [drag, setDrag] = createSignal(0);
  const neighbour = (dx: number) => {
    const list = pages();
    const i = list.findIndex((p) => p.id === current());
    return i < 0 ? undefined : list[i + (dx < 0 ? 1 : -1)];
  };
  const onTouchStart = (e: TouchEvent) => {
    const el = e.target as HTMLElement;
    if (!swipeOn() || e.touches.length !== 1 || el.closest("input, textarea, select, [data-noswipe]")) return (start = null);
    start = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  };
  const onTouchMove = (e: TouchEvent) => {
    if (!start) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (!start.axis && Math.hypot(dx, dy) > 12) start.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? "x" : "y";
    if (start.axis === "x") setDrag(dx * (neighbour(dx) ? 0.45 : 0.15)); // stiff at the ends
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const horizontal = start.axis === "x";
    const fast = Date.now() - start.t < 400;
    start = null;
    setDrag(0);
    if (!horizontal || (Math.abs(dx) < 120 && !(fast && Math.abs(dx) > 50))) return;
    const next = neighbour(dx);
    if (next) setPage(next.id);
  };

  const online = () => status() === "online";

  return (
    <div class="tablet" classList={{ paper: tabletStyle() === "paper", collapsed: navCollapsed() }}>
      <nav class="tablet-nav" aria-label="Seiten">
        <div class="tablet-nav-clock title-large">{clock(now())}</div>
        <button
          class="tablet-nav-toggle"
          aria-label={navCollapsed() ? t("navExpand") : t("navCollapse")}
          aria-expanded={!navCollapsed()}
          onClick={() => setNavCollapsed(!navCollapsed())}
        >
          <Icon name={navCollapsed() ? "menu" : "menu_open"} />
        </button>
        <For each={pages()}>
          {(p) => (
            <button
              class="tablet-nav-item"
              classList={{ active: current() === p.id }}
              aria-current={current() === p.id ? "page" : undefined}
              title={t(`tab:${p.id}` as Key) as string}
              onClick={() => setPage(p.id)}
            >
              <span class="tablet-nav-indicator">
                <Icon name={p.icon} />
              </span>
              <span class="label-medium">{t(`tab:${p.id}` as Key) as string}</span>
            </button>
          )}
        </For>
        <div class="tablet-nav-end">
          <button
            class="tablet-account"
            classList={{ active: current() === "settings" }}
            aria-label={t("settings")}
            title={t("settings")}
            onClick={() => setPage("settings")}
          >
            <span class="tablet-avatar">{(me()?.name ?? "?").slice(0, 1).toUpperCase()}</span>
            <span class="tablet-account-text">
              <span class="label-large">{me()?.name}</span>
              <span class="tablet-user-status label-medium variant">
                <span class={`tablet-dot ${online() ? "ok" : "error"}`} />
                {online() ? t("connected") : t("offline")}
              </span>
            </span>
            <Icon name="settings" size={20} class="tablet-account-gear" />
          </button>
        </div>
      </nav>

      <main
        class="tablet-page"
        ref={main}
        data-dir={dir()}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => ((start = null), setDrag(0))}
      >
        <header class="tablet-page-header">
          <h1 class="headline-small">{t(`tab:${current()}` as Key) as string}</h1>
          <span class="body-large variant">
            {longDate(now())}
            <Show when={tabletStyle() === "paper"}> · {clock(now())}</Show>
          </span>
        </header>
        <Show
          when={dashboard()}
          fallback={
            <div class="loading">
              <div class="spinner" />
              <span class="body-large variant">{t("waiting")}</span>
            </div>
          }
        >
          {(d) => (
            <Show when={current()} keyed>
              {(pg) => (
            <div class="page-anim" data-page={pg} classList={{ dragging: drag() !== 0 }} style={{ transform: drag() ? `translateX(${drag()}px)` : undefined }}>
            <Switch>
              <Match when={current() === "settings"}>
                <Settings pages={pages()} />
              </Match>
              <Match when={current() === "today"}>
                <Today now={now()} />
              </Match>
              <Match when={current() === "home" && tabletStyle() === "paper"}>
                <PaperHome d={d()} now={now()} />
              </Match>
              <Match when={current() === "home"}>
                <div class="tablet-columns">
                  <div class="tablet-column">
                    <Show when={can("lights")}>
                      <Scenes d={d()} />
                      <Lamps lamps={d().lamps} />
                    </Show>
                    <Show when={can("room")}>
                      <Room presence={d().presence} light={d().light} now={now()} />
                    </Show>
                  </div>
                  <Show when={can("media")}>
                    <div class="tablet-column">
                      <For each={d().glance?.media ?? []}>
                        {(m) => (
                          <>
                            <Show when={isActive(m)}>
                              <MediaCard media={m} now={now()} />
                            </Show>
                            <Show when={d().mediaFavorites.length > 0}>
                              <MediaStart media={m} favorites={d().mediaFavorites} compact={isActive(m)} />
                            </Show>
                          </>
                        )}
                      </For>
                    </div>
                  </Show>
                </div>
              </Match>
              <Match when={current() === "tasks"}>
                <TabletTasks todo={d().todoist} now={now()} />
              </Match>
              <Match when={current() === "homelab"}>
                <Homelab homelab={d().homelab} now={now()} />
              </Match>
              <Match when={current() === "assistant"}>
                <Assistant />
              </Match>
            </Switch>
            </div>
              )}
            </Show>
          )}
        </Show>
      </main>
      <NightMode now={now()} />
    </div>
  );
}
