// Tablet "Tasks" page: instead of one long list, only what matters now, grouped into
// Overdue / Today / Tomorrow / Important (Todoist priority p1-p2 without a near due date),
// each sorted by priority (Task.priority from the Todoist API, see backend fill_todo).
// "Alle Aufgaben" switches to the normal Tasks card with every list. Completing a task sends
// Command.completeTask like Tasks.tsx; "+ Neue Aufgabe" opens AddTaskDialog (Command.addTask:
// text, list, due today/tomorrow/date, Todoist priority).

import { createSignal, For, Show } from "solid-js";
import type { Task, Todoist } from "../../proto/dashboard";
import { send } from "../../connection";
import { dueLabel } from "../../format";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { Tasks } from "../Tasks";
import { Dialog, TextField } from "../Controls";

interface Item extends Task {
  entityId: string;
  list: string;
}

// Local calendar date as YYYY-MM-DD.
const isoDay = (ms: number) => new Date(ms).toLocaleDateString("sv-SE");

export function TabletTasks(props: { todo?: Todoist; now: number }) {
  const [all, setAll] = createSignal(false);
  const [adding, setAdding] = createSignal(false);
  const [done, setDone] = createSignal<Set<string>>(new Set());

  const items = (): Item[] =>
    (props.todo?.lists ?? []).flatMap((l) =>
      l.task
        .filter((tk) => !done().has(`${l.entityId}/${tk.uid}`))
        .map((tk) => ({ ...tk, entityId: l.entityId, list: l.name })),
    );

  const groups = () => {
    const today = isoDay(props.now);
    const tomorrow = isoDay(props.now + 86_400_000);
    const byPrio = (a: Item, b: Item) => b.priority - a.priority || a.due.localeCompare(b.due);
    const day = (i: Item) => i.due.slice(0, 10);
    const overdue = items().filter((i) => i.due && day(i) < today);
    const todayL = items().filter((i) => day(i) === today);
    const tomorrowL = items().filter((i) => day(i) === tomorrow);
    const important = items().filter((i) => i.priority >= 3 && (!i.due || day(i) > tomorrow));
    return [
      { key: "overdue", title: t("tasksOverdue"), list: overdue.sort(byPrio) },
      { key: "today", title: t("tasksToday"), list: todayL.sort(byPrio) },
      { key: "tomorrow", title: t("tasksTomorrow"), list: tomorrowL.sort(byPrio) },
      { key: "important", title: t("tasksImportant"), list: important.sort(byPrio) },
    ].filter((g) => g.list.length > 0);
  };

  const complete = (i: Item) => {
    if (send({ completeTask: { uid: i.uid, entityId: i.entityId } }))
      setDone((s) => new Set(s).add(`${i.entityId}/${i.uid}`));
  };

  return (
    <div class="ttasks">
      <div class="ttasks-bar">
        <span class="body-large variant">{t("tasksOpen")(items().length)}</span>
        <div class="ttasks-actions">
          <button class="text-button label-large" onClick={() => setAll((a) => !a)}>
            {all() ? t("tasksFocus") : t("tasksAll")}
          </button>
          <button class="filled-button label-large" onClick={() => setAdding(true)}>
            <Icon name="add" size={20} />
            {t("taskNew")}
          </button>
        </div>
      </div>
      <Show when={adding()}>
        <AddTaskDialog todo={props.todo} now={props.now} onClose={() => setAdding(false)} />
      </Show>
      <Show when={!all()} fallback={<Tasks todo={props.todo} now={props.now} />}>
        <Show when={groups().length > 0} fallback={<p class="ttasks-empty body-large variant">{t("nothingDue")}</p>}>
          <div class="ttasks-groups">
            <For each={groups()}>
              {(g) => (
                <section class={`card ttasks-group g-${g.key}`}>
                  <header class="card-header">
                    <h2 class="title-medium">{g.title}</h2>
                    <span class="badge label-medium">{g.list.length}</span>
                  </header>
                  <ul class="list">
                    <For each={g.list}>
                      {(i) => {
                        const due = () => (i.due ? dueLabel(i.due, props.now) : undefined);
                        return (
                          <li class="list-item">
                            <button class="checkbox" onClick={() => complete(i)} aria-label={t("completeTask")(i.summary)}>
                              <span class="checkbox-box">
                                <Icon name="check" size={16} />
                              </span>
                            </button>
                            <div class="list-text">
                              <div class="body-large">{i.summary}</div>
                              <div class="ttasks-meta body-medium variant">
                                <Show when={i.priority >= 2}>
                                  <span class={`prio p${5 - i.priority}`}>P{5 - i.priority}</span>
                                </Show>
                                <Show when={g.key !== "today" && g.key !== "tomorrow" && due()}>
                                  {(d) => <span class={`due ${d().state}`}>{d().text}</span>}
                                </Show>
                                <span>{i.list}</span>
                                <For each={i.labels}>{(l) => <span>@{l}</span>}</For>
                              </div>
                            </div>
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </section>
              )}
            </For>
          </div>
        </Show>
      </Show>
    </div>
  );
}

// New task: text, list (HA_TODO_ENTITIES), due (none / today / tomorrow / date), priority P1-P4.
function AddTaskDialog(props: { todo?: Todoist; now: number; onClose: () => void }) {
  const lists = () => props.todo?.lists ?? [];
  const [text, setText] = createSignal("");
  const [list, setList] = createSignal(lists()[0]?.entityId ?? "");
  const [due, setDue] = createSignal("");
  const [prio, setPrio] = createSignal(1);
  const today = isoDay(props.now);
  const tomorrow = isoDay(props.now + 86_400_000);
  const save = () => {
    if (!text().trim() || !list()) return;
    if (send({ addTask: { entityId: list(), summary: text().trim(), due: due(), priority: prio() } })) props.onClose();
  };
  return (
    <Dialog
      title={t("taskNew")}
      onClose={props.onClose}
      actions={
        <>
          <button class="text-button label-large" onClick={props.onClose}>
            {t("cancel")}
          </button>
          <button class="filled-button label-large" disabled={!text().trim()} onClick={save}>
            {t("save")}
          </button>
        </>
      }
    >
      <TextField label={t("taskWhat")} value={text()} onInput={setText} autofocus />
      <div class="addtask-row">
        <span class="label-large variant">{t("todoList")}</span>
        <div class="filter-chips">
          <For each={lists()}>
            {(l) => (
              <button class="filter-chip label-large" classList={{ selected: list() === l.entityId }} onClick={() => setList(l.entityId)}>
                {l.name}
              </button>
            )}
          </For>
        </div>
      </div>
      <div class="addtask-row">
        <span class="label-large variant">{t("taskDue")}</span>
        <div class="filter-chips">
          <button class="filter-chip label-large" classList={{ selected: due() === "" }} onClick={() => setDue("")}>{t("taskNoDate")}</button>
          <button class="filter-chip label-large" classList={{ selected: due() === today }} onClick={() => setDue(today)}>{t("tasksToday")}</button>
          <button class="filter-chip label-large" classList={{ selected: due() === tomorrow }} onClick={() => setDue(tomorrow)}>{t("tasksTomorrow")}</button>
          <input class="addtask-date" type="date" aria-label={t("taskDue")} value={due()} onInput={(e) => setDue(e.currentTarget.value)} />
        </div>
      </div>
      <div class="addtask-row">
        <span class="label-large variant">{t("taskPriority")}</span>
        <div class="filter-chips">
          <For each={[4, 3, 2, 1]}>
            {(p) => (
              <button class={`filter-chip label-large prio-chip p${5 - p}`} classList={{ selected: prio() === p }} onClick={() => setPrio(p)}>
                P{5 - p}
              </button>
            )}
          </For>
        </div>
      </div>
    </Dialog>
  );
}
