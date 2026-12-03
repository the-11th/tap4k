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
                  let focus = context["focus"] as? String, focus == "Check vocal pickups" ||
                      (focus == "Continue that pattern" && ((context["previousEdits"] as? [[String:Any]])?.last?["edits"] as? [[String:Any]])?.count == 1),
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
        _ = try await evaluate("""
            const billing=document.querySelector('#reviewBilling');
            if(billing.getAttribute('aria-checked')!=='false') throw Error('API billing was on by default');
            try {
                await webkit.messageHandlers.beatmapReview.postMessage({action:'review',audio:'invalid'});
                throw Error('API review accepted without billing');
            } catch(e) {if(!e.message.includes('billing is off')) throw e;}
            return true;
            """)
        if ProcessInfo.processInfo.environment["TAP4K_TEST_CODEX"] == "1" {
            _ = try await evaluate("""
                const sleep=ms=>new Promise(r=>setTimeout(r,ms));
                const run=document.querySelector('#reviewRun'), status=document.querySelector('#reviewStatus');
                for(let i=0;run.disabled && i<100;i++) await sleep(250);
                if(run.disabled) throw Error('Could not connect to subscription: '+status.textContent);
                const notes=JSON.parse(window.beforeReview), n=notes.find(n=>n.t>300 && n.t<11500 && n.end==null &&
                    !notes.some(other=>other!==n && other.lane===n.lane && other.t<=n.t+11 && (other.end??other.t)>=n.t));
                if(!n) throw Error('Missing demo note for direct edit');
                const to=n.t+11,{fmt}=await import('./core.js'), field=document.querySelector('#reviewFocus');
                field.value='Move only the '+['D','F','J','K'][n.lane]+' single note at '+n.t+' ms to my confirmed lyric pickup ['+fmt(to,true)+']. Keep all other notes in place.';
                field.dispatchEvent(new Event('input'));
                document.querySelector('#editWithChat').click();
                for(let i=0;i<950;i++){
                    await sleep(250);
                    if(!document.querySelector('#reviewStop').hidden) continue;
                    if(!document.querySelector('#undoChatEdit').hidden) break;
                    throw Error('Direct edit: '+status.textContent+' '+document.querySelector('#editConversation').textContent);
                }
                await window.tap4kSaveBeforeQuit();
                let changed=JSON.parse(await window.readReviewChart());
                if(changed.find(note=>note.id===n.id)?.t!==to) throw Error('Chat edit did not persist the lyric pickup');
                document.querySelector('#undoChatEdit').click();
                await window.tap4kSaveBeforeQuit();
                if(await window.readReviewChart()!==window.beforeReview) throw Error('Chat undo did not restore the demo chart');
                const info=JSON.parse(await webkit.messageHandlers.beatmapReview.postMessage({action:'codexStatus'}));
                if(!info.thread || !info.connected) throw Error('Missing persisted subscription chat');
                return info.thread;
                """).map { print("Verified live subscription project chat:",$0) }
        }
        _ = try await evaluate("document.querySelector('#reviewBilling').click();return true")
        try await waitFor("document.querySelector('#reviewRun')?.disabled === false")
        _ = try await evaluate("""
            const field=document.querySelector('#reviewFocus');
            field.value='Check vocal pickups';field.dispatchEvent(new Event('input'));
            document.querySelector('#reviewRun').click();return true;
            """)
        try await waitFor("document.querySelector('#reviewStatus')?.textContent.includes('complete') || !!document.querySelector('#reviewRun:not([disabled])')")
        _ = try await evaluate("""
            if (!document.querySelector('.review-change input')) throw Error(document.querySelector('#reviewStatus').textContent);
            document.querySelector('#reviewBilling').click();
            if (!document.querySelector('#reviewApply').hidden && document.querySelector('#reviewResults').textContent.includes('Fixture passage'))
                throw Error('Audio report shown in subscription mode');
            document.querySelector('#reviewBilling').click();
            return true;
            """)
        try await waitFor("document.querySelector('#reviewApply')?.textContent==='Apply 1 edit' && !document.querySelector('#reviewConnect').disabled")
        _ = try await evaluate("""
            const button=document.querySelector('#reviewApply'), check=document.querySelector('.review-change input');
            if(!check || button.disabled || button.textContent!=='Apply 1 edit') throw Error(document.querySelector('#reviewStatus').textContent);
            if(document.querySelector('#reviewBilling').getAttribute('aria-checked')!=='true') throw Error('Audio test outside paid mode');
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
        _ = try await evaluate("document.querySelector('#reviewChart').click();document.querySelector('#reviewBilling').click();return true")
        for (index,focus) in ["Check vocal pickups","Continue that pattern"].enumerated() {
            try await waitFor("document.querySelector('#editWithChat')?.disabled === false")
            _ = try await evaluate("""
                const field=document.querySelector('#reviewFocus');
                field.value=focus;field.dispatchEvent(new Event('input'));
                document.querySelector('#editWithChat').click();return true;
                """,args:["focus":focus])
            try await waitFor("document.querySelectorAll('#editConversation p').length===" + String(index+1))
            _ = try await evaluate("""
                await window.tap4kSaveBeforeQuit();
                if(JSON.parse(await window.readReviewChart()).length!==JSON.parse(window.beforeReview).length+count) throw Error('Follow-up edit was not saved');
                return true;
                """,args:["count":index+1])
        }
        _ = try await evaluate("""
            document.querySelector('#undoChatEdit').click();
            await window.tap4kSaveBeforeQuit();
            if(JSON.parse(await window.readReviewChart()).length!==JSON.parse(window.beforeReview).length+1)
                throw Error('Undo should restore one chat edit');
            return true;
            """)
    }
}
