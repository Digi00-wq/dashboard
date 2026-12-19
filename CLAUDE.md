# dashboard — LLM context

## RULES (owner's instructions — always follow)
1. Commit every change, authored as the owner only (git config user = Server diego <dj2010@proton.me>). NO Co-Authored-By / Claude / "Generated with" lines in commit messages.
2. If backend/, frontend/, proto/, Dockerfile, docker-compose.yml or .env changed: deploy on this server right after (`docker compose --profile tunnel up -d --build`, or `docker compose up -d` for .env only), then check `docker ps` health + `docker logs dashboard`.
3. ios/ changes: do NOT build/deploy. Tell the owner what changed so they rebuild in Xcode on their Mac.
4. Every source file starts with a header comment (what it does / how it connects); keep it accurate when changing a file.

Home dashboard + iOS app for one household. Home Assistant (HA) → C++ backend → SolidJS web + SwiftUI iOS app. Human docs: README.md (German, long — read only the section you need). UI language: German (en via i18n).

## Runtime (prod, this host)
- Docker container `dashboard` (network_mode host, user `nobody`, TZ Europe/Zurich) + `dashboard-tunnel` (cloudflared) → https://dashboard.diegojimenez.ch → 127.0.0.1:8090.
- Deploy code changes: `docker compose --profile tunnel up -d --build` (or `/srv/projekte/update.sh dashboard` = git pull + that).
- `.env` change only: `docker compose up -d` (recreates; `restart` does NOT reload env). Backup .env first to `/srv/projekte/dashboard-backups/`.
- Data: volume `dashboard_dashboard-data` at `/data`: users.json, sessions.json, prefs.json, notifications.json, automations_state.json, collect.db (SQLite, big), backups/YYYY-MM-DD/{collect.db.gz,users.json,prefs.json} (7 days, ~120 MB each; restore: gunzip -c collect.db.gz > collect.db). Inspect: `docker exec dashboard ls /data`.
- Logs: `docker logs dashboard` (prefixes `[Config] [Auth] [HA-WS] [Auto] …`). Health: `GET /healthz`.
- CLI (in container: `docker compose exec dashboard dashboard_backend …`): `--create-admin|--set-password|--set-name <user> "<name>"|--list-users|--list-devices|--revoke-device <id>|--voice-preview|--backup-now|--sleep-pattern [user]|--work-place [user]`.
- Host service `claude-bridge` (systemd, root, 127.0.0.1:8091, `scripts/claude-bridge.py`) runs `claude -p` for the iOS "Claude" tab; reads same .env.
- Host MCP server `todo` (`scripts/todo-mcp.py`, agent guide docs/todo-for-agents.md, registered user-scope in /root/.claude.json; also CLI `add|list|lists`): agents add tasks to HA_TODO_ENTITIES lists. Reads via HA; Todoist creates (with labels) go direct to Todoist API v1 with TODOIST_API_TOKEN (HA's Todoist add_item 404s), shopping list via HA. Bridge always allows `mcp__todo`. Auto tasks: `scripts/todo-sync.py` (exams from Notion via hub /feed/notion + calendar.schule/hausaufgaben) (sync every 3 h, Claude review Sundays; systemd units in deploy/todo-*.{service,timer}, installed in /etc/systemd/system).
- Git: origin github.com:Digi00-wq/dashboard, branch main. `.env` is gitignored.

## Config = env vars only (`.env`, template `.env.example`, parsed in backend/src/config.cpp)
All HA entities are referenced ONLY here, never hardcoded in code. Names shown in UI come live from HA `friendly_name`.
- Lights: `HA_LIGHT_ENTITIES` (comma list; also the whitelist for switching). Current: light.bedroom_middle, light.bedroom_door, light.bedroom_pc.
- Others: HA_PRESENCE/LUX/WEATHER/STEPS/HEART_RATE/BATTERY/ALARM/WAN/DOWNLOAD/UPLOAD/FOCUS_ENTITY, HA_TODO_ENTITIES, HA_MEDIA_ENTITIES, HA_SLEEP_PREFIX, HA_ALEXA_ENTITY/NOTIFY, HA_NOTIFY_TARGET.
- If HA entity IDs are renamed: query `GET $HA_URL/api/states` (Bearer $HA_TOKEN from .env), update .env, `docker compose up -d`. Nothing else stores entity IDs.
- Never print/commit HA_TOKEN, TUNNEL_TOKEN, CLAUDE_BRIDGE_TOKEN, TODOIST_API_TOKEN.

## Architecture
```
HA REST + HA WebSocket(events) ─┐
/proc,/sys (host via /host ro) ─┼─> worker thread ──snapshot(proto Dashboard)──> WebServer (uWebSockets) ──> web / iOS
iOS HomeCollect uploads ────────┘     ↑ CommandQueue (Command from clients)          │ per-user filtered by perms
```
Threads (main.cpp): uWS loop (WebServer), worker (HA poll every POLL_INTERVAL, sys stats, automations, voice), HaEventStream (HA WS → refresh), backup thread. Hand-offs: CommandQueue, AutomationBus, CollectedState, CoverCache, PrefsStore (thread-safe). HomeAssistant class = worker thread only.
Transport fallback (web): WS `/ws` → SSE `/api/events` → poll `/api/snapshot`; commands via WS or `POST /api/command`.

## Code map (lines)
backend/src (C++17, CMake; deps: protobuf, curl, openssl, zlib, libsodium, sqlite3; FetchContent uWebSockets/uSockets, nlohmann_json):
- main.cpp 502 — CLI flags, thread startup, worker loop
- web.cpp 1554 / web.h — all HTTP routes, WS, auth checks, perm filtering
- collector.cpp — HomeCollect SQLite (health, locations, history APIs, work_place() from location history)
- automations.cpp — notifications, lights-idle, briefing, arrive/leave home+work (→ HA sensor.homecollect_<user>_presence + event homecollect_presence), sleep pattern, wake light
- home_assistant.cpp 712 — REST: fill snapshot, light/media/todo commands (rejects lights not in whitelist)
- auth.cpp 385 — users, Argon2id, sessions, rate limit; Perm bitmask in auth.h
- voice.cpp 336 — Alexa Media Player commands + briefing speech
- ha_events.cpp, backup.cpp, prefs.cpp, system_stats.cpp, config.cpp, http_client.cpp; notification_inbox.h, cover_cache.h, automation_bus.h
proto/dashboard.proto — Dashboard snapshot (Lamp{entity_id,name,…}, Weather, Glance, Media, Todoist, Server, Phone, Activity…) + Command (LightCommand, MediaCommand, CompleteTask, Announce, refresh). After edit: `cd frontend && npm run proto` (C++ generated at build).
frontend/src (SolidJS + Vite + TS): App.tsx, connection.ts (transport), auth.ts, api.ts, i18n.ts, format.ts; components/: Lamps, Room, WeatherCard, Tasks, MediaCard, PhoneCard, ServerCard, Glance, Controls, Announce, Admin (user mgmt), AccountMenu, Login. Generated: src/proto/dashboard.ts (don't edit).
ios/ (XcodeGen project.yml, iOS 17, app "HomeCollect", built on Mac): HomeCollect/{Dashboard (native live dashboard), History, Settings, Claude, Briefing, Notifications}, HealthSync, LocationTracker, SyncEngine, APIClient; HomeCollectWidgets (Control Center all-lights toggle); Shared/{LightsAPI, SharedStore, WidgetRefresher}; Fokus-Schutz (Screen Time API, plan docs/ios-focus-plan.md): HomeCollect/Focus (Settings UI, groups, local focus-now), FocusShared/FocusStore (groups+session in App Group, shields), HomeCollectFocusMonitor (DeviceActivity extension). JSON APIs, Bearer device key.

## Auth / perms
Login required. Perms (auth.h): WEATHER LIGHTS ROOM TASKS MEDIA HEALTH SERVER ANNOUNCE COLLECT; admin = all + ADMIN_VIEW. Server filters snapshot + rejects commands per user. Cookie session (web) or device Bearer key (iOS, hash in collect.db). OWNER_USER drives home automations.

## API (web.cpp)
Auth: POST /api/login|logout|me/password, GET /api/me; users (admin): GET/POST /api/users, PUT/DELETE /api/users/:name.
Live: /ws, GET /api/events, /api/snapshot, /api/dashboard (debug JSON), POST /api/command, GET /api/cover/<entity>.
iOS: POST /api/devices/login|logout, POST /api/collect, GET /api/collect/status, GET /api/history/{daily,heartrate,sleep,workouts,locations,places,users}[?user= admin], GET/PUT /api/prefs, POST /api/presence {event: arrive|leave|arrive_work|leave_work, t, source}, GET /api/home (home zone + guessed work zone)|briefing|sleep-pattern, notifications: GET /api/notifications[?after=], /stream (SSE), POST /action|/test. Claude: GET /api/claude/status, POST /api/claude/jobs, GET /api/claude/jobs/:id, POST …/cancel.
Hub approvals (approvals.h, Bearer HUB_APPROVAL_TOKEN, for agent-hub only): POST /api/approvals {title,message,ttl} → push to owner with HUB_APPROVE:/HUB_DENY:<id> buttons (HomeCollect + HA app; HA taps arrive via HaEventStream), GET /api/approvals/:id → pending|approved|denied|expired (in memory only); POST /api/hub/notify {title,message,tag} → plain push to owner (mail triage).
Fokus-Schutz iPhone (focus_phone.h, DATA_DIR/focus_phone.json): PUT /api/focus/phone (owner's device: group names + Screen Time usage levels), GET /api/focus/phone (device or hub), PUT /api/focus/limits (hub: {limits:{group:min},reason,by,replace?} → only named groups change, 0 = none, no policy bounds, every change in limitLog (300); quiet push tag hub-focus, app syncs), PUT /api/focus/release (hub: waiting group removals apply now; phone compares releaseAt with its pending time). Phone reports group changes ("changes", log of 50). Daily limits set by Friday (OpenClaw) via hub tools; agent-hub triage/focus_limits.py = 09:00 baseline fallback (homeserver).

## Presence (home/work)
iOS geofences home (HA zone.home) + work (Collector::work_place, via GET /api/home) and Shortcuts actions (ios/HomeCollect/Shortcuts/PresenceIntents.swift, used with a "joins Wi-Fi Sunrise_1413853 / Sunrise_1413853_5G" automation) -> POST /api/presence -> Automations::presence/work_presence (debounce, home actions) -> HA. CLI check: --work-place [user].
Presence extras (automations.cpp 3b, each a Prefs switch): Echo welcome on arrival (when room sensor sees you), room alarm while away, umbrella on morning leave, homework push evening before school (HA_HOMEWORK_CALENDAR = agent hub feed URL http://192.168.1.127:8100/feed/notion = Notion 'All Tasks' open entries, Bearer HUB_FEED_TOKEN; an HA calendar entity also works; SCHOOL_DAYS=mon,tue), shopping list (HA_SHOPPING_LIST) on leaving work.

## Tablet mode (frontend/src/components/tablet, tablet.ts)
`?mode=tablet` (own manifest start_url) → touch layout: Heute (Briefing.tsx: /api/briefing incl. `events` from BRIEFING_CALENDARS + /api/news), Zuhause (PaperHome/Scenes/MediaStart; PLAY_MEDIA with MEDIA_FAVORITES), Aufgaben (TabletTasks: focus groups by Todoist priority via TODOIST_API_TOKEN, AddTask command → Todoist API or HA todo.add_item), Homelab (backend proxmox.cpp, PVE_URL/PVE_TOKEN read-only), Assistent (/api/claude/*, admin). Styles "paper" (default) / "material", collapsible sidebar, NightMode (+ record mode RecordPlayer.tsx while music plays), Settings page (sidebar account button; per-device options in tablet.ts), swipe with drag + slide animation. update.ts reloads the app when a new bundle is deployed (all modes).
News: scripts/news-brief.py (host, deploy/news-brief.{service,timer} every 30 min, claude -p haiku summary) → DATA_DIR/news.json → GET /api/news.

## Dev
`./scripts/dev-backend.sh` (build+run+watch, uses .env) · `cd frontend && npm run dev` (proxies /ws,/api to :8080) · `npm run build`. No test suite. Keep comments/README style: English code comments, German README.
