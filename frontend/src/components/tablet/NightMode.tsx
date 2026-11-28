// Night mode for the tablet (Tablet.tsx): during the night hours set on the Settings page
// (tablet.ts nightFrom/nightTo, default 22-06, can be switched off), after one minute without a
// touch, a black screen with a dim clock and the next alarm covers the dashboard (bedside clock).
// A tap hides it again for the next minute of inactivity.
import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { dashboard } from "../../connection";
import { clock } from "../../format";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { nightEnabled, nightFrom, nightTo } from "../../tablet";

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
  const show = () => night() && props.now - lastTouch() > IDLE_MS;
  const alarm = () => dashboard()?.glance?.nextAlarm;
  return (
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
  );
}
