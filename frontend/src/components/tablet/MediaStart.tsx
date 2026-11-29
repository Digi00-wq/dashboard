// Tablet "start something" card for a media player (Spotify): pick a device (HA source list, a
// compact select in the card header), pick a group tab (Dashboard.mediaFavorites, backend
// MEDIA_FAVORITES, grouped e.g. "Für dich" with the personal Spotify mixes / "Fokus"), then tap a
// favourite to play it there via MediaCommand PLAY_MEDIA. Each favourite shows its (slightly
// muted) cover if the backend has one. The list scrolls inside the card, so next to the player
// (PaperHome .phome-music-grid.paired) the card is exactly as tall as the player.

import { createSignal, For, Show } from "solid-js";
import { MediaCommand_Action, type Media, type MediaFavorite } from "../../proto/dashboard";
import { send } from "../../connection";
import { t } from "../../i18n";
import { Icon } from "../Icon";

const GROUP_KEY = "dashboard.tablet.mediaGroup";

export function MediaStart(props: { media: Media; favorites: MediaFavorite[]; compact?: boolean }) {
  const [device, setDevice] = createSignal<string>("");
  const [started, setStarted] = createSignal<string>("");
  const [group, setGroupSignal] = createSignal<string>(
    (() => {
      try {
        return localStorage.getItem(GROUP_KEY) ?? "";
      } catch {
        return "";
      }
    })(),
  );
  const setGroup = (g: string) => {
    setGroupSignal(g);
    try {
      localStorage.setItem(GROUP_KEY, g);
    } catch {
      /* only for this session */
    }
  };
  const current = () => device() || props.media.source || props.media.sources[0] || "";
  // Group names in config order.
  const groups = () => [...new Set(props.favorites.map((f) => f.group))];
  const activeGroup = () => (groups().includes(group()) ? group() : groups()[0] ?? "");
  const items = () => props.favorites.filter((f) => f.group === activeGroup());

  const play = (f: MediaFavorite) => {
    const ok = send({
      media: { entityId: props.media.entityId, action: MediaCommand_Action.PLAY_MEDIA, mediaId: f.mediaId, source: current() },
    });
    if (ok) {
      setStarted(f.mediaId);
      setTimeout(() => setStarted(""), 4000);
    }
  };

  return (
    <section class="card media-start">
      <header class="card-header">
        <h2 class="title-medium">{props.compact ? t("playSomethingElse") : t("playSomething")}</h2>
        <Show when={props.media.sources.length > 0}>
          <label class="media-start-device label-large">
            <Icon name="speaker" size={18} />
            <select aria-label={t("device")} value={current()} onChange={(e) => setDevice(e.currentTarget.value)}>
              <For each={props.media.sources}>{(s) => <option value={s}>{s}</option>}</For>
            </select>
            <Icon name="keyboard_arrow_down" size={18} />
          </label>
        </Show>
      </header>
      <Show when={groups().length > 1}>
        <div class="media-start-tabs" role="tablist" data-noswipe>
          <For each={groups()}>
            {(g) => (
              <button
                role="tab"
                aria-selected={activeGroup() === g}
                class="media-start-tab label-large"
                classList={{ selected: activeGroup() === g }}
                onClick={() => setGroup(g)}
              >
                {g || t("music")}
              </button>
            )}
          </For>
        </div>
      </Show>
      <div class="media-start-scroll">
        <div class="media-start-grid">
          <For each={items()}>
            {(f) => (
              <button
                class="media-start-item"
                classList={{ started: started() === f.mediaId, "has-image": !!f.image }}
                onClick={() => play(f)}
              >
                <Show when={f.image} fallback={<Icon name={started() === f.mediaId ? "check" : "play_arrow"} size={22} />}>
                  <span class="media-start-cover">
                    <img src={f.image} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
                    <Show when={started() === f.mediaId}>
                      <Icon name="check" size={20} />
                    </Show>
                  </span>
                </Show>
                <span class="label-large">{f.name}</span>
              </button>
            )}
          </For>
        </div>
      </div>
    </section>
  );
}
