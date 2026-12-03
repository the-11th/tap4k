import {collision, id, section} from './core.js';
import {reviewAttacks} from './analysis.js';
import {waveFile} from './samples.js';

export const passageMs = 12000;

export function reviewContext(project, from, to, duration, clipStart, clipEnd, attacks) {
  const grid = new Set(), beats = [];
  for (let i=0; i<project.points.length; i++) {
    const point = project.points[i], period = point.beat;
    const start = i ? Math.max(clipStart,point.t) : clipStart;
    const stop = Math.min(clipEnd,project.points[i+1]?.t ?? Infinity);
    if (start >= stop || !Number.isFinite(period) || period < 1) continue;
    for (let n=Math.floor((start-point.t)/period); point.t+n*period<stop; n++) {
      const beat = point.t+n*period;
      if (beat >= start) beats.push([Math.round(beat), ((n%point.meter)+point.meter)%point.meter+1]);
      for (const divisor of [16,12]) {
        for (let k=0;k<divisor;k++) {
          const ms=Math.round(beat+k*period/divisor);
          if (ms>=start && ms<stop) grid.add(ms);
        }
      }
    }
  }
  const notes = [], before = [], after = [];
  project.notes.forEach((n,index) => {
    if (n.t<clipEnd && (n.end ?? n.t)>=clipStart) notes.push([index,n.lane,n.t,n.end ?? null]);
    else if (n.t>=clipStart-6000 && n.t<clipStart) before.push([n.lane,n.t,n.end ?? null]);
    else if (n.t>=clipEnd && n.t<clipEnd+6000 && after.length<48) after.push([n.lane,n.t,n.end ?? null]);
  });
  const active=section(clipStart,project.points);
  const timing=project.points.filter(p=>p===active || (p.t>clipStart && p.t<clipEnd)).map(p=>[p.t,p.beat,p.meter]);
  const onsets=attacks.map(([time,weight])=>[time+clipStart,weight]);
  const context={from,to,clipStart,clipEnd,duration,timing,beats,grid:[...grid].sort((a,b)=>a-b),onsets,notes,neighborNotes:[...before.slice(-48),...after]};
  return context;
}

export async function reviewClip(buffer, start, end, includeAudio = true) {
  const rate=24000;
  const offline=new OfflineAudioContext(1,Math.max(1,Math.round((end-start)*rate/1000)),rate);
  const src=offline.createBufferSource();
  src.buffer=buffer;
  src.connect(offline.destination);
  src.start(0,start/1000,(end-start)/1000);
  const clip=await offline.startRendering();
  const attacks=reviewAttacks(clip.getChannelData(0),rate);
  if (!includeAudio) return {attacks};
  const bytes=new Uint8Array(waveFile(clip)), parts=[];
  for(let i=0;i<bytes.length;i+=16384) parts.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
  return {audio:btoa(parts.join('')),attacks};
}

// Treat model output as proposals. Every editable destination must be present in
// the local chart, the timing grid or the measured attacks of this passage.
export function parseReview(text, context, project) {
  const cleaned=text.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,'');
  let report;
  try {report=JSON.parse(cleaned);} catch {throw Error('The model returned an unreadable review. Try this passage again.');}
  if (typeof report?.summary!=='string' || !Array.isArray(report.suggestions))
    throw Error('The model returned an incomplete review. Try this passage again.');
  const {from,to,duration}=context;
  const inRange=t=>Number.isInteger(t) && t>=from && (t<to || (t===to && to===duration));
  const anchors=new Set([...context.grid,...context.onsets.map(a=>a[0]),...context.notes.flatMap(n=>n.slice(2).filter(Number.isFinite))]);
  const suggestions=[], seen=new Set();
  for(const item of report.suggestions.slice(0,64)) {
    if(!item || !['keep','move','release','add'].includes(item.action) ||
       !['beat','offbeat','vocal','pattern'].includes(item.basis) || typeof item.reason!=='string' || !item.reason.trim()) continue;
    const {action,at}=item, n=action!=='add' && Number.isInteger(item.note) ? project.notes[item.note] : null;
    const old=action==='release' ? n?.end : n?.t;
    if(action!=='add' && (!n || !inRange(old))) continue;
    if(action!=='keep' && (!inRange(at) || !anchors.has(at))) continue;
    if(action==='release' && (!Number.isFinite(n.end) || at<=n.t)) continue;
    if(action==='move' || action==='release') {
      if(at===old || Math.abs(at-old)>180) continue;
    }
    if(action==='add' && (!Number.isInteger(item.lane) || item.lane<0 || item.lane>3)) continue;
    const key=action==='add' ? 'add-'+item.lane+'-'+at : action+'-'+n.id;
    if(seen.has(key)) continue;
    seen.add(key);
    const change={action, at:action==='keep'?old:at, lane:action==='add'?item.lane:n.lane,
      source:n?.id, start:n?.t, old, basis:item.basis, reason:item.reason.trim().slice(0,300)};
    if(action==='add') change.newId=id();
    if(action==='move' && n.end!=null) {
      change.end=inRange(n.end) ? n.end+(at-old) : n.end;
      if(change.end<=at || change.end>duration || (inRange(n.end) && !inRange(change.end))) continue;
    }
    suggestions.push(change);
  }
  const protectedNotes=new Set(suggestions.filter(c=>c.action==='keep').map(c=>c.source));
  const usable=suggestions.filter(c=>c.action==='keep' ||
    (!protectedNotes.has(c.source) && !collision(proposedNote(c),project.notes)));
  return {summary:report.summary.trim().slice(0,700),suggestions:usable,
    discarded:report.suggestions.length-usable.length};
}

function proposedNote(c, old={id:c.source,lane:c.lane,t:c.start,end:c.end}) {
  if(c.action==='add') return {id:c.newId,lane:c.lane,t:c.at,end:null};
  if(c.action==='release') return {...old,end:c.at};
  return {...old,t:c.at,end:c.end ?? null};
}

export function planReview(notes, selected) {
  const result=[...notes], accepted=[], rejected=[], changed=new Set();
  for(const c of selected) {
    if(c.action==='keep') continue;
    const i=c.action==='add' ? -1 : result.findIndex(n=>n.id===c.source);
    const old=result[i];
    if(c.action!=='add' && (!old || changed.has(old.id))) {rejected.push(c);continue;}
    const next=proposedNote(c,old);
    if(collision(next,result) || (next.end!=null && next.end<=next.t)) {rejected.push(c);continue;}
    if(i<0) result.push(next); else result[i]=next;
    changed.add(next.id);
    accepted.push(c);
  }
  return {notes:result.sort((a,b)=>a.t-b.t || a.lane-b.lane),accepted,rejected};
}
