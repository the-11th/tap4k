const normalize = s => s.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
const banks = ['', 'normal', 'soft', 'drum'];
export function sampleNames(note, project) {
  const fields = (note.sample ?? '').split(':'), controls = [
    ...project.points.map(p => [p.t, p.fields ?? []]),
    ...(project.inherited ?? []).map(a => [+a[0], a])
  ].sort((a, b) => a[0] - b[0]);
  let active = [];
  for (const [t, a] of controls) {
    if (t > note.t) break;
    active = a
  }
  const normal = banks[+fields[0] || +active[3]] || 'normal',
        addition = banks[+fields[1]] || normal, index = +fields[2] || +active[4] || 1,
        suffix = index > 1 ? index : '';
  const volume = (+fields[3] || +active[5] || 100) / 100, custom = fields.slice(4).join(':');
  const names = [custom || normal + '-hitnormal' + suffix];
  for (const [flag, part] of [[2, 'whistle'], [4, 'finish'], [8, 'clap']])
    if ((note.sound ?? 0) & flag) names.push(addition + '-hit' + part + suffix);
  return {names, volume};
}
export async function loadMediaAssets(media, p, ctx) {
  const samples = new Map();
  let cover;
  if (!media.archive) return {samples, cover};
  const zip = await JSZip.loadAsync(media.archive),
        base = (media.chartPath ?? '').split('/').slice(0, -1).join('/'),
        prefix = base ? base + '/' : '';
  const entries =
      new Map(Object.values(zip.files).filter(e => !e.dir).map(e => [normalize(e.name), e]));
  const requested = new Set(p.notes.flatMap(n => sampleNames(n, p).names));
  for (const name of requested) {
    const clean = normalize(prefix + name),
          entry = entries.get(clean) ||
        ['.wav', '.ogg', '.mp3'].map(ext => entries.get(clean + ext)).find(Boolean);
    if (!entry) continue;
    try {
      samples.set(normalize(name), await ctx.decodeAudioData(await entry.async('arraybuffer')))
    } catch {
    }
  }
  const bg = (p.sections?.Events ?? [])
                 .map(l => l.match(/^\s*(?:0|Background)\s*,\s*0\s*,\s*"([^"]+)"/i))
                 .find(Boolean)
                 ?.[1];
  if (bg && /\.(png|jpe?g|webp)$/i.test(bg)) {
    const entry = entries.get(normalize(prefix + bg));
    if (entry) cover = URL.createObjectURL(await entry.async('blob'))
  }
  return {samples, cover};
}
export function waveFile(buffer) {
  const data = buffer.getChannelData(0), ab = new ArrayBuffer(44 + data.length * 2),
        v = new DataView(ab);
  function tag(at, text) {
    [...text].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  }
  tag(0, 'RIFF');
  v.setUint32(4, 36 + data.length * 2, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, buffer.sampleRate, true);
  v.setUint32(28, buffer.sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, 'data');
  v.setUint32(40, data.length * 2, true);
  data.forEach(
      (x, i) => v.setInt16(44 + 2 * i, Math.round(Math.min(1, Math.max(-1, x)) * 32767), true));
  return ab;
}
