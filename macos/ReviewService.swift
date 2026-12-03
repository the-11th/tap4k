import Foundation

// This is the entire interface exposed by the app-private, on-demand Codex helper.
@objc protocol ReviewService {
    func perform(_ operation: String, context: String, withReply reply: @escaping (String?, String?) -> Void)
}
