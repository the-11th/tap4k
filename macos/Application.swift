import AppKit
import WebKit

@MainActor
final class Application: NSObject, NSApplicationDelegate, WKScriptMessageHandler {
    private var player: PlayerWindow!
    private var menuKeys: [String: (NSMenuItem, String)] = [:]
    private var canTerminate = false
    private var savingForQuit = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        let root = Bundle.main.resourceURL!.appendingPathComponent("Studio", isDirectory: true)
        player = PlayerWindow(resources: root)
        player.onCloseRequest = { [weak self] in self?.saveAndQuit(NSApp) }
        let bar = NSMenu()
        func menu(_ name: String) -> NSMenu {
            let parent = NSMenuItem()
            let child = NSMenu(title: name)
            parent.submenu = child
            bar.addItem(parent)
            return child
        }
        let app = menu("Tap4K")
        app.addItem(
            withTitle: "About Tap4K", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
            keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Settings", action: #selector(settings), keyEquivalent: ",").target = self
        app.addItem(.separator())
        app.addItem(
            withTitle: "Quit Tap4K", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = menu("File")
        file.addItem(withTitle: "Import", action: #selector(openChart), keyEquivalent: "o").target = self
        file.addItem(withTitle: "Export Beatmap", action: #selector(exportChart), keyEquivalent: "s").target =
            self
        file.addItem(
            withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = menu("Edit")
        for (name, action, key) in [
            ("Cut", "cut:", "x"), ("Copy", "copy:", "c"), ("Paste", "paste:", "v"),
            ("Select All", "selectAll:", "a"),
        ] {
            if key == "c" || key == "v" {
                edit.addItem(withTitle: name, action: #selector(patternCommand(_:)), keyEquivalent: key)
                    .target = self
            } else {
                edit.addItem(withTitle: name, action: NSSelectorFromString(action), keyEquivalent: key)
            }
        }
        let mirror = edit.addItem(
            withTitle: "Paste Mirrored", action: #selector(patternCommand(_:)), keyEquivalent: "v")
        mirror.target = self
        mirror.keyEquivalentModifierMask = [.command, .shift]
        let view = menu("View")
        view.addItem(withTitle: "Song Select", action: #selector(songSelect), keyEquivalent: "0").target =
            self
        view.addItem(withTitle: "Play", action: #selector(playMode), keyEquivalent: "1").target = self
        view.addItem(withTitle: "Edit", action: #selector(editMode), keyEquivalent: "2").target = self
        view.addItem(.separator())
        let full = view.addItem(
            withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)),
            keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.control, .command]
        for (id, item) in [
            ("settings", app.item(withTitle: "Settings")), ("importBtn", file.item(withTitle: "Import")),
            ("exportBtn", file.item(withTitle: "Export Beatmap")),
            ("copyPattern", edit.item(withTitle: "Copy")),
            ("pastePattern", edit.item(withTitle: "Paste")), ("pasteMirror", mirror),
            ("dockSongs", view.item(withTitle: "Song Select")), ("dockPlay", view.item(withTitle: "Play")),
            ("dockEdit", view.item(withTitle: "Edit")), ("fullscreen", full),
        ] {
            if let item { menuKeys[id] = (item, item.keyEquivalent) }
        }
        player.web.configuration.userContentController.add(self, name: "shortcuts")
        NSApp.mainMenu = bar
        player.open()
        NSApp.activate(ignoringOtherApps: true)
    }
    // A changed binding is handled by the chart's key dispatcher. Release the
    // original menu equivalent so it can be recorded or assigned elsewhere.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url == LocalResources.home else {
            return
        }
        if message.body as? String == "fullscreen" {
            player.window.toggleFullScreen(nil)
        } else if let enabled = message.body as? [String] {
            for (id, (item, key)) in menuKeys {
                let equivalent = enabled.contains(id) ? key : ""
                if item.keyEquivalent != equivalent { item.keyEquivalent = equivalent }
            }
        }
    }
    @objc private func patternCommand(_ sender: NSMenuItem) {
        let copy = sender === menuKeys["copyPattern"]?.0
        let mirror = sender === menuKeys["pasteMirror"]?.0
        let action = copy ? "copyPattern" : (mirror ? "pasteMirror" : "pastePattern")
        func textCommand() {
            if !mirror {
                NSApp.sendAction(NSSelectorFromString(copy ? "copy:" : "paste:"), to: nil, from: sender)
            }
        }
        guard player.window.isKeyWindow else {
            textCommand()
            return
        }
        player.web.evaluateJavaScript("window.tap4kPatternAction?.('\(action)')") { result, _ in
            if result as? Bool != true { textCommand() }
        }
    }
    @objc func songSelect() { player.command("dockSongs") }
    @objc func playMode() { player.command("dockPlay") }
    @objc func editMode() { player.command("dockEdit") }
    @objc func settings() { player.command("settings") }
    @objc func openChart() { player.command("importBtn") }
    @objc func exportChart() { player.command("exportBtn") }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        player?.reveal()
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard player != nil, !canTerminate else { return .terminateNow }
        saveAndQuit(sender)
        // A WebKit save needs the normal AppKit event loop to deliver its reply.
        return .terminateCancel
    }

    private func saveAndQuit(_ sender: NSApplication) {
        guard !savingForQuit else { return }
        savingForQuit = true
        Task {
            do {
                _ = try await player.web.callAsyncJavaScript(
                    "if (window.tap4kSaveBeforeQuit) await window.tap4kSaveBeforeQuit(); return true",
                    arguments: [:], in: nil, contentWorld: .page)
            } catch {
                let alert = NSAlert(error: error)
                alert.messageText = "The session could not be saved."
                alert.addButton(withTitle: "Return to Tap4K")
                alert.addButton(withTitle: "Quit Anyway")
                player.reveal()
                let choice = await alert.beginSheetModal(for: player.window)
                guard choice == .alertSecondButtonReturn else {
                    savingForQuit = false
                    return
                }
            }
            canTerminate = true
            sender.terminate(nil)
        }
    }
}
