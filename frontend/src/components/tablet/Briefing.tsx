// Tablet "Today" page: the morning briefing from GET /api/briefing (built by the backend in
// Automations::briefing: greeting, summary, weather, alarm, due tasks, server state, sleep, tips),
// refreshed every 5 min, plus the live weather card from the snapshot. News is a placeholder
// until the news job exists.

import { createResource, For, onCleanup, onMount, Show } from "solid-js";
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
}

export function Today(props: { now: number }) {
  // 204 (no briefing for this user yet) resolves to undefined.
  const [data, { refetch }] = createResource(() => api<BriefingData | undefined>("GET", "/api/briefing").catch(() => undefined));
  onMount(() => {
    const timer = setInterval(refetch, 5 * 60_000);
    onCleanup(() => clearInterval(timer));
  });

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

      <Card title="News">
        <Empty>
          <Icon name="newspaper" size={20} /> {t("newsSoon")}
        </Empty>
      </Card>
    </div>
  );
}
