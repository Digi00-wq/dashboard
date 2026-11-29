// Tablet "Settings" page (opened from the account area in the sidebar, Tablet.tsx). Replaces the
// small account menu with grouped, touch-friendly options. Device options live in tablet.ts
// (localStorage); account actions use the normal APIs (PasswordDialog from AccountMenu, logout).
// Admin-only tools (user management, system overview) open in the normal view.

import { createSignal, For, Show } from "solid-js";
import { logout, me } from "../../auth";
import { lang, setLang, t, type Key } from "../../i18n";
import {
  navCollapsed,
  nightEnabled,
  nightFrom,
  nightTo,
  recordOn,
  recordTheme,
  setRecordTheme,
  setRecordOn,
  setNavCollapsed,
  setNightEnabled,
  setNightFrom,
  setNightTo,
  setStartPage,
  setSwipeOn,
  setTabletMode,
  setTabletStyle,
  setWakeLockOn,
  startPage,
  swipeOn,
  tabletStyle,
  wakeLockOn,
} from "../../tablet";
import { PasswordDialog } from "../AccountMenu";
import { Switch } from "../Controls";
import { Icon, type IconName } from "../Icon";

// A labelled row with a control on the right.
function Row(props: { label: string; hint?: string; children: any }) {
  return (
    <div class="set-row">
      <div class="set-text">
        <div class="body-large">{props.label}</div>
        <Show when={props.hint}>
          <div class="body-medium variant">{props.hint}</div>
        </Show>
      </div>
      <div class="set-control">{props.children}</div>
    </div>
  );
}

// Segmented choice (2-4 options).
function Choice<T extends string | number>(props: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div class="set-seg" role="radiogroup">
      <For each={props.options}>
        {(o) => (
          <button role="radio" aria-checked={props.value === o.v} classList={{ selected: props.value === o.v }} onClick={() => props.onChange(o.v)}>
            {o.label}
          </button>
        )}
      </For>
    </div>
  );
}

// Hour picker (00-23) as a native select.
function Hour(props: { value: number; onChange: (h: number) => void; label: string }) {
  return (
    <select class="set-select" aria-label={props.label} value={props.value} onChange={(e) => props.onChange(Number(e.currentTarget.value))}>
      <For each={Array.from({ length: 24 }, (_, i) => i)}>{(h) => <option value={h}>{String(h).padStart(2, "0")}:00</option>}</For>
    </select>
  );
}

function Section(props: { title: string; icon: IconName; children: any }) {
  return (
    <section class="card set-section">
      <header class="card-header">
        <h2 class="title-medium">
          <Icon name={props.icon} size={20} /> {props.title}
        </h2>
      </header>
      {props.children}
    </section>
  );
}

export function Settings(props: { pages: { id: string }[] }) {
  const [pw, setPw] = createSignal(false);
  return (
    <div class="settings">
      <Section title={t("setLook")} icon="light_mode">
        <Row label={t("setStyle")} hint={t("setStyleHint")}>
          <Choice
            value={tabletStyle()}
            options={[
              { v: "paper", label: t("stylePaperShort") },
              { v: "material", label: "Material" },
            ]}
            onChange={setTabletStyle}
          />
        </Row>
        <Row label={t("setSidebar")}>
          <Choice
            value={navCollapsed() ? "icons" : "full"}
            options={[
              { v: "full", label: t("setSidebarFull") },
              { v: "icons", label: t("setSidebarIcons") },
            ]}
            onChange={(v) => setNavCollapsed(v === "icons")}
          />
        </Row>
        <Row label={t("language")}>
          <Choice value={lang()} options={[{ v: "de", label: "Deutsch" }, { v: "en", label: "English" }]} onChange={setLang} />
        </Row>
      </Section>

      <Section title={t("setNight")} icon="bedtime">
        <Row label={t("setNightOn")} hint={t("setNightHint")}>
          <Switch checked={nightEnabled()} onChange={setNightEnabled} label={t("setNightOn")} />
        </Row>
        <Show when={nightEnabled()}>
          <Row label={t("setNightHours")}>
            <div class="set-hours">
              <Hour value={nightFrom()} onChange={setNightFrom} label={t("setFrom")} />
              <span class="variant">–</span>
              <Hour value={nightTo()} onChange={setNightTo} label={t("setTo")} />
            </div>
          </Row>
        </Show>
        <Row label={t("recordMode")} hint={t("setRecordHint")}>
          <Switch checked={recordOn()} onChange={setRecordOn} label={t("recordMode")} />
        </Row>
        <Show when={recordOn()}>
          <Row label={t("recordTheme")}>
            <Choice
              value={recordTheme()}
              options={[
                { v: "auto", label: t("recordThemeAuto") },
                { v: "light", label: t("recordThemeLight") },
                { v: "dark", label: t("recordThemeDark") },
              ]}
              onChange={setRecordTheme}
            />
          </Row>
        </Show>
      </Section>

      <Section title={t("setBehaviour")} icon="tune">
        <Row label={t("setStart")}>
          <select class="set-select" aria-label={t("setStart")} value={startPage()} onChange={(e) => setStartPage(e.currentTarget.value)}>
            <option value="last">{t("setStartLast")}</option>
            <For each={props.pages}>{(p) => <option value={p.id}>{t(`tab:${p.id}` as Key) as string}</option>}</For>
          </select>
        </Row>
        <Row label={t("setSwipe")} hint={t("setSwipeHint")}>
          <Switch checked={swipeOn()} onChange={setSwipeOn} label={t("setSwipe")} />
        </Row>
        <Row label={t("setAwake")} hint={t("setAwakeHint")}>
          <Switch checked={wakeLockOn()} onChange={setWakeLockOn} label={t("setAwake")} />
        </Row>
      </Section>

      <Section title={t("account")} icon="account_circle">
        <Row label={me()?.name ?? ""} hint={me()?.admin ? t("admin") : t("account")}>
          <span />
        </Row>
        <div class="set-actions">
          <button class="set-button" onClick={() => setPw(true)}>
            <Icon name="key" size={20} />
            {t("changePassword")}
          </button>
          <button class="set-button" onClick={() => setTabletMode(false)}>
            <Icon name="open_in_full" size={20} />
            {t("normalView")}
          </button>
          <Show when={me()?.admin}>
            <button class="set-button" onClick={() => setTabletMode(false)}>
              <Icon name="manage_accounts" size={20} />
              {t("manageUsers")}
            </button>
          </Show>
          <button class="set-button danger" onClick={() => void logout()}>
            <Icon name="logout" size={20} />
            {t("logout")}
          </button>
        </div>
      </Section>
      <Show when={pw()}>
        <PasswordDialog onClose={() => setPw(false)} />
      </Show>
    </div>
  );
}
