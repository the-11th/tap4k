import AppKit
import WebKit
import UniformTypeIdentifiers

@MainActor
class PlayerWindow: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let window: NSWindow
    let web: WKWebView
    private let gameToolbar = GameToolbar()
    private var saves: [ObjectIdentifier: (staged: URL, destination: URL)] = [:]

    init(resources: URL, store: WKWebsiteDataStore? = nil) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = store ?? .default()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.setURLSchemeHandler(LocalResources(root: resources), forURLScheme: "phaseform")
        web = WKWebView(frame: .zero, configuration: config)
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 760),
                          styleMask: [.titled, .closable, .resizable, .miniaturizable],
                          backing: .buffered, defer: false)
        super.init()
        web.navigationDelegate = self
        web.uiDelegate = self
        window.title = "Tap4K"
        window.minSize = NSSize(width: 660, height: 470)
        window.appearance = NSAppearance(named: .darkAqua)
        window.isReleasedWhenClosed = false
        window.collectionBehavior = [.fullScreenPrimary]
        window.contentView = web
        gameToolbar.install(on: self)
        window.center()
        window.setFrameAutosaveName("Phaseform.MainWindow")
    }

    func open() {
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        web.load(URLRequest(url: LocalResources.home))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload, action.request.url?.scheme == "blob" {
            decisionHandler(.download)
        } else {
            decisionHandler(action.request.url == LocalResources.home && action.targetFrame?.isMainFrame == true ? .allow : .cancel)
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.audio] + ["osu", "osz", "ogg"].compactMap { UTType(filenameExtension: $0) }
        panel.beginSheetModal(for: window) { response in completionHandler(response == .OK ? panel.urls : nil) }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let filename = (suggestedFilename as NSString).lastPathComponent
        chooseExportDestination(filename: filename) { [self] destination in
            guard let destination else { completionHandler(nil); return }
            let staged = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            saves[ObjectIdentifier(download)] = (staged, destination)
            completionHandler(staged)
        }
    }

    func chooseExportDestination(filename: String, completion: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = filename
        if let type = UTType(filenameExtension: (filename as NSString).pathExtension) { panel.allowedContentTypes = [type] }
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
        if let save = saves.removeValue(forKey: ObjectIdentifier(download)) { try? FileManager.default.removeItem(at: save.staged) }
        if (error as NSError).code != NSURLErrorCancelled { NSAlert(error: error).beginSheetModal(for: window) }
    }

    func command(_ id: String) {
        // Only fixed menu identifiers are passed here.
        web.evaluateJavaScript("if (!document.querySelector('dialog[open]')) document.getElementById('\(id)')?.click(); window.webkit.messageHandlers.gameMode.postMessage(document.body.classList.contains('practice')?'practice':'edit'); true")
        window.makeFirstResponder(web)
    }
}
