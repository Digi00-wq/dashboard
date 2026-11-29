// Tablet "Home" page in the paper style (Tablet.tsx picks it when tabletStyle() === "paper"):
// a room header with presence/light level and an all-lights switch, scene buttons (Scenes.tsx),
// large lamp tiles (tap
// toggles, slider under a lit lamp sets brightness), then music: the player while something
// plays and the quick start (MediaStart.tsx) next to it, cropped to the player's height. Sends Command.light / allLights like Lamps.tsx.

import { For, Show } from "solid-js";
import type { Dashboard, Lamp } from "../../proto/dashboard";
import { can } from "../../auth";
import { send } from "../../connection";
import { hex } from "../../format";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { isActive, MediaCard } from "../MediaCard";
import { MediaStart } from "./MediaStart";
import { Scenes } from "./Scenes";

export function PaperHome(props: { d: Dashboard; now: number }) {
  const lamps = () => props.d.lamps;
  const onCount = () => lamps().filter((l) => l.isOn).length;

  return (
    <div class="phome">
      <Show when={can("lights") || can("room")}>
        <section class="phome-room">
          <header class="phome-head">
            <div>
              <h2 class="phome-title">{t("bedroom")}</h2>
              <Show when={can("room")}>
                <p class="body-large variant">
                  {props.d.presence?.isNow ? t("someoneHere") : t("nobodyHere")}
                  <Show when={props.d.light?.luxValue !== undefined}>
                    {" · "}
                    {props.d.light?.isLight ? t("bright") : t("dark")} ({props.d.light?.luxValue} lx)
                  </Show>
                </p>
              </Show>
            </div>
            <Show when={can("lights") && lamps().length > 0}>
              <button class="phome-all label-large" onClick={() => send({ allLights: onCount() === 0 })}>
                <Icon name={onCount() === 0 ? "lightbulb" : "lightbulb_fill"} size={20} />
                {onCount() === 0 ? t("allOnAction") : t("allOffAction")}
              </button>
            </Show>
          </header>
          <Show when={can("lights")}>
            <Scenes d={props.d} />
            <div class="phome-lamps">
              <For each={lamps()}>{(l) => <LampTile lamp={l} />}</For>
            </div>
          </Show>
        </section>
      </Show>

      <Show when={can("media")}>
        <For each={props.d.glance?.media ?? []}>
          {(m) => (
            <section class="phome-music">
              <h2 class="phome-title">{t("music")}</h2>
              <div class="phome-music-grid" classList={{ paired: isActive(m) && props.d.mediaFavorites.length > 0 }}>
                <Show when={isActive(m)}>
                  <MediaCard media={m} now={props.now} />
                </Show>
                <Show when={props.d.mediaFavorites.length > 0}>
                  <MediaStart media={m} favorites={props.d.mediaFavorites} compact={isActive(m)} />
                </Show>
              </div>
            </section>
          )}
        </For>
      </Show>
    </div>
  );
}

// One lamp: the tile toggles it; a lit dimmable lamp shows a brightness slider below.
function LampTile(props: { lamp: Lamp }) {
  const pct = () => Math.max(1, Math.round(((props.lamp.brightness ?? 0) / 255) * 100));
  const set = (cmd: { on?: boolean; brightness?: number }) => send({ light: { entityId: props.lamp.entityId, ...cmd } });
  const color = () => (props.lamp.isOn && props.lamp.rgb !== undefined ? hex(props.lamp.rgb) : undefined);
  return (
    <div class="phome-lamp" classList={{ on: props.lamp.isOn, off: !props.lamp.available }}>
      <button
        class="phome-lamp-tile"
        disabled={!props.lamp.available}
        aria-pressed={props.lamp.isOn}
        onClick={() => set({ on: !props.lamp.isOn })}
      >
        <span class="phome-lamp-icon" style={{ color: color() }}>
          <Icon name={props.lamp.isOn ? "lightbulb_fill" : "lightbulb"} size={28} />
        </span>
        <span class="phome-lamp-name">{props.lamp.name}</span>
        <span class="phome-lamp-state body-medium">
          {!props.lamp.available ? t("unavailable") : props.lamp.isOn ? (props.lamp.supportsBrightness ? `${pct()} %` : t("on")) : t("off")}
        </span>
      </button>
      <Show when={props.lamp.isOn && props.lamp.supportsBrightness}>
        <input
          class="phome-slider"
          type="range"
          min="1"
          max="100"
          value={pct()}
          aria-label={`${props.lamp.name} ${t("brightness")}`}
          onChange={(e) => set({ brightness: Math.round((Number(e.currentTarget.value) / 100) * 255) })}
        />
      </Show>
    </div>
  );
}
