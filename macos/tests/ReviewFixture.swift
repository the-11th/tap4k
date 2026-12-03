import Foundation

// Exercise the real native request builder with a deterministic reply and no network or API key.
final class ReviewFixture: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    private func payload() -> Data {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return Data() }
        stream.open()
        defer { stream.close() }
        var data = Data(), buffer = [UInt8](repeating: 0, count: 8192)
        while true {
            let count = stream.read(&buffer, maxLength: buffer.count)
            if count <= 0 { return data }
            data.append(contentsOf: buffer.prefix(count))
        }
    }

    override func startLoading() {
        do {
            let json = try JSONSerialization.jsonObject(with: payload()) as? [String:Any]
            guard request.url?.absoluteString == "https://api.openai.com/v1/chat/completions",
                  request.httpMethod == "POST", request.value(forHTTPHeaderField:"Authorization") == "Bearer fixture",
                  json?["model"] as? String == "gpt-audio-1.5", json?["store"] as? Bool == false,
                  let messages = json?["messages"] as? [[String:Any]],
                  let parts = messages.last?["content"] as? [[String:Any]],
                  let audio = parts.last?["input_audio"] as? [String:String], audio["format"] == "wav",
                  let encoded = audio["data"], let wav = Data(base64Encoded: encoded), wav.count > 100_000,
                  wav.starts(with: Data("RIFF".utf8)), wav[8..<12] == Data("WAVE".utf8),
                  wav.dropFirst(44).contains(where: { $0 != 0 }),
                  let text = parts.first?["text"] as? String,
                  let context = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String:Any],
                  context["focus"] as? String == "Check vocal pickups",
                  let onsets = context["onsets"] as? [[Int]], !onsets.isEmpty,
                  let grid = context["grid"] as? [Int], let notes = context["notes"] as? [[Any]],
                  let target = grid.first(where: { t in t > 100 && t < 1000 && !notes.contains(where: { n in
                      n[1] as? Int == 0 && (n[2] as? Int ?? -1) <= t && (n[3] as? Int ?? n[2] as? Int ?? -1) >= t
                  }) }) else { throw URLError(.cannotParseResponse) }
            let report: [String:Any] = ["summary":"Fixture passage", "suggestions":[
                ["action":"add","lane":0,"at":target,"basis":"pattern","reason":"Repeated kick pattern."]]]
            let reportText = String(decoding: try JSONSerialization.data(withJSONObject:report), as:UTF8.self)
            let result: [String:Any] = ["choices":[["finish_reason":"stop","message":["content":reportText]]]]
            let response = HTTPURLResponse(url:request.url!,statusCode:200,httpVersion:nil,headerFields:nil)!
            client?.urlProtocol(self,didReceive:response,cacheStoragePolicy:.notAllowed)
            client?.urlProtocol(self,didLoad:try JSONSerialization.data(withJSONObject:result))
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self,didFailWithError:error) }
    }
}

extension Check {
    func checkBeatmapReview() async throws {
        try await waitFor("document.body.classList.contains('selecting')")
        _ = try await evaluate("document.querySelector('#dockEdit').click();document.querySelector('#songEdit').click();return true")
        try await waitFor("document.body.classList.contains('mapping') && !document.body.classList.contains('selecting')")
        _ = try await evaluate("""
            const {restore}=await import('./storage.js');
            window.readReviewChart=async()=>JSON.stringify((await restore()).chart.p.notes);
            window.beforeReview=await window.readReviewChart();
            document.querySelector('#reviewChart').click();
            return true;
            """)
        try await waitFor("document.querySelector('#reviewRun')?.disabled === false")
        _ = try await evaluate("""
            const field=document.querySelector('#reviewFocus');
            field.value='Check vocal pickups';field.dispatchEvent(new Event('input'));
            document.querySelector('#reviewRun').click();return true;
            """)
        try await waitFor("document.querySelector('#reviewStatus')?.textContent.includes('complete') || !!document.querySelector('#reviewRun:not([disabled])')")
        _ = try await evaluate("""
            const button=document.querySelector('#reviewApply'), check=document.querySelector('.review-change input');
            if(!check || button.disabled || button.textContent!=='Apply 1 edit') throw Error(document.querySelector('#reviewStatus').textContent);
            if(window.beforeReview!==await window.readReviewChart()) throw Error('Unaccepted edits saved');
            check.click();if(!button.disabled) throw Error('Empty selection was applicable');
            check.click();document.querySelector('.review-change button:last-child').click();
            button.click();return true;
            """)
        try await waitFor("!document.querySelector('#dialog').open && document.querySelector('#saveText').textContent==='Saved locally'")
        _ = try await evaluate("""
            await window.tap4kSaveBeforeQuit();
            if(JSON.parse(await window.readReviewChart()).length!==JSON.parse(window.beforeReview).length+1) throw Error('Reviewed edit missing');
            document.querySelector('#undo').click();
            await window.tap4kSaveBeforeQuit();
            if(await window.readReviewChart()!==window.beforeReview) throw Error('Undo did not restore chart');
            return true;
            """)
    }
}
