import Foundation
import WebKit

/// A private, stable origin for the signed resources. No listener, port or remote host.
final class LocalResources: NSObject, WKURLSchemeHandler {
    static let scheme =
        Bundle.main.bundleIdentifier?.components(separatedBy: ".").dropFirst().first ?? "tap4k"
    static let home = URL(string: "\(scheme)://app/index.html")!
    private let root: URL
    private let types = [
        "html": "text/html", "js": "text/javascript", "css": "text/css",
        "jpg": "image/jpeg", "svg": "image/svg+xml", "ttf": "font/ttf", "mp3": "audio/mpeg",
        "wav": "audio/wav",
    ]
    init(root: URL) { self.root = root.resolvingSymlinksInPath() }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "app", task.request.httpMethod == "GET" else {
            task.didFailWithError(URLError(.unsupportedURL))
            return
        }
        let file = root.appendingPathComponent(url.path).standardizedFileURL.resolvingSymlinksInPath()
        guard file.path.hasPrefix(root.path + "/"), let mime = types[file.pathExtension] else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        do {
            let bytes = try Data(contentsOf: file, options: .mappedIfSafe)
            let headers = [
                "Content-Type": mime, "Content-Length": String(bytes.count),
                "Access-Control-Allow-Origin": "*",
                "Content-Security-Policy":
                    "default-src 'none'; script-src \(Self.scheme):; style-src \(Self.scheme): 'unsafe-inline'; font-src \(Self.scheme):; img-src \(Self.scheme): data: blob:; connect-src \(Self.scheme):; worker-src \(Self.scheme): blob:; media-src \(Self.scheme): blob:; object-src 'none'; base-uri 'none'; form-action 'none'",
            ]
            task.didReceive(
                HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
            task.didReceive(bytes)
            task.didFinish()
        } catch { task.didFailWithError(error) }
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
