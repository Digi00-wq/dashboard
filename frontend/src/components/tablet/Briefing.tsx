// Tablet "Today" page: the morning briefing from GET /api/briefing (built by the backend in
// Automations::briefing: greeting, summary, weather, alarm, due tasks, server state, sleep, tips),
// refreshed every 5 min, incl. calendar events today/tomorrow (BRIEFING_CALENDARS), plus the live
// weather card and the news from GET /api/news (scripts/news-brief.py: headlines + AI summary).

import { createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { api } from "../../api";
import { can } from "../../auth";
import { dashboard } from "../../connection";
import { clock, hm } from "../../format";
import { t } from "../../i18n";
import { Card, Empty } from "../Card";
import { Icon } from "../Icon";
import { WeatherCard } from "../WeatherCard";

// JSON of /api/briefing (only the fields used here).
interface BriefingData {
  greeting?: string;
  summary?: string;
  alarm?: number; // epoch ms
  sleep?: { total: number }; // minutes
  tasks?: { summary: string; due: string; list: string }[];
  server?: { ok: boolean; issues: string[] };
  tips?: string[];
  events?: { summary: string; start: string; allDay: boolean; calendar: string; day: "today" | "tomorrow" }[];
}
interface NewsData {
  summary?: string;
  sections: { key: string; title: string; items: { title: string; url: string; source: string; time: number }[] }[];
}

export function Today(props: { now: number }) {
  // 204 (no briefing for this user yet) resolves to undefined.
  const [data, { refetch }] = createResource(() => api<BriefingData | undefined>("GET", "/api/briefing").catch(() => undefined));
  const [news, { refetch: refetchNews }] = createResource(() => api<NewsData | undefined>("GET", "/api/news").catch(() => undefined));
  const [section, setSection] = createSignal("ch");
  onMount(() => {
    const timer = setInterval(() => (refetch(), refetchNews()), 5 * 60_000);
    onCleanup(() => clearInterval(timer));
  });
  const events = (day: "today" | "tomorrow") => (data()?.events ?? []).filter((e) => e.day === day);
  const time = (e: { start: string; allDay: boolean }) =>
    e.allDay ? t("allDay") : new Date(e.start).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" });
  const items = () => news()?.sections.find((x) => x.key === section())?.items ?? [];
  // Switching news tabs: the card never shrinks (it keeps the height of the tallest tab seen,
  // so the page can't jump when a shorter list comes in), the new list fades in and the card
  // scrolls smoothly to its top.
  let newsEl: HTMLElement | undefined;
  let tallest = 0;
  const pick = (key: string) => {
    if (key === section() || !newsEl) return setSection(key);
    tallest = Math.max(tallest, newsEl.offsetHeight);
    newsEl.style.minHeight = `${tallest}px`;
    setSection(key);
    requestAnimationFrame(() => newsEl?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  return (
    <div class="tablet-grid today">
      <section class="card today-hero">
        <div class="display-large today-clock">{clock(props.now)}</div>
        <Show when={data()} fallback={<p class="body-large variant">{t("briefingEmpty")}</p>}>
          {(b) => (
            <>
              <h2 class="headline-small">{b().greeting}</h2>
              <p class="body-large variant">{b().summary}</p>
              <div class="today-chips">
                <Show when={b().alarm}>
                  {(a) => (
                    <span class="today-chip label-large">
                      <Icon name="alarm" size={18} />
                      {clock(a())}
                    </span>
                  )}
                </Show>
                <Show when={b().sleep}>
                  {(s) => (
                    <span class="today-chip label-large">
                      <Icon name="bedtime" size={18} />
                      {t("sleptFor")} {hm(s().total)}
                    </span>
                  )}
                </Show>
                <Show when={b().server}>
                  {(s) => (
                    <span class={`today-chip label-large ${s().ok ? "" : "error"}`}>
                      <Icon name={s().ok ? "dns" : "warning"} size={18} />
                      {s().ok ? t("serverOk") : s().issues.join(", ")}
                    </span>
                  )}
                </Show>
              </div>
              <Show when={(b().tips ?? []).length > 0}>
                <ul class="today-tips body-medium">
                  <For each={b().tips}>{(tip) => <li>{tip}</li>}</For>
                </ul>
              </Show>
            </>
          )}
        </Show>
      </section>

      <Show when={can("weather")}>
        <WeatherCard weather={dashboard()?.weather} />
      </Show>

      <Card title={t("dueToday")}>
        <Show when={(data()?.tasks ?? []).length > 0} fallback={<Empty>{t("nothingDue")}</Empty>}>
          <ul class="today-tasks">
            <For each={data()?.tasks}>
              {(task) => (
                <li class="body-large">
                  <Icon name="task_alt" size={20} />
                  <span class="ellipsis">{task.summary}</span>
                  <span class="body-small variant">{task.list}</span>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Card>

      <Card title={t("calendar")}>
        <Show when={(data()?.events ?? []).length > 0} fallback={<Empty>{t("noEvents")}</Empty>}>
          <For each={["today", "tomorrow"] as const}>
            {(day) => (
              <Show when={events(day).length > 0}>
                <div class="today-day label-large variant">{day === "today" ? t("tasksToday") : t("tasksTomorrow")}</div>
                <ul class="today-events">
                  <For each={events(day)}>
                    {(e) => (
                      <li>
                        <span class="today-event-time body-medium">{time(e)}</span>
                        <span class="body-large ellipsis">{e.summary}</span>
                        <span class="body-small variant">{e.calendar}</span>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            )}
          </For>
        </Show>
      </Card>

      <section class="card today-news" ref={newsEl}>
        <header class="card-header">
          <h2 class="title-medium">News</h2>
          <div class="today-news-tabs" role="tablist">
            <For each={news()?.sections ?? []}>
              {(sec) => (
                <button role="tab" aria-selected={section() === sec.key} classList={{ selected: section() === sec.key }} class="label-large" onClick={() => pick(sec.key)}>
                  {sec.title}
                </button>
              )}
            </For>
          </div>
        </header>
        <Show when={news()} fallback={<Empty>{t("newsEmpty")}</Empty>}>
          <Show when={section()} keyed>
            {(key) => (
              <div class="news-anim" data-section={key}>
                <Show when={section() === "ch" && news()?.summary}>
                  <p class="today-news-summary body-large">{news()?.summary}</p>
                </Show>
                <ol class="today-news-list">
                  <For each={items()}>
                    {(n) => (
                      <li>
                        <a href={n.url} target="_blank" rel="noopener noreferrer" class="body-large">{n.title}</a>
                        <span class="body-small variant">{n.source}</span>
                      </li>
                    )}
                  </For>
                </ol>
              </div>
            )}
          </Show>
        </Show>
      </section>
    </div>
  );
}
