# Plan: Fokus-Schutz on iPhone (HomeCollect)

Limits (2026-12-19): Friday (OpenClaw) sets them via hub focus_phone_baseline/limits (per group, logged); homeserver 09:00 fallback applies the baseline if nobody did.
Loophole guards (2026-12-19): used minutes per limited group survive restarts (FocusStore.consumed, progress events every ~5 min), group changes that unblock something wait until midnight (setGroups/applyPendingIfDue).
Status (2026-12-15): step 1 built into the app (always on; signed with the paid team of Diego's mother, IDs ch.diegojimenez.*). Single apps: "Alle Apps erfassen" (picker includeEntireCategory) tracks every app/site on its own (4 levels, 10 apps per activity, max 170), names typed by Diego, else "App n". Daily limits + usage built (2026-12-15): app tracks levels per group + total, syncs with /api/focus/phone, hub tools focus_phone_usage/limits, VM job focus-limits (06:38, one haiku call, Discord DM). Todoist blocks on the phone (step 2) still open.
Goal: the same Fokus-Schutz as on the PCs (agent-hub/hub/focus.py). While a time-blocked Todoist
task or an agent session (focus_start) is running, distracting apps and sites on the iPhone are blocked.
Also add rough usage data so the hub can suggest what to block.

## Apple limits (these shape the design)
- Screen Time API = FamilyControls (permission + app picker), ManagedSettings (block screens),
  DeviceActivity (time windows + usage thresholds). Individual authorization (iOS 16+) works for your own phone.
- Apps and sites come only as opaque tokens from the FamilyActivityPicker. The app itself
  never learns the names, and the server can't either. So the hub can't say "block TikTok".
  It can only say "block group Social". Diego builds and names the groups on the phone.
- Usage per app (names + minutes) can only be shown inside a DeviceActivityReport extension.
  That extension is sandboxed: no network and no way to send data out. The hub can't read Screen Time.
  Workaround: threshold events (see Usage). Or Diego sends a Screen Time screenshot and Claude reads it.
- Entitlement `com.apple.developer.family-controls`: development builds from Xcode work.
  TestFlight/App Store would need Apple's approval for distribution. That's not needed for us.
- No APNs in HomeCollect (notifications = SSE + catch-up). So the phone can't be woken up
  instantly. Todoist blocks get scheduled ahead of time, see Sync.

## iOS (built on the Mac)
1. project.yml
   - HomeCollect: add the family-controls entitlement.
   - New target `HomeCollectFocusMonitor` (app-extension, DeviceActivityMonitor, App Group + entitlement).
   - Optional `HomeCollectShield` (ShieldConfiguration): text "Fokus bis 18:00 – <Aufgabe>".
2. `HomeCollect/Focus/` (new)
   - FocusAuth: `AuthorizationCenter.shared.requestAuthorization(for: .individual)`.
   - FocusGroups: groups `{name, FamilyActivitySelection}` (Codable) in the App Group (SharedStore).
     Default groups: "Social", "Videos", "Games". "Fokus" = the groups that are active during a focus block.
   - FocusSettingsView (in Settings): permission, edit groups with the picker, status
     (active until / reason), list of today's scheduled blocks.
   - FocusScheduler: plan from the server → `DeviceActivityCenter.startMonitoring` per block
     (name `focus-<id>`, start/end, no repeat). Remove old blocks first. Apple caps this at ~20 activities.
3. Monitor extension
   - `intervalDidStart` → read groups from the App Group → `ManagedSettingsStore(named: .focus)`:
     `shield.applications`, `shield.applicationCategories`, `shield.webDomains`.
   - `intervalDidEnd` → clear the store (only the named store; manual blocks stay).
   - `eventDidReachThreshold` → append the usage event to the App Group outbox (see Usage).
   - Daily limits: "block group X after N min/day" = threshold event → shield until midnight.

## Server
- Hub (agent-hub/hub/focus.py): already computes the windows. New: publish `phone_plan()`:
  `{active, until, reason, session, blocks:[{id,start,end,groups,title}]}` for today + tomorrow
  (Todoist tasks with time+duration; agent session as its own block).
- Dashboard backend: `GET /api/focus/plan` (device key; proxies or caches the hub plan),
  `POST /api/focus/usage` (threshold events), `GET /api/focus/usage` for the hub.
- Hub tools:
  - `focus_phone_block(group, minutes)` → one-off block (agent session for the phone).
    Unblock / ending early → approvals.require (same as on the PC).
  - `focus_usage(days)` → usage per group/app from the threshold events → basis for suggestions.
  - `focus_status` additionally shows the phone: last sync, scheduled blocks.

## Sync (no APNs)
- Pull the plan on app start, in the BG refresh (`homecollect.refresh`) and on the SSE event `focus_changed`.
- Todoist blocks are scheduled ahead of time → they run on time even if the app is closed/offline.
- Ad-hoc agent session (focus_start / focus_phone_block): the server also sends a notification
  "Fokus gestartet – tippen" (deep link `homecollect://focus`). Tapping it opens the app → schedule.
  Otherwise the next BG refresh picks it up (can take a while). Known gap, accepted for now.

## Usage (instead of reading Screen Time)
- All iOS categories automatically (no picking needed), plus per group, plus for single apps Diego picks and names ("TikTok"): DeviceActivityEvents with
  daily thresholds of 15/30/60/120 min. Each event that is reached → `{date, label, minutes}` → server.
- Result: e.g. "Social 2h+ yesterday, TikTok 60+ min". Enough for suggestions ("block Social
  from 21:00 on weekdays") without Apple handing out names.
- Detailed analysis on request: Screen Time screenshot to Claude (Discord/Telegram), Claude reads it.

## Order
1. iOS: auth + groups + manual "Fokus jetzt 30 min" (local only) → test that the block screen works.
2. Server plan endpoint + scheduler → Todoist blocks also on the phone.
3. Hub tools focus_phone_block / status, notification deep link.
4. Usage thresholds + focus_usage.
