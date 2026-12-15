// DeviceActivity monitor extension for Fokus-Schutz. iOS wakes it when a scheduled
// focus interval starts or ends (also while HomeCollect is not running) and it turns the
// shield on/off via FocusStore (FocusShared/). Daily activity: usage levels are recorded and a
// used-up limit blocks its group until midnight (FocusStore.handle). Registered in project.yml as target
// HomeCollectFocusMonitor (NSExtensionPrincipalClass = FocusMonitor).

import DeviceActivity
import Foundation

final class FocusMonitor: DeviceActivityMonitor {
    override func intervalDidStart(for activity: DeviceActivityName) {
        super.intervalDidStart(for: activity)
        FocusStore.reconcile()
    }

    override func eventDidReachThreshold(_ event: DeviceActivityEvent.Name,
                                         activity: DeviceActivityName) {
        super.eventDidReachThreshold(event, activity: activity)
        FocusStore.handle(event: event)
    }

    override func intervalDidEnd(for activity: DeviceActivityName) {
        super.intervalDidEnd(for: activity)
        // The session may already be over (end reached) or replaced by a new one.
        FocusStore.reconcile(now: .now.addingTimeInterval(1))
    }
}
