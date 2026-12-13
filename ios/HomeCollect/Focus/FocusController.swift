// Fokus-Schutz in the app: Screen Time permission, editing the groups and starting/stopping
// a local "focus now" block. The block is applied at once (ManagedSettings) and also scheduled
// with DeviceActivity so the monitor extension (HomeCollectFocusMonitor/) lifts it at the end
// even when the app is closed. Shared data/shield code: FocusShared/FocusStore.swift.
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
    }

    // MARK: Groups

    func save(_ group: FocusGroup) {
        if let i = groups.firstIndex(where: { $0.id == group.id }) { groups[i] = group }
        else { groups.append(group) }
        FocusStore.groups = groups
        if session != nil { FocusStore.reconcile() } // running block picks up the change
    }

    func delete(at offsets: IndexSet) {
        groups.remove(atOffsets: offsets)
        FocusStore.groups = groups
        if session != nil { FocusStore.reconcile() }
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
    }
}
