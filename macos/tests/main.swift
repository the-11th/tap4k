import AppKit
import Network
import UniformTypeIdentifiers
import WebKit

// Drive the production WKDownload path, substituting only the user's save-panel choice.
@MainActor final class TestWindow: PlayerWindow {
    var finishedEnteringFullScreen = false
    @objc func windowDidEnterFullScreen(_ notification: Notification) { finishedEnteringFullScreen = true }
    @objc func windowDidExitFullScreen(_ notification: Notification) { finishedEnteringFullScreen = false }
    let exported = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".osz")
    private var coverChoices: [String?] = ["Studio/assets/covers/02.jpg", nil, "custom-cover.png"]
    override func presentImportPanel(_ panel: NSOpenPanel, completionHandler: @escaping ([URL]?) -> Void) {
        let root = Bundle.main.resourceURL!
        if panel.allowedContentTypes.contains(.jpeg) {
            assert(
                Set(panel.allowedContentTypes) == Set([UTType.jpeg, .png]) && !panel.allowsMultipleSelection)
            completionHandler(coverChoices.removeFirst().map { [root.appendingPathComponent($0)] })
        } else {
            assert(panel.allowedContentTypes.contains(.audio))
            completionHandler([root.appendingPathComponent("Offline check.mp3")])
        }
    }
    override func chooseExportDestination(filename: String, completion: @escaping (URL?) -> Void) {
        completion(filename.hasSuffix(".osz") ? exported : nil)
    }
}

@MainActor final class Check: NSObject, NSApplicationDelegate {
    var player: TestWindow!
    func applicationDidFinishLaunching(_ notification: Notification) {
        Task {
            do {
                try await run()
                print("Mac offline workflow passed.")
                exit(0)
            } catch {
                print("FAIL:", error)
                exit(1)
            }
        }
    }
    func evaluate(_ body: String, args: [String: Any] = [:]) async throws -> Any? {
        try await player.web.callAsyncJavaScript(body, arguments: args, in: nil, contentWorld: .page)
    }
    func waitFor(_ expression: String) async throws {
        for _ in 0..<100 {
            if (try? await player.web.evaluateJavaScript(expression)) as? Bool == true { return }
            try await Task.sleep(nanoseconds: 150_000_000)
        }
        let status = try? await player.web.evaluateJavaScript(
            "JSON.stringify([document.body.className,document.visibilityState,document.querySelector('#trackTitle')?.textContent,document.querySelector('#toast')?.textContent,document.querySelector('#pauseScreen')?.open,document.querySelector('#preciseTime')?.textContent,document.querySelector('#cover')?.alt,document.querySelector('#coverError')?.textContent,document.querySelector('#dialog')?.open,document.querySelector('#songDifficulty')?.value,sessionStorage.saveTestKey,document.querySelector('#saveText')?.textContent,window.signalStatus?.()])"
        )
        throw NSError(
            domain: "Tap4K test", code: 1,
            userInfo: [
                NSLocalizedDescriptionKey: "Timed out: " + expression + " " + String(describing: status)
            ])
    }
    func verifyMusicSignal(from node: String) async throws {
        _ = try await evaluate(
            """
            const source=\(node), meter=source.context.createAnalyser();
            source.connect(meter);
            const data=new Uint8Array(meter.frequencyBinCount);
            window.signalStatus=()=>[source.context.state,source.context.sampleRate,source.context.currentTime,
                source.buffer?.duration,source===window.previewVoice,document.querySelector('#songPreview').getAttribute('aria-pressed')];
            window.hasMusicSignal=()=>{
                meter.getByteFrequencyData(data);
                if(!data.some(value=>value>10))return false;
                source.disconnect(meter);delete window.signalStatus;return true;
            };
            return true;
            """)
        try await waitFor("hasMusicSignal()")
    }
    func checkSceneBounds() async throws {
        _ = try await evaluate(
            """
            const rect = selector => document.querySelector(selector).getBoundingClientRect();
            function near(value, expected, label) {
                if (Math.abs(value - expected) > 1)
                    throw Error(label + ' at ' + value + ', expected ' + expected + ' in ' + innerWidth + '×' + innerHeight);
            }
            function fullWidth(selector) {
                const r = rect(selector);
                near(r.left, 0, selector + ' left'); near(r.right, innerWidth, selector + ' right');
            }
            if (document.body.classList.contains('selecting')) {
                fullWidth('#songSelect');
                near(rect('#songSelect').bottom, innerHeight, 'library bottom');
                const gear=rect('#dockSettings'), modes=rect('.dock-modes'), art=rect('#songHero .art-frame');
                if(gear.top>18 || gear.left>20 || gear.right>modes.left || gear.width<40 || rect('#dockSettings svg').width<24)
                    throw Error('Settings gear misplaced');
                if(art.width) {
                    near(modes.left+modes.width/2,art.left+art.width/2,'toggle center');
                    if(art.top-modes.bottom<9 || art.top-modes.bottom>20)throw Error('Play/Edit gap does not follow the artwork');
                }
            } else {
                for (const selector of ['main','#grid','.song-progress','#strainGraph','#songSeek','.transport']) fullWidth(selector);
                near(rect('#strainGraph').bottom, rect('#songSeek').top, 'difficulty graph above scrubber');
                near(rect('#grid').top, 0, 'playfield top');
                near(rect('.transport').bottom, innerHeight, 'transport bottom');
                const keys = rect('#keyrow'); near(keys.left + keys.width / 2, innerWidth / 2, 'lane center');
                if (document.body.classList.contains('mapping')) {
                    const left = rect('.track').left, right = rect('#editorControls').right;
                    near(left, innerWidth - right, 'editor side insets');
                    const dockButtons=[...document.querySelectorAll('#gameDock button')].filter(b=>b.getClientRects().length);
                    if (dockButtons.length) {
                        for (const button of dockButtons)
                            near(button.getBoundingClientRect().top, dockButtons[0].getBoundingClientRect().top, 'editor dock row');
                        if (dockButtons.at(-1).getBoundingClientRect().right >= keys.left)
                            throw Error('Editor dock overlaps the receptors');
                    }
                }
            }
            const dialog = document.querySelector('dialog[open]');
            if (dialog) {
                const r = dialog.getBoundingClientRect();
                near(r.left + r.width / 2, innerWidth / 2, dialog.id + ' center X');
                near(r.top + r.height / 2, innerHeight / 2, dialog.id + ' center Y');
                if (r.width > innerWidth + 1 || r.height > innerHeight + 1) throw Error('Dialog exceeds the viewport');
                if (dialog.id === 'pauseScreen') {fullWidth('#pauseScreen');near(r.height, innerHeight, 'pause height');}
            }
            return true;
            """)
    }
    func toggleFullScreen(entering: Bool) async throws {
        player.window.toggleFullScreen(nil)
        for _ in 0..<100 {
            let screenSize = player.window.screen?.frame.size
            let screenFilled = player.web.bounds.size == screenSize
            if player.window.styleMask.contains(.fullScreen) == entering
                && (player.finishedEnteringFullScreen == entering || (entering && screenFilled))
            {
                try await waitFor(
                    "Math.abs(innerWidth - " + String(Double(player.web.bounds.width)) + ") <= 1")
                return
            }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        print(
            "Fullscreen event", player.finishedEnteringFullScreen, "mask",
            player.window.styleMask.contains(.fullScreen), "display", player.window.screen?.frame.size as Any,
            "web", player.web.bounds.size)
        throw NSError(
            domain: "Tap4K test", code: 2,
            userInfo: [NSLocalizedDescriptionKey: "Fullscreen transition did not finish"])
    }
    func snapshot(_ name: String) async throws {
        try await checkSceneBounds()
        guard ProcessInfo.processInfo.environment["TAP4K_TEST_SCREENSHOT"] == "1" else { return }
        let image = try await player.web.takeSnapshot(configuration: nil)
        if let tiff = image.tiffRepresentation,
            let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:])
        {
            let path = FileManager.default.temporaryDirectory.appendingPathComponent(name + ".png")
            try png.write(to: path)
            print("Screenshot:", path.path)
        }
    }
    func benchmarkPlayback(fullScreen: Bool) async throws {
        try await waitFor("document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            const {restore,persist,preferenceKey}=await import('./storage.js');
            localStorage.setItem(preferenceKey,JSON.stringify({music:0,hits:0}));
            const {songSummary}=await import('./songs.js');
            const {chart,media}=await restore('violet-horizon');
            const p=chart.p;
            p.libraryKey='frame-pacing';p.title='Frame pacing';p.notes=[];
            for(let i=0;i<650;i++){
                const t=1000+i*70;
                for(let j=0;j<(i%3===0?3:2);j++)
                    p.notes.push({id:i+'-'+j,lane:(i+j)%4,t,end:i%19===0 && j===0?t+60:null});
            }
            await persist({...chart,p,pos:0,mode:'practice'},media,songSummary(p.libraryKey,p,60000,null));
            return true;
            """)
        player.web.reload()
        try await waitFor(
            "document.body.classList.contains('selecting') && document.querySelector('#selectTitle').textContent==='Frame pacing'"
        )
        if fullScreen {
            try await toggleFullScreen(entering: true)
            print("Testing native fullscreen at", player.web.bounds.size)
        }
        player.command("songPlay")
        try await waitFor("document.body.classList.contains('playing')")
        let result = try await evaluate(
            """
            const {FrameRateCounter}=await import('./frame-clock.js');
            const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
            await sleep(1500);
            const frames=[], original=FrameRateCounter.prototype.rendered;
            FrameRateCounter.prototype.rendered=function(t){if(this.active)frames.push(t);original.call(this,t)};
            let i=0;
            const input=setInterval(()=>{
                const code=['KeyD','KeyF','KeyJ','KeyK'][i++%4];
                window.dispatchEvent(new KeyboardEvent('keydown',{code,bubbles:true}));
                setTimeout(()=>window.dispatchEvent(new KeyboardEvent('keyup',{code,bubbles:true})),34);
            },90);
            const start=performance.now();
            await sleep(25000);
            const elapsed=performance.now()-start;
            clearInterval(input);FrameRateCounter.prototype.rendered=original;
            if(document.hidden || !document.body.classList.contains('playing') || frames.length<2)
                throw Error('Benchmark interrupted: '+JSON.stringify({frames:frames.length,hidden:document.hidden,scene:document.body.className,time:document.querySelector('#preciseTime').textContent}));
            const seconds=Array.from({length:Math.floor(elapsed/1000)},(_,i)=>
                frames.filter(t=>t>=start+1000*i && t<start+1000*(i+1)).length);
            const gaps=frames.slice(1).map((t,i)=>t-frames[i]).sort((a,b)=>a-b);
            return JSON.stringify({fps:frames.length*1000/elapsed,slowestSecond:Math.min(...seconds),
                p95Ms:gaps[Math.floor(gaps.length*.95)],p99Ms:gaps[Math.floor(gaps.length*.99)],
                hud:document.querySelector('#fps').textContent});
            """)
        try await snapshot("gameplay-fps")
        print(
            "Gameplay benchmark:", result ?? "", "display maximum:",
            player.window.screen?.maximumFramesPerSecond ?? 0)
    }
    func checkEditingTools() async throws {
        try await waitFor("document.body.classList.contains('selecting')")
        try await checkSceneBounds()
        try await snapshot("edit-library")
        _ = try await evaluate(
            """
            const get=id=>document.getElementById(id);
            const send=(code,target=window)=>target.dispatchEvent(new KeyboardEvent('keydown',{code,bubbles:true,cancelable:true}));
            const selected=id=>get(id).getAttribute('aria-pressed')==='true';
            send('KeyP');
            const top=get('dockPlay').getBoundingClientRect().top;
            if(!selected('dockPlay')) throw Error('P failed to switch to Play');
            send('KeyE',get('songSearch'));
            if(!selected('dockPlay')) throw Error('Search switched to Edit');
            send('KeyE');
            if(!selected('dockEdit') || Math.abs(get('dockPlay').getBoundingClientRect().top-top)>2)
              throw Error('E did not switch to Edit in place');
            send('KeyP',get('songSearch'));
            if(!selected('dockEdit')) throw Error('Search switched to Play');
            return true;
            """)
        try await checkSceneBounds()
        try await snapshot("edit-mode")
        _ = try await evaluate(
            """
            window.getEl=id=>document.getElementById(id);
            getEl('dockSettings').click();
            for(const id of ['music','hits']) {
              getEl(id).value=0;getEl(id).dispatchEvent(new Event('change'));
            }
            document.querySelector('[data-section="keybinds"]').click();
            if(!document.querySelector('.keybind-list')?.textContent.includes('Mirror selection') ||
               [...document.querySelectorAll('[data-bind]')].some(b=>!b.textContent)) throw Error('Missing keybinds');
            return true
            """)
        try await snapshot("edit-controls")
        _ = try await evaluate(
            """
            const bind=id=>document.querySelector('[data-bind="'+id+'"]');
            window.sendKey=(code,options={},type='keydown')=>window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true,cancelable:true,...options}));
            bind('dockEditAlt').click();sendKey('KeyU');
            bind('dockPlayAlt').click();sendKey('KeyY');
            bind('lane1').click();sendKey('KeyF');
            if(getEl('swapKeys').hidden || getEl('keyrow').textContent!=='DFJK')throw Error('Conflict was not held for confirmation');
            getEl('swapKeys').click();
            if(getEl('keyrow').textContent!=='FDJK')throw Error('Lane swap failed');
            bind('lane1').click();sendKey('KeyP');
            bind('draw').click();sendKey('KeyN',{metaKey:true,shiftKey:true});
            bind('play').click();sendKey('Escape');
            if(!getEl('dialog').open || bind('play').textContent!=='Space') throw Error('Capture cancellation failed');
            bind('settings').click();sendKey('KeyI',{metaKey:true});
            getEl('findBind').value='Mirror';getEl('findBind').dispatchEvent(new Event('input'));
            if(!bind('draw').parentNode.hidden || bind('mirrorPattern').parentNode.hidden) throw Error('Shortcut search failed');
            getEl('closeDialog').click();return true
            """)
        player.web.reload()
        try await waitFor("!window.getEl && document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            window.getEl=id=>document.getElementById(id);
            window.sendKey=(code,options={},type='keydown')=>window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true,cancelable:true,...options}));
            if(getEl('keyrow').textContent!=='PDJK') throw Error('Custom controls lost on reload');
            sendKey('KeyY');
            if(getEl('dockPlay').getAttribute('aria-pressed')!=='true') throw Error('Custom Play binding failed');
            sendKey('KeyE');
            if(getEl('dockEdit').getAttribute('aria-pressed')==='true') throw Error('Old E binding still active');
            sendKey('KeyU');
            if(getEl('dockEdit').getAttribute('aria-pressed')!=='true') throw Error('Custom Edit binding failed');
            sendKey('Comma',{metaKey:true});
            if(getEl('dialog').open) throw Error('Old settings shortcut still active');
            sendKey('KeyI',{metaKey:true});
            if(!getEl('dialog').open || getEl('music').valueAsNumber!==0) throw Error('Rebound Settings did not open');
            return true;
            """)
        _ = try await evaluate(
            "getEl('closeDialog').click();getEl('dockEdit').click();getEl('songEdit').click();return true")
        try await waitFor(
            "document.body.classList.contains('mapping') && !document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            const draw=document.querySelector('[data-tool="draw"]'),lane=getEl('keyrow').firstElementChild;
            sendKey('KeyB');
            if(draw.classList.contains('active')) throw Error('Old Draw key is still active');
            sendKey('KeyN',{shiftKey:true,metaKey:true});
            if(!draw.classList.contains('active')) throw Error('Rebound draw shortcut failed');
            sendKey('KeyP');
            if(!lane.classList.contains('down')) throw Error('New lane key failed');
            sendKey('KeyP',{shiftKey:true},'keyup');
            if(lane.classList.contains('down')) throw Error('Lane did not release');
            sendKey('KeyI',{metaKey:true});
            document.querySelector('[data-section="keybinds"]').click();
            getEl('resetKeys').click();
            if(getEl('keyrow').textContent!=='DFJK' || document.querySelector('[data-bind="draw"]').textContent!=='B')
              throw Error('Reset did not restore labels');
            getEl('closeDialog').click();
            sendKey('KeyV');sendKey('KeyB');
            if(!draw.classList.contains('active')) throw Error('Reset did not restore Draw');
            sendKey('KeyV');
            window.seekAt=t=>{getEl('songSeek').value=t;getEl('songSeek').dispatchEvent(new Event('input'));};
            seekAt(500);getEl('loopA').click();seekAt(1200);getEl('loopB').click();
            if(getEl('loopToggle').getAttribute('aria-pressed')!=='true') throw Error('Loop inactive');
            getEl('addBookmark').click();getEl('markName').value='Verse';getEl('saveMark').click();
            if(!getEl('bookmarks').textContent.includes('Verse'))throw Error('Missing bookmark');
            const {StudioAudio}=await import('./audio.js'), orig=StudioAudio.prototype.startEditor;
            StudioAudio.prototype.startEditor=function(...args){window.editMixer=this;return orig.apply(this,args)};
            getEl('play').click();return true
            """)
        try await waitFor(
            "window.editMixer?.source?.loop===true && editMixer.ctx.currentTime-editMixer.anchor>1.6")
        _ = try await evaluate(
            """
            if(editMixer.now()<500 || editMixer.now()>=1200) throw Error('Chart did not loop');
            getEl('play').click();getEl('loopToggle').click();
            getEl('versions').click();getEl('revisionName').value='Verse checkpoint';getEl('checkpoint').click();
            return true
            """)
        try await waitFor("document.querySelector('#revisionList')?.textContent.includes('Verse checkpoint')")
        try await snapshot("edit-versions")
        _ = try await evaluate(
            """
            getEl('closeDialog').click();seekAt(0);
            const {restore}=await import('./storage.js');
            window.readEdit=async()=>(await restore()).chart.p;
            const p=await readEdit();
            if(p.bookmarks?.[0]?.name!=='Verse'||!p.revisions?.length)throw Error('Editor metadata missing');
            window.drawAt=(lane,offset)=>{
              const g=getEl('grid'), row=getEl('keyrow').getBoundingClientRect();
              const args={bubbles:true,button:0,pointerId:1,clientX:row.left+row.width*(lane+.5)/4,clientY:row.top-offset};
              g.dispatchEvent(new PointerEvent('pointerdown',args));g.dispatchEvent(new PointerEvent('pointerup',args));
            };
            document.querySelector('[data-tool="draw"]').click();
            drawAt(1,18);return true;
            """)
        try await waitFor("!document.querySelector('#copyPattern').disabled")
        _ = try await evaluate(
            """
            getEl('lockTiming').click();
            if(!window.tap4kPatternAction('copyPattern')) throw Error('Native pattern copy unavailable');
            seekAt(355);
            if(!window.tap4kPatternAction('pasteMirror')) throw Error('Native paste unavailable');
            getEl('mirrorPattern').click();getEl('compare').click();
            if(!getEl('compareLabel').textContent.includes('1 original')) throw Error('Missing original position');
            getEl('undo').click();
            await window.tap4kSaveBeforeQuit();
            if(!(await readEdit()).notes.some(n=>n.t===355 && n.lane===2 && n.locked)) throw Error('Missing mirrored paste');
            if(getEl('compareLabel').hidden)throw Error('Missing comparison');
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            return true
            """)
        try await snapshot("edit-tools")
        _ = try await evaluate("getEl('saveBeatmap').click();return true")
        try await waitFor("document.body.classList.contains('selecting')")
        player.web.reload()
        try await waitFor(
            "!window.getEl && document.body.classList.contains('selecting') && !!document.getElementById('songEdit')"
        )
        _ = try await evaluate(
            "document.querySelector('#dockEdit').click();document.querySelector('#songEdit').click();return true"
        )
        try await waitFor(
            "!document.body.classList.contains('selecting') && document.getElementById('bookmarks').textContent.includes('Verse')"
        )
        _ = try await evaluate(
            """
            if(document.querySelector('#keyrow').textContent!=='DFJK') throw Error('Reset did not survive reload');
            const {restore}=await import('./storage.js');
            document.querySelector('#versions').click();
            const row=[...document.querySelectorAll('.revision')].find(r=>r.textContent.includes('Verse checkpoint'));
            if(!row)throw Error('Revision lost after reload');
            row.querySelector('button:last-child').click();
            await window.tap4kSaveBeforeQuit();
            if((await restore()).chart.p.notes.some(n=>n.t===355 && n.locked))throw Error('Restore did not revert edit');
            document.querySelector('#undo').click();await window.tap4kSaveBeforeQuit();
            if(!(await restore()).chart.p.notes.some(n=>n.t===355 && n.locked))throw Error('Restore undo failed');
            return true
            """)
        print(
            "Verified loop playback, keybinds, bookmark, lock, mirror paste, ghost and revision restore after reload."
        )
    }
    func checkLocalSave() async throws {
        try await waitFor("document.body.classList.contains('selecting')")
        if ProcessInfo.processInfo.environment["TAP4K_TEST_REOPEN"] == "1" {
            _ = try await evaluate(
                """
                const {restore}=await import('./storage.js');
                const {key,notes,points}=JSON.parse(localStorage.saveRestartFixture);
                const {chart}=await restore();
                if(chart.p.libraryKey!==key || document.querySelector('#songDifficulty').value!==key ||
                    JSON.stringify(chart.p.notes)!==notes || JSON.stringify(chart.p.points)!==points)
                    throw Error('Saved difficulty changed after process restart');
                return true;
                """)
            _ = try await evaluate(
                """
                const {restore}=await import('./storage.js');
                sessionStorage.demoBeforeReadFailure=JSON.stringify((await restore('violet-horizon')).chart.p.notes);
                window.beforeReadFailure=true;return true;
                """)
            let failFirstRead = """
                const transaction=IDBDatabase.prototype.transaction;
                IDBDatabase.prototype.transaction=function(...args){
                    IDBDatabase.prototype.transaction=transaction;
                    throw new DOMException('Temporary startup read failure','UnknownError');
                };
                """
            player.web.configuration.userContentController.addUserScript(
                WKUserScript(source: failFirstRead, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            player.web.reload()
            try await waitFor("!window.beforeReadFailure && document.body.classList.contains('selecting')")
            _ = try await evaluate(
                """
                const {restore}=await import('./storage.js');
                if((await restore()).chart.p.libraryKey!==JSON.parse(localStorage.saveRestartFixture).key ||
                    JSON.stringify((await restore('violet-horizon')).chart.p.notes)!==sessionStorage.demoBeforeReadFailure)
                    throw Error('A temporary startup failure overwrote the active chart or demo');
                return true;
                """)
            print(
                "Verified exact notes and timing in a second Mac app process, and safe startup after a temporary read failure."
            )
            return
        }
        _ = try await evaluate(
            """
            document.querySelector('#dockEdit').click();document.querySelector('#createDifficulty').click();
            document.querySelector('#difficultyName').value='Storage recovery';document.querySelector('#saveDifficulty').click();
            return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && !document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            const {restore}=await import('./storage.js');
            window.editErrors=[];window.addEventListener('error',e=>window.editErrors.push(e.message+' '+e.lineno));
            const key=(await restore()).chart.p.libraryKey;
            sessionStorage.autoKey=key;
            const grid=document.querySelector('#grid'),r=grid.getBoundingClientRect();
            document.querySelector('[data-tool="draw"]').click();grid.setPointerCapture=()=>{};
            for (const type of ['pointerdown','pointerup']) grid.dispatchEvent(new PointerEvent(type,{
                bubbles:true,button:0,pointerId:51,clientX:r.left+r.width/2+8,clientY:r.top+r.height/2
            }));
            delete grid.setPointerCapture;
            // Keep committing edits faster than the old trailing debounce.
            const bpm=document.querySelector('#bpm');
            let count=0, persisted=false;
            const timer=setInterval(()=>{
                bpm.value=120+(++count%7);
                bpm.dispatchEvent(new Event('change'));
            },40);
            try {
                for(let i=0;i<30;i++){
                    await new Promise(r=>setTimeout(r,50));
                    const saved=(await restore(key)).chart.p;
                    if(saved.notes.length===1 && saved.points[0].beat!==60000/128){
                        persisted=true;break;
                    }
                }
            } finally {clearInterval(timer)}
            if(!persisted){
                const saved=(await restore(key)).chart.p;
                throw Error('Autosave incomplete '+JSON.stringify({key,chart:saved.version,notes:saved.notes.length,beat:saved.points[0].beat,
                    editor:document.querySelector('#noteCounts').textContent,state:document.querySelector('#saveText').textContent,
                    toast:document.querySelector('#toast').textContent,box:[r.width,r.height],count,errors:window.editErrors.slice(0,3)}));
            }
            return true;
            """)
        try await waitFor("document.querySelector('#saveText').textContent==='Saved locally'")
        _ = try await evaluate(
            """
            const {restore}=await import('./storage.js'), p=(await restore(sessionStorage.autoKey)).chart.p;
            sessionStorage.autoNotes=JSON.stringify(p.notes);
            sessionStorage.autoTiming=JSON.stringify(p.points);
            window.beforeAutosaveReload=true;return true;
            """)
        player.web.reload()
        try await waitFor(
            "!window.beforeAutosaveReload && document.body.classList.contains('selecting') && document.querySelector('#songDifficulty').value===sessionStorage.autoKey"
        )
        _ = try await evaluate(
            """
            const {restore}=await import('./storage.js'), p=(await restore(sessionStorage.autoKey)).chart.p;
            if(JSON.stringify(p.notes)!==sessionStorage.autoNotes || JSON.stringify(p.points)!==sessionStorage.autoTiming)
                throw Error('Autosaved notes or timing changed on reopening');
            const mark=q=>getComputedStyle(document.querySelector(q),'::before').backgroundImage;
            if(mark('.difficulty-markers')!==mark('.key-mode') || !mark('.key-mode').includes('linear-gradient'))
                throw Error('Missing four-lane difficulty marker');
            document.querySelector('#dockEdit').click();document.querySelector('#songEdit').click();return true;
            """)
        try await waitFor(
            "!document.body.classList.contains('selecting') && !document.querySelector('#saveBeatmap').hidden"
        )
        // A note-only Save & return must not reopen or rewrite the session's audio file.
        _ = try await evaluate(
            """
            const originalPut=IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put=function(...args){
                if(this.name==='media')throw Error('Unexpected media rewrite');
                return originalPut.apply(this,args);
            };
            window.restorePut=()=>{IDBObjectStore.prototype.put=originalPut};
            document.querySelector('#saveBeatmap').click();return true;
            """)
        try await waitFor("document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            window.restorePut();
            const {localCatalog}=await import('./local-beatmaps.js');
            if((await localCatalog()).has(document.querySelector('#songDifficulty').value))
                throw Error('Unchanged media forced a recovery save');
            document.querySelector('#songEdit').click();return true;
            """)
        try await waitFor(
            "!document.body.classList.contains('selecting') && !document.querySelector('#saveBeatmap').hidden"
        )
        // Simulate an unavailable WebKit database even after a page reload.
        let denyStorage =
            "IDBDatabase.prototype.transaction=function(){throw new DOMException('Storage failure fixture','UnknownError')}"
        player.web.configuration.userContentController.addUserScript(
            WKUserScript(source: denyStorage, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        _ = try await evaluate(
            """
            const {restore,playsForSong,savePlay}=await import('./storage.js');
            await savePlay({id:'sibling-score',songKey:'violet-horizon',score:975000,playedAt:1});
            const original=await restore('violet-horizon');
            sessionStorage.original=JSON.stringify(original.chart.p.notes);
            sessionStorage.bytes=original.media.blob.size;
            sessionStorage.saveTestKey=(await restore()).chart.p.libraryKey;
            sessionStorage.scores=JSON.stringify(await playsForSong('violet-horizon'));
            const grid=document.querySelector('#grid'),r=grid.getBoundingClientRect();
            document.querySelector('[data-tool="draw"]').click();grid.setPointerCapture=()=>{};
            for (const type of ['pointerdown','pointerup']) grid.dispatchEvent(new PointerEvent(type,{
                bubbles:true,button:0,pointerId:32,clientX:r.left+r.width/2-8,clientY:r.top+r.height/2
            }));
            delete grid.setPointerCapture;

            """ + denyStorage + """
                ;const bpm=document.querySelector('#bpm');bpm.focus();
                bpm.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',key:'Escape',bubbles:true,cancelable:true}));return true;
                """)
        try await waitFor(
            "document.body.classList.contains('selecting') && document.querySelector('#songDifficulty').value===sessionStorage.saveTestKey"
        )
        _ = try await evaluate("window.beforeSaveReload=true;return true")
        player.web.reload()
        try await waitFor(
            "!window.beforeSaveReload && document.body.classList.contains('selecting') && document.querySelector('#songDifficulty').value===sessionStorage.saveTestKey"
        )
        _ = try await evaluate(
            """
            const {restore}=await import('./storage.js'), data=await restore(sessionStorage.saveTestKey);
            if(data.chart.p.notes.length!==2 || data.chart.p.version!=='Storage recovery' || data.media.blob.size!==Number(sessionStorage.bytes)) throw Error('Native save did not survive restart');
            document.querySelector('#dockEdit').click();document.querySelector('#songEdit').click();return true;
            """)
        try await waitFor(
            "!document.body.classList.contains('selecting') && !document.querySelector('#saveBeatmap').hidden"
        )
        player.web.configuration.userContentController.removeAllUserScripts()
        _ = try await evaluate("window.beforeSaveReload=true;return true")
        player.web.reload()
        try await waitFor("!window.beforeSaveReload && document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            const picker=document.querySelector('#songDifficulty');
            document.querySelector('#dockEdit').click();picker.value=sessionStorage.saveTestKey;picker.dispatchEvent(new Event('change'));
            document.querySelector('#songEdit').click();return true;
            """)
        try await waitFor(
            "!document.body.classList.contains('selecting') && !document.querySelector('#saveBeatmap').hidden"
        )
        _ = try await evaluate("document.querySelector('#saveBeatmap').click();return true")
        try await waitFor("document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            const {restore,playsForSong}=await import('./storage.js');
            const {localCatalog}=await import('./local-beatmaps.js');
            if((await localCatalog()).has(sessionStorage.saveTestKey) || (await restore(sessionStorage.saveTestKey)).chart.p.notes.length!==2)
                throw Error('Could not recover to the primary library');
            if(JSON.stringify((await restore('violet-horizon')).chart.p.notes)!==sessionStorage.original ||
                JSON.stringify(await playsForSong('violet-horizon'))!==sessionStorage.scores) throw Error('Sibling or scores changed');
            await window.tap4kSaveBeforeQuit();
            const {chart}=await restore(sessionStorage.saveTestKey);
            localStorage.saveRestartFixture=JSON.stringify({key:chart.p.libraryKey,notes:JSON.stringify(chart.p.notes),points:JSON.stringify(chart.p.points)});
            return true;
            """)
        print(
            "Verified forced storage failure, save and return, offline restart, recovery and sibling isolation."
        )
    }
    func run() async throws {
        let storeID =
            UUID(uuidString: ProcessInfo.processInfo.environment["TAP4K_TEST_STORE"] ?? "") ?? UUID()
        let store = WKWebsiteDataStore(forIdentifier: storeID)
        // All network requests from this test store go to an unavailable proxy.
        var offline = ProxyConfiguration(httpCONNECTProxy: .hostPort(host: "127.0.0.1", port: 9))
        offline.allowFailover = false
        store.proxyConfigurations = [offline]
        let root = Bundle.main.resourceURL!.appendingPathComponent("Studio")
        let testReview = ProcessInfo.processInfo.environment["TAP4K_TEST_REVIEW"] == "1"
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ReviewFixture.self]
        let reviewer =
            testReview ? BeatmapReviewer(session: URLSession(configuration: config), key: "fixture") : nil
        player = TestWindow(resources: root, store: store, reviewer: reviewer)
        let benchmark = ProcessInfo.processInfo.environment["TAP4K_TEST_FPS"] == "1"
        let testFullScreen = ProcessInfo.processInfo.environment["TAP4K_TEST_FULLSCREEN"] == "1"
        if ProcessInfo.processInfo.environment["TAP4K_TEST_MIN_WINDOW"] == "1" {
            let minimum = player.window.minSize
            player.window.setContentSize(
                player.window.contentRect(forFrameRect: NSRect(origin: .zero, size: minimum)).size)
        } else if benchmark && !testFullScreen, let screen = player.window.screen {
            player.window.setContentSize(screen.visibleFrame.size)
        }
        var backgroundClock: Task<Void, Never>?
        defer { backgroundClock?.cancel() }
        if !benchmark && ProcessInfo.processInfo.environment["TAP4K_TEST_BACKGROUND"] == "1" {
            // Drive the same gameplay handlers when macOS occludes the automation window.
            // The default test run exercises the real window focus and visibility events.
            let foreground = WKUserScript(
                source: """
                    Object.defineProperty(document,'hidden',{get:()=>false});
                    const frames=new Map();let frameID=0;
                    window.requestAnimationFrame=callback=>{frames.set(++frameID,callback);return frameID};
                    window.cancelAnimationFrame=id=>frames.delete(id);
                    // WebKit can clamp intervals to one second behind other windows.
                    // Let the host drive audio scheduling with the same real clock as the frames.
                    const intervals=new Map();
                    window.setInterval=(callback,ms,...args)=>{
                        intervals.set(++frameID,{callback,ms,args,next:performance.now()+ms});
                        return frameID;
                    };
                    window.clearInterval=id=>intervals.delete(id);
                    window.runTestFrame=()=>{
                        const now=performance.now();
                        for(const timer of intervals.values()){
                            if(now<timer.next)continue;
                            timer.next=now+timer.ms;
                            timer.callback(...timer.args);
                        }
                        for(const id of [...frames.keys()]){
                            const callback=frames.get(id);frames.delete(id);callback?.(now);
                        }
                    };
                    window.addEventListener('blur',e=>{if(e.isTrusted)e.stopImmediatePropagation()},true);
                    """, injectionTime: .atDocumentStart, forMainFrameOnly: true)
            player.web.configuration.userContentController.addUserScript(foreground)
            // WebKit throttles JavaScript timers when occluded. Drive test frames from the host.
            backgroundClock = Task {
                while !Task.isCancelled {
                    _ = try? await player.web.evaluateJavaScript("window.runTestFrame?.(); true")
                    try? await Task.sleep(nanoseconds: 16_666_667)
                }
            }
        }
        player.open()
        NSApp.activate(ignoringOtherApps: true)
        try await waitFor("document.querySelector('#saveText')?.textContent === 'Saved locally'")
        if ProcessInfo.processInfo.environment["TAP4K_TEST_EDIT_TOOLS"] == "1" {
            if testFullScreen {
                player.reveal()
                try await Task.sleep(nanoseconds: 700_000_000)
                if !player.window.styleMask.contains(.fullScreen) {
                    do { try await toggleFullScreen(entering: true) } catch {
                        guard let screen = player.window.screen,
                            !player.window.styleMask.contains(.fullScreen)
                        else { throw error }
                        print("Native transition unavailable. Checking the maximized window.")
                        player.window.setFrame(screen.visibleFrame, display: true)
                        try await Task.sleep(nanoseconds: 500_000_000)
                    }
                }
                print("Testing editor bounds at", player.web.bounds.size)
            }
            try await checkEditingTools()
            if testFullScreen && player.window.styleMask.contains(.fullScreen) {
                try await toggleFullScreen(entering: false)
            }
            return
        }
        if ProcessInfo.processInfo.environment["TAP4K_TEST_LOCAL_SAVE"] == "1" {
            try await checkLocalSave()
            return
        }
        if ProcessInfo.processInfo.environment["TAP4K_TEST_PLAYBACK_CLOCK"] == "1" {
            try await waitFor("document.body.classList.contains('selecting')")
            _ = try await evaluate(
                """
                const get=id=>document.getElementById(id);
                get('dockSettings').click();
                for(const [id,value] of [['universalOffset','-37'],['music','0'],['hits','0']]){
                    get(id).value=value;get(id).dispatchEvent(new Event('change'));
                }
                get('closeDialog').click();
                const {StudioAudio}=await import('./audio.js'), start=StudioAudio.prototype.start;
                StudioAudio.prototype.start=function(...args){window.clockMixer=this;return start.apply(this,args)};
                get('songPlay').click();return true;
                """)
            for transition in ["pause", "route", "finish"] {
                try await waitFor(
                    "document.body.classList.contains('playing') && window.clockMixer?.now()>500")
                let error = try await evaluate(
                    """
                    const mixer=clockMixer, ctx=mixer.ctx, samples=[];
                    for(let i=0;i<50;i++){
                        await new Promise(resolve=>setTimeout(resolve,16));
                        const stamp=ctx.getOutputTimestamp(), wall=performance.now();
                        if(stamp.performanceTime<=0 || wall-stamp.performanceTime>250)continue;
                        const heard=stamp.contextTime+(wall-stamp.performanceTime)/1000;
                        const expected=(heard-mixer.timeForNote(0))*1000*mixer.rate;
                        samples.push(Math.abs(mixer.musicPosition(mixer.now(wall))-expected));
                    }
                    if(!samples.length || mixer.universalOffset!==-37)throw Error('Output clock or saved offset unavailable');
                    samples.sort((a,b)=>a-b);
                    const p95=samples[Math.floor(samples.length*.95)];
                    if(p95>12)throw Error('Playback diverged from output timestamps by '+p95+' ms');
                    return p95;
                    """)
                print("Native output timestamp comparison before", transition, "(p95 ms):", error ?? "")
                if transition == "finish" { break }
                if transition == "route" {
                    NSWorkspace.shared.notificationCenter.post(
                        name: NSWorkspace.didWakeNotification, object: nil)
                } else {
                    _ = try await evaluate(
                        "window.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',bubbles:true}));return true"
                    )
                }
                try await waitFor("document.querySelector('#pauseScreen').open")
                _ = try await evaluate("document.getElementById('pauseResume').click();return true")
            }
            return
        }
        if testReview {
            try await checkBeatmapReview()
            return
        }
        if benchmark {
            try await benchmarkPlayback(fullScreen: testFullScreen)
            if testFullScreen { try await toggleFullScreen(entering: false) }
            return
        }
        if testFullScreen {
            try await toggleFullScreen(entering: true)
            print("Testing native fullscreen at", player.web.bounds.size)
        }
        // Render actual Web Audio buffers and inspect the soundtrack and hitsound channels separately.
        _ = try await evaluate(
            """
            const {StudioAudio}=await import('./audio.js');
            const hz=48000;
            for (const shift of [-60,0,80]) {
                const ctx=new OfflineAudioContext(2,hz,hz), mixer=new StudioAudio(ctx);
                const channels=ctx.createChannelMerger(2);
                mixer.music.disconnect();mixer.hit.disconnect();
                mixer.music.connect(channels,0,0);mixer.hit.connect(channels,0,1);channels.connect(ctx.destination);
                const song=ctx.createBuffer(1,hz/4,hz);
                song.getChannelData(0)[hz/10]=1;
                const click=ctx.createBuffer(1,16,hz);click.getChannelData(0)[0]=1;
                mixer.universalOffset=shift;
                mixer.start(song,0,1,.2);
                mixer.sample(click);
                mixer.sample(click,1,mixer.timeForNote(100));
                const mix=await ctx.startRendering();
                const peaks=channel=>{
                    const out=[],data=mix.getChannelData(channel);
                    for(let i=0;i<data.length;i++) if(Math.abs(data[i])>.5) out.push(i);
                    return out;
                };
                const music=peaks(0),hits=peaks(1);
                const expectedBeat=Math.round(hz*(.3+shift/1000));
                const expectedTap=Math.round(hz*Math.max(0,shift)/1000);
                if(music.length!==1 || hits.length!==2 || Math.abs(music[0]-expectedBeat)>1 ||
                   Math.abs(hits[1]-expectedBeat)>1 || Math.abs(hits[0]-expectedTap)>1)
                    throw Error('Rendered audio offset '+shift+' ms: music='+music+', hits='+hits);
            }
            const ctx=new OfflineAudioContext(1,hz,hz), mixer=new StudioAudio(ctx);
            mixer.music.gain.value=1;mixer.hit.gain.value=0;
            const song=ctx.createBuffer(1,hz,hz);song.getChannelData(0).fill(1);
            mixer.start(song,0,1,0,true);
            mixer.testBeat(false,.2);mixer.testBeat(true,.5);
            const data=(await ctx.startRendering()).getChannelData(0);
            const bed=data[Math.floor(.1*hz)];
            const clickPeak=at=>data.slice(at*hz,(at+.1)*hz).reduce((p,s)=>Math.max(p,Math.abs(s-bed)),0);
            if(Math.abs(bed-.30)>.001 || clickPeak(.2)<bed*1.5 || clickPeak(.5)<bed*1.5 || data.some(s=>Math.abs(s)>1))
                throw Error('BPM test click is masked by the soundtrack or exceeds full scale');
            return true;
            """)
        try await waitFor(
            "document.body.classList.contains('selecting') && document.querySelectorAll('#songList .song-header').length===3"
        )
        assert(player.window.toolbar == nil)
        try await snapshot("song-select")
        for (selector, screen) in [
            ("#dockSettings", "settings"), ("[data-section='gameplay']", "gameplay-settings"),
            ("[data-section='audio']", "audio-settings"), ("#calibrate", "calibration"),
        ] {
            if screen == "calibration" {
                _ = try await evaluate(
                    """
                    const {StudioAudio}=await import('./audio.js');
                    const sample=StudioAudio.prototype.sample;
                    StudioAudio.prototype.sample=function(buffer,gain,when,output){
                        if(!window.calMixer && output && output!==this.hit){
                            window.calMixer=this;window.calFirst=when;
                            StudioAudio.prototype.sample=sample;
                        }
                        return sample.call(this,buffer,gain,when,output);
                    };
                    return true;
                    """)
            }
            _ = try await evaluate(
                "document.querySelector(selector).click();return true", args: ["selector": selector])
            if screen == "settings" {
                _ = try await evaluate(
                    """
                    const offset=document.querySelector('#universalOffset'), steps=offset.closest('.numeric-field').querySelectorAll('button');
                    const initial=offset.valueAsNumber;
                    steps[0].click();
                    if(offset.valueAsNumber!==initial+1) throw Error('Offset increase failed');
                    steps[1].click();
                    if(offset.valueAsNumber!==initial) throw Error('Offset decrease failed');
                    const volume=document.querySelector('#music'), previous=volume.value;
                    volume.value='0.25';volume.dispatchEvent(new Event('input'));
                    if(getComputedStyle(volume).appearance!=='none' || volume.style.getPropertyValue('--range-fill')!=='25%')
                        throw Error('Slider skin did not track the current volume');
                    volume.value=previous;volume.dispatchEvent(new Event('input'));
                    const button=document.querySelector('#kit-picker');
                    button.click();
                    const menu=document.querySelector('#kit-options:popover-open');
                    if (!menu || !menu.closest('dialog') || !menu.querySelector('[aria-selected="true"]'))
                        throw Error('Hitsound options did not open in the settings dialog');
                    if (![...menu.querySelectorAll('[role="option"]')].some(o=>o.textContent.trim()==='WhiteCat Mild'))
                        throw Error('WhiteCat Mild is missing from the hitsound picker');
                    button.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
                    if (!document.querySelector('#dialog').open || document.querySelector('.choice-menu'))
                        throw Error('Escape did not dismiss only the hitsound picker');
                    return true;
                    """)
            }
            if screen == "gameplay-settings" {
                _ = try await evaluate(
                    """
                    const box=document.querySelector('#mirror'), before=box.checked;
                    box.labels[0].click();
                    if(getComputedStyle(box).appearance!=='none' || box.checked===before)
                        throw Error('Skinned checkbox did not toggle through its label');
                    box.labels[0].click();
                    return true;
                    """)
            }
            try await snapshot(screen)
        }
        try await waitFor("!!window.calMixer")
        if ProcessInfo.processInfo.environment["TAP4K_TEST_CALIBRATION"] == "1" {
            let timing = try await evaluate(
                """
                const mixer=window.calMixer, ctx=mixer.ctx, lead=[];
                const buffered=mixer.samples.size;
                if(buffered<16)throw Error('Calibration taps were not queued on the audio clock');
                for(let i=0;i<30;i++){
                    const t=ctx.getOutputTimestamp?.(), now=performance.now();
                    if(t?.performanceTime>0)lead.push(Math.round(1000*(ctx.currentTime-t.contextTime)-(now-t.performanceTime)));
                    await new Promise(resolve=>setTimeout(resolve,25));
                }
                return JSON.stringify({queued:buffered,validTimestamps:lead.length,
                    renderLeadRangeMs:lead.length?[Math.min(...lead),Math.max(...lead)]:null});
                """)
            print("Calibration audio clock:", timing ?? "")
        }

        _ = try await evaluate(
            """
            const get=id=>document.getElementById(id), mixer=window.calMixer;
            const press=(code,key,shiftKey=false)=>window.dispatchEvent(new KeyboardEvent('keydown',{code,key,shiftKey,bubbles:true,cancelable:true}));
            try {
                for(let beat=0;beat<20;beat++){
                    mixer.outputTime=()=>window.calFirst+beat*.6+.042;
                    press('KeyF','f');press('KeyJ','j');
                }
                if(get('calValue').textContent!=='-42 ms' || get('calTrack').hidden ||
                   !get('calStatus').textContent.includes('16 steady taps'))throw Error('Incorrect calibration from signed tap errors: '+get('calValue').textContent+' / '+get('calStatus').textContent);
                press('ArrowRight','ArrowRight',true);
                if(get('calValue').textContent!=='-37 ms' || mixer.universalOffset!==0)throw Error('Fine-tune changed the saved offset before Apply');
                mixer.outputTime=()=>window.calFirst+20*.6+.037;
                press('KeyK','k');
                if(get('calStatus').textContent!=='On time')throw Error('Preview uses the wrong judgement line');
                get('applyOffset').click();
                if(get('universalOffset').value!=='-37' || mixer.universalOffset!==-37)throw Error('Apply failed to update the audio engine');
            } finally {delete mixer.outputTime}
            get('calibrate').click();return true;
            """)
        try await waitFor("document.getElementById('calStatus')?.textContent.includes('Count-in')")
        _ = try await evaluate(
            """
            const get=id=>document.getElementById(id);
            get('calSwitch').click();get('calPlus').click();get('backOptions').click();
            if(get('universalOffset').value!=='-37')throw Error('Cancel saved a preview');
            get('universalOffset').value='0';get('universalOffset').dispatchEvent(new Event('change'));
            return true;
            """)
        if ProcessInfo.processInfo.environment["TAP4K_TEST_CALIBRATION"] == "1" {
            _ = try await evaluate("document.querySelector('#calibrate').click();return true")
            try await waitFor("document.querySelector('#calStatus')?.textContent.includes('Count-in')")
            _ = try await evaluate(
                """
                window.dispatchEvent(new Event('tap4kaudioroutechange'));
                if(document.querySelector('#calPhase') || document.querySelector('#universalOffset').value!=='0')
                    throw Error('An output switch kept a mixed-device calibration or changed the saved offset');
                return true;
                """)
            print("Verified calibration, audio scheduling, fine-tuning, Apply, Cancel and output changes.")
            return
        }
        _ = try await evaluate("document.querySelector('#closeDialog').click();return true")
        _ = try await evaluate(
            """
            const list=document.querySelector('#songList'), search=document.querySelector('#songSearch');
            await document.fonts.ready;
            if (document.querySelector('#songSelect h1')?.id !== 'selectTitle' || document.querySelector('#libraryHeading'))
                throw Error('The selected song should be the library heading');
            for (const [selector, family, sample] of [
                ['#selectTitle','Figtree','Violet Horizon'],
                ['.song-row-copy strong','Tap4K Keybed','Violet Horizon'],
                ['#selectArtist','DM Sans','Tap'],
                ['#selectTempo','Orbitron figures','128']
            ]) {
                const style=getComputedStyle(document.querySelector(selector));
                const faces=await document.fonts.load(style.fontWeight+' 24px "'+family+'"',sample);
                if (!style.fontFamily.includes(family) || !faces.length) throw Error('Missing '+family+' on '+selector);
            }
            if (!/★/.test(document.querySelector('#selectVersion').textContent)) throw Error('Star rating is missing');
            if (!document.querySelector('#dockSongs svg') || !document.querySelector('#songPlay svg')) throw Error('Missing in-game buttons');
            if (document.querySelector('.dock-brand') || document.querySelector('#songEdit').getClientRects().length || !document.querySelector('#songPlay').getClientRects().length)
                throw Error('Play mode exposes edit actions or the removed brand');
            if(['songTitleEdit','songArtistEdit','songCoverEdit','editorTitleEdit','editorArtistEdit','trackCoverEdit'].some(id=>document.getElementById(id).getClientRects().length))
                throw Error('Play mode exposes metadata editing');
            const selected=list.querySelector('.song-header[aria-expanded="true"]'), other=list.querySelector('.song-header[aria-expanded="false"]');
            const row=selected.nextElementSibling.querySelector('.beatmap-option');
            if(!row.getClientRects().length || !row.querySelector('.beatmap-name').textContent ||
               !row.querySelector('.mapper-credit').textContent || row.querySelector('.star-meter').childElementCount!==10 ||
               list.querySelectorAll('.beatmap-options:not([hidden])').length!==1)
                throw Error('Single-beatmap selection did not expose its difficulty, mapper and star meter');
            if (other.getBoundingClientRect().left-selected.getBoundingClientRect().left < 8) throw Error('Selected song does not protrude');
            search.value='tidal';search.dispatchEvent(new Event('input'));
            if(list.children.length!==1 || document.querySelector('#selectTitle').textContent!=='Tidal Glass') throw Error('Search failed');
            const startPreview=AudioBufferSourceNode.prototype.start;
            AudioBufferSourceNode.prototype.start=function(...args){
                window.previewVoice=this;window.previewArgs=args;
                AudioBufferSourceNode.prototype.start=startPreview;return startPreview.apply(this,args);
            };
            document.querySelector('#songPreview').click();
            return true;
            """)
        try await waitFor(
            "!!window.previewVoice && document.querySelector('#songPreview').getAttribute('aria-pressed')==='true'"
        )
        _ = try await evaluate(
            """
            window.oldPreview=previewVoice;
            const start=AudioBufferSourceNode.prototype.start;
            AudioBufferSourceNode.prototype.start=function(...args){
                window.previewVoice=this;window.recoveredPreviewOffset=args[1];
                AudioBufferSourceNode.prototype.start=start;return start.apply(this,args);
            };
            window.dispatchEvent(new Event('blur'));
            if(previewArgs.length!==2 || document.querySelector('#songPreview').getAttribute('aria-pressed')!=='true')
                throw Error('Preview was cut short or stopped on an app switch');
            oldPreview.disconnect();
            window.dispatchEvent(new Event('tap4kaudioroutechange'));return true;
            """)
        try await waitFor(
            "previewVoice.context!==oldPreview.context && oldPreview.context.state==='closed' && previewVoice.context.state==='running' && recoveredPreviewOffset>=previewArgs[1] && document.querySelector('#songPreview').getAttribute('aria-pressed')==='true'"
        )
        try await verifyMusicSignal(from: "previewVoice")
        _ = try await evaluate(
            """
            document.querySelector('#dockEdit').click();
            if(!document.body.classList.contains('mapping') || document.querySelector('#songPlay').getClientRects().length) throw Error('Edit mode still exposes Play');
            document.querySelector('#songPlay').click();
            document.querySelector('#songTitleEdit').click();return true;
            """)
        try await waitFor("document.querySelector('#newTitle')?.value==='Tidal Glass'")
        _ = try await evaluate(
            """
            document.querySelector('#newTitle').value='Tidal Glass <Reprise> — Reflections on the Far Side of the Midnight Sea';document.querySelector('#saveTitle').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#selectTitle').textContent==='Tidal Glass <Reprise> — Reflections on the Far Side of the Midnight Sea'"
        )
        _ = try await evaluate("document.querySelector('#songArtistEdit').click();return true")
        try await waitFor("document.querySelector('#newArtist')?.value==='Tap4K'")
        _ = try await evaluate(
            "document.querySelector('#newArtist').value='  A & B  ';document.querySelector('#saveArtist').click();return true"
        )
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#selectArtist').textContent==='A & B'"
        )

        _ = try await evaluate(
            """
            const heading=document.querySelector('#selectTitle'), pencil=document.querySelector('#songTitleEdit');
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
                for(const el of [document.querySelector('.song-row strong')]){
                    if(!el.classList.contains('scrolling-title') || !el.firstElementChild.getAnimations().length ||
                       el.firstElementChild.dataset.repeat!==el.textContent) throw Error('Long title did not cycle');
                }
            }
            const titleText=document.createRange();titleText.selectNodeContents(heading);
            const lines=[...titleText.getClientRects()], box=heading.getBoundingClientRect();
            if(lines.length<2 || heading.getAnimations({subtree:true}).length ||
                lines.some(r=>r.left<box.left-1 || r.right>box.right+1 || r.bottom>box.bottom+1))
                throw Error('The full song heading must wrap inside its allotted space');
            const titleRect=heading.getBoundingClientRect(), editRect=pencil.getBoundingClientRect();
            if(titleRect.right>editRect.left || Math.abs((titleRect.top+titleRect.bottom-editRect.top-editRect.bottom)/2)>5)
                throw Error('Title overlaps or misaligns the edit button');
            const {restore}=await import('./storage.js');
            if((await restore()).chart.p.libraryKey!=='violet-horizon' || document.querySelector('#songSearch').value!=='tidal' ||
                document.querySelector('.song-row strong').textContent!=='Tidal Glass <Reprise> — Reflections on the Far Side of the Midnight Sea') throw Error('Library rename changed the active chart or filter');
            document.querySelector('#songCoverEdit').click();return true;
            """)
        try await waitFor(
            "!!document.querySelector('#adjustCover') && !document.querySelector('#adjustCover').hidden")
        _ = try await evaluate("document.querySelector('#adjustCover').click();return true")
        try await waitFor("!!document.querySelector('#cropSurface')")
        _ = try await evaluate(
            "document.querySelector('#backCrop').click();document.querySelector('.cover-library button:nth-child(2)').click();return true"
        )
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#songArt').src.startsWith('blob:')"
        )
        _ = try await evaluate(
            """
            const src=document.querySelector('#songArt').src;
            if(src!==document.querySelector('#selectBackdrop').src || src!==document.querySelector('.song-row img').src)
                throw Error('Library artwork did not refresh throughout song selection');
            document.querySelector('#songEdit').click(); return true;
            """)
        try await waitFor(
            "!document.body.classList.contains('selecting') && document.querySelector('#trackTitle').textContent==='Tidal Glass <Reprise> — Reflections on the Far Side of the Midnight Sea' && !document.body.classList.contains('practice')"
        )
        _ = try await evaluate(
            """
            window.checkEditorTitle=()=>{
                const title=document.querySelector('#trackTitle'), range=document.createRange();
                range.selectNodeContents(title);
                const lines=[...range.getClientRects()], left=document.querySelector('#artist').getBoundingClientRect().left;
                const pencil=document.querySelector('#editorTitleEdit').getBoundingClientRect();
                if(!lines.length || Math.abs(lines[0].left-left)>2 || lines.some(line=>line.right>pencil.left))
                    throw Error('Editor title must start at the artist’s left edge and leave room for editing');
            };
            window.checkEditorTitle();
            document.querySelector('#editorTitleEdit').click();document.querySelector('#newTitle').value='Tidal Glass';
            document.querySelector('#saveTitle').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#trackTitle').textContent==='Tidal Glass'"
        )
        _ = try await evaluate(
            """
            window.checkEditorTitle();
            document.querySelector('#trackCoverEdit').click();document.querySelector('.cover-library button').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#cover').alt==='Signal Bloom'"
        )
        _ = try await evaluate(
            """
            window.laneBounds = () => ['grid','keyrow'].flatMap(id=>{
                const r=document.getElementById(id).getBoundingClientRect();
                return [r.x,r.y,r.width,r.height];
            });
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            window.editBounds=window.laneBounds();return true;
            """)
        try await snapshot("editor-playfield")
        player.command("dockSongs")
        try await waitFor("document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            document.querySelector('#dockPlay').click();
            document.querySelector('.song-row[data-key="violet-horizon"]').click();
            document.querySelector('#songPlay').click();return true;
            """)
        try await waitFor("document.body.classList.contains('playing')")
        _ = try await evaluate(
            """
            const {setSongTitle}=await import('./song-title.js');
            const title=document.querySelector('#trackTitle'), original=title.textContent;
            const left=document.querySelector('#artist').getBoundingClientRect().left;
            const right=document.querySelector('.trackinfo').getBoundingClientRect().right;
            try {
                for(const sample of [original, 'Reflections on the Far Side of the Midnight Sea', 'Midnight'.repeat(12)]) {
                    setSongTitle(title,sample);
                    const range=document.createRange();range.selectNodeContents(title);
                    const lines=[...range.getClientRects()];
                    if(!lines.length || lines.some(line=>Math.abs(line.left-left)>2 || line.right>right+1))
                        throw Error('Gameplay title has a leading gap or extends beyond the song details');
                }
            } finally {setSongTitle(title,original)}
            return true;
            """)
        try await snapshot("gameplay")
        _ = try await evaluate(
            """
            const {StudioAudio}=await import('./audio.js');
            const {demoProject}=await import('./core.js');
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            const bounds=window.laneBounds();
            if(bounds.some((v,i)=>Math.abs(v-window.editBounds[i])>.1)) throw Error('Playfield mismatch: edit '+window.editBounds+' play '+bounds);
            const grid=document.querySelector('#grid'), bed=document.querySelector('#laneBed');
            if(grid.width>=grid.clientWidth*devicePixelRatio*.8 || bed.width!==grid.width || bed.height!==grid.height)
                throw Error('Playfield layers did not use lane-sized Retina surfaces');
            const fps=document.querySelector('#fps'), counter=fps.getBoundingClientRect(), stage=grid.getBoundingClientRect();
            if(fps.hidden || !counter.width || counter.right>stage.right || counter.bottom>stage.bottom ||
               counter.left<document.querySelector('#keyrow').getBoundingClientRect().right)
                throw Error('FPS counter is outside its gameplay corner');
            const original=StudioAudio.prototype.now;
            const ticks=document.querySelector('#errorTicks');
            const key=(type,lane)=>window.dispatchEvent(new KeyboardEvent(type,{code:['KeyD','KeyF','KeyJ','KeyK'][lane],bubbles:true}));
            let time=0;
            StudioAudio.prototype.now=()=>time;
            try {
                const tap=(lane,t)=>{time=t;key('keydown',lane);key('keyup',lane)};
                const notes=demoProject().notes;
                tap(notes[0].lane,notes[0].t-42);
                tap(notes[1].lane,notes[1].t+42);
                tap(notes[2].lane,notes[2].t);
                const hold=notes.find(n=>n.end!==null);
                time=hold.t;key('keydown',hold.lane);
                window.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',bubbles:true}));
                document.querySelector('#pauseResume').click();
                for(let i=0;i<100 && !document.body.classList.contains('playing');i++)
                    await new Promise(resolve=>setTimeout(resolve,10));
                if(!document.body.classList.contains('playing')) throw Error('Held note did not resume');
                time=hold.end+50;key('keyup',hold.lane);
                const x=[...ticks.children].map(t=>Number(t.getAttribute('x1')));
                if(x.length!==5 || x[0]>=120 || x[1]<=120 || x[2]!==120 || x[3]!==120 || x[4]<=x[1])
                    throw Error('Unexpected early, late, exact, or hold timing marks: '+x);
                if(document.querySelector('#hitError') || !document.querySelector('#feedback').textContent)
                    throw Error('Per-hit feedback must show the judgement without a timing label');
                if(!document.querySelector('#errorSummary').textContent.includes('average 10 ms'))
                    throw Error('Recent hit error average is incorrect');
            } finally {StudioAudio.prototype.now=original}
            window.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',bubbles:true}));
            const pause=document.querySelector('#pauseScreen');
            if(!pause.open || ticks.childElementCount!==5) throw Error('Pause lost timing history');
            document.querySelector('#editorTab').click();
            if(!document.body.classList.contains('practice')) throw Error('Shortcut bypassed the pause menu');
            document.querySelector('#pauseRetry').click();
            return true;
            """)
        try await waitFor(
            "document.body.classList.contains('playing') && !document.querySelector('#errorTicks').childElementCount"
        )
        _ = try await evaluate(
            """
            const {StudioAudio}=await import('./audio.js'), {demoProject}=await import('./core.js');
            const first=demoProject().notes[0], now=StudioAudio.prototype.now, start=StudioAudio.prototype.start;
            StudioAudio.prototype.now=()=>first.t;
            try {
                const code=['KeyD','KeyF','KeyJ','KeyK'][first.lane];
                window.dispatchEvent(new KeyboardEvent('keydown',{code,bubbles:true}));
                window.restartLane=code;
                window.tap4kDisplayFrame(); // The HUD batches chord judgements until the next frame.
            } finally {StudioAudio.prototype.now=now}
            if(Number(document.querySelector('#hudScore').textContent)===0 || !document.querySelector('#keyrow .down'))
                throw Error('Restart fixture did not score a hit with a lane held');
            window.restartOffsets=[];
            StudioAudio.prototype.start=function(buffer,offset,...args){
                window.restartOffsets.push(offset);return start.call(this,buffer,offset,...args);
            };
            window.restoreRestartProbe=()=>{StudioAudio.prototype.start=start};
            document.querySelector('#grid').focus();return true;
            """)
        let tab = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: player.window.windowNumber,
            context: nil, characters: "\t", charactersIgnoringModifiers: "\t", isARepeat: false, keyCode: 48)!
        player.window.sendEvent(tab)
        try await waitFor("window.restartOffsets.length===1 && document.body.classList.contains('playing')")
        _ = try await evaluate(
            """
            const repeat=new KeyboardEvent('keydown',{code:'Tab',key:'Tab',repeat:true,bubbles:true,cancelable:true});
            document.querySelector('#grid').dispatchEvent(repeat);
            window.dispatchEvent(new KeyboardEvent('keyup',{code:window.restartLane,bubbles:true}));
            window.restoreRestartProbe();
            if(!repeat.defaultPrevented || window.restartOffsets.join(',')!=='0' ||
               Number(document.querySelector('#hudScore').textContent)!==0 || document.querySelector('#combo').textContent ||
               document.querySelector('#errorTicks').childElementCount || document.querySelector('#keyrow .down') ||
               document.querySelector('#pauseScreen').open)throw Error('Tab did not start one clean run from zero');
            return true;
            """)
        _ = try await evaluate(
            """
            window.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',bubbles:true}));
            document.querySelector('#pauseLeave').click();return true;
            """)
        try await waitFor("document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            document.querySelector('#dockEdit').click();
            if (document.querySelector('#trackTitle').textContent !== 'Violet Horizon') throw Error('Missing demo');
            let blocked = false;
            try { await fetch('https://offline.invalid/'); } catch { blocked=true; }
            if (!blocked) throw Error('External request was allowed');
            document.querySelector('#songEdit').click();return true;
            """)
        try await waitFor(
            "document.body.classList.contains('mapping') && !document.body.classList.contains('selecting')")
        _ = try await evaluate(
            "document.querySelector('#dockImport').click();document.querySelector('#pickAudio').click();return true"
        )
        try await waitFor(
            "document.querySelectorAll('dialog[open] .cover-library button').length===50 && document.querySelector('#trackTitle').textContent==='Offline check'"
        )
        _ = try await evaluate(
            """
            const tiles=[...document.querySelectorAll('.cover-library button')];
            const seen=new Set();
            await Promise.all(tiles.map(async tile=>{
                const img=tile.querySelector('img');
                img.loading='eager';await img.decode();
                if(img.naturalWidth!==768 || img.naturalHeight!==768 || !tile.textContent.trim()) throw Error('Invalid cover '+tile.dataset.cover);
                seen.add(img.src);
            }));
            if(seen.size!==50 || tiles[0].textContent!=='Signal Bloom' || tiles[49].textContent!=='Last Light')
                throw Error('Cover library titles or paths are out of order');
            return true;
            """)
        try await snapshot("cover-picker")
        _ = try await evaluate("document.querySelector('#chooseCoverFile').click();return true")
        try await waitFor("!!document.querySelector('#cropSurface')")
        _ = try await evaluate(
            """
            const previews=[...document.querySelectorAll('.crop-previews canvas')];
            const before=previews.map(canvas=>canvas.toDataURL());
            const zoom=document.querySelector('#cropZoom');zoom.value='1.75';zoom.dispatchEvent(new Event('input'));
            document.querySelector('#cropSurface').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'}));
            if(previews.length!==3 || previews.some((canvas,i)=>canvas.toDataURL()===before[i]))
                throw Error('Cover previews did not update after framing');
            return true;
            """)
        try await snapshot("cover-framing")
        _ = try await evaluate(
            "document.querySelector('#resetCrop').click();document.querySelector('#saveCrop').click();return true"
        )
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#cover').alt==='02.jpg'")
        _ = try await evaluate(
            """
            await window.tap4kSaveBeforeQuit();
            const {restore}=await import('./storage.js');
            const {media}=await restore();
            const jpg=new Uint8Array(await media.artwork.arrayBuffer());
            const sample=new Uint8Array(await (await fetch('./assets/covers/02.jpg')).arrayBuffer());
            if(media.artwork.type!=='image/jpeg' || jpg.length!==sample.length || !jpg.every((v,i)=>v===sample[i]))
                throw Error('JPG import changed the file');
            document.querySelector('#trackCoverEdit').click();return true;
            """)
        _ = try await evaluate(
            """
            const input=document.querySelector('#customCover');
            window.coverCancel=new Promise(resolve=>input.addEventListener('cancel',resolve,{once:true}));
            document.querySelector('#chooseCoverFile').click();
            await window.coverCancel;return true;
            """)
        _ = try await evaluate(
            """
            const input=document.querySelector('#customCover'), dt=new DataTransfer();
            dt.items.add(new File([new Uint8Array([137,80,78,71,13,10,26,10])],'broken.png',{type:'image/png'}));
            input.files=dt.files;input.dispatchEvent(new Event('change'));return true;
            """)
        try await waitFor(
            "!document.querySelector('#coverError').hidden && document.querySelector('#cover').alt==='02.jpg'"
        )
        _ = try await evaluate("document.querySelector('.cover-library button').click();return true")
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#cover').alt==='Signal Bloom'"
        )
        _ = try await evaluate("document.querySelector('#trackCoverEdit').click();return true")
        _ = try await evaluate("document.querySelector('#chooseCoverFile').click();return true")
        try await waitFor("!!document.querySelector('#cropSurface')")
        _ = try await evaluate(
            """
            const stage=document.querySelector('#cropSurface');
            stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));
            if(stage.width!==2 || stage.getContext('2d').getImageData(1,0,1,1).data[3]!==0)
                throw Error('Repositioned PNG preview used the wrong pixels');
            document.querySelector('#saveCrop').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#cover').alt==='custom-cover.png'"
        )
        try await waitFor("document.querySelector('#trackTitle').textContent === 'Offline check'")
        _ = try await evaluate(
            """
            if (Math.abs(Number(document.querySelector('#bpm').value)-128)>.5) throw Error('Tempo detection failed');
            const points=[...document.querySelectorAll('#pointNav .timingJump')];
            if(points.length!==2 || Math.abs(parseFloat(points[1].querySelector('span').textContent)-160)>.5)
                throw Error('Imported MP3 is missing its 160 BPM section: '+points.map(p=>p.textContent));
            points[1].click();
            if(Math.abs(Number(document.querySelector('#offset').value)-11430)>180) throw Error('Tempo change is off-grid');
            document.querySelector('#editorDetect').click();return true;
            """)
        try await waitFor("document.querySelectorAll('.tempoResult').length===2")
        _ = try await evaluate(
            "document.querySelector('#applyTiming').click();document.querySelector('#rewind').click();document.querySelector('#record').click();return true"
        )
        try await waitFor("document.querySelector('#record').classList.contains('active')")
        _ = try await evaluate(
            """
            const sleep=ms=>new Promise(r=>setTimeout(r,ms));
            const key=(type,code)=>window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
            await sleep(200);key('keydown','KeyD');key('keydown','KeyK');await sleep(45);
            key('keyup','KeyK');await sleep(360);key('keyup','KeyD');document.querySelector('#record').click();
            document.querySelector('#settings').click();const off=document.querySelector('#universalOffset');
            off.value='34';off.dispatchEvent(new Event('change'));document.querySelector('#closeDialog').click();
            await window.tap4kSaveBeforeQuit(); return true;
            """)
        try await waitFor(
            "document.querySelector('#noteCounts').textContent === '1 single note · 1 held note'")
        _ = try await evaluate(
            """
            document.querySelector('#exportBtn').click();document.querySelector('#exportFile').click();return true;
            """)
        for _ in 0..<80 {
            if FileManager.default.fileExists(atPath: player.exported.path) { break }
            try await Task.sleep(nanoseconds: 120_000_000)
        }
        let bytes = try Data(contentsOf: player.exported)
        let originalCover = try Data(
            contentsOf: Bundle.main.resourceURL!.appendingPathComponent("custom-cover.png"))
        defer { try? FileManager.default.removeItem(at: player.exported) }
        _ = try await evaluate(
            """
            const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
            const zip=await JSZip.loadAsync(bytes);
            const osu=await zip.file(Object.keys(zip.files).find(n=>n.endsWith('.osu'))).async('string');
            if (!zip.file('Offline check.mp3') || !osu.includes(',128,') || !osu.includes('[TimingPoints]')) throw Error('Invalid export');
            if(!zip.file('tap4k-cover.png') || zip.file('tap4k-cover.jpg') || !osu.includes('0,0,"tap4k-cover.png",0,0')) throw Error('Song cover missing from beatmap export');
            const {restore}=await import('./storage.js');
            const {media}=await restore();
            const toBase64=async blob=>btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
            if(await zip.file('tap4k-cover.png').async('base64')!==await toBase64(media.artwork) ||
               await toBase64(media.coverEdit.source)!==originalCover || await toBase64(media.artwork)===originalCover)
                throw Error('Export or retained source differs from saved framing');
            // A 1.2 library has chart data but no star value in its song summaries.
            const db=await new Promise((resolve,reject)=>{
                const req=indexedDB.open('tap4k-studio');
                req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
            });
            await new Promise((resolve,reject)=>{
                const tx=db.transaction('songs','readwrite'), store=tx.objectStore('songs');
                const cursor=store.openCursor();
                cursor.onsuccess=()=>{
                    const item=cursor.result;
                    if(!item) return;
                    const summary=item.value;delete summary.stars;item.update(summary);item.continue();
                };
                tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
            });
            db.close();
            const {listSongs}=await import('./storage.js');
            const migrated=await listSongs();
            if (!migrated.length || migrated.some(song=>!Number.isFinite(song.stars))) throw Error('Legacy star rating migration failed');
            return true;
            """,
            args: [
                "encoded": bytes.base64EncodedString(), "originalCover": originalCover.base64EncodedString(),
            ])
        player.web.reload()
        try await waitFor("document.body.classList.contains('selecting')")
        try await waitFor(
            "document.querySelector('#trackTitle')?.textContent === 'Offline check' && document.querySelector('#saveText').textContent === 'Saved locally'"
        )
        _ = try await evaluate(
            """
            document.querySelector('#settings').click();
            if(document.querySelector('#universalOffset').value!=='34') throw Error('Offset restore failed');
            document.querySelector('#closeDialog').click();
            const hero=document.querySelector('#songArt');
            await hero.decode();
            const canvas=document.createElement('canvas');canvas.width=3;canvas.height=2;
            const ctx=canvas.getContext('2d');ctx.drawImage(hero,0,0);
            if(!hero.src.startsWith('blob:') || hero.naturalWidth!==2 || ctx.getImageData(1,0,1,1).data[3]!==0) throw Error('Imported cover did not survive reload');
            if(document.querySelectorAll('#songList .song-header').length!==4 || document.querySelector('#selectTitle').textContent!=='Offline check') throw Error('Library did not persist the selected import');
            document.querySelector('#dockPlay').click();
            const {StudioAudio}=await import('./audio.js'), start=StudioAudio.prototype.start;
            window.restorePracticeStart=()=>{StudioAudio.prototype.start=start};
            StudioAudio.prototype.start=function(...args){
                window.practiceMixer=this;return start.apply(this,args);
            };
            document.querySelector('#songPlay').click();return true;
            """)
        try await waitFor(
            "document.querySelector('#preciseTime').textContent >= '00:01.000' && document.body.classList.contains('playing')"
        )
        _ = try await evaluate(
            """
            window.mutedPractice=practiceMixer;
            mutedPractice.music.disconnect();mutedPractice.hit.disconnect();
            const t=practiceMixer.now();
            await new Promise(resolve=>setTimeout(resolve,120));
            if(practiceMixer.ctx.state!=='running' || practiceMixer.now()<=t || !document.body.classList.contains('playing'))
                throw Error('Failed to simulate a moving gameplay clock with both outputs disconnected');
            window.dispatchEvent(new Event('tap4kaudioroutechange'));return true;
            """)
        try await waitFor(
            "document.querySelector('#pauseScreen').open && !document.body.classList.contains('playing')")
        _ = try await evaluate(
            """
            if(getComputedStyle(document.querySelector('.judgement')).visibility!=='hidden')
                throw Error('Gameplay judgement shows through the pause controls');
            const title=document.querySelector('#pauseSong'), original=title.textContent;
            try {
                title.textContent='Midnight'.repeat(12);
                const range=document.createRange();range.selectNodeContents(title);
                const panel=document.querySelector('.pause-panel').getBoundingClientRect();
                if([...range.getClientRects()].some(line=>line.left<panel.left-1 || line.right>panel.right+1))
                    throw Error('Long song title extends outside the pause menu');
            } finally {title.textContent=original}
            return true;
            """)
        try await snapshot("pause-screen")
        _ = try await evaluate(
            """
            const time=document.querySelector('#preciseTime').textContent, score=document.querySelector('#hudScore').textContent;
            await new Promise(r=>setTimeout(r,180));
            if(document.querySelector('#preciseTime').textContent!==time || document.querySelector('#hudScore').textContent!==score) throw Error('Run advanced while paused');
            document.querySelector('#pauseResume').click();return true;
            """)
        try await waitFor(
            "document.body.classList.contains('playing') && !document.querySelector('#pauseScreen').open")
        try await waitFor("practiceMixer!==mutedPractice && mutedPractice.ctx.state==='closed'")
        try await verifyMusicSignal(from: "practiceMixer.music")
        _ = try await evaluate(
            """
            const meter=practiceMixer.ctx.createAnalyser(), data=new Uint8Array(meter.frequencyBinCount);
            practiceMixer.hit.connect(meter);
            for(let i=0;i<8;i++)practiceMixer.sound('Glass',false,practiceMixer.ctx.currentTime+.16+i*.08);
            window.hasRecoveredHit=()=>{
                meter.getByteFrequencyData(data);
                if(!data.some(value=>value>8))return false;
                practiceMixer.hit.disconnect(meter);return true;
            };
            return true;
            """)
        try await waitFor("hasRecoveredHit()")
        _ = try await evaluate(
            """
            window.beforeInterrupt=practiceMixer.now();
            await practiceMixer.ctx.suspend();return true;
            """)
        try await waitFor("document.querySelector('#pauseScreen').open && !practiceMixer.source")
        _ = try await evaluate(
            """
            window.oldPractice=practiceMixer;
            window.dispatchEvent(new Event('focus'));
            if(practiceMixer.source)throw Error('Focus silently resumed a scored run');
            document.querySelector('#pauseResume').click();return true;
            """)
        try await waitFor(
            "practiceMixer!==oldPractice && practiceMixer.ctx.state==='running' && !!practiceMixer.source && practiceMixer.now()>beforeInterrupt && document.body.classList.contains('playing')"
        )
        try await verifyMusicSignal(from: "practiceMixer.music")
        _ = try await evaluate("window.restorePracticeStart();return true")
        _ = try await evaluate(
            """
            const {playsForSong}=await import('./storage.js');
            if ((await playsForSong('violet-horizon')).length) throw Error('Abandoned play was recorded');
            const {StudioAudio}=await import('./audio.js');
            const mixer=new StudioAudio(new OfflineAudioContext(2,44100,44100));
            await mixer.loadSkinSamples();
            const sample=mixer.kitBuffer('WhiteCat');
            if(sample.numberOfChannels!==2 || Math.abs(sample.duration-5868/44100)>.0001)
                throw Error('WhiteCat hitnormal sample did not decode');
            const mild=mixer.kitBuffer('WhiteCat Mild');
            if(!mixer.hitsoundKits.includes('WhiteCat Mild') || mild.length!==sample.length ||
               mild.numberOfChannels!==sample.numberOfChannels || mild.getChannelData(0).every((v,i)=>v===sample.getChannelData(0)[i]))
                throw Error('WhiteCat Mild is missing or duplicates the original waveform');
            const keys=document.querySelector('#keyrow').getBoundingClientRect();
            const grid=document.querySelector('#grid');
            const expected=.64*4*Math.round(Math.min(420,grid.clientHeight*.55,grid.clientWidth*.38)/4);
            if(Math.abs(keys.width-expected)>.1 || keys.height!==55.5) throw Error('Gameplay receptor size changed');
            const previous=StudioAudio.prototype.now;
            try {
                StudioAudio.prototype.now=()=>120000;
                window.tap4kDisplayFrame();
            } finally { StudioAudio.prototype.now=previous }
            return true;
            """)
        try await waitFor("document.querySelector('#resultSongs') && document.querySelector('#dialog').open")
        _ = try await evaluate(
            """
            const {restore,playsForSong}=await import('./storage.js');
            const chart=(await restore()).chart.p;
            if(!document.querySelector('#dialog').textContent.includes('No notes hit') ||
                (await playsForSong(chart.libraryKey)).length) throw Error('All-miss play kept a local score');
            const single=chart.notes.find(note=>note.end==null);
            const {StudioAudio}=await import('./audio.js');
            window.hitSingleAndFinish=()=>{
                const previous=StudioAudio.prototype.now;
                const code=['KeyD','KeyF','KeyJ','KeyK'][single.lane];
                try {
                    StudioAudio.prototype.now=()=>single.t;
                    for(const type of ['keydown','keyup']) window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
                    window.tap4kDisplayFrame();
                    if(Number(document.querySelector('#hudScore').textContent)<=0)throw Error('Expected a scored hit');
                    StudioAudio.prototype.now=()=>120000;
                    window.tap4kDisplayFrame();
                } finally {StudioAudio.prototype.now=previous}
            };
            window.scoreFixtureKey=chart.libraryKey;
            document.querySelector('#retry').click();return true;
            """)
        try await waitFor("document.body.classList.contains('playing')")
        _ = try await evaluate(
            """
            const seek=document.querySelector('#songSeek');seek.value=1;
            seek.dispatchEvent(new Event('input'));seek.dispatchEvent(new Event('change'));return true;
            """)
        try await waitFor("document.body.classList.contains('playing')")
        _ = try await evaluate("hitSingleAndFinish();return true")
        try await waitFor(
            "document.querySelector('#dialog').open && document.querySelector('#dialog').textContent.includes('Partial play')"
        )
        _ = try await evaluate(
            """
            const {playsForSong}=await import('./storage.js');
            if((await playsForSong(scoreFixtureKey)).length)throw Error('Partial play kept a local score');
            document.querySelector('#retry').click();return true;
            """)
        try await waitFor("document.body.classList.contains('playing')")
        _ = try await evaluate("hitSingleAndFinish();return true")
        try await waitFor("document.querySelector('#resultSongs') && document.querySelector('#dialog').open")
        try await snapshot("results")
        _ = try await evaluate(
            "if(document.querySelector('#finalGrade').textContent!=='D') throw Error('Incorrect final grade');window.expectedScore=document.querySelector('#hudScore').textContent;document.querySelector('#resultSongs').click();return true"
        )
        try await waitFor("document.body.classList.contains('selecting')")
        try await waitFor("!document.querySelector('#songScores').disabled")
        _ = try await evaluate("document.querySelector('#songScores').click();return true")
        try await waitFor("!!document.querySelector('.local-play[open] .resultsGrid')")
        _ = try await evaluate(
            """
            const row=document.querySelector('.local-play'), points=Number(row.querySelector('summary b').textContent.replace(/[^0-9]/g,''));
            if (row.querySelector('.play-grade')?.textContent!=='D' || points!==Number(window.expectedScore) || row.querySelectorAll('.resultCell').length!==6 ||
                !row.textContent.includes('Max combo')) throw Error('Local score details did not match the completed run');
            return true;
            """)
        try await snapshot("local-scores")
        _ = try await evaluate("window.beforeScoreReload=true;return true")
        player.web.reload()
        try await waitFor(
            "!window.beforeScoreReload && document.body.classList.contains('selecting') && document.querySelector('#selectTitle').textContent==='Offline check'"
        )
        try await waitFor("!document.querySelector('#songScores').disabled")
        _ = try await evaluate("document.querySelector('#songScores').click();return true")
        try await waitFor("document.querySelectorAll('.local-play').length===1")
        _ = try await evaluate(
            """
            document.querySelector('#closeDialog').click();
            document.querySelector('.song-row[data-key="afterburn"]').click();
            document.querySelector('#songScores').click();return true;
            """)
        try await waitFor(
            "document.querySelector('#playCount').textContent==='No plays yet' && document.querySelector('#songScores').disabled && !document.querySelector('#dialog').open"
        )
        _ = try await evaluate(
            """
            if(document.querySelector('#playCount').textContent!=='No plays yet' ||
               document.querySelector('#bestScore').textContent!=='—') throw Error('Unplayed beatmap shows a record');
            const {savePlay}=await import('./storage.js');
            const base={songKey:'violet-horizon',difficulty:'4K',rate:1,mirror:false,start:0,counts:{}};
            for (const [i,score,accuracy,maxCombo] of [[1,900000,95,110],[2,900000,98.25,130],[3,880000,null,167]])
                await savePlay({...base,id:'test-play-'+i,playedAt:i*1000,score,accuracy,maxCombo});
            for(const key of ['violet-horizon','afterburn','violet-horizon'])
                document.querySelector('.song-row[data-key="'+key+'"]').click();
            return true;
            """)
        try await waitFor("document.querySelector('#playCount').textContent==='3 plays'")
        _ = try await evaluate(
            """
            const value=id=>document.getElementById(id).textContent;
            if(value('bestScore')!==(900000).toLocaleString() || value('bestAccuracy')!=='98.25%' ||
               value('bestCombo')!=='167×') throw Error('Personal bests do not use each independent maximum');
            document.querySelector('#songScores').click();return true;
            """)
        try await waitFor(
            "document.querySelector('#sortScore').getAttribute('aria-pressed')==='true' && document.querySelectorAll('.local-play').length===3"
        )
        try await snapshot("ranked-scores")
        _ = try await evaluate(
            """
            const rows=()=>[...document.querySelectorAll('.local-play')];
            const combos=()=>rows().map(row=>row.querySelector('p').textContent.match(/Max combo (\\d+)/)[1]).join(',');
            if(combos()!=='130,110,167')throw Error('Score ranking or tied-score grade order incorrect');
            rows()[1].querySelector('summary').click();
            document.querySelector('#sortDate').click();
            if(combos()!=='167,130,110' || !rows()[2].open || rows()[2].querySelector('.play-rank').textContent!=='#2')
                throw Error('Date sort lost order, rank or expanded details');
            if(rows().some(row=>getComputedStyle(row.querySelector('time')).textAlign!=='right'))
                throw Error('Completion time should be right aligned');
            document.querySelector('#sortScore').click();
            if(combos()!=='130,110,167' || !rows()[1].open)throw Error('Score sort did not restore ranking');
            document.querySelector('#closeDialog').click();return true;
            """)
        try await snapshot("song-personal-bests")
        _ = try await evaluate(
            """
            const mp3=await (await fetch('./assets/violet-horizon.mp3')).arrayBuffer();
            const frame=async (path,type)=>{
                const bytes=new Uint8Array(await (await fetch(path)).arrayBuffer());
                const contents=new Blob([new Uint8Array([0]),'image/jpeg',new Uint8Array([0,type,0]),bytes]);
                const size=new DataView(new ArrayBuffer(4));size.setUint32(0,contents.size);
                return new Blob(['APIC',size.buffer,new Uint8Array(2),contents]);
            };
            const pictures=new Blob([await frame('./assets/covers/01.jpg',4),await frame('./assets/covers/02.jpg',3)]);
            const size=pictures.size;
            const header=new Uint8Array([73,68,51,3,0,0,(size>>>21)&127,(size>>>14)&127,(size>>>7)&127,size&127]);
            const audio=new Uint8Array(mp3);
            const start=audio[0]===73 && audio[1]===68 && audio[2]===51 ?
                10 + (((audio[6]*128+audio[7])*128+audio[8])*128+audio[9]) : 0;
            const file=new File([header,pictures,audio.subarray(start)],'Tagged song.mp3',{type:'audio/mpeg'});
            const dt=new DataTransfer();dt.items.add(file);
            const input=document.querySelector('#audioInput');input.files=dt.files;input.dispatchEvent(new Event('change'));
            return true;
            """)
        try await waitFor(
            "document.querySelector('#trackTitle').textContent==='Tagged song' && !document.querySelector('#dialog').open"
        )
        _ = try await evaluate(
            """
            await window.tap4kSaveBeforeQuit();
            const {restore}=await import('./storage.js');
            const {media}=await restore();
            const front=new Uint8Array(await (await fetch('./assets/covers/02.jpg')).arrayBuffer());
            const actual=new Uint8Array(await media.artwork.arrayBuffer());
            if(actual.length!==front.length || !front.every((b,i)=>b===actual[i])) throw Error('Front cover was not used by default');
            document.querySelector('#trackCoverEdit').click();document.querySelector('#adjustCover').click();return true;
            """)
        try await waitFor("document.querySelector('#cropMode')?.value==='full'")
        _ = try await evaluate(
            """
            document.querySelector('#resetCrop').click();
            document.querySelector('#backCrop').click();document.querySelector('#skipCover').click();
            await window.tap4kSaveBeforeQuit();
            const {media}=await (await import('./storage.js')).restore();
            if(!media.coverEdit.framing.full) throw Error('Cancelled adjustments changed the saved cover');
            return true;
            """)
        _ = try await evaluate(
            """
            document.querySelector('#editorTrim').click();
            const start=document.querySelector('#trimStart'), end=document.querySelector('#trimEnd');
            end.value='2';start.value='3';start.dispatchEvent(new Event('input'));
            if(!document.querySelector('#applyTrim').disabled) throw Error('Inverted trim accepted');
            end.value='14';end.dispatchEvent(new Event('input'));
            if(document.querySelector('#trimDuration').textContent.trim()!=='Selection  00:11.000') throw Error('Trim length incorrect');
            document.querySelector('#previewTrim').click();return true;
            """)
        try await waitFor("document.querySelector('#previewTrim')?.textContent==='Stop preview'")
        try await snapshot("mp3-trim")
        _ = try await evaluate("document.querySelector('#applyTrim').click();return true")
        try await waitFor("!document.querySelector('#dialog').open")
        _ = try await evaluate(
            """
            const {restore,listSongs}=await import('./storage.js');
            const {chart,media}=await restore();
            const songs=(await listSongs()).filter(s=>s.title==='Tagged song');
            if(songs.length!==2 || chart.p.version!=='4K (trimmed)' || Math.abs(songs.find(s=>s.key===chart.p.libraryKey).duration-11000)>1)
                throw Error('Trimmed copy missing or wrong length');
            const {packageMap}=await import('./io.js');
            const zip=await JSZip.loadAsync(await packageMap(chart.p,media));
            if(!zip.file('trimmed-track.wav') || (await zip.file('trimmed-track.wav').async('uint8array')).length!==media.blob.size)
                throw Error('Trimmed audio missing from exported beatmap');
            const {serialize}=await import('./core.js');
            const p={...chart.p,title:'Intro check',points:[{t:0,beat:500,meter:4}],notes:[{lane:0,t:8000,end:8500}]};
            const dt=new DataTransfer();
            dt.items.add(new File([serialize(p)],'Intro.osu'));
            dt.items.add(new File([media.blob],p.audioName,{type:'audio/wav'}));
            const input=document.querySelector('#fileInput'); input.files=dt.files; input.dispatchEvent(new Event('change'));
            return true;
            """)
        try await waitFor("document.querySelector('#trackTitle').textContent==='Intro check'")
        _ = try await evaluate(
            """
            const {StudioAudio}=await import('./audio.js');
            const original=StudioAudio.prototype.startEditor;
            StudioAudio.prototype.startEditor=function(...args){
                original.apply(this,args);window.listeningMixer=this;StudioAudio.prototype.startEditor=original;
            };
            document.querySelector('#rewind').click();document.querySelector('#play').click();return true;
            """)
        try await waitFor("window.listeningMixer?.source && window.listeningMixer.now()>50 ? true : false")
        _ = try await evaluate(
            """
            const mixer=window.listeningMixer;
            window.listeningSource=mixer.source;
            mixer.music.disconnect();
            const t=mixer.now();
            await new Promise(resolve=>setTimeout(resolve,120));
            if(mixer.ctx.state!=='running' || mixer.now()<=t)throw Error('Silent-output fixture lost its running clock');
            window.oldEditor=mixer;window.beforeWake=mixer.now();
            const {StudioAudio}=await import('./audio.js'), start=StudioAudio.prototype.startEditor;
            StudioAudio.prototype.startEditor=function(...args){
                window.listeningMixer=this;StudioAudio.prototype.startEditor=start;return start.apply(this,args);
            };
            return true;
            """)
        NSWorkspace.shared.notificationCenter.post(name: NSWorkspace.didWakeNotification, object: nil)
        try await waitFor(
            "listeningMixer!==oldEditor && oldEditor.ctx.state==='closed' && listeningMixer.ctx.state==='running' && listeningMixer.now()>=beforeWake"
        )
        try await verifyMusicSignal(from: "listeningMixer.music")
        _ = try await evaluate(
            """
            if(listeningMixer.offset<beforeWake-2 || listeningMixer.offset>beforeWake+1000)
                throw Error('Output recovery lost the editor playhead');
            document.querySelector('#play').click();window.dispatchEvent(new Event('focus'));
            if(listeningMixer.source)throw Error('Focus restarted deliberately paused playback');
            document.querySelector('#rewind').click();return true;
            """)
        _ = try await evaluate(
            """
            const {StudioAudio}=await import('./audio.js');
            const originalSound=StudioAudio.prototype.testBeat;
            const seek=document.querySelector('#songSeek'), bar=document.querySelector('#rateBar');
            // The only note occupies the 6–9 second bin of this 11-second song.
            const graph=document.querySelector('#strainGraph'), ctx=graph.getContext('2d');
            const ink=ms=>{
                const x=Math.floor(ms/Number(seek.max)*graph.width);
                const width=Math.ceil(8*graph.width/graph.clientWidth);
                return ctx.getImageData(x,0,width,graph.height).data.some((value,i)=>i%4===3 && value>0);
            };
            if(ink(5000) || !ink(6200) || !ink(8800) || ink(9300))
                throw Error('Difficulty blocks do not match their times on the scrubber');
            if([...bar.children].map(b=>b.value).join(',')!=='0.25,0.5,1,1.5,2')throw Error('Playback rates');
            seek.value='3000';seek.dispatchEvent(new Event('input'));seek.dispatchEvent(new Event('change'));
            if(document.querySelector('#preciseTime').textContent!=='00:03.000')throw Error('Scrollbar seek');
            seek.dispatchEvent(new WheelEvent('wheel',{deltaY:20,cancelable:true}));
            if(document.querySelector('#preciseTime').textContent!=='00:03.100')throw Error('Scrollbar wheel');
            document.querySelector('#rewind').click();
            bar.children[1].click();
            const originalStart=StudioAudio.prototype.startEditor;
            StudioAudio.prototype.startEditor=function(...args){
                originalStart.apply(this,args);window.testMixer=this;
            };
            window.restoreMixerStart=()=>{StudioAudio.prototype.startEditor=originalStart};
            window.testClicks=[];
            StudioAudio.prototype.testBeat=function(accent, when) {
                window.testClicks.push({source:this.source,when});
                return originalSound.call(this,accent,when);
            };
            window.restoreClickSound=()=>{ StudioAudio.prototype.testBeat=originalSound };
            document.querySelector('#testBpm').click();return true;
            """)
        try await waitFor("window.testMixer?.source?.playbackRate.value===.5")
        _ = try await evaluate(
            """
            document.querySelector('#rateBar').children[2].click();
            // Rate changes take effect on the next scheduled audio block.
            await new Promise(resolve=>setTimeout(resolve,80));
            if(window.testMixer.source.playbackRate.value!==1)throw Error('Playback rate was not applied to live audio');
            window.testClicks=[];window.restoreMixerStart();return true;
            """)
        try await waitFor("(window.tap4kDisplayFrame(),window.testClicks.length>=2)")
        _ = try await evaluate(
            """
            const click=selector=>document.querySelector(selector).click();
            click('[data-nudge="bpm"][data-step="1"]');click('[data-nudge="offset"][data-step="5"]');
            const bpm=document.querySelector('#bpm');bpm.value='150';bpm.dispatchEvent(new Event('change'));
            if(document.querySelector('#testBpm').getAttribute('aria-pressed')!=='true' || document.querySelector('#offset').value!=='5')
                throw Error('Timing adjustments interrupted the test');
            window.afterEdits=window.testClicks.length;return true;
            """)
        try await waitFor("(window.tap4kDisplayFrame(),window.testClicks.length>=window.afterEdits+3)")
        _ = try await evaluate(
            """
            const ticks=window.testClicks.slice(window.afterEdits);
            if(!ticks.every(t=>t.source===window.testClicks[0].source) ||
               Math.abs((ticks.at(-1).when-ticks.at(-2).when)-.4)>.001)
                throw Error('New click cadence or continuous song playback failed');
            document.querySelector('#testBpm').click();window.restoreClickSound();
            for(let i=0;i<3;i++)document.querySelector('#undo').click();
            return true;
            """)
        for shift in [80, -80, 0] {
            _ = try await evaluate(
                """
                document.querySelector('#settings').click();const offset=document.querySelector('#universalOffset');
                offset.value=shift;offset.dispatchEvent(new Event('change'));
                document.querySelector('#closeDialog').click();document.querySelector('#rewind').click();
                document.querySelector('#record').click();return true;
                """, args: ["shift": shift])
            try await waitFor("document.querySelector('#record').classList.contains('active')")
            _ = try await evaluate(
                """
                const {StudioAudio}=await import('./audio.js');
                const previous=StudioAudio.prototype.outputTime;
                let heard=2000;
                StudioAudio.prototype.outputTime=function(){
                    // Model a key arriving early or late at the audio output.
                    return this.editor.timeForNote(heard) - shift / 1000;
                };
                const key=(type,code)=>window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
                try {
                    key('keydown','KeyF');key('keydown','KeyJ');
                    heard=2030;key('keyup','KeyJ');
                    heard=2500;key('keyup','KeyF');
                    document.querySelector('#record').click();
                } finally {StudioAudio.prototype.outputTime=previous}
                await window.tap4kSaveBeforeQuit();
                const {chart}=await (await import('./storage.js')).restore();
                const hold=chart.p.notes.find(n=>n.lane===1), tap=chart.p.notes.find(n=>n.lane===2);
                if(hold?.t!==2000 || hold.end!==2500 || tap?.t!==2000 || tap.end!==null)
                    throw Error('Calibration '+shift+' recorded incorrect heads or release: '+JSON.stringify(chart.p.notes));
                if(shift!==0){document.querySelector('#undo').click();document.querySelector('#undo').click();}
                return true;
                """, args: ["shift": shift])
        }
        _ = try await evaluate(
            """
            const get=id=>document.getElementById(id), {restore}=await import('./storage.js');
            const original=(await restore()).chart.p.notes;
            window.beforeOverwrite=JSON.stringify(original);
            if(get('overwrite').checked)throw Error('Overwrite must default to off');
            get('rewind').click();get('record').click();return true;
            """)
        try await waitFor("document.querySelector('#record').classList.contains('active')")
        _ = try await evaluate(
            """
            const get=id=>document.getElementById(id), {StudioAudio}=await import('./audio.js');
            const proto=StudioAudio.prototype, saved={outputTime:proto.outputTime,timeForNote:proto.timeForNote,sample:proto.sample};
            const {restore}=await import('./storage.js');
            let heard=1950, voices=[], mixer;
            proto.outputTime=function(){return this.editor.timeForNote(heard)};
            proto.timeForNote=function(t){return this.ctx.currentTime+(t-heard)/1000};
            proto.sample=function(...args) {
                mixer=this;
                const source=saved.sample.apply(this,args), entry={source,stopped:false};
                const stop=source.stop.bind(source);
                source.stop=(...args)=>{entry.stopped=true;stop(...args)};
                voices.push(entry);return source;
            };
            const key=(type,code)=>window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
            try {
                // Editor audio is scheduled by its own timer, independently of rendering.
                const waitForVoices=async count=>{
                    for(let i=0;i<100 && voices.length<count;i++) await new Promise(r=>setTimeout(r,10));
                };
                await waitForVoices(2);
                if(voices.length!==2)throw Error('Overdub did not preview both existing notes');
                const backing=mixer.source;
                get('overwrite').click();
                if(voices.some(v=>!v.stopped) || !backing || mixer.source!==backing)
                    throw Error('Overwrite did not cancel queued previews while keeping the soundtrack');
                heard=2000;key('keydown','KeyF');heard=2375;key('keyup','KeyF');
                if(voices.length!==2)throw Error('Unexpected live hitsound in beatmap-only recording mode');
                heard=2600;get('overwrite').click();
                heard=7950;await waitForVoices(3);
                if(voices.length!==3 || voices[2].stopped || mixer.source!==backing)throw Error('Switching back did not restore mapped hitsounds');
                get('record').click();
            } finally {Object.assign(proto,saved)}
            await window.tap4kSaveBeforeQuit();
            const notes=(await restore()).chart.p.notes;
            if(notes.length!==2 || notes[0].lane!==1 || notes[0].t!==2000 || notes[0].end!==2375 || notes[1].t!==8000)
                throw Error('Overwrite did not replace exactly the traversed passage');
            get('undo').click();await window.tap4kSaveBeforeQuit();
            if(JSON.stringify((await restore()).chart.p.notes)!==window.beforeOverwrite)throw Error('Overwrite undo lost the old take');
            get('rewind').click();get('overwrite').click();get('record').click();return true;
            """)
        try await waitFor("document.querySelector('#record').classList.contains('active')")
        _ = try await evaluate(
            """
            const {StudioAudio}=await import('./audio.js'), proto=StudioAudio.prototype;
            const saved={outputTime:proto.outputTime,sample:proto.sample,timeForNote:proto.timeForNote};
            let hits=0, heard=1950;
            proto.outputTime=function(){return this.editor.timeForNote(heard)};
            proto.timeForNote=function(t){return this.ctx.currentTime+(t-heard)/1000};
            proto.sample=function(...args){hits++;return saved.sample.apply(this,args)};
            try {
                await new Promise(r=>setTimeout(r,80));heard=2100;document.querySelector('#record').click();
                if(hits)throw Error('Mapped hitsounds leaked into overwrite recording');
            } finally {Object.assign(proto,saved)}
            await window.tap4kSaveBeforeQuit();
            const {restore}=await import('./storage.js'), remaining=(await restore()).chart.p.notes;
            if(remaining.length!==1 || remaining[0].t!==8000)throw Error('Recorded rest failed to replace old notes');
            document.querySelector('#overwrite').click();document.querySelector('#undo').click();
            await window.tap4kSaveBeforeQuit();
            if(JSON.stringify((await restore()).chart.p.notes)!==window.beforeOverwrite)throw Error('Rest undo failed');
            return true;
            """)
        _ = try await evaluate(
            """
            const grid=document.querySelector('#grid');
            const rect=grid.getBoundingClientRect(), x=rect.left+rect.width/2-6;
            const hit=rect.height-65.5;
            document.querySelector('#rewind').click();
            grid.setPointerCapture=()=>{};
            window.rangeEvent=(type,y,shiftKey=false)=>grid.dispatchEvent(new PointerEvent(type,{pointerId:73,
                bubbles:true,button:0,clientX:x,clientY:rect.top+y,shiftKey}));
            window.rangeMid=hit/2;window.rangeBottom=rect.height+15;
            window.cursorMs=()=>{
                const [m,s]=document.querySelector('#preciseTime').textContent.split(':');
                return (Number(m)*60+Number(s))*1000;
            };
            rangeEvent('pointerdown',rangeMid);rangeEvent('pointermove',-5);
            const sleep=ms=>new Promise(r=>setTimeout(r,ms));
            await sleep(450);const early=cursorMs();await sleep(450);const later=cursorMs();
            if(early<=0 || later-early < early*1.12)throw Error('Upward drag did not accelerate: '+[early,later]);
            return true;
            """)
        try await waitFor("cursorMs()>8100")
        _ = try await evaluate(
            """
            const sleep=ms=>new Promise(r=>setTimeout(r,ms));
            rangeEvent('pointermove',rangeMid);
            await sleep(100);const stopped=cursorMs();await sleep(140);
            if(cursorMs()!==stopped)throw Error('Selection continued scrolling in the middle');
            rangeEvent('pointerup',rangeMid);
            if(document.querySelector('#sectionInfo').textContent!=='3 notes selected')throw Error('Upward drag missed offscreen notes');
            rangeEvent('pointerdown',rangeMid,true);rangeEvent('pointermove',rangeBottom,true);
            return true;
            """)
        try await waitFor("cursorMs()<1800")
        _ = try await evaluate(
            """
            rangeEvent('pointerup',rangeBottom,true);
            if(document.querySelector('#sectionInfo').textContent!=='3 notes selected')throw Error('Downward drag missed offscreen notes');
            await new Promise(r=>setTimeout(r,80));const stopped=cursorMs();
            await new Promise(r=>setTimeout(r,140));
            if(cursorMs()!==stopped)throw Error('Selection continued scrolling after release');
            delete document.querySelector('#grid').setPointerCapture;
            document.querySelector('#clearSection').click();return true;
            """)
        _ = try await evaluate(
            """
            const grid=document.querySelector('#grid');
            document.querySelector('#rewind').click();
            let stamp=performance.now();
            function scroll(delta,mode=0,dt=80,shiftKey=false){
                const before=cursorMs();
                const event=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaMode:mode,deltaY:delta,shiftKey});
                Object.defineProperty(event,'timeStamp',{value:stamp+=dt});
                grid.dispatchEvent(event);
                return cursorMs()-before;
            }
            // 120 BPM. A single line-mode detent advances half a beat.
            if(scroll(-3,1)!==250)throw Error('Wheel detent size changed');
            const increments=Array.from({length:46},()=>scroll(-2));
            if(increments[22]<=increments[2]*2 || Math.abs(increments[40]-increments[45])>1)
                throw Error('Sustained trackpad scrolling failed to ramp and cap: '+increments);
            if(Math.abs(scroll(2)+5)>1 || Math.abs(scroll(2,0,400)+5)>1)
                throw Error('Fine movement did not reset after reversal or pause');
            if(Math.abs(scroll(-100,0,400,true)-2000)>1)throw Error('Shift scroll lost its coarse step');
            document.querySelector('#rewind').click();return true;
            """)
        _ = try await evaluate(
            """
            const wave=document.querySelector('#wave'), rect=wave.getBoundingClientRect();
            // Synthetic pointer events have no live OS pointer to capture.
            wave.setPointerCapture=()=>{};
            const event=(name,ms)=>wave.dispatchEvent(new PointerEvent(name,{pointerId:71,shiftKey:true,
                button:0,bubbles:true,clientX:rect.left+rect.width*ms/11000,clientY:rect.top+rect.height/2}));
            event('pointerdown',1700);event('pointermove',2300);event('pointerup',2300);delete wave.setPointerCapture;
            if(document.querySelector('#sectionInfo').textContent!=='2 notes selected') throw Error('Section selection failed');
            document.querySelector('#laterBeat').click();
            await window.tap4kSaveBeforeQuit();
            const {restore}=await import('./storage.js');
            const check=async(t,end)=>{
                const notes=(await restore()).chart.p.notes;
                return notes.find(n=>n.lane===1)?.t===t && notes.find(n=>n.lane===1)?.end===end && notes.find(n=>n.lane===2)?.t===t;
            };
            if(!await check(2500,3000)) throw Error('Section shift broke the chord or held note');
            document.querySelector('#rewind').click();document.querySelector('#placeSection').click();
            const grid=document.querySelector('#grid'), box=grid.getBoundingClientRect();
            const {geometry}=await import('./render.js'), {chart}=await restore();
            const g=geometry(grid,{p:chart.p,desktop:true,prefs:{speed:1,rate:1,sv:true}},0);
            grid.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true,clientX:box.left+g.left+g.col/2,clientY:box.top+g.y(500)}));
            await window.tap4kSaveBeforeQuit();
            if(!await check(500,1000)) throw Error('Placing selection on a chosen beat failed');
            const align=document.querySelector('#alignSection');
            const key=(key,code,metaKey=false)=>grid.dispatchEvent(new KeyboardEvent('keydown',{key,code,metaKey,bubbles:true}));
            for(const line of [2,3,4,1]){
                key(String(line),'Digit'+line);await window.tap4kSaveBeforeQuit();
                const t=500+(line-1)*125;
                if(!await check(t,t+500))throw Error('Selection missed grid line '+line);
            }
            for(let i=0;i<4;i++)key('z','KeyZ',true);
            for(const [code,t] of [['Digit5',1000],['Numpad5',1500]]){
                key('5',code);await window.tap4kSaveBeforeQuit();
                if(!await check(t,t+500))throw Error('5 did not move the selected chord to the next beat');
            }
            key('z','KeyZ',true);key('z','KeyZ',true);
            if (!document.querySelector('#editorControls').contains(align) || align.getBoundingClientRect().left < innerWidth/2)
                throw Error('Align should be in the right timing panel');
            align.click();key('Escape','Escape');
            if(align.getAttribute('aria-pressed')!=='false' || document.querySelector('#sectionInfo').textContent!=='2 notes selected')
                throw Error('Cancelling alignment lost the selection');
            grid.setPointerCapture=()=>{};
            const dragNote=(type,t)=>grid.dispatchEvent(new PointerEvent(type,{pointerId:17,button:0,bubbles:true,
                clientX:box.left+g.left+1.5*g.col,clientY:box.top+g.y(t)}));
            dragNote('pointerdown',500);dragNote('pointermove',625);dragNote('pointerup',625);
            await window.tap4kSaveBeforeQuit();
            // Dragging a selected start moves the whole chord, leaving the release fixed.
            if(!await check(625,1000))
                throw Error('Resizing the selected hold broke the chord or moved its release');
            key('z','KeyZ',true);
            dragNote('pointerdown',750);dragNote('pointermove',1000);dragNote('pointerup',1000);
            delete grid.setPointerCapture;await window.tap4kSaveBeforeQuit();
            if(!await check(750,1250))throw Error('Dragging the held note lost the selected single note');
            key('z','KeyZ',true);await window.tap4kSaveBeforeQuit();
            if(!await check(500,1000))throw Error('Undo group drag');
            key('a','KeyA');
            if(align.getAttribute('aria-pressed')!=='true')throw Error('A did not arm Align');
            for(let i=0;i<30;i++)key('ArrowRight','ArrowRight');
            const clickLane=(lane,time)=>{
                const bounds=grid.getBoundingClientRect();
                const geo=geometry(grid,{p:chart.p,desktop:true,prefs:{speed:1,rate:1,sv:true}},7500);
                const options={button:0,bubbles:true,pointerId:18,
                    clientX:bounds.left+geo.left+(lane+.5)*geo.col,clientY:bounds.top+geo.y(time)};
                grid.setPointerCapture=()=>{};
                try {
                    grid.dispatchEvent(new PointerEvent('pointerdown',options));
                    if(align.getAttribute('aria-pressed')!=='true')throw Error('Alignment committed before release');
                    grid.dispatchEvent(new PointerEvent('pointerup',options));
                } finally {delete grid.setPointerCapture}
            };
            clickLane(3,8200);
            if(align.getAttribute('aria-pressed')!=='true')throw Error('Clicking empty space consumed the alignment');
            clickLane(0,8200);
            await window.tap4kSaveBeforeQuit();
            if(!await check(8000,8500) || align.getAttribute('aria-pressed')!=='false')
                throw Error('Clicking a hold did not align both selected heads to its start');
            key('z','KeyZ',true);await window.tap4kSaveBeforeQuit();
            if(!await check(500,1000))throw Error('Undo did not restore the aligned selection');
            document.querySelector('#rewind').click();
            const division=document.querySelector('#alignDivision'), apply=document.querySelector('#applyQuantize');
            align.click();division.value='0.25';
            if(apply.textContent!=='Snap selection')throw Error('Quantize selection scope is missing');
            apply.click();await window.tap4kSaveBeforeQuit();
            if(!await check(0,500))throw Error('Whole-note alignment failed');
            key('z','KeyZ',true);
            document.querySelector('#clearSection').click();align.click();
            if(apply.textContent!=='Snap all notes')throw Error('Whole beatmap quantize scope is missing');
            apply.click();await window.tap4kSaveBeforeQuit();
            if(!await check(0,500))throw Error('Whole beatmap alignment failed');
            key('z','KeyZ',true);await window.tap4kSaveBeforeQuit();
            if(!await check(500,1000))throw Error('Whole beatmap alignment undo failed');
            const toggle=document.querySelector('#suggestAlign'), list=document.querySelector('#suggestionList');
            if(!list.hidden)throw Error('Alignment suggestions should start off');
            grid.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:box.left+g.left+2.5*g.col,clientY:box.top+g.y(500)}));
            document.querySelector('#noteStart').value='514';document.querySelector('#applyNote').click();
            toggle.click();
            const tolerance=document.querySelector('#alignmentTolerance');
            const setTolerance=v=>{tolerance.value=v;tolerance.dispatchEvent(new Event('input'))};
            if(!tolerance.getBoundingClientRect().width)throw Error('Tolerance is hidden');
            setTolerance(5);if(list.children.length)throw Error('Tolerance is not applied');
            setTolerance(20);
            const row=list.querySelector('.suggested-chord');
            if(!row || !row.textContent.includes('14 ms') || list.hidden)throw Error('Missed slightly staggered chord');
            key('ArrowRight','ArrowRight');
            if(row.getAttribute('aria-current')!=='true' || document.querySelector('#sectionInfo').textContent!=='2 notes selected')
                throw Error('Right arrow did not select the suggested chord');
            document.querySelector('#clearSection').click();document.querySelector('#rewind').click();
            const headClick = (lane,time,metaKey=false)=>{
                const options={pointerId:89,button:0,bubbles:true,metaKey,clientX:box.left+g.left+(lane+.5)*g.col,clientY:box.top+g.y(time)};
                grid.setPointerCapture=()=>{};
                for(const type of ['pointerdown','pointerup'])grid.dispatchEvent(new PointerEvent(type,options));
                delete grid.setPointerCapture;
            };
            headClick(1,500,true);
            const shortcut=new KeyboardEvent('keydown',{key:'Enter',code:'Enter',metaKey:true,shiftKey:true,bubbles:true,cancelable:true});
            document.querySelector('#division-picker').dispatchEvent(shortcut);
            await window.tap4kSaveBeforeQuit();
            if(!shortcut.defaultPrevented || !await check(500,1000))
                throw Error('Command-Shift-Return missed an unselected note on the displayed grid');
            key('z','KeyZ',true);await window.tap4kSaveBeforeQuit();
            if((await restore()).chart.p.notes.find(n=>n.lane===2).t!==514)throw Error('Whole-chart snap undo failed');
            document.querySelector('#clearSection').click();
            const gold = async(lane,time,offset=-12)=>{
                await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                window.tap4kDisplayFrame();
                const transform=grid.getContext('2d').getTransform();
                const x=Math.round(transform.a*(g.left+(lane+.5)*g.col)+transform.e);
                const y=Math.round((g.y(time)+offset)*grid.height/grid.clientHeight);
                const pixels=grid.getContext('2d').getImageData(x,y-2,1,5).data;
                for(let i=0;i<pixels.length;i+=4)if(pixels[i]===255 && pixels[i+1]===218 && pixels[i+2]===133)return true;
                return false;
            };
            if(!await gold(1,500) || !await gold(2,514))throw Error('Suggested heads were not highlighted automatically');
            await window.tap4kSaveBeforeQuit();
            row.dispatchEvent(new PointerEvent('pointerenter'));
            if(!await gold(2,500,0))throw Error('Missing chord destination ghost');
            if((await restore()).chart.p.notes.find(n=>n.lane===2).t!==514)throw Error('Hover edited the chart');
            row.dispatchEvent(new PointerEvent('pointerleave'));
            const line=document.querySelector('#highlightLine'), info=document.querySelector('#sectionInfo');
            line.click();
            grid.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:box.left+g.left+1.5*g.col,clientY:box.top+g.y(500)}));
            if(!await gold(2,500,0))throw Error('Highlight line hid the gold alignment preview');
            headClick(2,514);await window.tap4kSaveBeforeQuit();
            if(!await check(514,1014) || list.children.length || info.textContent!=='2 notes selected')
                throw Error('Clicking a gold note with Highlight line did not align and select the chord');
            key('z','KeyZ',true);
            grid.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:box.left+g.left+2.5*g.col,clientY:box.top+g.y(514)}));
            document.querySelector('#noteStart').value='1014';document.querySelector('#applyNote').click();
            headClick(1,1000);await window.tap4kSaveBeforeQuit();
            const releaseChord=(await restore()).chart.p.notes;
            if(!releaseChord.some(n=>n.lane===2 && n.t===1000) || !releaseChord.some(n=>n.lane===1 && n.t===500 && n.end===1000)
                || info.textContent!=='2 notes selected') throw Error('Clicking a gold release did not align the single note to the release row');
            key('z','KeyZ',true);key('z','KeyZ',true);
            document.querySelector('#clearSection').click();headClick(2,514,true);
            if(info.textContent!=='1 note selected' || !list.children.length)throw Error('Command-click did not select the line independently');
            line.click();key('a','KeyA');line.click();headClick(1,500);
            await window.tap4kSaveBeforeQuit();
            if(!await check(500,1000) || align.getAttribute('aria-pressed')!=='false' || info.textContent!=='1 note selected')
                throw Error('Turning on Highlight line cancelled manual Align or replaced its selection');
            key('z','KeyZ',true);
            const review=document.querySelector('#reviewChart').getBoundingClientRect();
            const suggestions=document.querySelector('[aria-label="Suggestions"] h3').getBoundingClientRect();
            if(review.width && (review.left<suggestions.right || review.bottom<=suggestions.top || review.top>=suggestions.bottom))
                throw Error('Beatmap review is outside the Suggestions heading row');
            grid.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true}));
            await window.tap4kSaveBeforeQuit();
            if(!await check(500,1000))throw Error('Return did not snap the selected line to the displayed grid');
            key('z','KeyZ',true);
            line.click();
            headClick(2,514);await window.tap4kSaveBeforeQuit();
            if(!await check(514,1014) || list.children.length || await gold(1,514))throw Error('Grid click did not use the later tap as the exact chord anchor');
            key('z','KeyZ',true);
            if(!await gold(1,500))throw Error('Undo did not restore the automatic highlight');
            headClick(1,500);await window.tap4kSaveBeforeQuit();
            if(!await check(500,1000))throw Error('Grid click did not use the hold head as the anchor');
            key('z','KeyZ',true);
            const restoredRow=list.querySelector('.suggested-chord');
            restoredRow.firstElementChild.click();
            await window.tap4kSaveBeforeQuit();
            if((await restore()).chart.p.notes.find(n=>n.lane===2).t!==514 || document.querySelector('#sectionInfo').textContent!=='2 notes selected')
                throw Error('Suggestion preview changed the chart or missed the notes');
            restoredRow.lastElementChild.click();await window.tap4kSaveBeforeQuit();
            if(!await check(500,1000) || list.children.length)throw Error('Applying suggestion did not resolve the chord');
            key('z','KeyZ',true);
            if(!list.querySelector('.suggested-chord'))throw Error('Undo did not restore the suggestion');
            key('z','KeyZ',true);toggle.click();
            if(!list.hidden)throw Error('Turning off suggestions did not hide the list');
            document.querySelector('#rewind').click();
            document.querySelector('#clearSection').click();line.click();headClick(2,500);
            if(info.textContent!=='2 notes selected')throw Error('Clicking a chord selected only one lane');
            const dragRow=(lane,from,to)=>{
                grid.setPointerCapture=()=>{};
                for(const [type,time] of [['pointerdown',from],['pointermove',to],['pointerup',to]])
                    grid.dispatchEvent(new PointerEvent(type,{pointerId:98,button:0,bubbles:true,
                        clientX:box.left+g.left+(lane+.5)*g.col,clientY:box.top+g.y(time)}));
                delete grid.setPointerCapture;
            };
            for(const lane of [1,2]){
                dragRow(lane,500,625);await window.tap4kSaveBeforeQuit();
                if(!await check(625,1000))throw Error('Dragging a highlighted start row shifted the held release or missed its single note');
                key('z','KeyZ',true);
            }
            grid.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:box.left+g.left+2.5*g.col,clientY:box.top+g.y(500)}));
            document.querySelector('#noteStart').value='1000';document.querySelector('#applyNote').click();
            for(const lane of [1,2]){
                dragRow(lane,1000,875);await window.tap4kSaveBeforeQuit();
                const notes=(await restore()).chart.p.notes;
                if(!notes.some(n=>n.lane===1 && n.t===500 && n.end===875) || !notes.some(n=>n.lane===2 && n.t===875))
                    throw Error('Dragging the highlighted release row moved the held start or missed its single note');
                key('z','KeyZ',true);
            }
            key('z','KeyZ',true);headClick(2,500);
            key('3','Digit3');await window.tap4kSaveBeforeQuit();
            if(!await check(750,1250))throw Error('Line selection did not move both notes together');
            key('z','KeyZ',true);
            grid.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:box.left+g.left+1.5*g.col,clientY:box.top+g.y(500)}));
            document.querySelector('#noteStart').value='518';document.querySelector('#noteEnd').value='1019';document.querySelector('#applyNote').click();
            const assertHold=async(start,end)=>{
                await window.tap4kSaveBeforeQuit();
                const hold=(await restore()).chart.p.notes.find(n=>n.lane===1);
                if(hold.t!==start || hold.end!==end)throw Error('Unexpected snapped hold '+hold.t+'–'+hold.end);
            };
            headClick(1,1019);key('Enter','Enter');await assertHold(518,1000);
            // Return and Align must keep operating on the same end of the hold.
            key('a','KeyA');headClick(1,518);
            if(align.getAttribute('aria-pressed')!=='true')
                throw Error('An invalid release target should leave Align armed');
            key('Escape','Escape');
            for(let i=0;i<30;i++)key('ArrowRight','ArrowRight');
            align.click();clickLane(0,8200);await assertHold(518,8000);
            key('z','KeyZ',true);await assertHold(518,1000);
            document.querySelector('#rewind').click();
            headClick(1,518);key('Enter','Enter');await assertHold(500,1000);
            key('z','KeyZ',true);key('z','KeyZ',true);await assertHold(518,1019);
            key('z','KeyZ',true);
            headClick(1,1000);
            if(info.textContent!=='1 note selected')throw Error('Clicking a held release kept the start row selected');
            headClick(2,500,true);
            if(info.textContent!=='2 notes selected')throw Error('Command-click did not include the whole row');
            headClick(1,500,true);
            if(!document.querySelector('#sectionEdit').hidden)throw Error('Command-click did not remove the whole row');
            line.click();
            document.querySelector('#clearSection').click();headClick(2,500);
            key('3','Numpad3');await window.tap4kSaveBeforeQuit();
            const singles=(await restore()).chart.p.notes;
            if(singles.find(n=>n.lane===2).t!==750 || singles.find(n=>n.lane===1).t!==500)
                throw Error('Single selection shortcut moved the wrong notes');
            key('z','KeyZ',true);await window.tap4kSaveBeforeQuit();
            if(!await check(500,1000))throw Error('Undo did not restore the single selection');
            headClick(2,500);
            grid.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:box.left+g.left+2.5*g.col,clientY:box.top+g.y(500)}));
            document.querySelector('#noteStart').value='610';document.querySelector('#applyNote').click();
            if(document.activeElement!==grid)throw Error('Note properties did not return focus to the chart');
            document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true}));
            await window.tap4kSaveBeforeQuit();
            if((await restore()).chart.p.notes.find(n=>n.lane===2).t!==625)throw Error('Return missed the edited note');
            document.querySelector('[data-tool="draw"]').click();key('a','KeyA');
            if(align.getAttribute('aria-pressed')!=='true')throw Error('Draw lost the snapped selection before Align');
            headClick(1,500);await window.tap4kSaveBeforeQuit();
            if(!await check(500,1000))throw Error('Align after editing and snapping missed its target');
            key('z','KeyZ',true);key('z','KeyZ',true);key('z','KeyZ',true);
            document.querySelector('[data-tool="select"]').click();
            wave.setPointerCapture=()=>{};
            event('pointerdown',400);event('pointermove',600);event('pointerup',600);delete wave.setPointerCapture;
            return true;
            """)
        try await snapshot("editor-section")
        _ = try await evaluate(
            """
            const key=(key,code,metaKey=false,shiftKey=false)=>document.querySelector('#grid').dispatchEvent(
                new KeyboardEvent('keydown',{key,code,metaKey,shiftKey,bubbles:true,cancelable:true}));
            const {restore}=await import('./storage.js');
            const savedNotes=async()=>{await window.tap4kSaveBeforeQuit();return JSON.stringify((await restore()).chart.p.notes)};
            const all=await savedNotes();
            for(const del of ['Backspace','Delete']){
                key(del,del);
                const remaining=JSON.parse(await savedNotes());
                if(remaining.length!==1 || remaining[0].t!==8000)throw Error('Section deletion affected wrong notes');
                key('z','KeyZ',true);
                if(await savedNotes()!==all || document.querySelector('#sectionInfo').textContent!=='2 notes selected')
                    throw Error('Command-Z did not restore the complete selection');
            }
            key('Z','KeyZ',true,true);
            if(JSON.parse(await savedNotes()).length!==1)throw Error('Section redo failed');
            document.querySelector('#grid').focus();return true;
            """)
        // Deliver Command-Z through the window's real WebKit responder.
        let undoKey = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [.command],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: player.window.windowNumber,
            context: nil, characters: "z", charactersIgnoringModifiers: "z", isARepeat: false, keyCode: 6)!
        if !player.window.performKeyEquivalent(with: undoKey) { player.window.sendEvent(undoKey) }
        try await waitFor("document.querySelector('#sectionInfo').textContent==='2 notes selected'")
        _ = try await evaluate(
            """
            document.querySelector('#clearSection').click();
            for(let i=0;i<4;i++)document.querySelector('#undo').click();
            await window.tap4kSaveBeforeQuit();
            const {chart}=await (await import('./storage.js')).restore();
            if(chart.p.notes.length!==1 || chart.p.notes[0].t!==8000) throw Error('Section undo failed');
            return true;
            """)
        _ = try await evaluate(
            """
            const get=id=>document.getElementById(id), grid=get('grid'), box=grid.getBoundingClientRect();
            const {restore}=await import('./storage.js'), {geometry}=await import('./render.js');
            const project=(await restore()).chart.p;
            get('rewind').click();
            const g=geometry(grid,{p:project,desktop:true,prefs:{speed:1,rate:1,sv:true}},0);
            const event=(lane,t)=>({pointerId:91,bubbles:true,button:0,clientX:box.left+g.left+(lane+.5)*g.col,clientY:box.top+g.y(t)});
            grid.setPointerCapture=()=>{};
            document.querySelector('[data-tool="draw"]').click();
            [250,500,750].forEach((t,lane)=>{
                for(const type of ['pointerdown','pointerup'])grid.dispatchEvent(new PointerEvent(type,event(lane,t)));
            });
            const pencilDrag=(lane,start,dest,time)=>{
                for(const [type,where,when] of [['pointerdown',lane,start],['pointermove',dest,time],['pointerup',dest,time]])
                    grid.dispatchEvent(new PointerEvent(type,event(where,when)));
            };
            const readNotes=async()=>{await window.tap4kSaveBeforeQuit();return (await restore()).chart.p.notes};
            const original=await readNotes(), single=original.find(n=>n.lane===1 && n.t===500);
            pencilDrag(1,500,3,625);
            const moved=await readNotes();
            if(moved.length!==original.length || !moved.some(n=>n.id===single.id && n.lane===3 && n.t===625))
                throw Error('Pencil did not move the existing single note across lanes and time');
            get('undo').click();
            pencilDrag(3,250,3,500);
            const hold=(await readNotes()).find(n=>n.lane===3 && n.t===250 && n.end===500);
            if(!hold)throw Error('Pencil did not draw a held note from empty space');
            pencilDrag(3,375,1,875);
            if(!(await readNotes()).some(n=>n.id===hold.id && n.lane===1 && n.t===750 && n.end===1000))
                throw Error('Pencil did not move the held note by its body');
            pencilDrag(1,1000,1,1125);
            if(!(await readNotes()).some(n=>n.id===hold.id && n.t===750 && n.end===1125))
                throw Error('Pencil did not resize the held release');
            get('highlightLine').click();
            pencilDrag(1,750,0,625);
            if(!(await readNotes()).some(n=>n.id===hold.id && n.lane===1 && n.t===625 && n.end===1125))
                throw Error('Start drag did not extend the hold with Highlight line enabled');
            pencilDrag(1,1125,2,875);
            if(!(await readNotes()).some(n=>n.id===hold.id && n.lane===1 && n.t===625 && n.end===875))
                throw Error('Release drag did not shorten the selected hold');
            get('highlightLine').click();
            for(let i=0;i<5;i++)get('undo').click();
            if(JSON.stringify(await readNotes())!==JSON.stringify(original))throw Error('Undo did not restore pencil edits');
            delete grid.setPointerCapture;
            document.querySelector('[data-tool="select"]').click();
            grid.dispatchEvent(new MouseEvent('dblclick',event(1,500)));
            get('noteStart').value='517';get('applyNote').click();
            get('suggestSpacing').click();
            get('suggestAlign').click();
            const align=get('alignmentTolerance'), spacing=get('spacingTolerance');
            const set=(input,v)=>{input.value=v;input.dispatchEvent(new Event('input'))};
            const active=id=>get(id).getAttribute('aria-checked')==='true';
            const checkRow=(input,toggle)=>{
                const a=input.getBoundingClientRect(), b=toggle.getBoundingClientRect();
                if(!a.width || Math.abs((a.top+a.bottom-b.top-b.bottom)/2)>2)
                    throw Error('Tolerance field is missing from its switch row');
            };
            if(active('suggestSpacing') || !active('suggestAlign') || !spacing.closest('.tolerance').hidden)
                throw Error('Alignment did not switch spacing off');
            checkRow(align,get('suggestAlign'));set(align,4);
            const right=get('smart').getBoundingClientRect().right;
            for(const id of ['highlightLine','suggestAlign','suggestSpacing']){
                if(Math.abs(get(id).getBoundingClientRect().right-right)>1)throw Error('Misaligned inspector switch '+id);
            }
            get('suggestSpacing').click();
            if(active('suggestAlign') || !active('suggestSpacing') || !align.closest('.tolerance').hidden)
                throw Error('Spacing did not switch alignment off');
            checkRow(spacing,get('suggestSpacing'));set(spacing,16);
            if(get('spacingList').children.length || align.value!=='4')throw Error('Spacing exceeded its independent gap limit');
            set(spacing,17);

            const seek=t=>{get('songSeek').value=t;get('songSeek').dispatchEvent(new Event('input'))};
            const arrow=(key,target=grid)=>target.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}));
            seek(2000);document.querySelector('[data-tool="draw"]').click();
            grid.setPointerCapture=()=>{};
            [250,500,750].forEach((t,lane)=>{
                for(const type of ['pointerdown','pointerup'])grid.dispatchEvent(new PointerEvent(type,event(lane,t)));
            });
            delete grid.setPointerCapture;
            document.querySelector('[data-tool="select"]').click();
            grid.dispatchEvent(new MouseEvent('dblclick',event(1,500)));
            get('noteStart').value='2512';get('applyNote').click();
            const current=()=>get('spacingList').querySelector('[aria-current="true"]')?.dataset.time;
            if(get('spacingList').children.length!==2)throw Error('Expected two spacing suggestions');
            seek(0);arrow('ArrowRight');
            if(current()!=='250')throw Error('Right missed first spacing group');
            arrow('ArrowRight',get('wave'));
            if(current()!=='2250' || Number(get('songSeek').value)!==2000)throw Error('Right did not seek next group');
            arrow('ArrowLeft');
            if(current()!=='250' || Number(get('songSeek').value)!==0)throw Error('Left did not seek previous group');
            arrow('ArrowLeft');
            if(current()!=='2250')throw Error('Suggestion navigation did not wrap');
            for(let i=0;i<4;i++)get('undo').click();
            get('clearSection').click();seek(0);
            const row=get('spacingList').querySelector('.suggested-run');
            if(!row?.textContent.includes('1/2 beat'))throw Error('Missing eighth-note spacing suggestion');
            const read=async()=>{await window.tap4kSaveBeforeQuit();return (await restore()).chart.p.notes.map(n=>n.t).join(',')};
            const saved=await read();
            row.dispatchEvent(new PointerEvent('pointerenter'));
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            const pixels=grid.getContext('2d').getImageData(Math.round(grid.getContext('2d').getTransform().transformPoint({x:g.left+1.5*g.col,y:0}).x),
                Math.round(g.y(500)*grid.height/grid.clientHeight)-2,1,5).data;
            if(!pixels.some((v,i)=>i%4===0 && v===134 && pixels[i+1]===199 && pixels[i+2]===255))
                throw Error('Missing blue destination ghost');
            if(await read()!==saved)throw Error('Spacing hover edited the chart');
            row.lastElementChild.click();
            if(await read()!=='250,500,750,8000')throw Error('Spacing application differs from preview');
            get('undo').click();
            if(await read()!==saved)throw Error('Spacing undo did not restore the original notes');
            get('rewind').click();
            for(const type of ['pointerdown','pointerup']){
                grid.setPointerCapture=()=>{};
                grid.dispatchEvent(new PointerEvent(type,event(1,517)));
            }
            delete grid.setPointerCapture;
            if(await read()!=='250,500,750,8000')throw Error('Clicking a blue note did not apply the run');
            get('undo').click();get('suggestSpacing').click();
            for(let i=0;i<4;i++)get('undo').click();
            if(await read()!=='8000')throw Error('Spacing fixture cleanup');
            return true;
            """)
        player.command("dockSongs")
        try await waitFor("document.body.classList.contains('selecting')")
        _ = try await evaluate(
            "document.querySelector('#dockPlay').click();document.querySelector('#songPlay').click();return true"
        )
        try await waitFor("!document.querySelector('#skipIntro').hidden")
        _ = try await evaluate(
            """
            window.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',bubbles:true}));
            if(!document.querySelector('#skipIntro').hidden || document.querySelector('#preciseTime').textContent!=='00:06.000' ||
               document.querySelector('#pauseScreen').open) throw Error('Intro skip did not land on the first approach');
            const {StudioAudio}=await import('./audio.js'), previous=StudioAudio.prototype.now;
            try {
                StudioAudio.prototype.now=()=>8000;
                window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyD',bubbles:true}));
                StudioAudio.prototype.now=()=>8500;
                window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyD',bubbles:true}));
                StudioAudio.prototype.now=()=>14000; window.tap4kDisplayFrame();
            } finally {StudioAudio.prototype.now=previous}
            if(document.querySelector('#finalGrade')?.textContent!=='SS') throw Error('Skipping changed held-note scoring');
            await window.tap4kSaveBeforeQuit();
            const {restore,playsForSong}=await import('./storage.js');
            const activeKey=(await restore()).chart.p.libraryKey;
            if(!(await playsForSong(activeKey)).some(play=>play.accuracy===100 && play.start===0))
                throw Error('Intro skip lost a completed score');
            return true;
            """)
        _ = try await evaluate(
            """
            const {editedCoverName,packageMap}=await import('./io.js');
            const {loadMediaAssets}=await import('./samples.js');
            const {restore}=await import('./storage.js');
            const {chart,media}=await restore('tidal-glass');
            if(chart.p.title!=='Tidal Glass' || chart.p.artist!=='A & B' || !media.artwork || !media.coverFile) throw Error('Editor metadata did not persist');
            const archived=new JSZip();
            archived.file('Set/tap4k-cover.jpg','shared artwork');archived.file('Set/Other.osu','sibling difficulty');
            archived.file('Set/Edit.osu','original difficulty');
            const m={...media,archive:await archived.generateAsync({type:'blob'}),chartPath:'Set/Edit.osu',coverFile:undefined};
            m.coverFile=await editedCoverName(m,media.artwork);
            if(m.coverFile!=='tap4k-cover-2.jpg') throw Error('Expected a unique cover name');
            const p={...chart.p,notes:[],sections:{Events:['0,0,"'+m.coverFile+'",0,0']}};
            const {cover}=await loadMediaAssets(m,p,null);const image=new Image();image.src=cover;await image.decode();URL.revokeObjectURL(cover);
            const zip=await JSZip.loadAsync(await packageMap(p,m));
            if(!zip.file('Set/'+m.coverFile) || (await zip.file('Set/tap4k-cover.jpg').async('string'))!=='shared artwork' ||
               (await zip.file('Set/Other.osu').async('string'))!=='sibling difficulty' ||
               !(await zip.file('Set/Edit.osu').async('string')).includes('Title:Tidal Glass')) throw Error('Metadata export failed');
            const added=await JSZip.loadAsync(await packageMap({...p,songId:'tidal-glass',version:'Encore'},m));
            if(await added.file('Set/Edit.osu').async('string')!=='original difficulty' ||
                !(await added.file('Set/A & B - Tidal Glass [Encore].osu').async('string')).includes('Version:Encore'))
                throw Error('Exporting a new difficulty overwrote the archived chart');
            return true;
            """)
        // Use only the isolated test library for destructive workflows.
        _ = try await evaluate("document.querySelector('#resultSongs').click();return true")
        try await waitFor("document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            document.querySelector('#dockEdit').click();
            document.querySelector('.song-row[data-key="tidal-glass"]').click();
            document.querySelector('#createDifficulty').click();
            document.querySelector('#difficultyName').value='Normal';
            document.querySelector('#saveDifficulty').click();
            if(document.querySelector('#difficultyError').hidden) throw Error('Duplicate difficulty allowed');
            document.querySelector('#difficultyName').value='Challenge';
            document.querySelector('#saveDifficulty').click();return true;
            """)
        try await waitFor(
            "!document.body.classList.contains('selecting') && !document.querySelector('#dialog').open")
        _ = try await evaluate(
            "document.querySelector('#editorTitleEdit').click();document.querySelector('#newTitle').value='Tidal Glass Reprise';document.querySelector('#saveTitle').click();return true"
        )
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#trackTitle').textContent==='Tidal Glass Reprise'"
        )
        _ = try await evaluate(
            """
            document.querySelector('#editorArtistEdit').click();
            if(document.querySelector('#newArtist').value!=='A & B')throw Error('Artist credit from Song Select was lost');
            document.querySelector('#newArtist').value='Renée & 光';document.querySelector('#saveArtist').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#artist').textContent==='Renée & 光'"
        )

        _ = try await evaluate(
            """
            document.querySelector('#editorDifficultyEdit').click();
            const field=document.querySelector('#newDifficulty');
            if(field.value!=='Challenge')throw Error('Editor rename opened the wrong difficulty');
            field.value='Expert';document.querySelector('#saveDifficulty').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#difficulty').textContent==='Expert'"
        )
        _ = try await evaluate(
            """
            const {restore,savePlay}=await import('./storage.js');
            const variant=await restore(), base=await restore('tidal-glass');
            if(base.chart.p.artist!=='Renée & 光' || variant.chart.p.artist!==base.chart.p.artist)throw Error('Artist credit was not shared between difficulties');
            if(base.chart.p.title!=='Tidal Glass Reprise') throw Error('Renaming the song did not update the original beatmap');
            if(variant.chart.p.songId!=='tidal-glass' || variant.chart.p.version!=='Expert' ||
               variant.chart.p.notes.length || !base.chart.p.notes.length ||
               JSON.stringify(variant.chart.p.points)!==JSON.stringify(base.chart.p.points) ||
               variant.media.blob.size!==base.media.blob.size || !variant.media.artwork)
                throw Error('Difficulty did not share the source audio, timing, and cover');
            const grid=document.querySelector('#grid'), rect=grid.getBoundingClientRect();
            document.querySelector('[data-tool="draw"]').click();
            grid.setPointerCapture=()=>{};
            for (const type of ['pointerdown','pointerup']) grid.dispatchEvent(new PointerEvent(type,{
                bubbles:true,button:0,pointerId:32,clientX:rect.left+rect.width/2+8,clientY:rect.top+rect.height/2
            }));
            delete grid.setPointerCapture;
            await window.tap4kSaveBeforeQuit();
            if((await restore()).chart.p.notes.length!==1 || (await restore('tidal-glass')).chart.p.notes.length!==base.chart.p.notes.length)
                throw Error('Editing the new beatmap changed its source');
            await savePlay({id:'variant-play',songKey:variant.chart.p.libraryKey,playedAt:1,score:777});
            await savePlay({id:'base-play',songKey:'tidal-glass',playedAt:1,score:222});
            document.querySelector('#dockSongs').click();return true;
            """)
        try await waitFor(
            "document.querySelector('#bestScore').textContent==='777' && document.body.classList.contains('selecting')"
        )
        _ = try await evaluate("window.beforeLibraryReload=true;return true")
        player.web.reload()
        try await waitFor(
            "!window.beforeLibraryReload && document.body.classList.contains('selecting') && document.querySelector('#bestScore').textContent==='777'"
        )
        _ = try await evaluate(
            """
            const picker=document.querySelector('#songDifficulty');
            if(document.querySelector('#selectArtist').textContent!=='Renée & 光')throw Error('Artist credit did not survive reload');
            if(picker.options.length!==2 || document.querySelectorAll('.song-row strong[aria-label="Tidal Glass Reprise"]').length!==1)
                throw Error('Beatmaps did not stay grouped after relaunch');
            window.variantKey=picker.value;
            const trigger=document.querySelector('#songDifficulty-picker');
            trigger.click();
            const menu=document.querySelector('#songDifficulty-options:popover-open');
            if (!picker.hidden || menu?.children.length!==2 || !menu.querySelector('.choice-stars'))
                throw Error('Expected two styled difficulty options with star ratings');
            const titleFont=getComputedStyle(document.querySelector('.song-row-copy strong')).fontFamily;
            for(const name of [trigger.querySelector('.choice-name'),menu.querySelector('.choice-name'),document.querySelector('.beatmap-name')]){
                if(getComputedStyle(name).fontFamily!==titleFont)throw Error('Difficulty name font differs from song title');
            }
            const base=Array.from(picker.options).find(option=>option.value==='tidal-glass');
            menu.children[base.index].click();
            if (picker.value!==base.value || trigger.getAttribute('aria-expanded')!=='false')
                throw Error('Difficulty click did not commit and close');
            const press=key=>trigger.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
            press('ArrowDown');press(base.index===0?'End':'Home');press('Enter');
            if (picker.value!==window.variantKey) throw Error('Keyboard difficulty selection failed');
            trigger.click();document.querySelector('#songDifficulty-options').children[base.index].click();
            return true;
            """)
        try await waitFor("document.querySelector('#bestScore').textContent==='222'")
        _ = try await evaluate(
            "document.querySelector('#dockEdit').click();document.querySelector('#songDifficultyEdit').click();return true"
        )
        try await waitFor("document.querySelector('#newDifficulty')?.value==='Normal'")
        _ = try await evaluate(
            "document.querySelector('#newDifficulty').value=' expert ';document.querySelector('#saveDifficulty').click();return true"
        )
        try await waitFor("document.querySelector('#creditError')?.hidden===false")
        _ = try await evaluate(
            "document.querySelector('#newDifficulty').value='Standard';document.querySelector('#saveDifficulty').click();return true"
        )
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#songDifficulty-picker .choice-name').textContent==='Standard' && document.querySelector('#bestScore').textContent==='222'"
        )
        _ = try await evaluate(
            """
            const {restore,playsForSong}=await import('./storage.js');
            const root=(await restore('tidal-glass')).chart.p, sibling=(await restore(window.variantKey)).chart.p;
            if(root.version!=='Standard' || sibling.version!=='Expert' || !(await playsForSong(window.variantKey)).some(p=>p.score===777))
                throw Error('Library rename changed the wrong beatmap or its score history');
            return true;
            """)
        _ = try await evaluate(
            """
            document.querySelector('#dockEdit').click();
            document.querySelector('#duplicateDifficulty').click();
            if(document.querySelector('#difficultyName').value!=='Standard (copy)') throw Error('Duplicate used the wrong source');
            document.querySelector('#difficultyName').value='Encore';
            document.querySelector('#saveDifficulty').click();return true;
            """)
        try await waitFor(
            "!document.body.classList.contains('selecting') && !document.querySelector('#dialog').open")
        _ = try await evaluate(
            """
            const {restore,playsForSong,savePlay}=await import('./storage.js');
            const copy=(await restore()).chart.p, source=(await restore('tidal-glass')).chart.p;
            window.copyKey=copy.libraryKey;
            if(copy.songId!=='tidal-glass' || copy.libraryKey===source.libraryKey || copy.version!=='Encore' ||
               !source.notes.some(note=>note.end!=null) || (await playsForSong(copy.libraryKey)).length ||
               ['notes','points','inherited','od'].some(k=>JSON.stringify(copy[k])!==JSON.stringify(source[k])))
                throw Error('Duplicate lost chart data, reused a chart key, or inherited scores');
            const {geometry}=await import('./render.js');
            const grid=document.querySelector('#grid'), r=grid.getBoundingClientRect();
            const g=geometry(grid,{p:copy,desktop:true,prefs:{speed:1,rate:1,sv:true}},0);
            const first=copy.notes.find(note=>note.t===0);
            document.querySelector('[data-tool="erase"]').click();
            grid.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,
                clientX:r.left+g.left+(first.lane+.5)*g.col,clientY:r.top+g.y(0)}));
            await window.tap4kSaveBeforeQuit();
            if((await restore()).chart.p.notes.length!==source.notes.length-1 ||
               JSON.stringify((await restore('tidal-glass')).chart.p.notes)!==JSON.stringify(source.notes))
                throw Error('Editing a duplicate failed to isolate its notes');
            await savePlay({id:'copy-score',songKey:copy.libraryKey,playedAt:3,score:444});
            document.querySelector('#dockSongs').click();return true;
            """)
        try await waitFor("document.querySelector('#bestScore').textContent==='444'")
        _ = try await evaluate(
            """
            const group=document.querySelector('.beatmap-group[aria-label="Tidal Glass Reprise"]');
            const children=[...group.querySelectorAll('.beatmap-option')];
            if(children.length!==3 || children.some(row=>!row.textContent.includes('★') || !row.getClientRects().length ||
                row.getBoundingClientRect().height>=group.firstElementChild.getBoundingClientRect().height))
                throw Error('Expected three compact difficulties under one title');
            const header=group.firstElementChild;
            const stack=[header,...children];
            if(stack.slice(1).some((row,i)=>Math.abs(row.getBoundingClientRect().top-stack[i].getBoundingClientRect().bottom)>.5) ||
                getComputedStyle(document.querySelector('#songList')).rowGap!=='0px')
                throw Error('A vertical gap separates the song and difficulty rows');
            const stars=children.map(row=>Number(row.querySelector('.song-diff').textContent.slice(1)));
            const range='★ '+Math.min(...stars).toFixed(2)+'–'+Math.max(...stars).toFixed(2);
            document.querySelector('#songList .song-row[data-key="violet-horizon"]').click();
            if(header.getAttribute('aria-expanded')!=='false' || children.some(row=>row.getClientRects().length) ||
                header.querySelector('.song-diff').textContent!==range || header.querySelector('.song-summary small').textContent!=='3 beatmaps')
                throw Error('Inactive song did not collapse to its full difficulty range and count');
            header.click();
            if(header.getAttribute('aria-expanded')!=='true' || document.querySelector('#songDifficulty').value!==window.copyKey ||
                children.some(row=>!row.getClientRects().length))throw Error('Reselecting a song did not reopen the remembered difficulty');
            const search=document.querySelector('#songSearch');
            search.value='Encore';search.dispatchEvent(new Event('input'));
            const filtered=document.querySelector('#songList .beatmap-group');
            if(filtered.querySelectorAll('.beatmap-option').length!==1 || filtered.querySelector('.song-diff').textContent!==range ||
                filtered.querySelector('.song-summary small').textContent!=='3 beatmaps')throw Error('Filtering changed the full-song summary');
            search.value='';search.dispatchEvent(new Event('input'));
            const sort=document.querySelector('#songSort-picker'), applySort=name=>{
                sort.click();const options=document.querySelectorAll('#songSort-options [role=option]');
                [...options].find(o=>o.textContent===name).click();
            };
            const rows=()=>[...document.querySelectorAll('#songList [data-key]')];
            applySort('Difficulty');
            const headers=[...document.querySelector('#songList').children].map(el=>el.matches('.beatmap-group') ? el.firstElementChild : el);
            const ratings=headers.map(row=>parseFloat(row.querySelector('.song-diff').textContent.slice(1)));
            if(ratings.some((value,i)=>i && value<ratings[i-1]))throw Error('Difficulty order lost between song groups');
            applySort('Date added');
            if(rows()[0].dataset.key!==window.copyKey)throw Error('Newest duplicate should be first');
            applySort('Alphabetical');
            if(document.querySelector('#songDifficulty').value!==window.copyKey)throw Error('Sorting switched difficulty');
            document.querySelector('.beatmap-option[data-key="tidal-glass"]').click();
            return true;
            """)
        try await waitFor("document.querySelector('#bestScore').textContent==='222'")
        _ = try await evaluate(
            """
            const picker=document.querySelector('#songDifficulty');
            picker.value=window.copyKey;picker.dispatchEvent(new Event('change'));
            document.querySelector('#deleteDifficulty').click();document.querySelector('#confirmDeleteSong').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#songDifficulty').options.length===2"
        )
        _ = try await evaluate(
            """
            const picker=document.querySelector('#songDifficulty');
            picker.value='tidal-glass';picker.dispatchEvent(new Event('change'));
            document.querySelector('#deleteSong').click();document.querySelector('#cancelDeleteSong').click();
            if(document.querySelector('#songDifficulty').options.length!==2)throw Error('Cancel removed a difficulty');
            document.querySelector('#deleteDifficulty').click();
            if(!document.querySelector('#dialogBody').textContent.includes('Standard')) throw Error('Wrong difficulty in confirmation');
            document.querySelector('#cancelDeleteSong').click();
            if(document.querySelector('#songDifficulty').options.length!==2) throw Error('Cancel deleted the selected beatmap');
            document.querySelector('#deleteDifficulty').click();
            document.querySelector('#confirmDeleteSong').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#bestScore').textContent==='777' && document.querySelector('#songDifficulty').options.length===1"
        )
        _ = try await evaluate(
            """
            const {restore,playsForSong,savePlay}=await import('./storage.js');
            const base=await restore('tidal-glass'), variant=await restore(window.variantKey);
            await savePlay({id:'late-base-score',songKey:'tidal-glass',score:888});
            if (!base.chart.p.songOnly || base.chart.p.notes.length || (await playsForSong('tidal-glass')).length ||
                variant.chart.p.notes.length!==1 || !variant.media.blob.size || !variant.media.artwork ||
                (await playsForSong(window.variantKey))[0].score!==777) throw Error('Deleting the original difficulty affected shared assets or scores');
            document.querySelector('#createDifficulty').click();
            document.querySelector('#difficultyName').value='Practice';
            document.querySelector('#saveDifficulty').click();return true;
            """)
        try await waitFor(
            "!document.body.classList.contains('selecting') && !document.querySelector('#dialog').open")
        _ = try await evaluate(
            """
            const {restore,savePlay}=await import('./storage.js');
            window.extraKey=(await restore()).chart.p.libraryKey;
            await savePlay({id:'extra-score',songKey:window.extraKey,score:123,playedAt:2});
            document.querySelector('#dockSongs').click();return true;
            """)
        try await waitFor("document.querySelector('#bestScore').textContent==='123'")
        _ = try await evaluate(
            "document.querySelector('#deleteDifficulty').click();document.querySelector('#confirmDeleteSong').click();return true"
        )
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#bestScore').textContent==='777'"
        )
        _ = try await evaluate(
            """
            const {restore,playsForSong}=await import('./storage.js');
            if(await restore(window.extraKey) || (await playsForSong(window.extraKey)).length)
                throw Error('Secondary difficulty or its scores survived deletion');
            window.beforeLibraryReload=true;return true;
            """)
        player.web.reload()
        try await waitFor(
            "!window.beforeLibraryReload && document.body.classList.contains('selecting') && document.querySelector('#bestScore').textContent==='777'"
        )
        _ = try await evaluate(
            """
            window.variantKey=document.querySelector('#songDifficulty').value;
            document.querySelector('#dockEdit').click();
            document.querySelector('#deleteDifficulty').click();
            document.querySelector('#confirmDeleteSong').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#selectVersion').textContent==='No beatmaps' && document.querySelector('#deleteDifficulty').hidden"
        )
        _ = try await evaluate("window.beforeLibraryReload=true;return true")
        player.web.reload()
        try await waitFor(
            "!window.beforeLibraryReload && document.body.classList.contains('selecting') && document.querySelector('#selectVersion').textContent==='No beatmaps'"
        )
        _ = try await evaluate(
            """
            if(!document.querySelector('#songPlay').disabled || !document.querySelector('#songEdit').disabled || !document.querySelector('#duplicateDifficulty').hidden ||
               document.querySelector('#selectTitle').textContent!=='Tidal Glass Reprise')
                throw Error('Unmapped song lost its identity or offers a deleted chart');
            document.querySelector('#dockEdit').click();document.querySelector('#createDifficulty').click();
            document.querySelector('#difficultyName').value='Remapped';document.querySelector('#saveDifficulty').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && !document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            const {restore}=await import('./storage.js'), {chart,media}=await restore();
            if(chart.p.version!=='Remapped' || chart.p.songOnly || chart.p.notes.length || !media.blob.size || !media.artwork)
                throw Error('Could not remap the retained song');
            window.variantKey=chart.p.libraryKey;
            document.querySelector('#dockSongs').click();return true;
            """)
        try await waitFor(
            "document.body.classList.contains('selecting') && document.querySelector('#songDifficulty').value===window.variantKey"
        )
        _ = try await evaluate(
            """
            document.querySelector('#deleteSong').click();
            document.querySelector('#confirmDeleteSong').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && document.querySelector('#selectTitle').textContent!=='Tidal Glass Reprise'"
        )
        _ = try await evaluate(
            """
            const {restore,playsForSong}=await import('./storage.js');
            if(await restore(window.variantKey) || await restore('tidal-glass') ||
               (await playsForSong(window.variantKey)).length || (await playsForSong('tidal-glass')).length ||
               !await restore('violet-horizon')) throw Error('Song deletion did not remove exactly the selected song and its scores');
            return true;
            """)
        _ = try await evaluate("window.beforeLibraryReload=true;return true")
        player.web.reload()
        try await waitFor(
            "!window.beforeLibraryReload && document.body.classList.contains('selecting') && !document.querySelector('.song-row[data-key=tidal-glass]')"
        )
        _ = try await evaluate(
            """
            const {restore,listSongs}=await import('./storage.js');
            const rows=await listSongs(), original=rows.find(r=>r.title==='Offline check' && r.songId===r.key);
            const saved=await restore(original.key);
            if(document.querySelector('#songSort').value!=='alphabetical')throw Error('Library sort did not survive reopening');
            const {bundledSongs}=await import('./songs.js'), {deletedSongs}=await import('./storage.js');
            window.catalogKeys=async()=>{
                const keys=new Set([...bundledSongs.keys(),...(await listSongs()).map(row=>row.key)]);
                for(const key of await deletedSongs())keys.delete(key);
                return [...keys].sort();
            };
            window.importSource=original.key;window.beforeDuplicate=await window.catalogKeys();
            window.dropCopy=()=>{
                const dt=new DataTransfer();dt.items.add(new File([saved.media.blob],'renamed-copy.mp3',{type:'audio/mpeg'}));
                document.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
            };
            window.dropCopy();return true;
            """)
        try await waitFor(
            "document.querySelector('#mapExistingSong') && document.querySelector('#existingSongTitle').textContent==='Offline check'"
        )
        _ = try await evaluate(
            """
            document.querySelector('#cancelDuplicateImport').click();
            if(JSON.stringify(await window.catalogKeys())!==JSON.stringify(window.beforeDuplicate))throw Error('Duplicate import created a library entry');
            window.dropCopy();return true;
            """)
        try await waitFor(
            "document.querySelector('#dialog').open && !!document.querySelector('#mapExistingSong')")
        _ = try await evaluate(
            """
            document.querySelector('#mapExistingSong').click();
            document.querySelector('#difficultyName').value='Alternate chart';
            document.querySelector('#saveDifficulty').click();return true;
            """)
        try await waitFor(
            "!document.querySelector('#dialog').open && !document.body.classList.contains('selecting')")
        _ = try await evaluate(
            """
            await window.tap4kSaveBeforeQuit();
            const {listSongs,restore}=await import('./storage.js'), {chart}=await restore();
            if(chart.p.songId!==window.importSource || chart.p.version!=='Alternate chart' || chart.p.notes.length ||
               (await window.catalogKeys()).length!==window.beforeDuplicate.length+1)throw Error('New beatmap did not reuse the matched song');
            return true;
            """)
        _ = try await evaluate(
            """
            const {deleteSong,listSongs}=await import('./storage.js');
            for(const song of [...await listSongs(),{key:'afterburn'},{key:'violet-horizon'}])
                await deleteSong(song.songId || song.key);
            return true;
            """)
        _ = try await evaluate("window.beforeLibraryReload=true;return true")
        player.web.reload()
        try await waitFor(
            "!window.beforeLibraryReload && document.body.classList.contains('selecting') && document.querySelector('#songList').children.length===0 && !document.querySelector('#songEmpty').hidden"
        )
        _ = try await evaluate(
            "document.querySelector('#dockEdit').click();document.querySelector('#songImport').click();return true"
        )
        try await waitFor("!!document.querySelector('#pickAudio')")
        print(
            "Verified creating independent difficulties, shared song media, per-chart scores, confirmed deletion, and empty-library restart."
        )
        if testFullScreen {
            try await toggleFullScreen(entering: false)
            try await checkSceneBounds()
        }
        print(
            "Verified title and cover editing in song selection and the editor, library persistence and nested package exports."
        )
        print(
            "Verified calibrated DFJK recording, live tempo and offset adjustments, section placement and undo."
        )
        print("Verified MP3 trim, preview, copy, export, intro skip and full-grade scoring.")
        print("Verified embedded front-cover selection, framing, previews, PNG persistence and export.")
        print(
            "Verified song search, bundled charts, library persistence, in-game controls, exclusive Play and Edit modes, pause/resume/retry, bundled demo, MP3 analysis, DFJK tap and hold recording, native file export, autosave, calibration preference and gameplay."
        )
    }
}
MainActor.assumeIsolated {
    let app = NSApplication.shared
    if ProcessInfo.processInfo.environment["TAP4K_TEST_LIFECYCLE"] == "1" {
        runLifecycleChecks(app)
        return
    }
    let delegate = Check()
    app.setActivationPolicy(.regular)
    app.delegate = delegate
    withExtendedLifetime(delegate) { app.run() }
}
