import { decodeCover } from './cover-crop.js';
export const coverTitles = [
  'Signal Bloom',
  'Night Arcade',
  'Paper Current',
  'Copper Orbit',
  'Frostline',
  'Static Garden',
  'Amber Terminal',
  'Deep Drift',
  'Parallel',
  'Cloud Circuit',
  'Blue Hour',
  'Prism Lake',
  'Magnetic Tape',
  'Ember Wave',
  'Rice Moon',
  'Midnight Relay',
  'Solar Flare',
  'Glasshouse',
  'Halftone Rush',
  'Low Tide',
  'Echo Shell',
  'Neon Orchard',
  'Soft Landing',
  'Transit',
  'Ice Palace',
  'Radio Reef',
  'Cinder',
  'Velvet Sky',
  'Chrome Lily',
  'Rose Window',
  'Topspin',
  'Rain Reader',
  'Orbit Yard',
  'Green Rooms',
  'Low Frequency',
  'Ochre Steps',
  'Lunar Dial',
  'Petal Noise',
  'Electric Koi',
  'Daybreak',
  'Sugar Glass',
  'Switchgrass',
  'Fathoms',
  'Ruby Shift',
  'Star Ferry',
  'Cloud Atlas',
  'Quartz',
  'Saffron',
  'Parallel Dawn',
  'Last Light',
];
export function coverPath(index) {
  return './assets/covers/' + String(index + 1).padStart(2, '0') + '.jpg';
}

export function coverFilename(blob) {
  return blob.type === 'image/png' ? 'tap4k-cover.png' : 'tap4k-cover.jpg';
}

export async function readCoverImage(file) {
  const bytes = await file.arrayBuffer();
  const header = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 8));
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => header[i] === v);
  const jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255;
  if (!png && !jpeg) throw Error('Choose a JPG or PNG image.');
  // Own the bytes after the native file chooser releases access to the file.
  return new Blob([bytes], { type: png ? 'image/png' : 'image/jpeg' });
}

// Recover the original image when the library only holds a thumbnail of an archived background.
export async function currentCoverSource(media, project, bundledArt) {
  if (media.coverEdit?.source) return media.coverEdit.source;
  let blob = media.artwork;
  if (media.archive && !media.coverFile) {
    const bg = project.sections?.Events?.map(
      (line) => line.match(/^\s*(?:0|Background)\s*,\s*0\s*,\s*"([^"]+)"/i)?.[1]
    ).find(Boolean);
    if (bg && /\.(png|jpe?g|webp)$/i.test(bg)) {
      const zip = await JSZip.loadAsync(media.archive);
      const normalize = (path) => path.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
      const prefix = media.chartPath.slice(0, media.chartPath.lastIndexOf('/') + 1);
      const entry = Object.values(zip.files).find((e) => normalize(e.name) === normalize(prefix + bg));
      if (entry)
        blob = new Blob([await entry.async('arraybuffer')], {
          type: /\.png$/i.test(bg) ? 'image/png' : /\.webp$/i.test(bg) ? 'image/webp' : 'image/jpeg',
        });
    }
  }
  if (!blob && bundledArt) {
    const response = await fetch(bundledArt);
    if (!response.ok) throw Error('Could not open this cover.');
    blob = await response.blob();
  }
  if (blob.type === 'image/png' || blob.type === 'image/jpeg') return blob;
  const image = await decodeCover(blob),
    canvas = document.createElement('canvas');
  const scale = blob.type === 'image/svg+xml' ? 768 / Math.max(image.naturalWidth, image.naturalHeight) : 1;
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw Error('Could not open this cover.');
  return png;
}
