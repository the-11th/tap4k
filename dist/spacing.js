import {clamp, divisors, partitionPoint} from './core.js';
import {chartIndex} from './chart-index.js';

// Periods are in quarter-note beats. Include dotted values and quarter-note triplets.
const rhythms = [[4,1],[3,1],[2,1],[3,2],[3,4],[3,8],[2,3],...divisors.map(d=>[1,d])];

function fitSpacing(rows, start, point, boundary, tolerance) {
  const first = rows[start].t;
  const slack = Math.min(tolerance,(rows[start+1].t-first)*.22)+.5;
  let low = 0, high = Infinity, end = start+1;
  let grids = rhythms.map(([num,den]) => ({
    num,den,step:point.beat*num/den, earliest:first-slack, latest:first+slack
  }));
  // Each additional onset constrains the free interval and the allowable start
  // of every metrical candidate. Stop before an outlier can spoil the preceding run.
  while (end<rows.length && rows[end].t<boundary) {
    const t = rows[end].t, k = end-start;
    const min = Math.max(low,(t-first-slack)/k), max = Math.min(high,(t-first+slack)/k);
    const eligible = [];
    for (const grid of grids) {
      const phase = t-k*grid.step;
      const earliest = Math.max(grid.earliest,phase-slack), latest = Math.min(grid.latest,phase+slack);
      if (earliest<=latest) eligible.push({...grid,earliest,latest});
    }
    if (min>max && !eligible.length) break;
    low=min; high=max; grids=eligible; end++;
  }
  if (end-start<3) return null;
  const run = rows.slice(start,end), average = (run.at(-1).t-first)/(run.length-1);
  const grid = grids.sort((a,b)=>Math.abs(a.step-average)-Math.abs(b.step-average))[0];
  if (!grid || (low<=high && Math.abs(grid.step-average)>Math.max(1,average*.08))) {
    const step = clamp(average,low,high);
    return {run,end,anchor:first,step,label:Number(step.toFixed(1))+' ms'};
  }

  const {num,den,step} = grid;
  const mean = run.reduce((sum,row,k) => sum+(row.t-k*step),0)/run.length;
  const phase = clamp(mean,grid.earliest,grid.latest), unit = point.beat/den;
  const snap = division => point.t+Math.round((phase-point.t)/division)*division;
  let anchor = snap(unit/4);
  // Preserve an offbeat entry when its finer subdivision is clear.
  for (const division of [unit,unit/2,unit/3,unit/4]) {
    const candidate = snap(division);
    if (Math.abs(candidate-phase)<=Math.min(slack,division*.25)) { anchor=candidate; break; }
  }
  const label = den===1 ? num+(num===1 ? ' beat' : ' beats') : num+'/'+den+' beat';
  return {run,end,anchor,step,label};
}

// Fit distinct onsets so an existing chord occupies one rhythmic position.
export function spacingSuggestions(project, duration, tolerance) {
  const rows = [];
  for (const n of [...project.notes].sort((a,b) => a.t-b.t)) {
    if (rows.at(-1)?.t !== n.t) rows.push({t:n.t, notes:[]});
    rows.at(-1).notes.push(n);
  }
  const {lanes} = chartIndex(project), results = [];
  for (let i=0; i+2<rows.length;) {
    const first = rows[i].t, nextPoint = partitionPoint(project.points, p => p.t<=first);
    const point = project.points[Math.max(0,nextPoint-1)];
    const boundary = project.points[nextPoint || 1]?.t ?? Infinity;
    const fit = fitSpacing(rows,i,point,boundary,tolerance);
    if (!fit) { i++; continue; }
    const {run,end,anchor,step,label} = fit;
    const proposed = new Map();
    let changed = false;
    run.forEach((row,k) => {
      const t = Math.round(anchor+k*step);
      for (const n of row.notes) {
        changed ||= t!==n.t;
        proposed.set(n.id,n.end==null ? {...n,t} : {...n,t,end:t+n.end-n.t});
      }
    });
    // Compare each moved note with its actual lane neighbors, including other
    // members of the same run. Never trim a held note to make a suggestion fit.
    const safe = run.every(row => row.notes.every(n => {
      const moved = proposed.get(n.id), lane = lanes[n.lane];
      const k = partitionPoint(lane, item => item.note.t<n.t);
      const neighbor = item => proposed.get(item?.note.id) ?? item?.note;
      const prev = neighbor(lane[k-1]), next = neighbor(lane[k+1]);
      return moved.t>=Math.max(0,nextPoint>1 ? point.t : 0) && moved.t<boundary &&
          (moved.end ?? moved.t)<=duration &&
          !(prev && (prev.t>=moved.t || prev.end>moved.t)) &&
          !(next && (next.t<=moved.t || moved.end>next.t));
    }));
    if (safe && changed) results.push({moves:[...proposed.values()], time:first, step, label});
    i = changed && safe ? end : end-1;
  }
  return results;
}
