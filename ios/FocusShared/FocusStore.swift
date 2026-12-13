// Fokus-Schutz on the iPhone: data + shield logic shared by the app (HomeCollect/Focus/)
// and the DeviceActivity monitor extension (HomeCollectFocusMonitor/). Compiled into both
// targets (project.yml: sources FocusShared). Groups and the current session live in the
// App Group defaults (SharedStore.defaults), so the extension sees what the app picked.
// Plan: docs/ios-focus-plan.md.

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
}

enum FocusStore {
    private static let groupsKey = "focus.groups"
    private static let sessionKey = "focus.session"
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

    /// Re-applies or clears the shield to match the stored session. Called by the
    /// extension on interval start/end and by the app when it comes to the foreground
    /// (in case iOS skipped an interval callback).
    static func reconcile(now: Date = .now) {
        if let s = session, s.start <= now, now < s.end {
            applyShield(groupIDs: s.groups)
        } else {
            if let s = session, s.end <= now { session = nil }
            clearShield()
        }
    }
}
