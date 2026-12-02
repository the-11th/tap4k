export const coverTitles = [
  "Signal Bloom",
  "Night Arcade",
  "Paper Current",
  "Copper Orbit",
  "Frostline",
  "Static Garden",
  "Amber Terminal",
  "Deep Drift",
  "Parallel",
  "Cloud Circuit",
  "Blue Hour",
  "Prism Lake",
  "Magnetic Tape",
  "Ember Wave",
  "Rice Moon",
  "Midnight Relay",
  "Solar Flare",
  "Glasshouse",
  "Halftone Rush",
  "Low Tide",
  "Echo Shell",
  "Neon Orchard",
  "Soft Landing",
  "Transit",
  "Ice Palace",
  "Radio Reef",
  "Cinder",
  "Velvet Sky",
  "Chrome Lily",
  "Rose Window",
  "Topspin",
  "Rain Reader",
  "Orbit Yard",
  "Green Rooms",
  "Low Frequency",
  "Ochre Steps",
  "Lunar Dial",
  "Petal Noise",
  "Electric Koi",
  "Daybreak",
  "Sugar Glass",
  "Switchgrass",
  "Fathoms",
  "Ruby Shift",
  "Star Ferry",
  "Cloud Atlas",
  "Quartz",
  "Saffron",
  "Parallel Dawn",
  "Last Light",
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
  const blob = new Blob([bytes], {type: png ? 'image/png' : 'image/jpeg'});
  const preview = new Image(), url = URL.createObjectURL(blob);
  try {
    preview.src = url;
    await preview.decode();
  } catch {
    throw Error('This image could not be opened. Choose another JPG or PNG.');
  } finally {
    URL.revokeObjectURL(url);
  }
  return blob;
}
