import {sampleControlAt} from './chart-index.js';
const normalize = s => s.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
const banks = ['', 'normal', 'soft', 'drum'];
export function sampleNames(note, project) {
  const fields = (note.sample ?? '').split(':');
  const active = sampleControlAt(project, note.t);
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
  if (!media.archive) {
    if (media.artwork instanceof Blob) cover = URL.createObjectURL(media.artwork);
    return {samples, cover};
  }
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
  if (media.coverFile && media.artwork instanceof Blob) cover = URL.createObjectURL(media.artwork);
  else if (bg && /\.(png|jpe?g|webp)$/i.test(bg)) {
    const entry = entries.get(normalize(prefix + bg));
    if (entry) cover = URL.createObjectURL(await entry.async('blob'))
  }
  return {samples, cover};
}
export function waveFile(buffer) {
  const channels = Array.from({length:buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i));
  const stride = channels.length * 2, byteLength = buffer.length * stride;
  const ab = new ArrayBuffer(44 + byteLength),
        v = new DataView(ab);
  function tag(at, text) {
    [...text].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  }
  tag(0, 'RIFF');
  v.setUint32(4, 36 + byteLength, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels.length, true);
  v.setUint32(24, buffer.sampleRate, true);
  v.setUint32(28, buffer.sampleRate * stride, true);
  v.setUint16(32, stride, true);
  v.setUint16(34, 16, true);
  tag(36, 'data');
  v.setUint32(40, byteLength, true);
  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    for (let i = 0; i < data.length; i++)
      v.setInt16(44 + stride * i + ch * 2, Math.round(Math.min(1, Math.max(-1, data[i])) * 32767), true);
  }
  return ab;
}
