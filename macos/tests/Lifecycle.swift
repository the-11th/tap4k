import AppKit
import WebKit

/// Exercises AppKit's real close and termination paths on a separate test library.
@MainActor func runLifecycleChecks(_ app: NSApplication) {
    let delegate = Application()
    app.setActivationPolicy(.regular)
    app.delegate = delegate
    DispatchQueue.global().asyncAfter(deadline: .now() + 30) {
        fputs("The app did not finish its close and quit workflow.\n", stderr)
        exit(1)
    }
    Task {
        do {
            func waitUntil(_ ready: () async throws -> Bool) async throws {
                for _ in 0..<150 {
                    if try await ready() { return }
                    try await Task.sleep(nanoseconds: 50_000_000)
                }
                throw NSError(domain: "Lifecycle check", code: 1)
            }
            try await waitUntil { app.windows.contains { $0.contentView is WKWebView } }
            let window = app.windows.first { $0.contentView is WKWebView }!
            let web = window.contentView as! WKWebView
            func js(_ source: String) async throws -> Bool {
                try await web.evaluateJavaScript(source) as? Bool == true
            }
            try await waitUntil { try await js("!!document.body?.classList.contains('selecting')") }
            _ = try await js("""
                window.originalQuitSave = window.tap4kSaveBeforeQuit;
                window.quitAttempts = 0;
                window.tap4kSaveBeforeQuit = async () => {
                    window.quitAttempts++;
                    await new Promise(resolve => setTimeout(resolve, 100));
                    throw Error('Deliberate save failure');
                }; true
                """)
            window.orderOut(nil)
            _ = delegate.applicationShouldHandleReopen(app, hasVisibleWindows:false)
            guard window.isVisible else { throw NSError(domain:"Window did not reopen",code:2) }
            window.performClose(nil)
            app.terminate(nil)
            try await waitUntil { window.attachedSheet != nil }
            guard window.isVisible, try await js("window.quitAttempts === 1") else {
                throw NSError(domain:"Close hid the editor or started multiple saves",code:3)
            }
            @MainActor func returnButton(_ view: NSView) -> NSButton? {
                if let button = view as? NSButton, button.title == "Return to Tap4K" { return button }
                return view.subviews.lazy.compactMap { returnButton($0) }.first
            }
            guard let button = returnButton(window.attachedSheet!.contentView!) else {
                throw NSError(domain:"Missing return button",code:4)
            }
            button.performClick(nil)
            try await waitUntil { window.attachedSheet == nil }
            _ = try await js("window.tap4kSaveBeforeQuit = window.originalQuitSave; true")
            print("Verified reopen, close with a pending save, duplicate quit requests and return after a failed save.")
            app.terminate(nil)
        } catch {
            fputs("Lifecycle check failed: \(error)\n", stderr)
            exit(1)
        }
    }
    withExtendedLifetime(delegate) { app.run() }
}
