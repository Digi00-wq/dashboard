// Night mode for the tablet (Tablet.tsx): between 22:00 and 06:00, after one minute without a
// touch, a black screen with a dim clock and the next alarm covers the dashboard (bedside clock).
// A tap hides it again for the next minute of inactivity.
import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { dashboard } from "../../connection";
import { clock } from "../../format";
import { t } from "../../i18n";
import { Icon } from "../Icon";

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
    const h = new Date(props.now).getHours();
    return h >= 22 || h < 6;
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
