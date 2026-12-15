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
    @Published private(set) var groups: [FocusGroup] = FocusStore.groups
    @Published private(set) var session: FocusSession? = FocusStore.session
    @Published var lastError: String?
    @Published private(set) var trackAll: FamilyActivitySelection = FocusStore.trackAll
    /// Group name -> minutes, as last received from the server.
    @Published private(set) var limitNames: [String: Int] = [:]
    @Published private(set) var limitReason = ""
    @Published private(set) var lastSync: Date?
    private var syncing = false
    private var loop: Task<Void, Never>?

    /// DeviceActivity rejects intervals shorter than 15 minutes.
    static let durations = [15, 30, 60, 90, 120]

    private init() {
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
        if let i = groups.firstIndex(where: { $0.id == group.id }) { groups[i] = group }
        else { groups.append(group) }
        FocusStore.groups = groups
        if session != nil { FocusStore.reconcile() } // running block picks up the change
        restartDaily()
        Task { await sync() }
    }

    func delete(at offsets: IndexSet) {
        groups.remove(atOffsets: offsets)
        FocusStore.groups = groups
        if session != nil { FocusStore.reconcile() }
        restartDaily()
        Task { await sync() }
    }

    func setTrackAll(_ selection: FamilyActivitySelection) {
        trackAll = selection
        FocusStore.trackAll = selection
        restartDaily()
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
        let names = Dictionary(uniqueKeysWithValues: groups.map { ($0.id.uuidString, $0.name) })
        let usage: [[String: Any]] = FocusStore.usage.compactMap { u in
            let label = u.key == FocusEvent.totalKey ? "Total" : names[u.key]
            guard let label else { return nil }
            return ["date": u.date, "label": label, "minutes": u.minutes]
        }
        let body: [String: Any] = ["groups": groups.map(\.name), "usage": usage]
        do {
            let data = try await api.send("api/focus/phone", method: "PUT",
                                          body: try JSONSerialization.data(withJSONObject: body))
            let doc = (try JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
            let byName = (doc["limits"] as? [String: Int]) ?? [:]
            limitNames = byName
            limitReason = doc["reason"] as? String ?? ""
            var ids: [UUID: Int] = [:]
            for g in groups { if let m = byName[g.name] { ids[g.id] = m } }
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

    var focusGroupIDs: [UUID] { groups.filter { $0.inFocus && !$0.isEmpty }.map(\.id) }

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
        groups = FocusStore.groups
        if authorized && !DeviceActivityCenter().activities.contains(.focusDaily) { restartDaily() }
        startLoop()
        Task { await sync() }
    }
}
