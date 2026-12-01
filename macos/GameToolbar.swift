import AppKit
import WebKit

/// Standard title-bar controls stay available in both windowed and full-screen play.
@MainActor final class GameToolbar: NSObject, NSToolbarDelegate, WKScriptMessageHandler {
    private let modeID = NSToolbarItem.Identifier("Phaseform.Mode")
    private let importID = NSToolbarItem.Identifier("Phaseform.Import")
    private let exportID = NSToolbarItem.Identifier("Phaseform.Export")
    private let settingsID = NSToolbarItem.Identifier("Phaseform.Settings")
    private let modes = NSSegmentedControl(labels: ["Play", "Edit"], trackingMode: .selectOne, target: nil, action: nil)
    weak var owner: PlayerWindow?

    func install(on owner: PlayerWindow) {
        self.owner = owner
        modes.target = self
        modes.action = #selector(changeMode)
        modes.selectedSegment = 0
        modes.setWidth(58, forSegment: 0)
        modes.setWidth(58, forSegment: 1)
        modes.setAccessibilityLabel("Game mode")
        modes.setToolTip("Play (⌘1)", forSegment: 0)
        modes.setToolTip("Beatmap editor (⌘2)", forSegment: 1)
        let toolbar = NSToolbar(identifier: "Phaseform.GameToolbar")
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        toolbar.centeredItemIdentifier = modeID
        owner.window.toolbarStyle = .unifiedCompact
        owner.window.toolbar = toolbar
        owner.web.configuration.userContentController.add(self, name: "gameMode")
    }

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [.flexibleSpace, modeID, .flexibleSpace, importID, exportID, settingsID]
    }
    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar)
    }
    func toolbar(_ toolbar: NSToolbar, itemForItemIdentifier id: NSToolbarItem.Identifier,
                 willBeInsertedIntoToolbar flag: Bool) -> NSToolbarItem? {
        let item = NSToolbarItem(itemIdentifier: id)
        switch id {
        case modeID:
            item.label = "Game mode"
            item.view = modes
        case importID, exportID, settingsID:
            let properties: (String, String, Selector)
            switch id {
            case importID: properties = ("Import… (⌘O)", "square.and.arrow.down", #selector(importFile))
            case exportID: properties = ("Export beatmap… (⌘S)", "square.and.arrow.up", #selector(exportFile))
            default: properties = ("Settings… (⌘,)", "slider.horizontal.3", #selector(settings))
            }
            item.label = properties.0
            item.toolTip = properties.0
            item.image = NSImage(systemSymbolName: properties.1, accessibilityDescription: properties.0)
            item.target = self
            item.action = properties.2
        default: return nil
        }
        return item
    }
    @objc private func changeMode() { owner?.command(modes.selectedSegment == 0 ? "playTab" : "editorTab") }
    @objc private func importFile() { owner?.command("importBtn") }
    @objc private func exportFile() { owner?.command("exportBtn") }
    @objc private func settings() { owner?.command("settings") }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url == LocalResources.home,
              let mode = message.body as? String else { return }
        modes.selectedSegment = mode == "practice" ? 0 : 1
    }
}
