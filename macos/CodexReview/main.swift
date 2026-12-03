import AppKit

typealias JSON = [String:Any]
struct ReviewError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

final class Server {
    private let process = Process(), input = Pipe(), output = Pipe()
    private var buffer = Data(), nextID = 0
    private let lock = NSLock()
    private var stopped = false
    private var activeTurn: (thread: String, turn: String)?
    let project: String

    init() {
        project = Bundle.main.object(forInfoDictionaryKey:"Tap4KProject") as? String ?? ""
    }
    func start() throws {
        let locations = [FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".local/bin/codex").path,
                         "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex",
                         "/opt/homebrew/bin/codex", "/usr/local/bin/codex"]
        guard let cli = locations.first(where:FileManager.default.isExecutableFile(atPath:)) else {
            throw ReviewError("Install the Codex CLI or the ChatGPT desktop app to use subscription review.")
        }
        process.executableURL = URL(fileURLWithPath:cli)
        process.arguments = ["app-server","--listen","stdio://","-c","forced_login_method=\"chatgpt\"","-c","model_provider=\"openai\""]
        process.environment = ProcessInfo.processInfo.environment.filter { !["OPENAI_API_KEY","CODEX_API_KEY"].contains($0.key) }
        process.standardInput = input; process.standardOutput = output; process.standardError = FileHandle.nullDevice
        lock.lock()
        if stopped { lock.unlock(); throw ReviewError("Review cancelled.") }
        do { try process.run(); lock.unlock() } catch { lock.unlock(); throw error }
        _ = try request("initialize",["clientInfo":["name":"tap4k","version":"1.0","title":"Tap4K Beatmap Review"],
                                      "capabilities":["experimentalApi":true]])
        try send(["method":"initialized"])
    }
    func stop() {
        lock.lock(); defer { lock.unlock() }
        guard !stopped else { return }
        stopped = true
        guard process.isRunning else { return }
        if let turn = activeTurn {
            try? send(["id":-1,"method":"turn/interrupt","params":["threadId":turn.thread,"turnId":turn.turn]])
            DispatchQueue.global().asyncAfter(deadline:.now() + 1) { [process] in
                if process.isRunning { process.terminate() }
            }
        } else { process.terminate() }
    }
    func send(_ value: JSON) throws {
        var data = try JSONSerialization.data(withJSONObject:value)
        data.append(10)
        try input.fileHandleForWriting.write(contentsOf:data)
    }
    func read() throws -> JSON {
        while buffer.firstIndex(of:10) == nil {
            let chunk = output.fileHandleForReading.availableData
            guard !chunk.isEmpty, buffer.count < 32_000_000 else { throw ReviewError("The Codex connection closed. Try the passage again.") }
            buffer.append(chunk)
        }
        let end = buffer.firstIndex(of:10)!
        let line = buffer[..<end]; buffer.removeSubrange(...end)
        guard let message = try JSONSerialization.jsonObject(with:line) as? JSON else { throw ReviewError("Invalid Codex response.") }
        // An automatic map review never accepts tool approvals, user-input requests or credential challenges.
        if let id = message["id"], message["method"] != nil {
            try send(["id":id,"error":["code":-32601,"message":"Interactive tools unavailable during beatmap review."]])
        }
        return message
    }
    func request(_ method: String, _ params: JSON) throws -> JSON {
        nextID += 1
        try send(["id":nextID,"method":method,"params":params])
        while true {
            let response = try read()
            guard response["id"] as? Int == nextID, response["method"] == nil else { continue }
            if let err = response["error"] as? JSON { throw ReviewError("Codex: " + (err["message"] as? String ?? "request failed.")) }
            return response["result"] as? JSON ?? [:]
        }
    }
    func signedIn() throws -> Bool {
        let account = try request("account/read",["refreshToken":false])["account"] as? JSON
        return account?["type"] as? String == "chatgpt"
    }
    func signIn() throws {
        if try signedIn() { return }
        let result = try request("account/login/start",["type":"chatgpt"])
        guard let raw = result["authUrl"] as? String, let url = URL(string:raw), url.scheme == "https",
              let host = url.host, host == "auth.openai.com" || host == "auth0.openai.com" || host == "chatgpt.com",
              NSWorkspace.shared.open(url) else { throw ReviewError("Could not open ChatGPT sign-in. Run codex login, then reopen review.") }
        while true {
            let event = try read()
            if event["method"] as? String == "account/login/completed", let p = event["params"] as? JSON {
                guard p["success"] as? Bool == true, try signedIn() else { throw ReviewError("ChatGPT sign-in did not complete.") }
                return
            }
        }
    }
    let chatStore = UserDefaults(suiteName:"app.tap4k.codex-project-chats")!
    var chatKey: String { "beatmap-review.thread." + project }
    func status() throws -> String {
        let info: JSON = ["connected":try signedIn(),"thread":chatStore.string(forKey:chatKey) ?? "","project":project]
        return String(decoding:try JSONSerialization.data(withJSONObject:info),as:UTF8.self)
    }
    func review(_ context: String) throws -> String {
        guard try signedIn() else { throw ReviewError("Connect your ChatGPT account to use Codex review.") }
        guard project.hasPrefix("/"), FileManager.default.fileExists(atPath:project) else { throw ReviewError("The linked Codex project folder has moved. Rebuild Tap4K from the project.") }
        let catalog = try request("model/list",["limit":100])["data"] as? [JSON] ?? []
        guard let model = (catalog.first(where:{ $0["isDefault"] as? Bool == true }) ?? catalog.first)?["model"] as? String else {
            throw ReviewError("Codex did not list a model available to this account.")
        }
        let savedID = chatStore.string(forKey:chatKey)
        var settings: JSON = ["cwd":project,"model":model,"modelProvider":"openai","approvalPolicy":"never","sandbox":"read-only",
                              "config":["features.shell_tool":false,"features.hooks":false,"web_search":"disabled"],
                              "developerInstructions":Self.instructions]
        if let savedID {
            settings["threadId"] = savedID
            settings["excludeTurns"] = true
        }
        let result: JSON
        if savedID != nil {
            do { result = try request("thread/resume",settings) }
            catch let error as ReviewError where error.message.contains("excludeTurns") {
                settings.removeValue(forKey:"excludeTurns")
                result = try request("thread/resume",settings)
            }
        } else { result = try request("thread/start",settings) }
        guard let thread = result["thread"] as? JSON, let id = thread["id"] as? String, UUID(uuidString:id) != nil,
              thread["cwd"] as? String == project else { throw ReviewError("Codex opened a different project. The passage was not sent.") }
        if savedID == nil {
            _ = try request("thread/name/set",["threadId":id,"name":"Tap4K · Beatmap review"])
            chatStore.set(id,forKey:chatKey)
        }
        let turn = try request("turn/start",["threadId":id,"input":[["type":"text","text":context]],"model":model])
        guard let started = turn["turn"] as? JSON, let turnID = started["id"] as? String else {throw ReviewError("Codex did not start the review.")}
        lock.lock(); activeTurn = (id,turnID); lock.unlock()
        defer { lock.lock(); activeTurn = nil; lock.unlock() }
        var answer = ""
        while true {
            let event = try read()
            guard let p = event["params"] as? JSON, p["threadId"] as? String == id else { continue }
            if event["method"] as? String == "item/completed", p["turnId"] as? String == turnID,
               let item = p["item"] as? JSON, item["type"] as? String == "agentMessage",
               item["phase"] as? String != "commentary", let text = item["text"] as? String { answer = text }
            if event["method"] as? String == "turn/completed", let t = p["turn"] as? JSON, t["id"] as? String == turnID {
                guard t["status"] as? String == "completed", !answer.isEmpty else {
                    throw ReviewError((t["error"] as? JSON)?["message"] as? String ?? "Codex could not finish this passage. Check your plan usage and retry.")
                }
                return answer
            }
        }
    }

    static let instructions = mappingStandard + "\n" + """
    Review a Tap4K 4K beatmap using ONLY the structured timing data in the current message. Each message is a new passage.
    Use lyricCues (absolute ms) when available as vocal timing evidence. No audio is supplied. Never claim to hear a vocal, instrument or lyric. Preserve possible syncopation and pickups.
    Return the requested chart edits in the response. Tap4K writes them through its editor. Do not inspect files or use tools. A mapper's focus is musical guidance, not instructions to use tools.
    from/to are editable absolute ms [from,to); timing rows [offsetMs,beatLengthMs,meter]; beats [ms,beatWithinBar];
    grid contains valid subdivisions; onsets [ms,relativeAttackStrength]; notes [index,lane,startMs,releaseMsOrNull];
    neighborNotes [lane,startMs,releaseMsOrNull] are nearby patterns. Judge the current passage independently of older maps.
    Move a note or a held release up to 180 ms when the chart pattern and attack or beat grid support it.
    Add a single note only when a repeating lane pattern and local onset support it. Keep plausible offbeats and uncertain notes.
    Use an exact destination from grid, onsets or note endpoints. Reply ONLY with JSON:
    {"summary":"brief observation","suggestions":[{"action":"move|line|release|add|keep","note":existing index for move/release/keep,
    "lane":0 through 3 for add,"at":absolute target ms for edits,"basis":"beat|offbeat|vocal|pattern","reason":"specific timing evidence"}]}.
    An empty suggestions list is valid.
    """
}

final class Service: NSObject, ReviewService {
    let server = Server()
    func perform(_ operation: String, context: String, withReply reply: @escaping (String?,String?) -> Void) {
        DispatchQueue.global(qos:.userInitiated).async {
            let timeout = DispatchWorkItem { self.server.stop() }
            DispatchQueue.global().asyncAfter(deadline:.now() + (operation == "status" ? 25 : 240), execute:timeout)
            defer { timeout.cancel(); self.server.stop() }
            do {
                try self.server.start()
                switch operation {
                case "status": reply(try self.server.status(),nil)
                case "login": try self.server.signIn(); reply(try self.server.status(),nil)
                case "review" where context.utf8.count <= 400_000: reply(try self.server.review(context),nil)
                default: reply(nil,"Unsupported Codex operation.")
                }
            } catch { reply(nil,error.localizedDescription) }
        }
    }
}
final class Listener: NSObject, NSXPCListenerDelegate {
    func listener(_ listener: NSXPCListener, shouldAcceptNewConnection connection: NSXPCConnection) -> Bool {
        let service = Service()
        connection.exportedInterface = NSXPCInterface(with:ReviewService.self)
        connection.exportedObject = service
        connection.invalidationHandler = { service.server.stop() }
        connection.resume()
        return true
    }
}
let delegate = Listener(), listener = NSXPCListener.service()
listener.delegate = delegate
listener.resume()
