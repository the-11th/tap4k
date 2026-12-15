import { reviewModes } from './review-music.js';

// See the README for the
// mapping and playability references. These checks guide judgment, not export.
const scopeRule =
  'Run every standard check for the selected mode throughout the selected range. The optional focus adds to these checks and cannot replace or narrow them. Include supported fixes outside the focus. Respect locked notes and explicit requests to preserve particular notes.';
const common = [
  'Infer the mapper’s musical focus and target difficulty from surrounding phrases.',
  'Identify which sound each edited note represents. Compare the lead, vocals, bass and percussion. Keep layering consistent within a phrase and distinguish the main rhythm from incidental transients. Leave space for rests and breathing.',
  'Compare repeated hooks and transitions on both sides of this passage. Similar rhythms are clues, not proof of identical audio. Retain recognizable motifs and let changes in instrumentation, accents or melody explain variation.',
  'Use phrase NPS (note starts per second), chords, held notes, hand load and musical energy together. Preserve the difficulty curve. Avoid isolated bursts of strain in quiet passages and keep deliberate peaks. Short or partial phrases can skew averages.',
];

const timing = [
  'Check local beat phase and BPM over several beats before moving a note. If offsets accumulate or jump together, flag the timing point in the summary. Do not chase each transient to hide a tempo problem.',
  'Follow the intended layer through swing, triplets, vocal consonants, pickups and deliberate delays. Keep a stable pulse when a nearby attack belongs to a different layer. Give explicit lyric cues priority. Preserve rests and meaningful offbeats.',
];

const patterns = [
  'Use singles for clear individual attacks, chords to mark layered accents and held notes for sustained sounds with meaningful releases. Fill a missing step only when both the music and surrounding pattern support it.',
  'Where the chart already follows pitch, keep its direction across lanes. Use stairs for melodic motion or trills for alternating sounds when they fit the motif. Avoid random lane swaps and preserve purposeful jacks.',
  'Trace D/F with the left hand and J/K with the right. Check for accidental minijacks, long anchors, one-handed trills, and jumps while fingers are occupied. Allow recovery between dense runs. Balance strain across a phrase without forcing equal counts.',
];

const alignment = [
  'Group starts and held releases only when they represent one accent. Preserve flams, grace notes, staggered releases and distinct attacks. Repair inconsistent intervals against the local subdivision, including across passage boundaries.',
  'Check held starts and ends separately against the sustain. Move only the faulty edge. Check the preceding tap, the next press in that lane and the fingers available during the hold.',
];

function qualityInstructions(mode) {
  return [
    ...common,
    ...(['full', 'timing'].includes(mode) ? timing : []),
    ...(['full', 'patterns'].includes(mode) ? patterns : []),
    ...(['full', 'alignment', 'timing'].includes(mode) ? alignment : []),
    'Check the proposed sequence as a player would. Inspect same-lane presses under 35 ms, release-to-repress gaps under 24 ms, and holds under 28 ms. Avoid creating these problems. Never add a hold shorter than 24 ms. Treat the checks as warnings, not automatic reasons to move a note.',
    'Compare the result with the original and its neighbors. Correct new playability problems before finishing. Explain each edit with specific musical or physical evidence and leave uncertain notes alone. Report proposals for preview without claiming they have been saved.',
  ];
}

export function reviewBrief(mode = 'full', focus = '') {
  return {
    task: reviewModes[mode] + ' ' + scopeRule,
    qualityChecks: qualityInstructions(mode),
    focus: focus.trim(),
  };
}

// Notes are in chart order. Include the previous same-lane endpoint when a
// passage begins in a hold, and check the next press across the far edge.
export function playability(notes, from, to) {
  const previous = [],
    hands = [0, 0],
    warnings = [];
  const starts = [];
  let peak = 0,
    peakAt = null,
    first = 0,
    warningCount = 0;
  function warn(kind, n, ms) {
    warningCount++;
    if (warnings.length < 12) warnings.push({ kind, at: n.t, lane: 'DFJK'[n.lane], ms });
  }
  for (const n of notes) {
    if (n.t >= to + 35) break;
    const prev = previous[n.lane];
    previous[n.lane] = n;
    if (n.t >= from && n.t < to) {
      hands[n.lane < 2 ? 0 : 1]++;
      starts.push(n.t);
      while (starts[first] <= n.t - 1000) first++;
      if (starts.length - first > peak) {
        peak = starts.length - first;
        peakAt = starts[first];
      }
    }
    if (n.end != null && n.t < to && n.end >= from && n.end - n.t < 28) warn('short hold', n, n.end - n.t);
    if (!prev || n.t < from || (prev.end ?? prev.t) >= to) continue;
    if (n.t - prev.t < 35) warn('rapid repeat', n, n.t - prev.t);
    if (prev.end != null && n.t - prev.end < 24) warn('release to repress', n, n.t - prev.end);
  }
  return {
    leftStarts: hands[0],
    rightStarts: hands[1],
    peakStartsIn1s: peak,
    peakAt,
    warningCount,
    warnings,
  };
}
