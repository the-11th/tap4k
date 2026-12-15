import test from 'node:test';
import assert from 'node:assert/strict';
import { cropBounds } from '../dist/cover-crop.js';
import { id3Pictures } from '../dist/mp3-cover.js';

const jpeg = Buffer.from([255, 216, 255, 224]);
function pictureFrame(version, type, data, options = {}) {
  const short = version === 2;
  const utf16 = options.utf16 || false;
  const body = Buffer.concat([
    Buffer.from([utf16 ? 1 : 0]),
    Buffer.from(short ? 'JPG' : 'image/jpeg\0'),
    Buffer.from([type]),
    utf16 ? Buffer.from([255, 254, 65, 0, 0, 0]) : Buffer.from([0]),
    data,
  ]);
  const header = Buffer.alloc(short ? 6 : 10);
  header.write(short ? 'PIC' : 'APIC');
  if (version < 4) header.writeUIntBE(body.length, short ? 3 : 4, short ? 3 : 4);
  else {
    for (let i = 0; i < 4; i++) header[7 - i] = (body.length >>> (7 * i)) & 127;
    header[9] = options.format || 0;
  }
  return Buffer.concat([header, body]);
}

for (const version of [2, 3, 4]) {
  test('ID3v2.' + version + ' prefers front artwork and skips file icons', () => {
    const front = Buffer.concat([jpeg, Buffer.alloc(180, 11)]);
    const pictures = id3Pictures(
      Buffer.concat([
        pictureFrame(version, 1, jpeg),
        pictureFrame(version, 4, jpeg),
        pictureFrame(version, 3, front, { utf16: true }),
      ]),
      version,
      0
    );
    assert.deepEqual(
      pictures.map((p) => p.type),
      [3, 4]
    );
    assert.deepEqual(Buffer.from(pictures[0].data), front);
    assert.equal(pictures[0].mime, 'image/jpeg');
  });
}

test('ID3v2.4 removes frame unsynchronisation and tolerates a truncated following frame', () => {
  const frame = pictureFrame(4, 3, Buffer.from([255, 0, 216, 255, 0, 224]), { format: 2 });
  const truncated = pictureFrame(4, 4, jpeg).subarray(0, 11);
  const [picture] = id3Pictures(Buffer.concat([frame, truncated]), 4, 0);
  assert.deepEqual(Buffer.from(picture.data), jpeg);
});

test('square crop clamps to the image and full framing retains every pixel', () => {
  assert.deepEqual(cropBounds(6, 4, { cx: 0, cy: 1, zoom: 2 }), { x: 0, y: 2, w: 2, h: 2 });
  assert.deepEqual(cropBounds(4, 6, { cx: 0.5, cy: 0.5, zoom: 1 }), { x: 0, y: 1, w: 4, h: 4 });
  assert.deepEqual(cropBounds(6, 4, { full: true }), { x: 0, y: 0, w: 6, h: 4 });
});
