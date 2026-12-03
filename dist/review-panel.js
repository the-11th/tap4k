import {embeddedLyricCues} from './mp3-cover.js';
import {fmt,id} from './core.js';
import {parseReview, planReview, reviewClip, reviewContext, passageMs} from './beatmap-review.js';

const laneNames=['D','F','J','K'];
const actions={line:'Move chord line',move:'Move note',release:'Move release',add:'Add note',keep:'Keep note'};

export function openBeatmapReview({modal,bridge,project,buffer,media,duration,position,selection,isCurrent,apply,undoEdit,mixer,kit}) {
  modal('Beatmap review', `<section id="beatmapReview">
    <div class="switchrow"><label id="reviewBillingLabel">API billing</label><button type="button" class="switch" id="reviewBilling" role="switch" aria-checked="false" aria-labelledby="reviewBillingLabel"><b></b></button></div>
    <div class="review-controls"><label class="field">Review range<select id="reviewRange">
    <option value="cursor">12 seconds from playhead</option><option value="whole">Whole beatmap</option></select></label>
    <button class="btn" id="reviewConnect">Connect ChatGPT</button></div>
    <div id="editConversation" role="log"></div>
    <label class="field">Edit request<textarea id="reviewFocus" class="dialogbodyinput" rows="2" maxlength="3000" placeholder="Tighten the chorus chords and keep the vocal pickups"></textarea></label>
    <p>Align notes and chord lines to the local beat, musical attacks and lyric cues. Preserve intentional offbeats and check held releases. For a known lyric pickup, include its time, such as [00:42.180].</p>
    <p id="reviewDisclosure"></p>
    <button class="btn" id="reviewChat" hidden>Open project chat ↗</button>
    <div class="cover-actions"><button class="btn bright" id="editWithChat">Edit beatmap</button><button class="btn" id="reviewRun">Preview edits</button>
    <button class="btn" id="reviewStop" hidden>Stop review</button></div>
    <button class="btn" id="undoChatEdit" hidden>Undo last chat edit</button>
    <p id="reviewStatus" role="status"></p><div id="reviewResults"></div>
    <button class="btn bright" id="reviewApply" hidden>Apply selected edits</button></section>`);
  const root=document.getElementById('beatmapReview'), dialog=root.closest('dialog');
  const el=id=>root.querySelector('#'+id), range=el('reviewRange'), focus=el('reviewFocus');
  const length=Math.round(duration), groups=[], checked=new Set();
  const valid=()=>root.isConnected && dialog.open && isCurrent();
  let active=null, next=null, connected=false, voices=[], closed=false;
  let billed=false, generation=0, connecting=false, thread='', projectPath='';
  const saved=new Map(), conversation=[];
  let lyricTimes, lastApplied;
  if(selection) {
    range.add(new Option('Highlighted section','selection'),0);
    range.value='selection';
  }
  function bounds() {
    if(range.value==='whole') return [0,length];
    if(range.value==='selection') return [Math.max(0,Math.min(length-1,Math.floor(selection[0]))),
      Math.min(length, Math.ceil(selection[1])+1)];
    const from=Math.max(0,Math.round(position)>=length ? length-passageMs : Math.round(position));
    return [from,Math.min(length,from+passageMs)];
  }
  function reset() {
    const [from]=bounds();
    next=from; groups.length=0; checked.clear();
    el('reviewStatus').textContent='';
    render();
  }
  function controls() {
    const [from,to]=bounds(), requests=Math.ceil((to-from)/passageMs);
    const mode=billed?'Audio review · OpenAI API':'Timing review · ChatGPT subscription';
    el('reviewDisclosure').textContent=mode+' · '+fmt(from,true)+' – '+fmt(to,true)+' · '+requests+
      (requests===1?' passage. ':' passages. ')+(billed?
        'Sends song audio, timing data and mapper instructions. Each passage includes up to one second of surrounding audio.':
        'Sends song and difficulty names, chart patterns, measured attacks and mapper instructions to your Codex project chat. Audio stays on this Mac.');
    el('reviewBilling').classList.toggle('on',billed);
    el('reviewBilling').setAttribute('aria-checked',String(billed));
    el('reviewChat').hidden=billed || !thread;
    el('reviewChat').title=projectPath;
    el('editWithChat').disabled=!connected || connecting || !!active;
    el('reviewRun').disabled=!connected || connecting || !!active || next>=to;
    el('reviewRun').textContent=groups.length && next<to?'Continue review':'Preview edits';
    el('undoChatEdit').hidden=!lastApplied;
    el('undoChatEdit').disabled=!!active;
    el('reviewStop').hidden=!active;
    el('reviewConnect').disabled=!!active || connecting || (!billed && connected);
    el('reviewConnect').textContent=billed?(connected?'OpenAI key':'Connect OpenAI'):(connecting?'Connecting':connected?'ChatGPT connected':'Connect ChatGPT');
    range.disabled=focus.disabled=!!active;
  }
  function stopAudio() {
    for(const source of voices) {try {source.stop();} catch {}}
    voices=[];
  }
  let audition=0;
  async function listen(at,notes) {
    const token=++audition;
    stopAudio();
    const audio=mixer();
    await audio.unlock();
    if(!valid() || token!==audition) return;
    const start=Math.max(0,at-1200), end=Math.min(length,at+1800);
    const song=audio.ctx.createBufferSource(), when=audio.ctx.currentTime+.04;
    song.buffer=buffer; song.connect(audio.music);
    song.onended=()=>song.disconnect();
    song.start(when,start/1000,(end-start)/1000); voices.push(song);
    const hit=audio.kitBuffer(kit);
    for(const n of notes) {
      if(n.t>=start && n.t<end) voices.push(audio.sample(hit,.8,when+(n.t-start)/1000));
      if(n.end!=null && n.end>=start && n.end<end) voices.push(audio.sample(hit,.35,when+(n.end-start)/1000));
    }
  }
  function button(title,click) {
    const b=document.createElement('button'); b.type='button';b.className='btn';b.textContent=title;
    b.onclick=()=>Promise.resolve(click()).catch(e=>{el('reviewStatus').textContent=e.message;});
    return b;
  }
  function selectionPlan() {
    return planReview(project.notes,groups.flatMap(group=>group.suggestions.filter(c=>checked.has(c))));
  }
  function applyLabel() {
    const {accepted,rejected}=selectionPlan(), b=el('reviewApply');
    b.hidden=!groups.some(g=>g.suggestions.some(c=>c.action!=='keep'));
    b.disabled=!!active || !accepted.length;
    b.textContent='Apply '+accepted.length+(accepted.length===1?' edit':' edits')+
      (rejected.length?' · '+rejected.length+' conflicting skipped':'');
  }
  function render() {
    const results=el('reviewResults');
    results.replaceChildren();
    for(const group of groups) {
      const heading=document.createElement('h3'), summary=document.createElement('p');
      heading.textContent=fmt(group.from,true)+' – '+fmt(group.to,true);
      summary.textContent=group.summary+(group.discarded?' · '+group.discarded+' unverified or conflicting suggestions omitted.':'');
      results.append(heading,summary);
      for(const c of group.suggestions) {
        const row=document.createElement('div'), label=document.createElement('label'), reason=document.createElement('p');
        row.className='review-change';
        if(c.action!=='keep') {
          const toggle=document.createElement('input');
          toggle.type='checkbox';toggle.checked=checked.has(c);
          toggle.onchange=()=>{if(toggle.checked) checked.add(c);else checked.delete(c);applyLabel();};
          label.append(toggle);
        }
        label.append(actions[c.action]+' · '+(c.action==='line'?c.members.length+' notes':laneNames[c.lane])+' · '+
          (c.old!=null && c.old!==c.at?fmt(c.old,true)+' → ':'')+fmt(c.at,true));
        reason.textContent=c.basis+' · '+c.reason;
        row.append(label,reason,button('Listen',()=>listen(c.at,project.notes)));
        if(c.action!=='keep') row.append(button('Preview edit',()=>listen(c.at,planReview(project.notes,[c]).notes)));
        results.append(row);
      }
    }
    controls(); applyLabel();
  }
  function stop() {
    const run=active;
    active=null;
    if(run) bridge.postMessage({action:'cancel',id:run}).catch(()=>{});
  }
  function close() {
    if(closed) return;
    closed=true; stop(); generation++; bridge.postMessage({action:'billing',enabled:false}).catch(()=>{}); audition++;stopAudio();
    observer.disconnect(); dialog.removeEventListener('close',close);
  }
  const observer=new MutationObserver(()=>{if(!root.isConnected) close();});
  observer.observe(root.parentElement,{childList:true});
  dialog.addEventListener('close',close);
  range.onchange=focus.oninput=()=>{saved.clear();reset();};
  function codexInfo(value) {
    const info=JSON.parse(value);
    connected=info.connected===true;thread=info.thread;projectPath=info.project;
  }
  async function setMode(useAPI) {
    const token=++generation;
    if(active) {
      stop();
      el('reviewStatus').textContent='Stopped. Completed passages are available below.';
    }
    saved.set(billed,{groups:[...groups],checked:[...checked],next,status:el('reviewStatus').textContent});
    billed=useAPI;connected=false;connecting=true;
    reset();
    const previous=saved.get(billed);
    if(previous && previous.next!=null) {
      groups.push(...previous.groups);previous.checked.forEach(c=>checked.add(c));
      next=previous.next;el('reviewStatus').textContent=previous.status;render();
    }
    try {
      const key=await bridge.postMessage({action:'billing',enabled:billed});
      if(!valid() || token!==generation) return;
      if(billed) connected=key===true;
      else {
        const info=await bridge.postMessage({action:'codexStatus'});
        if(!valid() || token!==generation) return;
        codexInfo(info);
      }
    } catch(e) {if(valid() && token===generation) el('reviewStatus').textContent=e.message;}
    finally {if(valid() && token===generation) {connecting=false;controls();}}
  }
  el('reviewBilling').onclick=()=>setMode(!billed);
  el('reviewChat').onclick=()=>bridge.postMessage({action:'openChat'}).catch(e=>{el('reviewStatus').textContent=e.message;});
  el('reviewStop').onclick=()=>{stop();el('reviewStatus').textContent='Stopped. Completed passages are available below.';render();};
  el('reviewConnect').onclick=async()=>{
    const token=generation;
    connecting=true;controls();
    try {
      const value=await bridge.postMessage({action:billed?'configure':'codexLogin'});
      if(!valid() || token!==generation) return;
      if(billed) connected=value===true;else codexInfo(value);
    } catch(e) {if(valid() && token===generation) el('reviewStatus').textContent=e.message;}
    finally {if(valid() && token===generation) {connecting=false;controls();}}
  };
  el('undoChatEdit').onclick=()=>{
    if(!valid() || active || !lastApplied) return;
    undoEdit();
    lastApplied.record.undone=true;
    lastApplied.record.result='Undone. '+lastApplied.record.result;
    lastApplied.entry.append(document.createElement('br'),'Undone');
    lastApplied=null;saved.clear();reset();
    el('reviewStatus').textContent='Restored the chart before the last edit.';
  };
  el('reviewRun').onclick=()=>runEdit(false);
  el('editWithChat').onclick=()=>runEdit(true);
  async function runEdit(direct) {
    if(!valid() || active || !connected) return;
    if(direct) {reset();stopAudio();}
    const run=id(), [from,to]=bounds(); active=run; controls(); applyLabel();
    try {
      lyricTimes??=embeddedLyricCues(media?.blob).catch(()=>[]);
      const lyricCues=new Set(await lyricTimes);
      // Mappers can supply additional vocal anchors in LRC timestamp notation.
      for(const m of focus.value.matchAll(/\[(\d+):([0-5]\d)(?:[.](\d{1,3}))?\]/g))
        lyricCues.add((Number(m[1])*60+Number(m[2]))*1000+Number((m[3]??'').padEnd(3,'0')));
      while(next<to && valid() && active===run) {
        const stopAt=Math.min(next+passageMs,to);
        const start=Math.max(0,next-1000), end=Math.min(length,stopAt+1000);
        el('reviewStatus').textContent=(billed?'Listening to passage ':'Reviewing timing in passage ')+(1+groups.length)+' of '+Math.ceil((to-from)/passageMs);
        const {audio,attacks}=await reviewClip(buffer,start,end,billed);
        if(!valid() || active!==run) return;
        const context=reviewContext(project,next,stopAt,length,start,end,attacks,[...lyricCues]);
        const request={action:billed?'review':'codexReview',id:run,
          context:JSON.stringify({...context,song:project.title,difficulty:project.version,focus:focus.value.trim(),previousEdits:conversation.slice(-2)})};
        if(billed) request.audio=audio;
        const text=await bridge.postMessage(request);
        if(!valid() || active!==run) return;
        const report=parseReview(text,context,project);
        const edits=report.suggestions.filter(c=>c.action!=='keep');
        for(const edit of planReview(project.notes,edits).accepted) checked.add(edit);
        groups.push({...report,from:next,to:stopAt});next=stopAt;render();
      }
      if(valid() && active===run) {
        if(direct) {
          const plan=selectionPlan();
          const summary=groups.map(g=>g.summary).filter(Boolean).join(' ').slice(0,700);
          const message=plan.accepted.length ? 'Applied '+plan.accepted.length+' '+(plan.accepted.length===1?'edit':'edits')+'. Undo with ⌘Z.' : 'No verified timing changes in this range.';
          if(plan.accepted.length) apply(plan.notes);
          const request=focus.value.trim() || 'Align this passage to the song';
          const record={request,from,to,result:message+' '+summary,edits:plan.accepted.slice(-64).map(c=>({
            action:c.action,lane:c.lane,from:c.old,to:c.at,end:c.end,
            ...(c.action==='line'?{notes:c.members.length}:{})
          }))};
          conversation.push(record);
          const entry=document.createElement('p'), title=document.createElement('strong');
          title.textContent=request;entry.append(title,document.createElement('br'),message+' '+summary);
          el('editConversation').append(entry);entry.scrollIntoView({block:'nearest'});
          if(plan.accepted.length) lastApplied={record,entry};
          saved.clear();focus.value='';reset();
          el('reviewStatus').textContent=message;
        } else el('reviewStatus').textContent='Review complete. Audition and select the edits to apply.';
        if(!billed && !thread) {
          const info=await bridge.postMessage({action:'codexStatus'});
          if(valid() && active===run) codexInfo(info);
        }
      }
    } catch(e) {
      if(valid() && active===run) el('reviewStatus').textContent=e.message || 'Could not complete the review.';
    } finally {if(active===run) {active=null;if(valid()) render();}}
  };
  el('reviewApply').onclick=()=>{
    if(!valid() || active) return;
    const plan=selectionPlan();
    if(plan.accepted.length) {dialog.close();apply(plan.notes);}
  };
  setMode(false);
}
