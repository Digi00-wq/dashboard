// Fokus-Schutz on the iPhone: data + shield logic shared by the app (HomeCollect/Focus/)
// and the DeviceActivity monitor extension (HomeCollectFocusMonitor/). Compiled into both
// targets (project.yml: sources FocusShared). Groups and the current session live in the
// App Group defaults (SharedStore.defaults), so the extension sees what the app picked.
// Also: daily Screen Time usage levels (threshold events) and the daily limits per group the
// assistant sets on the server (FocusController.sync). Plan: docs/ios-focus-plan.md.

import DeviceActivity
import FamilyControls
import Foundation
import ManagedSettings

/// A named set of apps / categories / sites, picked on the phone with the
/// FamilyActivityPicker. The tokens are opaque: only iOS knows which apps they are.
struct FocusGroup: Codable, Identifiable, Equatable {
    var id = UUID()
    var name: String
    var selection = FamilyActivitySelection()
    /// Blocked during focus blocks.
    var inFocus = true

    var isEmpty: Bool {
        selection.applicationTokens.isEmpty && selection.categoryTokens.isEmpty
            && selection.webDomainTokens.isEmpty
    }

    var itemCount: Int {
        selection.applicationTokens.count + selection.categoryTokens.count
            + selection.webDomainTokens.count
    }
}

/// A running focus block (local "focus now" for now; later also from the server plan).
struct FocusSession: Codable, Equatable {
    var start: Date
    var end: Date
    var reason: String
    /// Group ids blocked in this session.
    var groups: [UUID]
}

extension ManagedSettingsStore.Name {
    /// Only this store is touched by Fokus-Schutz; other restrictions stay as they are.
    static let focus = Self("focus")
}

extension DeviceActivityName {
    /// The local "focus now" block.
    static let focusNow = Self("focus.now")
    /// Whole day, repeating: usage levels + daily limits (events below).
    static let focusDaily = Self("focus.daily")
}

/// One app or website tracked on its own (added in bulk with "track all apps").
/// iOS never tells us its name: `name` is what Diego typed, else "App <number>".
struct TrackedApp: Codable, Identifiable, Equatable {
    var id = UUID()
    var number: Int
    var name = ""
    var app: ApplicationToken?
    var web: WebDomainToken?

    var key: String { "app-" + id.uuidString }
    var label: String {
        let n = name.trimmingCharacters(in: .whitespaces)
        return n.isEmpty ? (web != nil ? "Web \(number)" : "App \(number)") : n
    }
}

/// Usage level reached (from a Screen Time threshold event), uploaded to the server.
struct FocusUsage: Codable, Equatable {
    var date: String   // yyyy-MM-dd
    var key: String    // group UUID or "total"
    var minutes: Int
}

/// Daily event names: "use|<key>|<minutes>" = usage level, "limit|<group UUID>" = limit reached.
enum FocusEvent {
    static let levels = [15, 30, 45, 60, 90, 120, 180, 240, 300]
    /// Single apps: fewer levels, so many apps fit (Apple allows ~20 activities).
    static let appLevels = [15, 30, 60, 120]
    static let appsPerActivity = 10
    static let maxAppActivities = 17
    static var maxApps: Int { appsPerActivity * maxAppActivities }
    static let totalKey = "total"

    static func use(_ key: String, _ minutes: Int) -> DeviceActivityEvent.Name {
        .init("use|\(key)|\(minutes)")
    }
    static func limit(_ id: UUID) -> DeviceActivityEvent.Name { .init("limit|\(id.uuidString)") }
}

enum FocusStore {
    private static let groupsKey = "focus.groups"
    private static let sessionKey = "focus.session"
    private static let trackAllKey = "focus.trackAll"
    private static let limitsKey = "focus.limits"
    private static let hitsKey = "focus.limitHits"
    private static let usageKey = "focus.usage"
    private static let appsKey = "focus.trackedApps"
    private static let restartKey = "focus.restartedAt"
    private static let dataVersionKey = "focus.dataVersion"
    private static var defaults: UserDefaults { SharedStore.defaults }

    static let defaultGroups = [
        FocusGroup(name: "Social"),
        FocusGroup(name: "Videos"),
        FocusGroup(name: "Games"),
    ]

    static var groups: [FocusGroup] {
        get {
            guard let data = defaults.data(forKey: groupsKey),
                  let list = try? JSONDecoder().decode([FocusGroup].self, from: data)
            else { return defaultGroups }
            return list
        }
        set { defaults.set(try? JSONEncoder().encode(newValue), forKey: groupsKey) }
    }

    static var session: FocusSession? {
        get {
            defaults.data(forKey: sessionKey)
                .flatMap { try? JSONDecoder().decode(FocusSession.self, from: $0) }
        }
        set {
            if let newValue { defaults.set(try? JSONEncoder().encode(newValue), forKey: sessionKey) }
            else { defaults.removeObject(forKey: sessionKey) }
        }
    }

    /// All categories, picked once: tracked as "Total" screen time.
    static var trackAll: FamilyActivitySelection {
        get { decode(trackAllKey) ?? FamilyActivitySelection() }
        set { encode(newValue, trackAllKey) }
    }

    /// Daily limits in minutes per group id (from the server, by group name).
    static var limits: [UUID: Int] {
        get { decode(limitsKey) ?? [:] }
        set { encode(newValue, limitsKey) }
    }

    /// Groups whose daily limit was reached today.
    static var limitHits: [UUID] {
        get {
            guard let h: LimitHits = decode(hitsKey), h.date == today() else { return [] }
            return h.groups
        }
        set { encode(LimitHits(date: today(), groups: newValue), hitsKey) }
    }

    /// Usage levels not older than 3 days (uploaded by the app, server keeps the max).
    static var usage: [FocusUsage] {
        get { decode(usageKey) ?? [] }
        set { encode(newValue, usageKey) }
    }

    /// Data from builds before the spurious-event fix is wrong: drop it once.
    /// Returns true when it migrated (the daily monitoring must then be restarted).
    static func migrate() -> Bool {
        guard defaults.integer(forKey: dataVersionKey) < 2 else { return false }
        usage = []
        defaults.set(2, forKey: dataVersionKey)
        return true
    }

    static func recordUsage(key: String, minutes: Int) {
        let d = today()
        let cutoff = today(Date.now.addingTimeInterval(-3 * 86400))
        var list = usage.filter { $0.date >= cutoff }
        if let i = list.firstIndex(where: { $0.date == d && $0.key == key }) {
            list[i].minutes = max(list[i].minutes, minutes)
        } else {
            list.append(FocusUsage(date: d, key: key, minutes: minutes))
        }
        usage = list
    }

    static func today(_ date: Date = .now) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date)
    }

    static var trackedApps: [TrackedApp] {
        get { decode(appsKey) ?? [] }
        set { encode(newValue, appsKey) }
    }

    /// Adds every app / website of `selection` that is not tracked yet. Returns how many were new.
    @discardableResult
    static func addApps(from selection: FamilyActivitySelection) -> Int {
        var list = trackedApps
        let apps = Set(list.compactMap(\.app)), webs = Set(list.compactMap(\.web))
        var next = (list.map(\.number).max() ?? 0) + 1
        var added = 0
        for t in selection.applicationTokens where !apps.contains(t) {
            list.append(TrackedApp(number: next, app: t)); next += 1; added += 1
        }
        for t in selection.webDomainTokens where !webs.contains(t) {
            list.append(TrackedApp(number: next, web: t)); next += 1; added += 1
        }
        trackedApps = list
        return added
    }

    private struct LimitHits: Codable { var date: String; var groups: [UUID] }

    private static func decode<T: Decodable>(_ key: String) -> T? {
        defaults.data(forKey: key).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }
    private static func encode<T: Encodable>(_ value: T, _ key: String) {
        defaults.set(try? JSONEncoder().encode(value), forKey: key)
    }

    // MARK: Shields

    /// Blocks everything in the given groups (replaces what the focus store blocked before).
    static func applyShield(groupIDs: [UUID]) {
        let chosen = groups.filter { groupIDs.contains($0.id) }
        var apps = Set<ApplicationToken>()
        var cats = Set<ActivityCategoryToken>()
        var webs = Set<WebDomainToken>()
        for g in chosen {
            apps.formUnion(g.selection.applicationTokens)
            cats.formUnion(g.selection.categoryTokens)
            webs.formUnion(g.selection.webDomainTokens)
        }
        let store = ManagedSettingsStore(named: .focus)
        store.shield.applications = apps.isEmpty ? nil : apps
        store.shield.applicationCategories = cats.isEmpty ? nil : .specific(cats)
        store.shield.webDomains = webs.isEmpty ? nil : webs
        store.shield.webDomainCategories = cats.isEmpty ? nil : .specific(cats)
    }

    static func clearShield() {
        ManagedSettingsStore(named: .focus).clearAllSettings()
    }

    /// Re-applies or clears the shield to match the stored session + today's used-up limits.
    /// Called by the extension on interval start/end/limit events and by the app when it comes
    /// to the foreground (in case iOS skipped a callback).
    static func reconcile(now: Date = .now) {
        var ids = limitHits
        if let s = session, s.start <= now, now < s.end {
            ids += s.groups
        } else if let s = session, s.end <= now {
            session = nil
        }
        if ids.isEmpty { clearShield() } else { applyShield(groupIDs: Array(Set(ids))) }
    }

    // MARK: Daily monitoring (usage levels + limits)

    /// (Re)starts the daily activity with one event per usage level of every group and of
    /// "total", plus one per limited group. Resets today's limit hits. Counting starts at the
    /// restart (no includesPastActivity: iOS then fires lots of thresholds at once, many wrong),
    /// and events in the first 2 minutes after a restart are ignored (iOS bug: spurious events).
    static func restartDaily() throws {
        var events: [DeviceActivityEvent.Name: DeviceActivityEvent] = [:]
        func event(_ sel: FamilyActivitySelection, _ minutes: Int) -> DeviceActivityEvent {
            let threshold = DateComponents(minute: minutes)
            return DeviceActivityEvent(applications: sel.applicationTokens,
                                       categories: sel.categoryTokens,
                                       webDomains: sel.webDomainTokens, threshold: threshold)
        }
        var tracked: [(String, FamilyActivitySelection)] =
            groups.filter { !$0.isEmpty }.map { ($0.id.uuidString, $0.selection) }
        let all = trackAll
        if !all.categoryTokens.isEmpty || !all.applicationTokens.isEmpty {
            tracked.append((FocusEvent.totalKey, all))
        }
        for (key, sel) in tracked {
            for m in FocusEvent.levels { events[FocusEvent.use(key, m)] = event(sel, m) }
        }
        // Counting restarts now, so today's usage so far (levels already recorded) is credited:
        // limit reached -> blocked at once, else only the remaining minutes are watched.
        let lim = limits
        let today = today()
        let used = Dictionary(usage.filter { $0.date == today }.map { ($0.key, $0.minutes) },
                              uniquingKeysWith: max)
        var hits: [UUID] = []
        for g in groups where !g.isEmpty {
            guard let m = lim[g.id], m > 0 else { continue }
            let rest = m - (used[g.id.uuidString] ?? 0)
            if rest <= 0 { hits.append(g.id) }
            else { events[FocusEvent.limit(g.id)] = event(g.selection, max(rest, 1)) }
        }
        limitHits = hits
        defaults.set(Date.now.timeIntervalSince1970, forKey: restartKey)
        let center = DeviceActivityCenter()
        center.stopMonitoring([.focusDaily])
        reconcile()
        let schedule = DeviceActivitySchedule(
            intervalStart: DateComponents(hour: 0, minute: 0),
            intervalEnd: DateComponents(hour: 23, minute: 59, second: 59),
            repeats: true)
        if !events.isEmpty { try center.startMonitoring(.focusDaily, during: schedule, events: events) }
        try restartApps(schedule: schedule, event: event)
    }

    /// Single tracked apps, split over activities "focus.apps.<n>" (10 apps x 4 levels each).
    private static func restartApps(schedule: DeviceActivitySchedule,
                                    event: (FamilyActivitySelection, Int) -> DeviceActivityEvent) throws {
        let center = DeviceActivityCenter()
        center.stopMonitoring(center.activities.filter { $0.rawValue.hasPrefix("focus.apps.") })
        let apps = Array(trackedApps.prefix(FocusEvent.maxApps))
        for (n, start) in stride(from: 0, to: apps.count, by: FocusEvent.appsPerActivity).enumerated() {
            var events: [DeviceActivityEvent.Name: DeviceActivityEvent] = [:]
            for a in apps[start..<min(start + FocusEvent.appsPerActivity, apps.count)] {
                var sel = FamilyActivitySelection()
                if let t = a.app { sel.applicationTokens = [t] }
                if let t = a.web { sel.webDomainTokens = [t] }
                for m in FocusEvent.appLevels { events[FocusEvent.use(a.key, m)] = event(sel, m) }
            }
            try center.startMonitoring(DeviceActivityName("focus.apps.\(n)"), during: schedule, events: events)
        }
    }

    /// Extension: a threshold event was reached.
    static func handle(event: DeviceActivityEvent.Name) {
        let restarted = defaults.double(forKey: restartKey)
        if Date.now.timeIntervalSince1970 - restarted < 120 { return } // spurious right after start
        let parts = event.rawValue.split(separator: "|").map(String.init)
        if parts.count == 3, parts[0] == "use", let m = Int(parts[2]) {
            recordUsage(key: parts[1], minutes: m)
        } else if parts.count == 2, parts[0] == "limit", let id = UUID(uuidString: parts[1]) {
            if !limitHits.contains(id) { limitHits = limitHits + [id] }
            reconcile()
        }
    }
}
