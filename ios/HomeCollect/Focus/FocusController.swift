// Fokus-Schutz in the app: Screen Time permission, editing the groups and starting/stopping
// a local "focus now" block. The block is applied at once (ManagedSettings) and also scheduled
// with DeviceActivity so the monitor extension (HomeCollectFocusMonitor/) lifts it at the end
// even when the app is closed. Shared data/shield code: FocusShared/FocusStore.swift.
// Also syncs with the server (PUT /api/focus/phone): uploads group names + usage levels, gets the
// daily limits the assistant set and restarts the daily monitoring when they change.
// UI: FocusSettingsView.swift. Plan: docs/ios-focus-plan.md.

import DeviceActivity
import FamilyControls
import Foundation

@MainActor
final class FocusController: ObservableObject {
    static let shared = FocusController()

    @Published private(set) var authorized = false
    /// The groups as Diego wants them (UI). Blocking uses FocusStore.groups, which keeps removed
    /// items until midnight (loophole guard, FocusStore.setGroups).
    @Published private(set) var groups: [FocusGroup] = FocusStore.pendingGroups ?? FocusStore.groups
    @Published private(set) var hasPending = FocusStore.pendingGroups != nil
    @Published private(set) var session: FocusSession? = FocusStore.session
    @Published var lastError: String?
    @Published private(set) var trackAll: FamilyActivitySelection = FocusStore.trackAll
    /// Group name -> minutes, as last received from the server.
    @Published private(set) var limitNames: [String: Int] = [:]
    @Published private(set) var limitReason = ""
    @Published private(set) var lastSync: Date?
    @Published private(set) var apps: [TrackedApp] = FocusStore.trackedApps
    /// Today's usage level per key (group UUID, "total", "app-<UUID>").
    @Published private(set) var todayUsage: [String: Int] = [:]
    private var syncing = false
    private var needsRestart = false
    private var loop: Task<Void, Never>?

    /// DeviceActivity rejects intervals shorter than 15 minutes.
    static let durations = [15, 30, 60, 90, 120]

    private init() {
        needsRestart = FocusStore.migrate()
        authorized = AuthorizationCenter.shared.authorizationStatus == .approved
    }

    // MARK: Permission

    func requestAuthorization() async {
        do {
            try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
            lastError = nil
        } catch {
            lastError = error.localizedDescription
        }
        authorized = AuthorizationCenter.shared.authorizationStatus == .approved
        restartDaily()
        Task { await sync() }
    }

    // MARK: Groups

    func save(_ group: FocusGroup) {
        var list = groups
        if let i = list.firstIndex(where: { $0.id == group.id }) { list[i] = group }
        else { list.append(group) }
        apply(list)
    }

    func delete(at offsets: IndexSet) {
        var list = groups
        list.remove(atOffsets: offsets)
        apply(list)
    }

    /// Additions now, removals at midnight. The used minutes stay credited (FocusStore.consumed),
    /// so the restart of the monitoring gives no time back.
    private func apply(_ list: [FocusGroup]) {
        groups = list
        hasPending = FocusStore.setGroups(list)
        if hasPending {
            lastError = String(localized: "Removed apps and websites stay blocked until midnight, then the change applies.")
        }
        FocusStore.reconcile()
        restartDaily()
        Task { await sync() }
    }

    func setTrackAll(_ selection: FamilyActivitySelection) {
        trackAll = selection
        FocusStore.trackAll = selection
        restartDaily()
    }

    // MARK: Single apps

    func addAllApps(_ selection: FamilyActivitySelection) {
        let added = FocusStore.addApps(from: selection)
        apps = FocusStore.trackedApps
        if apps.count > FocusEvent.maxApps {
            lastError = String(localized: "Only the first \(FocusEvent.maxApps) apps can be tracked on their own.")
        }
        if added > 0 { restartDaily() }
    }

    func rename(_ app: TrackedApp, to name: String) {
        guard let i = apps.firstIndex(where: { $0.id == app.id }) else { return }
        apps[i].name = String(name.prefix(40))
        FocusStore.trackedApps = apps
    }

    func removeApps(_ ids: Set<UUID>) {
        apps.removeAll { ids.contains($0.id) }
        FocusStore.trackedApps = apps
        restartDaily()
    }

    private func loadUsage() {
        let today = FocusStore.today()
        todayUsage = Dictionary(FocusStore.usage.filter { $0.date == today }.map { ($0.key, $0.minutes) },
                                uniquingKeysWith: max)
    }

    private func restartDaily() {
        guard authorized else { return }
        do { try FocusStore.restartDaily() } catch { lastError = error.localizedDescription }
    }

    // MARK: Server sync (usage up, limits down)

    /// Every 15 min while the app runs (KeepAlive keeps it alive), plus foreground,
    /// a "hub-focus" notification and group changes.
    func startLoop() {
        guard loop == nil else { return }
        loop = Task { [weak self] in
            while !Task.isCancelled {
                await self?.sync()
                try? await Task.sleep(for: .seconds(15 * 60))
            }
        }
    }

    func sync() async {
        guard authorized, !syncing, let api = SyncEngine.shared.apiClient else { return }
        syncing = true
        defer { syncing = false }
        let effective = FocusStore.groups
        var names = Dictionary(uniqueKeysWithValues: effective.map { ($0.id.uuidString, $0.name) })
        for a in apps { names[a.key] = a.label }
        loadUsage()
        var usage: [[String: Any]] = FocusStore.usage.compactMap { u in
            let label = u.key == FocusEvent.totalKey ? "Total" : names[u.key]
            guard let label else { return nil }
            return ["date": u.date, "label": label, "minutes": u.minutes]
        }
        // Limited groups: the fine counter (survives restarts), so the server never shows less
        // than what the block is based on.
        let today = FocusStore.today()
        for g in effective where (FocusStore.limits[g.id] ?? 0) > 0 {
            let m = FocusStore.consumed(g.id)
            if m > 0 { usage.append(["date": today, "label": g.name, "minutes": m]) }
        }
        let changes = FocusStore.groupChanges
        var body: [String: Any] = ["groups": effective.map(\.name), "usage": usage]
        if !changes.isEmpty {
            body["changes"] = changes.map {
                ["t": $0.t, "group": $0.group, "action": $0.action, "added": $0.added, "removed": $0.removed,
                 "addedNames": $0.addedNames, "removedNames": $0.removedNames]
            }
        }
        do {
            let data = try await api.send("api/focus/phone", method: "PUT",
                                          body: try JSONSerialization.data(withJSONObject: body))
            let doc = (try JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
            if !changes.isEmpty {  // uploaded; keep changes made meanwhile
                FocusStore.groupChanges = Array(FocusStore.groupChanges.dropFirst(changes.count))
            }
            if let rel = doc["releaseAt"] as? Double, FocusStore.applyRelease(at: rel) {
                groups = FocusStore.groups
                hasPending = false
                restartDaily()
            }
            let byName = (doc["limits"] as? [String: Int]) ?? [:]
            limitNames = byName
            limitReason = doc["reason"] as? String ?? ""
            var ids: [UUID: Int] = [:]
            for g in effective { if let m = byName[g.name] { ids[g.id] = m } }
            if ids != FocusStore.limits {
                FocusStore.limits = ids
                restartDaily()
            }
            lastSync = .now
        } catch {
            // Offline or server down: try again on the next round.
        }
    }

    // MARK: Session

    var focusGroupIDs: [UUID] { FocusStore.groups.filter { $0.inFocus && !$0.isEmpty }.map(\.id) }

    func startNow(minutes: Int, reason: String = "Fokus") {
        let ids = focusGroupIDs
        guard !ids.isEmpty else {
            lastError = String(localized: "Pick apps for at least one group first.")
            return
        }
        let start = Date.now
        let end = start.addingTimeInterval(TimeInterval(max(minutes, 15) * 60))
        let s = FocusSession(start: start, end: end, reason: reason, groups: ids)
        FocusStore.session = s
        FocusStore.applyShield(groupIDs: ids)

        let cal = Calendar.current
        let parts: Set<Calendar.Component> = [.year, .month, .day, .hour, .minute, .second]
        let schedule = DeviceActivitySchedule(
            intervalStart: cal.dateComponents(parts, from: start),
            intervalEnd: cal.dateComponents(parts, from: end),
            repeats: false)
        let center = DeviceActivityCenter()
        center.stopMonitoring([.focusNow])
        do {
            try center.startMonitoring(.focusNow, during: schedule)
            lastError = nil
        } catch {
            // Shield is on, but nothing will lift it in the background:
            // the app clears it on the next foreground after `end` (refresh()).
            lastError = error.localizedDescription
        }
        session = s
    }

    func stop() {
        DeviceActivityCenter().stopMonitoring([.focusNow])
        FocusStore.session = nil
        FocusStore.clearShield()
        session = nil
    }

    /// Foreground: pick up changes from the extension and fix a missed interval end.
    func refresh() {
        authorized = AuthorizationCenter.shared.authorizationStatus == .approved
        FocusStore.reconcile()
        session = FocusStore.session
        if FocusStore.applyPendingIfDue() { needsRestart = true } // yesterday's removals apply now
        groups = FocusStore.pendingGroups ?? FocusStore.groups
        hasPending = FocusStore.pendingGroups != nil
        apps = FocusStore.trackedApps
        loadUsage()
        if authorized && (needsRestart || !DeviceActivityCenter().activities.contains(.focusDaily)) {
            needsRestart = false
            restartDaily()
        }
        startLoop()
        Task { await sync() }
    }
}
