// Settings > Fokus-Schutz: Screen Time permission, the app groups (picked with Apple's
// FamilyActivityPicker; names of the picked apps are only shown by iOS, the app can't read
// them), a manual "focus now" block, today's limits from the server and the "total" tracking. Logic: FocusController.swift. Opened from SettingsView.

import FamilyControls
import ManagedSettings
import SwiftUI

struct FocusSettingsView: View {
    @ObservedObject private var focus = FocusController.shared
    @State private var editing: FocusGroup?
    @State private var minutes = 30
    @State private var confirmStop = false
    @State private var pickingTotal = false
    @State private var totalSelection = FamilyActivitySelection()

    var body: some View {
        Form {
            if !focus.authorized {
                permissionSection
            } else {
                statusSection
                limitsSection
                groupsSection
                trackingSection
            }
        }
        .navigationTitle("Fokus-Schutz")
        .onAppear {
            focus.refresh()
            totalSelection = focus.trackAll
        }
        .familyActivityPicker(isPresented: $pickingTotal, selection: $totalSelection)
        .onChange(of: pickingTotal) { _, open in
            if !open { focus.setTrackAll(totalSelection) }
        }
        .sheet(item: $editing) { group in
            NavigationStack {
                FocusGroupEditor(group: group) { focus.save($0) }
            }
        }
        .confirmationDialog("End focus early?", isPresented: $confirmStop, titleVisibility: .visible) {
            Button("End focus", role: .destructive) { focus.stop() }
        }
        .alert("Fokus-Schutz", isPresented: Binding(
            get: { focus.lastError != nil },
            set: { if !$0 { focus.lastError = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(focus.lastError ?? "")
        }
    }

    private var permissionSection: some View {
        Section {
            Button("Allow Screen Time access") {
                Task { await focus.requestAuthorization() }
            }
        } footer: {
            Text("HomeCollect needs Screen Time access to block apps and websites during focus blocks. Apple does not show the app which apps you pick or how long you use them.")
        }
    }

    private var statusSection: some View {
        Section {
            if let s = focus.session, s.end > .now {
                LabeledContent("Active until") {
                    Text(s.end, style: .time)
                }
                LabeledContent("Reason", value: s.reason)
                Button("End focus", role: .destructive) { confirmStop = true }
            } else {
                Picker("Duration", selection: $minutes) {
                    ForEach(FocusController.durations, id: \.self) { m in
                        Text("\(m) min").tag(m)
                    }
                }
                Button("Start focus now") { focus.startNow(minutes: minutes) }
                    .disabled(focus.focusGroupIDs.isEmpty)
            }
        } header: {
            Text("Status")
        } footer: {
            Text("Blocks all groups marked \"In focus\".")
        }
    }

    private var limitsSection: some View {
        Section {
            if focus.limitNames.isEmpty {
                Text("No limits today")
                    .foregroundStyle(.secondary)
            } else {
                ForEach(focus.limitNames.sorted(by: { $0.key < $1.key }), id: \.key) { name, minutes in
                    LabeledContent(name) { Text("\(minutes) min") }
                }
            }
            if !focus.limitReason.isEmpty {
                Text(focus.limitReason).font(.footnote).foregroundStyle(.secondary)
            }
        } header: {
            Text("Daily limits")
        } footer: {
            Text("Set by the assistant every morning. When a group's time is used up, it stays blocked until midnight.")
        }
    }

    private var trackingSection: some View {
        Section {
            Button("Choose all categories") { pickingTotal = true }
            LabeledContent("Tracked") {
                Text("\(focus.trackAll.categoryTokens.count + focus.trackAll.applicationTokens.count) items")
            }
            if let last = focus.lastSync {
                LabeledContent("Last sync") { Text(last, style: .relative) }
            }
        } header: {
            Text("Total screen time")
        } footer: {
            Text("Tick all categories once so the assistant also sees your total screen time. Apple only reports levels (15, 30, 60 min ...), not exact times or app names.")
        }
    }

    private var groupsSection: some View {
        Section {
            ForEach(focus.groups) { group in
                Button {
                    editing = group
                } label: {
                    LabeledContent {
                        if group.isEmpty {
                            Text("Empty")
                        } else {
                            Text("\(group.itemCount) items")
                        }
                    } label: {
                        Label(group.name,
                              systemImage: group.inFocus ? "moon.fill" : "moon")
                    }
                }
                .foregroundStyle(.primary)
            }
            .onDelete { focus.delete(at: $0) }
            Button {
                editing = FocusGroup(name: "")
            } label: {
                Label("New group", systemImage: "plus")
            }
        } header: {
            Text("Groups")
        } footer: {
            Text("The assistant can only see the group names, not which apps are in them.")
        }
    }
}

/// Name, "in focus" switch and the Apple app picker for one group.
private struct FocusGroupEditor: View {
    @Environment(\.dismiss) private var dismiss
    @State var group: FocusGroup
    let onSave: (FocusGroup) -> Void
    @State private var picking = false

    var body: some View {
        Form {
            Section {
                TextField("Name", text: $group.name)
                Toggle("In focus", isOn: $group.inFocus)
            }
            Section {
                Button("Choose apps and websites") { picking = true }
                ForEach(Array(group.selection.categoryTokens), id: \.self) { Label($0) }
                ForEach(Array(group.selection.applicationTokens), id: \.self) { Label($0) }
                ForEach(Array(group.selection.webDomainTokens), id: \.self) { Label($0) }
            } header: {
                Text("Blocked")
            }
        }
        .navigationTitle(group.name.isEmpty ? String(localized: "New group") : group.name)
        .navigationBarTitleDisplayMode(.inline)
        .familyActivityPicker(isPresented: $picking, selection: $group.selection)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Cancel") { dismiss() }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button("Save") {
                    onSave(group)
                    dismiss()
                }
                .disabled(group.name.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
    }
}
