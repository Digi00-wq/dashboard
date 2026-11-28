// Scene buttons for the tablet Home page (PaperHome / material home in Tablet.tsx). A scene is a
// small batch of the normal commands (Command.light / allLights / media), defined here:
//   Lernen     desk lamp warm-bright, other lamps off, start the first focus/lofi favourite
//   Entspannen all lamps dim and warm
//   Hell       all lamps full white
//   Schlafen   all lamps off, pause music
import { For } from "solid-js";
import { MediaCommand_Action, type Dashboard } from "../../proto/dashboard";
import { can } from "../../auth";
import { send } from "../../connection";
import { t, type Key } from "../../i18n";
import { Icon, type IconName } from "../Icon";

const WARM = 0xffc58f;
const WHITE = 0xfff4e5;

function run(id: string, d: Dashboard) {
  const lamps = d.lamps.filter((l) => l.available);
  const desk = lamps.find((l) => /schreibtisch|desk|pc/i.test(l.name + l.entityId)) ?? lamps[0];
  const media = d.glance?.media?.[0];
  const light = (entityId: string, on: boolean, pct?: number, rgb?: number) =>
    send({ light: { entityId, on, ...(pct ? { brightness: Math.round((pct / 100) * 255) } : {}), ...(rgb ? { rgb } : {}) } });
  if (id === "study") {
    for (const l of lamps) if (l !== desk && l.isOn) light(l.entityId, false);
    if (desk) light(desk.entityId, true, 85, WHITE);
    const fav = d.mediaFavorites.find((f) => /focus|lofi/i.test(f.name)) ?? d.mediaFavorites[0];
    if (media && fav && can("media") && media.state !== "playing")
      send({ media: { entityId: media.entityId, action: MediaCommand_Action.PLAY_MEDIA, mediaId: fav.mediaId, source: media.source } });
  } else if (id === "relax") {
    for (const l of lamps) light(l.entityId, true, 30, WARM);
  } else if (id === "bright") {
    for (const l of lamps) light(l.entityId, true, 100, WHITE);
  } else if (id === "sleep") {
    send({ allLights: false });
    if (media?.state === "playing" && can("media")) send({ media: { entityId: media.entityId, action: MediaCommand_Action.PLAY_PAUSE } });
  }
}

const SCENES: { id: string; icon: IconName }[] = [
  { id: "study", icon: "school" },
  { id: "relax", icon: "light_mode" },
  { id: "bright", icon: "lightbulb_fill" },
  { id: "sleep", icon: "bedtime" },
];

export function Scenes(props: { d: Dashboard }) {
  return (
    <div class="scenes" role="group" aria-label={t("scenes")}>
      <For each={SCENES}>
        {(s) => (
          <button class="scene label-large" onClick={() => run(s.id, props.d)}>
            <Icon name={s.icon} size={22} />
            {t(`scene:${s.id}` as Key) as string}
          </button>
        )}
      </For>
    </div>
  );
}
