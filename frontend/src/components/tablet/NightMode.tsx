// Night mode for the tablet (Tablet.tsx): during the night hours set on the Settings page
// (tablet.ts nightFrom/nightTo, default 22-06, can be switched off), after one minute without a
// touch, a black screen with a dim clock and the next alarm covers the dashboard (bedside clock).
// A tap hides it again for the next minute of inactivity.
// Record mode (Settings, tablet.ts recordOn): when music plays and the screen is idle for the same
// minute, a turntable with the current song (RecordPlayer.tsx) is shown instead, at any time of
// day (light, dark, or auto = dark during the night hours; Settings recordTheme). It stays open while its buttons are used and closes on a
// tap elsewhere or when the player stops.
import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";
import { dashboard } from "../../connection";
import { clock } from "../../format";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { isActive } from "../MediaCard";
import { nightEnabled, nightFrom, nightTo, recordOn, recordTheme } from "../../tablet";
import { RecordPlayer } from "./RecordPlayer";

const IDLE_MS = 60_000;

export function NightMode(props: { now: number }) {
  const [lastTouch, setLastTouch] = createSignal(Date.now());
  onMount(() => {
    const touch = () => setLastTouch(Date.now());
    window.addEventListener("pointerdown", touch, true);
    window.addEventListener("keydown", touch, true);
    onCleanup(() => {
      window.removeEventListener("pointerdown", touch, true);
      window.removeEventListener("keydown", touch, true);
    });
  });
  const night = () => {
    if (!nightEnabled()) return false;
    const h = new Date(props.now).getHours();
    const from = nightFrom(), to = nightTo();
    return from > to ? h >= from || h < to : h >= from && h < to;
  };
  const idle = () => props.now - lastTouch() > IDLE_MS;
  const media = () => dashboard()?.glance?.media ?? [];
  const playingMedia = () => media().find((m) => m.state === "playing");
  const [recordId, setRecordId] = createSignal("");
  createEffect(() => {
    const p = playingMedia();
    if (recordOn() && idle() && p && !recordId()) setRecordId(p.entityId);
  });
  const record = () => {
    if (!recordOn()) return undefined;
    const m = media().find((x) => x.entityId === recordId());
    return m && isActive(m) ? m : undefined;
  };
  const closeRecord = () => {
    setRecordId("");
    setLastTouch(Date.now());
  };
  const show = () => night() && idle() && !record();
  const alarm = () => dashboard()?.glance?.nextAlarm;
  return (
    <>
    <Show when={record()}>
      {(m) => <RecordPlayer media={m()} now={props.now} dim={recordTheme() === "dark" || (recordTheme() === "auto" && night())} onClose={closeRecord} />}
    </Show>
    <Show when={show()}>
      <button class="night" aria-label={t("nightWake")} onClick={() => setLastTouch(Date.now())}>
        <span class="night-clock">{clock(props.now)}</span>
        <Show when={alarm()}>
          {(a) => (
            <span class="night-alarm">
              <Icon name="alarm" size={22} />
              {clock(a())}
            </span>
          )}
        </Show>
      </button>
    </Show>
    </>
  );
}
