import Foundation
import WebKit

/// A local recovery store for saves that WebKit could not commit. Replacing the
/// manifest atomically commits the chart and the matching generation of media.
final class LocalBeatmaps: NSObject, WKScriptMessageHandlerWithReply {
    private let directory: URL
    private let queue = DispatchQueue(label: "app.tap4k.local-beatmaps")

    init(store: WKWebsiteDataStore) {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        directory = base.appendingPathComponent("Tap4K/Local Beatmaps")
            .appendingPathComponent(
                store.identifier?.uuidString ?? (store.isPersistent ? "Library" : UUID().uuidString))
    }
    private struct Entry: Codable {
        let chart: String, summary: String, media: UUID
    }
    private func mediaFile(_ id: UUID) -> URL { directory.appendingPathComponent(id.uuidString + ".media") }
    private func read(_ url: URL) throws -> Entry {
        try JSONDecoder().decode(Entry.self, from: Data(contentsOf: url))
    }
    private func perform(_ body: [String: Any]) throws -> Any {
        let fm = FileManager.default
        let op = body["op"] as? String
        if op == "list" {
            if !fm.fileExists(atPath: directory.path) { return [String]() }
            return try fm.contentsOfDirectory(
                at: directory, includingPropertiesForKeys: [.contentModificationDateKey]
            )
            .filter { $0.pathExtension == "chart" }
            .sorted { a, b in
                let t =
                    try a.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
                    ?? .distantPast
                return t
                    < (try b.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
                        ?? .distantPast)
            }.map { try read($0).summary }
        }
        guard let key = body["key"] as? String, !key.isEmpty, key.utf8.count <= 160,
            key.range(of: "^[A-Za-z0-9_-]+$", options: .regularExpression) != nil
        else { throw CocoaError(.fileReadInvalidFileName) }
        let path = directory.appendingPathComponent(key + ".chart")
        let prior = fm.fileExists(atPath: path.path) ? try read(path) : nil
        switch op {
        case "read":
            guard let saved = prior else { return NSNull() }
            return [
                "chart": saved.chart,
                "media": try String(contentsOf: mediaFile(saved.media), encoding: .utf8),
            ]
        case "remove":
            if let prior {
                try fm.removeItem(at: path)
                try? fm.removeItem(at: mediaFile(prior.media))
            }
            return true
        case "write":
            guard let chart = body["chart"] as? String, let summary = body["summary"] as? String else {
                throw CocoaError(.fileWriteUnknown)
            }
            try fm.createDirectory(at: directory, withIntermediateDirectories: true)
            let media = body["media"] as? String
            guard let generation = media == nil ? prior?.media : UUID() else {
                throw CocoaError(.fileNoSuchFile)
            }
            do {
                if let media {
                    let data = Data(media.utf8)
                    let file = mediaFile(generation)
                    try data.write(to: file, options: .atomic)
                    guard try Data(contentsOf: file, options: .mappedIfSafe) == data else {
                        throw CocoaError(.fileWriteUnknown)
                    }
                }
                let entry = Entry(chart: chart, summary: summary, media: generation)
                try JSONEncoder().encode(entry).write(to: path, options: .atomic)
            } catch {
                if media != nil { try? fm.removeItem(at: mediaFile(generation)) }
                throw error
            }
            if let prior, prior.media != generation { try? fm.removeItem(at: mediaFile(prior.media)) }
            guard try read(path).chart == chart else { throw CocoaError(.fileWriteUnknown) }
            return true
        default: throw CocoaError(.featureUnsupported)
        }
    }
    func userContentController(
        _ controller: WKUserContentController, didReceive message: WKScriptMessage,
        replyHandler reply: @escaping (Any?, String?) -> Void
    ) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url == LocalResources.home,
            let body = message.body as? [String: Any]
        else {
            reply(nil, "Unsupported local save.")
            return
        }
        queue.async {
            do {
                let value = try self.perform(body)
                DispatchQueue.main.async { reply(value, nil) }
            } catch { DispatchQueue.main.async { reply(nil, error.localizedDescription) } }
        }
    }
}
