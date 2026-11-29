// Tablet "start something" card for a media player (Spotify): pick a device (HA source list),
// then tap a favourite (Dashboard.mediaFavorites, backend MEDIA_FAVORITES, grouped e.g. "Für dich"
// with the personal Spotify mixes / "Fokus") to play it there via MediaCommand PLAY_MEDIA.
// Each favourite shows its (slightly muted) cover if the backend has one. Shown on the Home page
// under / instead of the player card.

import { createSignal, For, Show } from "solid-js";
import { MediaCommand_Action, type Media, type MediaFavorite } from "../../proto/dashboard";
import { send } from "../../connection";
import { t } from "../../i18n";
import { Card } from "../Card";
import { Icon } from "../Icon";

export function MediaStart(props: { media: Media; favorites: MediaFavorite[]; compact?: boolean }) {
  const [device, setDevice] = createSignal<string>("");
  const [started, setStarted] = createSignal<string>("");
  const current = () => device() || props.media.source || props.media.sources[0] || "";
  // Favourites by group, in config order.
  const groups = () => {
    const out: { name: string; items: MediaFavorite[] }[] = [];
    for (const f of props.favorites) {
      let g = out.find((x) => x.name === f.group);
      if (!g) out.push((g = { name: f.group, items: [] }));
      g.items.push(f);
    }
    return out;
  };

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
    <Card title={props.compact ? t("playSomethingElse") : t("playSomething")} class="media-start">
      <Show when={props.media.sources.length > 0}>
        <div class="media-start-devices" role="radiogroup" aria-label={t("device")} data-noswipe>
          <For each={props.media.sources}>
            {(s) => (
              <button
                role="radio"
                aria-checked={current() === s}
                class="filter-chip label-large"
                classList={{ selected: current() === s }}
                onClick={() => setDevice(s)}
              >
                <Icon name="speaker" size={18} />
                {s}
              </button>
            )}
          </For>
        </div>
      </Show>
      <For each={groups()}>
        {(g) => (
          <>
            <Show when={g.name}>
              <div class="media-start-group label-large variant">{g.name}</div>
            </Show>
            <div class="media-start-grid">
              <For each={g.items}>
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
          </>
        )}
      </For>
    </Card>
  );
}
