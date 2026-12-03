const paths = {
  range: 'M7 4H3v5m14-5h4v5M3 15v5h4m14-5v5h-4M7 9h10m-10 6h10',
  saveMap: 'M4 3h13l3 3v15H4z M8 3v6h8V3 M8 21v-7h8v7',
  songStack: 'm3 8 13-5 5 3-13 5z M3 12l5 3 13-5M3 16l5 3 13-5',
  columns: 'M3 4v16m6-16v16m6-16v16m6-16v16 M2 13h3m3-5h3m3 8h3m3-10h3',
  noteCount: 'M1 7h4v3H1z M7 3h4v3H7z M13 13h4v3h-4z M19 8h4v3h-4z M1 19h4v2H1z M7 19h4v2H7z M13 19h4v2h-4z M19 19h4v2h-4z',
  mapEdit: 'M3 5v14m5-14v11m5-11v4 M2 12h3m2-4h3m2-3h3 M11 16l8-8 3 3-8 8-4 1z',
  importSong: 'M3 6h6l2 3h3 M3 6v14h18v-7 M18 2v11m-4-4 4 4 4-4',
  exportSong: 'M3 6h6l2 3h2 M3 6v14h18v-7 M18 13V2m-4 4 4-4 4 4',
  mix: 'M4 5v14m8-17v20m8-17v14 M2 9h4v3H2zm8 5h4v3h-4zm8-8h4v3h-4z',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0m-2 5 6 6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',
  pulse: 'M2 13h4l3-7 4 13 3-9 2 3h4',
  retry: 'M4 10a8 8 0 1 1 0 5M3 4v6h6',
  sliders: 'M4 7h6m4 0h6M4 17h10m4 0h2M10 4v6m4 4v6',
  game:
      'M7 7h10c2 0 3 1 4 5l1 4c0 3-3 4-5 2l-2-2H9l-2 2c-2 2-5 1-5-2l1-4c1-4 2-5 4-5z M6 11v4m-2-2h4m8-1h.1m3 2h.1',
  settings:
      'M12 3l2 .5 1 2 2 .6 2-.3 1.7 3-1.4 1.6v2.3L21 15l-1.7 3-2.3-.4-2 .8-1 2H10l-.9-2-2-.8-2.3.4L3 15l1.6-2.2v-2.3L3.2 9l1.7-3 2.1.2 2-.6 1-2z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  download: 'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',
  audio: 'M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4',
  wave: 'M2 12h3l3-7 4 14 4-11 2 4h4',
  lanes: 'M4 3v18M9 3v18m6-18v18m5-18v18M3 8h3m2 8h3m3-10h3m2 7h3',
  cursor: 'M5 3l14 10-7 1-3 7z',
  pencil: 'M4 16 16 4l4 4L8 20l-5 1z M14 6l4 4',
  eraser: 'm4 14 10-11 7 6-10 11H8z M9 9l7 6m-4 5h9',
  undo: 'M9 5 4 10l5 4M5 10h9a6 6 0 0 1 0 12',
  redo: 'm15 5 5 5-5 4m4-4h-9a6 6 0 0 0 0 12',
  back: 'M5 5v14m13-14L8 12l10 7z',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4v16m10-16v16',
  record: 'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
  metro: 'M8 3h6l5 18H4z M10 15l9-12m-9 12h3',
  more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  chart: 'M4 19h16M6 15v-4m5 4V6m5 9V9',
  keyboard: 'M3 5h18v14H3z M6 9h1m3 0h1m3 0h1m3 0h.1M6 12h1m3 0h1m3 0h1m3 0h.1M8 16h8',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0m-13-3a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 3h.01',
  close: 'm6 6 12 12M18 6 6 18',
  headphones: 'M4 14v-3a8 8 0 0 1 16 0v3M4 13h4v7H4zm12 0h4v7h-4z'
};
export function icons(root = document) {
  root.querySelectorAll('i[data-i]').forEach(el => {
    const k = el.dataset.i;
    el.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="' +
        (['play', 'record', 'noteCount'].includes(k) ? 'currentColor' : 'none') +
        '" stroke="currentColor" stroke-width="' + (k === 'noteCount' ? 0 : k === 'more' ? 3.5 : 1.7) +
        '" stroke-linecap="round" stroke-linejoin="round"><path d="' + (paths[k] || '') +
        '"/></svg>'
  })
}
