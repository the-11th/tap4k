import { keyName } from './keybinds.js';
import { paintRange } from './form-controls.js';
import { setDropdownValue } from './dropdowns.js';
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function cropBounds(width, height, draft) {
  if (draft.full) return { x: 0, y: 0, w: width, h: height };
  const side = Math.max(1, Math.round(Math.min(width, height) / draft.zoom));
  return {
    x: clamp(Math.round(draft.cx * width - side / 2), 0, width - side),
    y: clamp(Math.round(draft.cy * height - side / 2), 0, height - side),
    w: side,
    h: side,
  };
}

export async function decodeCover(blob) {
  const image = new Image(),
    url = URL.createObjectURL(blob);
  try {
    image.src = url;
    await image.decode();
    return image;
  } catch {
    throw Error('This image could not be opened. Choose another JPG or PNG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function editCoverCrop({ modal, bindings, resolve, image, original, saved, project, onSave, onBack }) {
  const panKeys = ['Left', 'Right', 'Up', 'Down'].map((side) => keyName(bindings['crop' + side])).join(' ');
  modal(
    'Frame cover art',
    `
    <div class="crop-editor">
      <div class="crop-controls">
        <div class="crop-frame"><canvas id="cropSurface" tabindex="0" aria-label="Cover crop. Drag or use ${panKeys} to reposition."></canvas></div>
        <div class="crop-options"><label>Framing <select id="cropMode"><option value="square">Square crop</option><option value="full">Full image</option></select></label><button id="resetCrop" type="button">Reset</button></div>
        <label class="crop-zoom">Zoom <input id="cropZoom" type="range" min="1" max="4" step=".01"><output id="cropScale"></output></label>
        <small>Drag the image or use ${panKeys} to reposition it.</small>
      </div>
      <div class="crop-previews">
        <figure><figcaption>Song listing</figcaption><div class="song-row song-header crop-row selected-row">
          <canvas class="crop-thumb" role="img" aria-label="Song listing thumbnail"></canvas><span class="song-row-copy"><strong></strong><small></small></span>
        </div></figure>
        <figure><figcaption>Song selection background</figcaption><div class="crop-scene">
          <canvas class="select-backdrop" role="img" aria-label="Song selection background preview"></canvas><div class="select-wash"></div>
          <div class="crop-scene-song"><canvas aria-hidden="true"></canvas><strong></strong></div>
        </div></figure>
      </div>
    </div>
    <p id="cropError" role="status" hidden></p>
    <div class="cover-actions"><button class="btn" id="backCrop" type="button">Back</button><button class="btn bright" id="saveCrop" type="button">Save cover</button></div>`
  );
  const byId = (id) => document.getElementById(id);
  const root = document.querySelector('.crop-editor'),
    stage = byId('cropSurface');
  const previews = [...root.querySelectorAll('.crop-previews canvas')];
  const dialog = root.closest('dialog'),
    save = byId('saveCrop'),
    zoom = byId('cropZoom'),
    mode = byId('cropMode');
  const width = image.naturalWidth,
    height = image.naturalHeight;
  const draft = { full: false, cx: 0.5, cy: 0.5, zoom: 1, ...saved };
  const maxZoom = Math.min(4, width, height);
  zoom.max = maxZoom;
  draft.zoom = clamp(draft.zoom, 1, maxZoom);
  root.querySelector('.crop-row strong').textContent = project.title;
  root.querySelector('.crop-row small').textContent = project.artist;
  root.querySelector('.crop-scene-song strong').textContent = project.title;
  function previewSize() {
    const dock = byId('gameDock');
    const dockHeight = parseFloat(getComputedStyle(dock).minHeight) || 54;
    root.style.setProperty('--scene-ratio', innerWidth / Math.max(1, innerHeight - dockHeight));
  }
  previewSize();
  const observer = new ResizeObserver(previewSize);
  observer.observe(document.documentElement);
  const cleanup = () => {
    observer.disconnect();
    dialog.removeEventListener('close', cleanup);
  };
  dialog.addEventListener('close', cleanup);

  function paint() {
    const r = cropBounds(width, height, draft);
    const scale = Math.min(1, 720 / Math.max(r.w, r.h));
    for (const canvas of [stage, ...previews]) {
      const w = Math.max(1, Math.round(r.w * scale)),
        h = Math.max(1, Math.round(r.h * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, w, h);
      if (canvas === stage) ctx.drawImage(image, r.x, r.y, r.w, r.h, 0, 0, w, h);
      else ctx.drawImage(stage, 0, 0);
    }
    setDropdownValue(mode, draft.full ? 'full' : 'square');
    zoom.disabled = draft.full || maxZoom === 1;
    zoom.value = draft.zoom;
    paintRange(zoom);
    byId('cropScale').value = draft.full ? '—' : Math.round(draft.zoom * 100) + '%';
    stage.style.cursor = draft.full ? 'default' : 'grab';
  }
  function pan(x, y) {
    if (draft.full || save.disabled) return;
    const r = cropBounds(width, height, draft);
    draft.cx = (clamp(r.x - x * r.w, 0, width - r.w) + r.w / 2) / width;
    draft.cy = (clamp(r.y - y * r.h, 0, height - r.h) + r.h / 2) / height;
    paint();
  }
  let drag;
  stage.onpointerdown = (e) => {
    if (draft.full || e.button !== 0 || !e.isPrimary || save.disabled) return;
    stage.focus();
    stage.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, bounds: cropBounds(width, height, draft) };
  };
  stage.onpointermove = (e) => {
    if (!drag || !stage.hasPointerCapture(e.pointerId)) return;
    const rect = stage.getBoundingClientRect(),
      r = drag.bounds;
    const dx = (e.clientX - drag.x) / rect.width,
      dy = (e.clientY - drag.y) / rect.height;
    draft.cx = (clamp(r.x - dx * r.w, 0, width - r.w) + r.w / 2) / width;
    draft.cy = (clamp(r.y - dy * r.h, 0, height - r.h) + r.h / 2) / height;
    paint();
  };
  stage.onlostpointercapture = () => {
    drag = null;
  };
  const directions = { Left: [-1, 0], Right: [1, 0], Up: [0, -1], Down: [0, 1] };
  stage.onkeydown = (e) => {
    const action = resolve(e),
      direction = directions[action?.replace(/^crop(Fast)?/, '')];
    if (!direction) return;
    e.preventDefault();
    e.stopPropagation();
    const step = Math.max(action.startsWith('cropFast') ? 0.1 : 0.02, 1 / cropBounds(width, height, draft).w);
    pan(direction[0] * step, direction[1] * step);
  };
  zoom.oninput = () => {
    const r = cropBounds(width, height, draft);
    draft.cx = (r.x + r.w / 2) / width;
    draft.cy = (r.y + r.h / 2) / height;
    draft.zoom = Number(zoom.value);
    paint();
  };
  mode.onchange = () => {
    draft.full = mode.value === 'full';
    paint();
  };
  byId('resetCrop').onclick = () => {
    Object.assign(draft, { full: false, cx: 0.5, cy: 0.5, zoom: 1 });
    paint();
  };
  byId('backCrop').onclick = () => {
    cleanup();
    onBack();
  };
  save.onclick = async () => {
    save.disabled = true;
    const framing = { ...draft },
      r = cropBounds(width, height, framing);
    try {
      let artwork = original;
      if (r.x || r.y || r.w !== width || r.h !== height) {
        const canvas = document.createElement('canvas');
        canvas.width = r.w;
        canvas.height = r.h;
        canvas.getContext('2d').drawImage(image, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
        artwork = await new Promise((resolve) => canvas.toBlob(resolve, original.type, 0.95));
        if (!artwork) throw Error('Could not save this crop.');
      }
      if (!root.isConnected || !dialog.open) return;
      await onSave(artwork, framing);
      cleanup();
    } catch {
      if (!root.isConnected || !dialog.open) return;
      byId('cropError').hidden = false;
      byId('cropError').textContent = 'Could not save this crop. Try another framing.';
    } finally {
      save.disabled = false;
    }
  };
  paint();
}
