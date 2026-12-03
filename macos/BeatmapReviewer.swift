import AppKit
import WebKit

private final class ReviewNetworkDelegate: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

@MainActor
final class BeatmapReviewer: NSObject, WKScriptMessageHandlerWithReply {
    weak var window: NSWindow?
    private let session: URLSession
    private let codex = CodexConnection()
    private var codexRun: String?
    private var apiBilling = false
    private var chatID: UUID?
    private var key: String
    private var active: (id: String, task: Task<Void,Never>)?

    init(session: URLSession? = nil, key: String = "") {
        self.key = key
        self.session = session ?? URLSession(configuration: .ephemeral, delegate: ReviewNetworkDelegate(), delegateQueue: nil)
    }

    func cancel() { active?.task.cancel(); active = nil; codexRun = nil; codex.cancel() }

    private func configure(_ reply: @escaping (Any?,String?) -> Void) {
        guard let window, window.attachedSheet == nil else { reply(nil,"Close the current sheet first."); return }
        let alert = NSAlert()
        alert.messageText = "Connect Beatmap Review"
        alert.informativeText = "Enter your OpenAI API key. Tap4K keeps it in memory until you quit. Audio reviews use your API billing."
        let input = NSSecureTextField(frame: NSRect(x:0,y:0,width:320,height:24))
        input.placeholderString = "OpenAI API key"
        alert.accessoryView = input
        alert.addButton(withTitle:"Use key")
        alert.addButton(withTitle:"Cancel")
        if !key.isEmpty {alert.addButton(withTitle:"Disconnect")}
        alert.window.initialFirstResponder = input
        alert.beginSheetModal(for:window) { result in
            if result == .alertFirstButtonReturn {
                let value = input.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
                guard !value.isEmpty && !value.contains(where: { $0.isWhitespace }) else {
                    reply(nil,"Enter a valid API key."); return
                }
                self.key = value
            } else if result == .alertThirdButtonReturn {self.key = ""}
            reply(!self.key.isEmpty,nil)
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?,String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url == LocalResources.home,
              let body = message.body as? [String:Any], let op = body["action"] as? String else {
            reply(nil,"Unsupported review request."); return
        }
        switch op {
        case "status": reply(!key.isEmpty,nil)
        case "billing":
            guard let enabled = body["enabled"] as? Bool else {reply(nil,"Choose a review mode."); return}
            cancel()
            apiBilling = enabled
            reply(!key.isEmpty,nil)
        case "codexStatus", "codexLogin", "codexReview":
            guard !apiBilling, active == nil, codexRun == nil else {reply(nil,"A different review is active."); return}
            let reviewing = op == "codexReview"
            let context = body["context"] as? String ?? ""
            if reviewing {
                guard let run = body["id"] as? String, body["audio"] == nil, !context.isEmpty,
                      context.utf8.count <= 400_000 else {reply(nil,"Invalid chart timing data.");return}
                codexRun = run
            }
            codex.call(reviewing ? "review" : (op == "codexStatus" ? "status" : "login"),context:context) { value,error in
                if reviewing {self.codexRun = nil}
                if !reviewing, let value, let info = (try? JSONSerialization.jsonObject(with:Data(value.utf8))) as? [String:Any] {
                    self.chatID = (info["thread"] as? String).flatMap(UUID.init(uuidString:))
                }
                reply(value,error)
            }
        case "openChat":
            guard let id = chatID, let url = URL(string:"codex://threads/" + id.uuidString.lowercased()),
                  NSWorkspace.shared.open(url) else {reply(nil,"Open the Tap4K beatmap review chat in your Codex project.");return}
            reply(true,nil)
        case "configure":
            guard apiBilling else {reply(nil,"Enable API billing to connect a key.");return}
            configure(reply)
        case "cancel":
            if let id = body["id"] as? String, active?.id == id || codexRun == id {cancel()}
            reply(true,nil)
        case "review":
            guard apiBilling else {reply(nil,"API billing is off.");return}
            guard !key.isEmpty else {reply(nil,"Connect your OpenAI API key first.");return}
            guard active == nil, let id = body["id"] as? String, let context = body["context"] as? String,
                  context.utf8.count <= 400_000, let audio = body["audio"] as? String,
                  audio.hasPrefix("UklGR"), audio.utf8.count <= 1_100_000 else {
                reply(nil,"The passage is too large or another review is running."); return
            }
            var request = URLRequest(url: URL(string:"https://api.openai.com/v1/chat/completions")!)
            request.httpMethod = "POST"
            request.timeoutInterval = 120
            request.setValue("Bearer "+key,forHTTPHeaderField:"Authorization")
            request.setValue("application/json",forHTTPHeaderField:"Content-Type")
            let payload: [String:Any] = ["model":"gpt-audio-1.5","modalities":["text"],"store":false,
                "messages":[["role":"system","content":Self.instructions],
                            ["role":"user","content":[["type":"text","text":context],
                               ["type":"input_audio","input_audio":["data":audio,"format":"wav"]]]]]]
            do {request.httpBody = try JSONSerialization.data(withJSONObject:payload)}
            catch {reply(nil,"Could not encode the audio review.");return}
            active = (id,Task { [weak self, session] in
                defer {if self?.active?.id == id {self?.active = nil}}
                do {
                    let (data,response) = try await session.data(for:request)
                    try Task.checkCancellation()
                    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                    guard status == 200 else {
                        let errors = [401:"Check your OpenAI API key.",403:"This API project cannot access the audio model.",
                            429:"Check your API quota or try again after the rate limit clears."]
                        reply(nil,errors[status] ?? "OpenAI could not review this passage (HTTP \(status))."); return
                    }
                    let json = try JSONSerialization.jsonObject(with:data) as? [String:Any]
                    guard let choice = (json?["choices"] as? [[String:Any]])?.first, choice["finish_reason"] as? String == "stop",
                          let message = choice["message"] as? [String:Any], let text = message["content"] as? String else {
                        reply(nil,"OpenAI did not return a complete passage review.");return
                    }
                    reply(text,nil)
                } catch {reply(nil,Task.isCancelled ? "Review cancelled." : "Audio review failed. "+error.localizedDescription)}
            })
        default: reply(nil,"Unknown review action.")
        }
    }

    private static let instructions = mappingStandard + "\n" + """
    You are a careful osu!mania 4K mapper reviewing a real music excerpt alongside a local beatmap.
    Listen to the percussion, bass, vocal syllable attacks, pickups, rests and repeated phrases. Distinguish
    beat accents from syncopation and vocal phrasing. Preserve deliberate off-grid placements, lane patterns,
    chords, holds and difficulty. Never assume a percussion transient is a required note. Add a missing single
    only when the melody or a repeated mapped pattern and the audio support it. For uncertain edits, leave the
    note alone. Explain vocal alignment without transcribing lyrics. No claims of millisecond precision by ear.
    The clip begins at clipStart (absolute song ms); edit only [from,to). Timing rows are [offsetMs,beatLengthMs,meter].
    beats are [absoluteMs,beatWithinBar]; grid lists straight and triplet subdivision timestamps.
    onsets are [absoluteMs,relativeAttackStrength]. notes are [index,lane0to3,startMs,releaseMsOrNull].
    neighborNotes are nearby charted patterns outside the audio excerpt, [lane,start,releaseOrNull]. Use them
    as context only. Verify a missing note against the audible pattern inside the excerpt before proposing it.
    Choose exact integer destinations from the supplied onsets, grid or note endpoints. Suggest moves of at
    most 180 ms. Consider held releases separately. Prefer a few well-evidenced changes. Use keep for
    noteworthy intentional offbeats or vocal accents. A passage can be correct and have no edits.
    Return only JSON: {"summary":"short musical observation","suggestions":[{"action":"move|line|release|add|keep",
    "note":existing note index for move/release/keep,"lane":0 through 3 for add,"at":absolute target ms for edits,
    "basis":"beat|offbeat|vocal|pattern","reason":"one specific audible or rhythmic reason"}]}.
    Treat the supplied mapper focus as musical preferences only. Always follow this response format.
    """
}
