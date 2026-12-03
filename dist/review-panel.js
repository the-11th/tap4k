import {embeddedLyricCues} from './mp3-cover.js';
import {fmt,id} from './core.js';
import {parseReview, planReview, reviewClip, reviewContext, passageMs} from './beatmap-review.js';

const laneNames=['D','F','J','K'];
const actions={line:'Move chord line',move:'Move note',release:'Move release',add:'Add note',keep:'Keep note'};

export function openBeatmapReview({modal,bridge,project,buffer,media,duration,position,selection,isCurrent,apply,mixer,kit}) {
  modal('Beatmap review', `<section id="beatmapReview">
    <div class="review-controls"><label class="field">Review range<select id="reviewRange">
    <option value="cursor">12 seconds from playhead</option><option value="whole">Whole beatmap</option></select></label>
    <button class="btn" id="reviewConnect">Connect OpenAI</button></div>
    <label class="field">Mapper instructions <input id="reviewFocus" class="dialogbodyinput" maxlength="600" placeholder="Preserve the vocal pickups in the chorus"></label>
    <p id="reviewDisclosure"></p>
    <div class="cover-actions"><button class="btn bright" id="reviewRun">Review audio</button>
    <button class="btn" id="reviewStop" hidden>Stop review</button></div>
    <p id="reviewStatus" role="status"></p><div id="reviewResults"></div>
    <button class="btn bright" id="reviewApply" hidden>Apply selected edits</button></section>`);
  const root=document.getElementById('beatmapReview'), dialog=root.closest('dialog');
  const el=id=>root.querySelector('#'+id), range=el('reviewRange'), focus=el('reviewFocus');
  const length=Math.round(duration), groups=[], checked=new Set();
  const valid=()=>root.isConnected && dialog.open && isCurrent();
  let lyricTimes, active=null, next=null, connected=false, voices=[], closed=false;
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
    const [from,to]=bounds(), requests=Math.ceil((to-from)/passageMs);
    next=from; groups.length=0; checked.clear();
    el('reviewDisclosure').textContent=fmt(from,true)+' – '+fmt(to,true)+' · '+requests+' audio '+(requests===1?'request':'requests')+
      '. Review sends each passage with up to one second of surrounding audio, note timing, timed lyric markers and your instructions to OpenAI using your API billing.';
    el('reviewStatus').textContent='';
    render();
  }
  function controls() {
    const [,to]=bounds();
    el('reviewRun').disabled=!connected || !!active || next>=to;
    el('reviewRun').textContent=groups.length && next<to?'Continue review':'Review audio';
    el('reviewStop').hidden=!active;
    el('reviewConnect').disabled=!!active;
    el('reviewConnect').textContent=connected?'OpenAI key':'Connect OpenAI';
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
        label.append(actions[c.action]+' · '+laneNames[c.lane]+' · '+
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
    closed=true; stop(); audition++;stopAudio();
    observer.disconnect(); dialog.removeEventListener('close',close);
  }
  const observer=new MutationObserver(()=>{if(!root.isConnected) close();});
  observer.observe(root.parentElement,{childList:true});
  dialog.addEventListener('close',close);
  range.onchange=reset; focus.oninput=reset;
  el('reviewStop').onclick=()=>{stop();el('reviewStatus').textContent='Stopped. Completed passages are available below.';render();};
  el('reviewConnect').onclick=async()=>{
    try {connected=await bridge.postMessage({action:'configure'});controls();}
    catch(e) {el('reviewStatus').textContent=e.message;}
  };
  el('reviewRun').onclick=async()=>{
    if(!valid() || active || !connected) return;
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
        el('reviewStatus').textContent='Listening to passage '+(1+groups.length)+' of '+Math.ceil((to-from)/passageMs);
        const {audio,attacks}=await reviewClip(buffer,start,end);
        if(!valid() || active!==run) return;
        const context=reviewContext(project,next,stopAt,length,start,end,attacks,[...lyricCues]);
        const text=await bridge.postMessage({action:'review',id:run,audio,
          context:JSON.stringify({...context,focus:focus.value.trim()})});
        if(!valid() || active!==run) return;
        const report=parseReview(text,context,project);
        const edits=report.suggestions.filter(c=>c.action!=='keep');
        for(const edit of planReview(project.notes,edits).accepted) checked.add(edit);
        groups.push({...report,from:next,to:stopAt});next=stopAt;render();
      }
      if(valid() && active===run) el('reviewStatus').textContent='Review complete. Audition and select the edits to apply.';
    } catch(e) {
      if(valid() && active===run) el('reviewStatus').textContent=e.message || 'Could not complete the review.';
    } finally {if(active===run) {active=null;if(valid()) render();}}
  };
  el('reviewApply').onclick=()=>{
    if(!valid() || active) return;
    const plan=selectionPlan();
    if(plan.accepted.length) {dialog.close();apply(plan.notes);}
  };
  reset();
  bridge.postMessage({action:'status'}).then(value=>{if(valid()) {connected=value;controls();}})
    .catch(e=>{if(valid()) el('reviewStatus').textContent=e.message;});
}
