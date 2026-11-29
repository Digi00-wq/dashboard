// Record mode screen for the tablet (shown by NightMode.tsx when music plays and the screen was
// idle for a minute; switch on the Settings page, tablet.ts recordOn): a turntable whose vinyl
// spins with the current cover as label while playing, the tone arm travels inward with the
// song's progress and lifts off on pause. Next to it title/artist, progress, clock and
// prev/play/next (Command.media like MediaCard.tsx). A tap anywhere else closes it.
// `dim` = dark colours (Settings: always, or during the night hours) for a bedside screen.

import { Show } from "solid-js";
import { MediaCommand_Action, type Media } from "../../proto/dashboard";
import { send } from "../../connection";
import { clock } from "../../format";
import { t } from "../../i18n";
import { Icon } from "../Icon";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// Tone arm angles (deg): resting beside the platter, outer groove, inner groove.
const ARM_REST = -8;
const ARM_START = 14;
const ARM_END = 31;

export function RecordPlayer(props: { media: Media; now: number; dim: boolean; onClose: () => void }) {
  const m = () => props.media;
  const playing = () => m().state === "playing";
  const position = () => {
    const pos = m().position ?? 0;
    if (!playing() || !m().positionUpdatedAt) return pos;
    return Math.min(m().duration ?? Infinity, pos + (props.now - m().positionUpdatedAt!) / 1000);
  };
  const progress = () => (m().duration ? Math.min(1, position() / m().duration!) : 0);
  const arm = () => (playing() ? ARM_START + (ARM_END - ARM_START) * progress() : ARM_REST);
  const cmd = (action: MediaCommand_Action) => send({ media: { entityId: m().entityId, action } });
  const stop = (e: Event) => e.stopPropagation();

  return (
    <div class="record" classList={{ dim: props.dim, playing: playing() }} onClick={props.onClose} role="dialog" aria-label={t("recordMode")}>
      <div class="record-deck" aria-hidden="true">
        <div class="record-platter">
          <div class="record-vinyl">
            <div class="record-label">
              <Show when={m().cover} fallback={<Icon name="music_note" size={40} />}>
                <img src={m().cover} alt="" />
              </Show>
            </div>
          </div>
        </div>
        <div class="record-arm" style={{ transform: `rotate(${arm()}deg)` }}>
          <span class="record-arm-base" />
          <span class="record-arm-rod" />
          <span class="record-arm-head" />
        </div>
        <span class="record-light" />
      </div>

      <div class="record-info">
        <div class="record-clock">{clock(props.now)}</div>
        <div class="record-title">{m().title}</div>
        <div class="record-artist">{[m().artist, m().album].filter(Boolean).join(" · ")}</div>
        <Show when={m().duration}>
          <div class="record-progress">
            <div class="record-progress-track">
              <div class="record-progress-fill" style={{ width: `${progress() * 100}%` }} />
            </div>
            <div class="record-times">
              <span>{mmss(position())}</span>
              <span>{mmss(m().duration!)}</span>
            </div>
          </div>
        </Show>
        <div class="record-controls" onClick={stop}>
          <button class="record-btn" aria-label={t("previous")} onClick={() => cmd(MediaCommand_Action.PREVIOUS)}>
            <Icon name="skip_previous" size={30} />
          </button>
          <button
            class="record-btn play"
            aria-label={playing() ? t("pause") : t("play")}
            onClick={() => cmd(MediaCommand_Action.PLAY_PAUSE)}
          >
            <Icon name={playing() ? "pause" : "play_arrow"} size={34} />
          </button>
          <button class="record-btn" aria-label={t("next")} onClick={() => cmd(MediaCommand_Action.NEXT)}>
            <Icon name="skip_next" size={30} />
          </button>
        </div>
      </div>
    </div>
  );
}
