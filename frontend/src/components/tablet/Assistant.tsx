// Tablet "Assistant" page: chat with Claude through the backend's /api/claude/* routes (admin only),
// which forward to scripts/claude-bridge.py on the host (claude -p with the hub/todo tools).
// A job is started per message (continuing the session), then polled for events
// (text / tool / tool_error / denied) until it is done. State lives at module level so the
// conversation survives switching pages.

import { createSignal, For, onMount, Show } from "solid-js";
import { api, ApiError } from "../../api";
import { me } from "../../auth";
import { errorText, t } from "../../i18n";
import { Icon } from "../Icon";

interface Msg {
  role: "user" | "assistant" | "tool" | "error";
  text: string;
}
interface JobView {
  status: "running" | "done" | "error" | "cancelled";
  session?: string;
  events: { kind: string; text?: string; name?: string; detail?: string }[];
  next: number;
  error?: string;
}

const [messages, setMessages] = createSignal<Msg[]>([]);
const [session, setSession] = createSignal<string | undefined>();
const [job, setJob] = createSignal<string | undefined>();
const [enabled, setEnabled] = createSignal<boolean | undefined>();

const push = (m: Msg) => setMessages((l) => [...l, m]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Starts a job and follows it until it finishes.
async function ask(prompt: string) {
  push({ role: "user", text: prompt });
  try {
    const { id } = await api<{ id: string }>("POST", "/api/claude/jobs", { prompt, session: session() });
    setJob(id);
    let after = 0;
    for (;;) {
      const v = await api<JobView>("GET", `/api/claude/jobs/${id}?after=${after}`);
      after = v.next;
      if (v.session) setSession(v.session);
      for (const e of v.events) {
        if (e.kind === "text" && e.text) push({ role: "assistant", text: e.text });
        else if (e.kind === "tool") push({ role: "tool", text: `${e.name}${e.detail ? ": " + e.detail : ""}` });
        else if (e.kind === "tool_error" || e.kind === "denied")
          push({ role: "error", text: e.text ?? `${e.name}: ${e.detail ?? ""}` });
      }
      if (v.status !== "running") {
        if (v.status === "error" && v.error) push({ role: "error", text: v.error });
        break;
      }
      await sleep(1000);
    }
  } catch (err) {
    push({ role: "error", text: err instanceof ApiError ? errorText(err.code) : errorText("network") });
  } finally {
    setJob(undefined);
  }
}

export function Assistant() {
  const [input, setInput] = createSignal("");
  let list: HTMLDivElement | undefined;

  onMount(() => {
    if (enabled() === undefined && me()?.admin)
      api<{ enabled: boolean }>("GET", "/api/claude/status")
        .then((s) => setEnabled(s.enabled !== false))
        .catch(() => setEnabled(false));
  });

  const submit = (e?: Event) => {
    e?.preventDefault();
    const p = input().trim();
    if (!p || job()) return;
    setInput("");
    void ask(p);
    queueMicrotask(() => list?.scrollTo({ top: list.scrollHeight, behavior: "smooth" }));
  };
  const cancel = () => {
    const id = job();
    if (id) api("POST", `/api/claude/jobs/${id}/cancel`).catch(() => {});
  };
  // Starts a fresh conversation (clears the chat and forgets the Claude session).
  const reset = () => {
    if (job()) return;
    setMessages([]);
    setSession(undefined);
    setInput("");
  };

  return (
    <section class="card assistant">
      <Show when={me()?.admin} fallback={<p class="body-large variant">{t("assistantNoPerm")}</p>}>
        <Show when={enabled() !== false} fallback={<p class="body-large variant">{t("assistantOff")}</p>}>
          <Show when={messages().length > 0}>
            <div class="assistant-bar">
              <button type="button" class="text-button label-large" onClick={reset} disabled={!!job()}>
                <Icon name="edit_square" size={18} />
                {t("assistantNew")}
              </button>
            </div>
          </Show>
          <div class="assistant-list" ref={list}>
            <Show when={messages().length === 0}>
              <p class="assistant-hint body-large variant">
                <Icon name="smart_toy" size={32} />
                {t("assistantHint")}
              </p>
            </Show>
            <For each={messages()}>
              {(m) => (
                <div class={`assistant-msg ${m.role}`}>
                  <Show when={m.role === "tool"}>
                    <Icon name="tune" size={16} />
                  </Show>
                  <span class={m.role === "tool" ? "body-small" : "body-large"}>{m.text}</span>
                </div>
              )}
            </For>
            <Show when={job()}>
              <div class="assistant-msg assistant working body-medium variant">
                <div class="spinner small" /> {t("assistantThinking")}
              </div>
            </Show>
          </div>
          <form class="assistant-input" onSubmit={submit}>
            <textarea
              class="body-large"
              rows={1}
              placeholder={t("assistantPlaceholder")}
              value={input()}
              onInput={(e) => setInput(e.currentTarget.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && submit(e)}
            />
            <Show
              when={job()}
              fallback={
                <button type="submit" class="icon-button filled" disabled={!input().trim()} aria-label="Senden">
                  <Icon name="send" />
                </button>
              }
            >
              <button type="button" class="icon-button filled" onClick={cancel} aria-label="Stop">
                <Icon name="stop" />
              </button>
            </Show>
          </form>
        </Show>
      </Show>
    </section>
  );
}
