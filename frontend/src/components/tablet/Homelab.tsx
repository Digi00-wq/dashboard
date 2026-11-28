// Tablet "Homelab" page: the Proxmox cluster from Dashboard.homelab (backend proxmox.cpp,
// read-only API token): one card per node (CPU/RAM/disk), all VMs/containers with state,
// storages (incl. the backup NFS) and the last vzdump backup. Without PVE_TOKEN it shows a hint.

import { For, Show } from "solid-js";
import type { Homelab as HomelabData } from "../../proto/dashboard";
import { bytes, duration } from "../../format";
import { t } from "../../i18n";
import { Card, Empty, Progress } from "../Card";
import { Icon } from "../Icon";

const pct = (v: number) => `${Math.round(v * 100)} %`;

export function Homelab(props: { homelab?: HomelabData; now: number }) {
  const h = () => props.homelab;
  return (
    <Show when={(h()?.nodes.length ?? 0) > 0} fallback={<Card title="Proxmox"><Empty>{t("pveMissing")}</Empty></Card>}>
      <div class="homelab">
        <div class="homelab-nodes">
          <For each={h()!.nodes}>
            {(n) => (
              <Card
                title={n.name}
                trailing={
                  <span class={`homelab-state label-large ${n.online ? "ok" : "error"}`}>
                    <span class="homelab-dot" />
                    {n.online ? `${t("online")} · ${duration(n.uptimeSeconds)}` : t("offline")}
                  </span>
                }
              >
                <div class="homelab-bars">
                  <Progress label="CPU" value={n.cpu} max={1} text={pct(n.cpu)} />
                  <Progress label="RAM" value={n.memUsed} max={n.memTotal} text={`${bytes(n.memUsed)} / ${bytes(n.memTotal)}`} />
                  <Progress label={t("disk")} value={n.diskUsed} max={n.diskTotal} text={`${bytes(n.diskUsed)} / ${bytes(n.diskTotal)}`} />
                </div>
              </Card>
            )}
          </For>
        </div>

        <Card title={t("pveGuests")}>
          <ul class="homelab-guests">
            <For each={h()!.guests}>
              {(g) => (
                <li>
                  <span class={`homelab-dot ${g.status === "running" ? "ok" : ""}`} />
                  <span class="body-large ellipsis">
                    <span class="variant">{g.vmid}</span> {g.name}
                  </span>
                  <span class="body-medium variant">{g.type === "lxc" ? "CT" : "VM"} · {g.node}</span>
                  <span class="body-medium variant homelab-num">
                    {g.status === "running" ? `${pct(g.cpu)} · ${bytes(g.memUsed)}` : g.status}
                  </span>
                </li>
              )}
            </For>
          </ul>
        </Card>

        <Card title={t("pveStorage")}>
          <div class="homelab-bars">
            <For each={h()!.storages}>
              {(s) => (
                <Progress
                  label={s.node ? `${s.name} · ${s.node}` : s.name}
                  value={s.used}
                  max={s.total}
                  text={`${bytes(s.used)} / ${bytes(s.total)}`}
                />
              )}
            </For>
          </div>
          <Show when={h()!.lastBackup}>
            {(b) => (
              <div class={`homelab-backup body-large ${b().ok ? "" : "error"}`}>
                <Icon name={b().ok ? "task_alt" : "warning"} size={20} />
                <span>
                  {t("pveBackup")}: {new Date(b().startedAt).toLocaleString("de-CH", { weekday: "short", hour: "2-digit", minute: "2-digit" })}
                  {" · "}
                  {b().ok ? "OK" : b().status}
                </span>
              </div>
            )}
          </Show>
        </Card>
      </div>
    </Show>
  );
}
