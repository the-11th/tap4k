import AppKit

@MainActor
final class CodexConnection {
    private var connection: NSXPCConnection?
    private var completion: ((String?,String?) -> Void)?

    func cancel() { finish(nil,"Codex request cancelled.") }
    private func finish(_ text: String?, _ error: String?) {
        let done = completion
        completion = nil
        connection?.invalidate()
        connection = nil
        done?(text,error)
    }
    func call(_ operation: String, context: String = "", completion: @escaping (String?,String?) -> Void) {
        cancel()
        let serviceID = Bundle.main.object(forInfoDictionaryKey:"Tap4KReviewService") as? String ?? "app.tap4k.studio.review-service"
        let link = NSXPCConnection(serviceName:serviceID)
        connection = link; self.completion = completion
        let deliver: (String?,String?) -> Void = { [weak self, weak link] value,error in
            DispatchQueue.main.async {
                guard let self, let link, self.connection === link else {return}
                self.finish(value,error)
            }
        }
        link.remoteObjectInterface = NSXPCInterface(with:ReviewService.self)
        link.interruptionHandler = { deliver(nil,"Codex disconnected. Try again.") }
        link.invalidationHandler = { deliver(nil,"Could not connect to Tap4K’s Codex helper. Reopen the installed app.") }
        link.resume()
        let proxy = link.remoteObjectProxyWithErrorHandler { deliver(nil,$0.localizedDescription) } as? ReviewService
        proxy?.perform(operation,context:context,withReply:deliver)
    }
}
