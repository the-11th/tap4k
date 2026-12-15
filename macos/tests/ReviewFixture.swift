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
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 8192)
        while true {
            let count = stream.read(&buffer, maxLength: buffer.count)
            if count <= 0 { return data }
            data.append(contentsOf: buffer.prefix(count))
        }
    }

    override func startLoading() {
        do {
            let json = try JSONSerialization.jsonObject(with: payload()) as? [String: Any]
            guard request.url?.absoluteString == "https://api.openai.com/v1/chat/completions",
                request.httpMethod == "POST",
                request.value(forHTTPHeaderField: "Authorization") == "Bearer fixture",
                json?["model"] as? String == "gpt-audio-1.5", json?["store"] as? Bool == false,
                let messages = json?["messages"] as? [[String: Any]],
                let parts = messages.last?["content"] as? [[String: Any]],
                let audio = parts.last?["input_audio"] as? [String: String], audio["format"] == "wav",
                let encoded = audio["data"], let wav = Data(base64Encoded: encoded), wav.count > 100_000,
                wav.starts(with: Data("RIFF".utf8)), wav[8..<12] == Data("WAVE".utf8),
                wav.dropFirst(44).contains(where: { $0 != 0 }),
                let text = parts.first?["text"] as? String,
                let context = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
                let task = context["task"] as? String, task.contains("Full review"),
                task.contains("cannot replace or narrow"),
                let checks = context["qualityChecks"] as? [String],
                checks.contains(where: { $0.contains("minijacks") }),
                context["playability"] is [String: Any],
                let focus = context["focus"] as? String,
                focus == "Check vocal pickups"
                    || (focus == "Continue that pattern"
                        && ((context["previousEdits"] as? [[String: Any]])?.last?["edits"] as? [[String: Any]])?
                            .count == 1),
                let onsets = context["onsets"] as? [[Int]], !onsets.isEmpty,
                let grid = context["grid"] as? [Int], let notes = context["notes"] as? [[Any]],
                let target = grid.first(where: { t in
                    t > 100 && t < 1000
                        && !notes.contains(where: { n in
                            n[1] as? Int == 0 && (n[2] as? Int ?? -1) <= t
                                && (n[3] as? Int ?? n[2] as? Int ?? -1) >= t
                        })
                })
            else { throw URLError(.cannotParseResponse) }
            let report: [String: Any] = [
                "summary": "Fixture passage",
                "suggestions": [
                    [
                        "action": "add", "lane": 0, "at": target, "basis": "pattern",
                        "reason": "Repeated kick pattern.",
                    ]
                ],
            ]
            let reportText = String(
                decoding: try JSONSerialization.data(withJSONObject: report), as: UTF8.self)
            let result: [String: Any] = [
                "choices": [["finish_reason": "stop", "message": ["content": reportText]]]
            ]
            let response = HTTPURLResponse(
                url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: try JSONSerialization.data(withJSONObject: result))
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
}

extension Check {
    func checkBeatmapReview() async throws {
        try await waitFor("document.body.classList.contains('selecting')")
        _ = try await evaluate(
            "document.querySelector('#dockEdit').click();document.querySelector('#songEdit').click();return true"
        )
        try await waitFor(
            "document.body.classList.contains('mapping') && !document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            const {restore}=await import('./storage.js');
            window.readReviewChart=async()=>JSON.stringify((await restore()).chart.p.notes);
            window.beforeReview=await window.readReviewChart();
            document.querySelector('#reviewChart').click();
            return true;
            """)
        _ = try await evaluate(
            """
            const billing=document.querySelector('#reviewBilling');
            if(!document.querySelector('#reviewRun').disabled || !document.querySelector('#reviewConnect').hidden)
                throw Error('Paid controls available before opt in');
            if (document.querySelector('#reviewRange').value!=='cursor') throw Error('Unexpected review range');
            if(billing.getAttribute('aria-checked')!=='false') throw Error('API billing was on by default');
            try {
                await webkit.messageHandlers.beatmapReview.postMessage({action:'unknown'});
                throw Error('Unknown review operation accepted');
            } catch(e) {if(!e.message.includes('Unknown review action')) throw e;}
            try {
                await webkit.messageHandlers.beatmapReview.postMessage({action:'review',audio:'invalid'});
                throw Error('API review accepted without billing');
            } catch(e) {if(!e.message.includes('billing is off')) throw e;}
            return true;
            """)
        _ = try await evaluate("document.querySelector('#reviewBilling').click();return true")
        try await waitFor("document.querySelector('#reviewRun')?.disabled === false")
        _ = try await evaluate(
            """
            try {
                await webkit.messageHandlers.beatmapReview.postMessage({
                    action:'review',id:'bad-audio',context:'{}',audio:'YWJj'
                });
                throw Error('Invalid audio accepted');
            } catch(e) {if(!e.message.includes('Invalid or oversized passage')) throw e;}
            const field=document.querySelector('#reviewFocus');
            field.value='Check vocal pickups';field.dispatchEvent(new Event('input'));
            const run=document.querySelector('#reviewRun'), preview=document.querySelector('#reviewPreview');
            if(run.textContent!=='Send request' || !preview.hidden || !preview.disabled) throw Error('Unexpected initial actions');
            run.click();
            if(!run.hidden || document.querySelector('#reviewProgress').hidden || !preview.disabled) throw Error('Loading state missing');
            return true;
            """)
        try await waitFor("document.querySelector('#reviewPreview')?.disabled === false")
        _ = try await evaluate(
            """
            if(!document.querySelector('#reviewProgress').hidden || !document.querySelector('#reviewPreviewPanel').hidden)
                throw Error('Preview opened before request');
            if(window.beforeReview!==await window.readReviewChart()) throw Error('Request changed chart');
            document.querySelector('#reviewPreview').click();
            if (!document.querySelector('.review-change input')) throw Error(document.querySelector('#reviewStatus').textContent);
            document.querySelector('#reviewBack').click();
            if(document.querySelector('#reviewPreview').disabled) throw Error('Back discarded the review');
            return true;
            """)
        try await waitFor(
            "document.querySelector('#reviewPreview')?.disabled === false && !document.querySelector('#reviewConnect').disabled"
        )
        _ = try await evaluate(
            """
            document.querySelector('#reviewPreview').click();
            const button=document.querySelector('#reviewApply'), check=document.querySelector('.review-change input');
            if(!check || button.disabled || button.textContent!=='Apply 1 edit') throw Error(document.querySelector('#reviewStatus').textContent);
            if(document.querySelector('#reviewBilling').getAttribute('aria-checked')!=='true') throw Error('Audio test outside paid mode');
            if(window.beforeReview!==await window.readReviewChart()) throw Error('Unaccepted edits saved');
            check.click();if(!button.disabled) throw Error('Empty selection was applicable');
            check.click();document.querySelector('.review-change button:last-child').click();
            button.click();
            document.querySelector('#closeDialog').click();
            if(!document.querySelector('#dialog').open) throw Error('Review closed before verification');
            return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#toast').textContent.includes('Saved 1 changed note')"
        )
        _ = try await evaluate(
            """
            if(JSON.parse(await window.readReviewChart()).length!==JSON.parse(window.beforeReview).length+1) throw Error('Reviewed edit missing');
            document.querySelector('#undo').click();
            await window.tap4kSaveBeforeQuit();
            if(await window.readReviewChart()!==window.beforeReview) throw Error('Undo did not restore chart');
            return true;
            """)
        _ = try await evaluate(
            """
            document.querySelector('#reviewChart').click();
            if(document.querySelector('#reviewBilling').getAttribute('aria-checked')!=='false')
                throw Error('Reopening review reused the previous billing consent');
            document.querySelector('#reviewBilling').click();return true;
            """
        )
        for (index, focus) in ["Check vocal pickups", "Continue that pattern"].enumerated() {
            try await waitFor("document.querySelector('#reviewRun')?.disabled === false")
            _ = try await evaluate(
                """
                const field=document.querySelector('#reviewFocus');
                field.value=focus;field.dispatchEvent(new Event('input'));
                document.querySelector('#reviewRun').click();return true;
                """, args: ["focus": focus])
            try await waitFor("document.querySelector('#reviewPreview')?.disabled === false")
            _ = try await evaluate(
                "document.querySelector('#reviewPreview').click();document.querySelector('#reviewApply').click();return true"
            )
            try await waitFor(
                "document.querySelector('#reviewStatus').textContent.includes('Saved locally') && document.querySelectorAll('#reviewHistory p').length==="
                    + String(index + 1))
            _ = try await evaluate(
                """
                await window.tap4kSaveBeforeQuit();
                if(JSON.parse(await window.readReviewChart()).length!==JSON.parse(window.beforeReview).length+count) throw Error('Follow-up edit was not saved');
                return true;
                """, args: ["count": index + 1])
        }
        _ = try await evaluate(
            """
            document.querySelector('#undoReviewEdit').click();
            await window.tap4kSaveBeforeQuit();
            if(JSON.parse(await window.readReviewChart()).length!==JSON.parse(window.beforeReview).length+1)
                throw Error('Undo should restore one review edit');
            return true;
            """)
    }
}
