import AppKit
import CoreAudio
import QuartzCore
import UniformTypeIdentifiers
import WebKit

// WKUserContentController retains handlers; keep the window ownership one-way.
@MainActor private final class DisplayClockHandler: NSObject, WKScriptMessageHandler {
    weak var owner: PlayerWindow?
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url == LocalResources.home,
            let active = message.body as? Bool
        else { return }
        owner?.requestDisplayClock(active)
    }
}

@MainActor
class PlayerWindow: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, NSWindowDelegate {
    var onCloseRequest: (() -> Void)?
    let window: NSWindow
    let web: WKWebView
    let reviewer: BeatmapReviewer
    private var displayLink: CADisplayLink?
    private var wantsDisplayClock = false
    private var frameInFlight = false
    private var outputAddress = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyDefaultOutputDevice,
        mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    private var outputListener: AudioObjectPropertyListenerBlock?
    private var saves: [ObjectIdentifier: (staged: URL, destination: URL)] = [:]

    init(resources: URL, store: WKWebsiteDataStore? = nil, reviewer: BeatmapReviewer? = nil) {
        self.reviewer = reviewer ?? BeatmapReviewer()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = store ?? .default()
        config.userContentController.addScriptMessageHandler(
            LocalBeatmaps(store: config.websiteDataStore), contentWorld: .page, name: "localBeatmaps")
        config.mediaTypesRequiringUserActionForPlayback = []
        config.setURLSchemeHandler(LocalResources(root: resources), forURLScheme: LocalResources.scheme)
        web = WKWebView(frame: .zero, configuration: config)
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1120, height: 760),
            styleMask: [.titled, .closable, .resizable, .miniaturizable],
            backing: .buffered, defer: false)
        super.init()
        let clockHandler = DisplayClockHandler()
        clockHandler.owner = self
        web.configuration.userContentController.add(clockHandler, name: "displayClock")
        self.reviewer.window = window
        web.configuration.userContentController.addScriptMessageHandler(
            self.reviewer, contentWorld: .page, name: "beatmapReview")
        window.delegate = self
        web.navigationDelegate = self
        web.uiDelegate = self
        window.title = "Tap4K"
        window.minSize = NSSize(width: 660, height: 470)
        window.appearance = NSAppearance(named: .darkAqua)
        window.isReleasedWhenClosed = false
        window.collectionBehavior = [.fullScreenPrimary]
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("Tap4K.MainWindow")
        let listener: AudioObjectPropertyListenerBlock = { [weak self] _, _ in
            Task { @MainActor in self?.audioRouteChanged() }
        }
        if AudioObjectAddPropertyListenerBlock(
            AudioObjectID(kAudioObjectSystemObject), &outputAddress,
            .main, listener) == noErr
        {
            outputListener = listener
        }
        // The display can sleep for hours while the Mac itself stays awake.
        for event in [NSWorkspace.didWakeNotification, NSWorkspace.screensDidWakeNotification] {
            NSWorkspace.shared.notificationCenter.addObserver(
                self, selector: #selector(audioRouteChanged),
                name: event, object: nil)
        }
    }

    @objc private func audioRouteChanged() {
        // A single wake often reports both notifications and a device change.
        // Rebuild once, after Core Audio finishes choosing the default device.
        NSObject.cancelPreviousPerformRequests(
            withTarget: self, selector: #selector(refreshAudio), object: nil)
        perform(#selector(refreshAudio), with: nil, afterDelay: 0.2, inModes: [.common])
    }

    @objc private func refreshAudio() {
        web.evaluateJavaScript("window.dispatchEvent(new Event('tap4kaudioroutechange')); true")
    }

    deinit {
        NSWorkspace.shared.notificationCenter.removeObserver(self)
        if let outputListener {
            AudioObjectRemovePropertyListenerBlock(
                AudioObjectID(kAudioObjectSystemObject), &outputAddress,
                .main, outputListener)
        }
    }

    func reveal() {
        if window.isMiniaturized { window.deminiaturize(nil) }
        NSApp.unhide(nil)
        window.makeKeyAndOrderFront(nil)
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        guard let onCloseRequest else { return true }
        onCloseRequest()
        return false
    }

    func open() {
        reveal()
        window.makeFirstResponder(web)
        web.load(URLRequest(url: LocalResources.home))
    }

    fileprivate func requestDisplayClock(_ active: Bool) {
        wantsDisplayClock = active
        updateDisplayClock()
    }

    private func updateDisplayClock() {
        guard wantsDisplayClock, window.occlusionState.contains(.visible), !window.isMiniaturized,
            let screen = window.screen
        else {
            displayLink?.invalidate()
            displayLink = nil
            return
        }
        if displayLink == nil {
            let link = web.displayLink(target: self, selector: #selector(displayFrame(_:)))
            displayLink = link
            link.add(to: .main, forMode: .common)
        }
        let maxRate = Float(max(1, screen.maximumFramesPerSecond))
        displayLink?.preferredFrameRateRange = CAFrameRateRange(
            minimum: maxRate,
            maximum: maxRate, preferred: maxRate)
    }

    @objc private func displayFrame(_ sender: CADisplayLink) {
        guard !frameInFlight, displayLink != nil else { return }
        frameInFlight = true
        web.evaluateJavaScript("window.tap4kDisplayFrame?.(); true") { [weak self] _, _ in
            self?.frameInFlight = false
        }
    }

    func windowDidChangeOcclusionState(_ notification: Notification) { updateDisplayClock() }
    func windowDidChangeScreen(_ notification: Notification) { updateDisplayClock() }
    func windowWillClose(_ notification: Notification) {
        reviewer.cancel()
        requestDisplayClock(false)
    }
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        reviewer.cancel()
        requestDisplayClock(false)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        reviewer.cancel()
        requestDisplayClock(false)
    }

    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if action.shouldPerformDownload, action.request.url?.scheme == "blob" {
            decisionHandler(.download)
        } else {
            decisionHandler(
                action.request.url == LocalResources.home && action.targetFrame?.isMainFrame == true
                    ? .allow : .cancel)
        }
    }

    func webView(
        _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
    ) {
        // WKOpenPanelParameters omits the HTML input's accepted file types.
        webView.evaluateJavaScript("!!document.querySelector('dialog[open] #customCover')") { value, _ in
            let panel = NSOpenPanel()
            panel.canChooseDirectories = false
            panel.allowsMultipleSelection = parameters.allowsMultipleSelection
            if value as? Bool == true {
                panel.allowedContentTypes = [.jpeg, .png]
            } else {
                let extensions = parameters.allowsMultipleSelection ? ["osu", "osz", "ogg"] : ["ogg"]
                panel.allowedContentTypes = [.audio] + extensions.compactMap { UTType(filenameExtension: $0) }
            }
            self.presentImportPanel(panel, completionHandler: completionHandler)
        }
    }

    func presentImportPanel(_ panel: NSOpenPanel, completionHandler: @escaping ([URL]?) -> Void) {
        panel.beginSheetModal(for: window) { response in completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(
        _ download: WKDownload, decideDestinationUsing response: URLResponse,
        suggestedFilename: String, completionHandler: @escaping (URL?) -> Void
    ) {
        let filename = (suggestedFilename as NSString).lastPathComponent
        chooseExportDestination(filename: filename) { [self] destination in
            guard let destination else {
                completionHandler(nil)
                return
            }
            let staged = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            saves[ObjectIdentifier(download)] = (staged, destination)
            completionHandler(staged)
        }
    }

    func chooseExportDestination(filename: String, completion: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = filename
        if let type = UTType(filenameExtension: (filename as NSString).pathExtension) {
            panel.allowedContentTypes = [type]
        }
        panel.beginSheetModal(for: window) { response in completion(response == .OK ? panel.url : nil) }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let save = saves.removeValue(forKey: ObjectIdentifier(download)) else { return }
        defer { try? FileManager.default.removeItem(at: save.staged) }
        do {
            let data = try Data(contentsOf: save.staged, options: .mappedIfSafe)
            try data.write(to: save.destination, options: .atomic)
        } catch { NSAlert(error: error).beginSheetModal(for: window) }
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let save = saves.removeValue(forKey: ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at: save.staged)
        }
        if (error as NSError).code != NSURLErrorCancelled {
            NSAlert(error: error).beginSheetModal(for: window)
        }
    }

    func command(_ id: String) {
        // Only fixed menu identifiers are passed here.
        web.evaluateJavaScript(
            "if (!document.querySelector('dialog[open]')) document.getElementById('\(id)')?.click(); true")
        window.makeFirstResponder(web)
    }
}
