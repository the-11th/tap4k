// ID3v2.2 PIC and ID3v2.3/v2.4 APIC frames can occur anywhere in the leading tag.
import { decodeCover } from './cover-crop.js';

const ascii = (bytes, at, length) => String.fromCharCode(...bytes.subarray(at, at + length));
function size(bytes, at, count, syncsafe = false) {
  let value = 0;
  for (let i = at; i < at + count; i++) {
    if (syncsafe && bytes[i] >= 128) return -1;
    value = value * (syncsafe ? 128 : 256) + bytes[i];
  }
  return value;
}
function deunsync(bytes) {
  const result = new Uint8Array(bytes.length);
  let n = 0;
  for (let i = 0; i < bytes.length; i++) {
    result[n++] = bytes[i];
    if (bytes[i] === 255 && bytes[i + 1] === 0) i++;
  }
  return result.subarray(0, n);
}
function picture(frame, short) {
  const encoding = frame[0];
  if (encoding > 3) return;
  const mimeEnd = short ? 3 : frame.indexOf(0, 1);
  if (mimeEnd < 0) return;
  const type = frame[mimeEnd + 1];
  const step = encoding === 1 || encoding === 2 ? 2 : 1;
  for (let i = mimeEnd + 2; i + step <= frame.length; i += step) {
    if (frame[i] || (step === 2 && frame[i + 1])) continue;
    const data = frame.subarray(i + step);
    let mime;
    if (data[0] === 255 && data[1] === 216 && data[2] === 255) mime = 'image/jpeg';
    else if (data[0] === 137 && ascii(data, 1, 3) === 'PNG') mime = 'image/png';
    else if (ascii(data, 0, 3) === 'GIF') mime = 'image/gif';
    else if (ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 4) === 'WEBP') mime = 'image/webp';
    else if (ascii(data, 0, 2) === 'BM') mime = 'image/bmp';
    if (mime && type !== 1 && type !== 2) return { type, data, mime };
    return;
  }
}

function* id3Frames(tag, version, flags, names) {
  if (version < 2 || version > 4 || (version === 2 && flags & 0x40)) return [];
  if (version < 4 && flags & 0x80) tag = deunsync(tag);
  const short = version === 2,
    header = short ? 6 : 10;
  let at = 0;
  if (flags & 0x40) {
    if (tag.length < 4) return [];
    at = size(tag, 0, 4, version === 4) + (version === 3 ? 4 : 0);
    if (at < 4) return [];
  }
  while (at + header <= tag.length && tag[at]) {
    const name = ascii(tag, at, short ? 3 : 4);
    const length = short ? size(tag, at + 3, 3) : size(tag, at + 4, 4, version === 4);
    const format = short ? 0 : tag[at + 9];
    at += header;
    if (length < 0 || length > tag.length - at) break;
    if (names.includes(name) && !(format & (version === 4 ? 0x0c : 0xc0))) {
      let frame = tag.subarray(at, at + length);
      if (version === 4 && (flags & 0x80 || format & 2)) frame = deunsync(frame);
      const group = format & (version === 4 ? 0x40 : 0x20) ? 1 : 0;
      const indicator = version === 4 && format & 1 ? 4 : 0;
      yield frame.subarray(group + indicator);
    }
    at += length;
  }
}

export function id3Pictures(tag, version, flags) {
  const images = Array.from(id3Frames(tag, version, flags, ['PIC', 'APIC']), (frame) =>
    picture(frame, version === 2)
  ).filter(Boolean);
  return images.sort((a, b) => Number(b.type === 3) - Number(a.type === 3));
}
async function readTag(file) {
  const header = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  if (header.length !== 10 || ascii(header, 0, 3) !== 'ID3' || header[3] < 2 || header[3] > 4) return null;
  const length = size(header, 6, 4, true);
  if (length <= 0 || length > file.size - 10) return null;
  const tag = new Uint8Array(await file.slice(10, 10 + length).arrayBuffer());
  return [tag, header[3], header[5]];
}

// SYLT/SLT lyric events carry either MPEG frame numbers or absolute milliseconds.
// Only use lyric timestamps expressed in milliseconds; the text stays local.
export async function embeddedLyricCues(file) {
  if (!file) return [];
  const tag = await readTag(file);
  if (!tag) return [];
  const cues = new Set();
  for (const frame of id3Frames(...tag, ['SYLT', 'SLT'])) {
    if (frame.length < 7 || frame[4] !== 2 || frame[5] !== 1 || frame[0] > 3) continue;
    const unit = frame[0] === 1 || frame[0] === 2 ? 2 : 1;
    function afterText(start) {
      for (let at = start; at + unit <= frame.length; at += unit)
        if (!frame[at] && (unit === 1 || !frame[at + 1])) return at + unit;
      return frame.length;
    }
    let at = afterText(6);
    while (at < frame.length) {
      const stamp = afterText(at);
      if (stamp + 4 > frame.length) break;
      if (stamp > at + unit) cues.add(size(frame, stamp, 4));
      at = stamp + 4;
    }
  }
  return [...cues].sort((a, b) => a - b);
}

export async function embeddedMp3Cover(file) {
  const tag = await readTag(file);
  if (!tag) return null;
  for (const candidate of id3Pictures(...tag)) {
    const blob = new Blob([candidate.data], { type: candidate.mime });
    try {
      const image = await decodeCover(blob);
      if (blob.type === 'image/jpeg' || blob.type === 'image/png') return blob;
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext('2d').drawImage(image, 0, 0);
      const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (png) return png;
    } catch {
      /* A damaged or unsupported picture should not prevent audio import. */
    }
  }
  return null;
}
