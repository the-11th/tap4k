import {setSongTitle, releaseSongTitle} from './song-title.js';
import {fmt} from './core.js';
import {bundledSongs} from './songs.js';

const $ = id => document.getElementById(id);
const fallbackArt = './assets/unmapped-cover.svg';
const starLabel = song => Number.isFinite(song.stars) ? '★ ' + song.stars.toFixed(2) : 'Unrated';

export class SongSelect {
  constructor(onOpen, onPreview, stopPreview, loadPlays) {
    this.onOpen = onOpen;
    this.loadPlays = loadPlays;
    this.stopPreview = stopPreview;
    this.entries = [];
    this.rows = new Map();
    this.urls = new Map();
    this.selected = null;
    this.visible = false;
    $('songSearch').oninput = () => this.drawList();
    $('songPlay').onclick = () => this.open('practice');
    $('songEdit').onclick = () => this.open('edit');
    $('songPreview').onclick = () => onPreview(this.selected);
    $('songImport').onclick = () => $('importBtn').click();
  }

  get mode() {
    return document.body.classList.contains('mapping') ? 'edit' : 'practice';
  }

  show(saved, activeKey) {
    this.urls.forEach(url => URL.revokeObjectURL(url));
    this.urls = new Map();
    const songs = new Map(bundledSongs);
    for (const song of saved) {
      let art = song.artwork || bundledSongs.get(song.key)?.artwork || fallbackArt;
      if (art instanceof Blob) {
        art = URL.createObjectURL(art);
        this.urls.set(song.key,art);
      }
      songs.set(song.key, {...song, artwork: art});
    }
    this.entries = [...songs.values()];
    this.selected = activeKey;
    $('songSearch').value = '';
    $('songSelect').hidden = false;
    document.body.classList.add('selecting');
    this.visible = true;
    this.drawList();
  }

  updateDetails(key, title, artwork) {
    const song = this.entries.find(entry => entry.key === key);
    if (!song) return;
    // Bundled entries are shared defaults. Replace the library entry with a local copy.
    let art = song.artwork;
    if (artwork) {
      const old = this.urls.get(key);
      if (old) URL.revokeObjectURL(old);
      art = URL.createObjectURL(artwork);
      this.urls.set(key, art);
    }
    this.entries[this.entries.indexOf(song)] = {...song, title, artwork:art};
    this.drawList();
  }

  hide() {
    this.visible = false;
    document.body.classList.remove('selecting');
    $('songSelect').hidden = true;
  }

  open(mode = this.mode) {
    if (mode !== this.mode || !this.selected) return;
    if (mode === 'practice' && $('songPlay').disabled) return;
    this.onOpen(this.selected,mode);
  }

  drawList() {
    const query = $('songSearch').value.trim().toLowerCase();
    this.filtered = this.entries.filter(song =>
      [song.title, song.artist, song.version, song.creator].join(' ').toLowerCase().includes(query));
    const selected = this.filtered.some(song => song.key === this.selected) ? this.selected : this.filtered[0]?.key;
    $('songCount').textContent = this.filtered.length + (this.filtered.length === 1 ? ' beatmap' : ' beatmaps');
    for (const row of this.rows.values()) releaseSongTitle(row.querySelector('strong'));
    this.rows.clear();
    $('songList').replaceChildren(...this.filtered.map(song => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'song-row';
      button.dataset.key = song.key;
      button.setAttribute('aria-pressed','false');
      button.innerHTML = '<img alt=""><span class="song-row-copy"><strong></strong><small></small></span><span class="song-diff" title="Base 4K star rating"></span>';
      button.querySelector('img').src = song.artwork;
      setSongTitle(button.querySelector('strong'),song.title);
      button.querySelector('small').textContent = song.artist;
      button.querySelector('.song-diff').textContent = starLabel(song);
      button.onclick = () => this.select(song.key);
      button.ondblclick = () => this.open();
      this.rows.set(song.key,button);
      return button;
    }));
    $('songEmpty').hidden = Boolean(this.filtered.length);
    this.select(selected);
  }

  select(key) {
    if (key !== this.selected) this.stopPreview();
    this.rows.get(this.selected)?.setAttribute('aria-pressed','false');
    this.selected = key;
    this.rows.get(key)?.setAttribute('aria-pressed','true');
    const song = this.filtered.find(entry => entry.key === key);
    $('songHero').hidden = !song;
    $('songScores').disabled = true;
    this.completedPlays = [];
    if (!song) return;
    this.showBests(key);
    $('songArt').src = song.artwork;
    $('selectBackdrop').src = song.artwork;
    setSongTitle($('selectTitle'),song.title);
    $('selectArtist').textContent = song.artist;
    $('selectVersion').textContent = starLabel(song);
    $('selectMapper').textContent = 'Mapped by ' + song.creator;
    $('selectTempo').textContent = song.tempo + ' BPM';
    $('selectLength').textContent = fmt(song.duration);
    $('selectNotes').textContent = song.notes + ' notes';
    $('songPlay').disabled = song.notes === 0;
  }

  async showBests(key) {
    const request = this.loadPlays(key);
    this.selectedPlays = request;
    $('bestScore').textContent = $('bestAccuracy').textContent = $('bestCombo').textContent = '—';
    $('playCount').textContent = 'Loading plays…';
    try {
      const plays = await request;
      if (!this.visible || key !== this.selected || request !== this.selectedPlays) return;
      this.completedPlays = plays;
      $('songScores').disabled = !plays.length;
      $('playCount').textContent = plays.length ? plays.length + (plays.length === 1 ? ' play' : ' plays') : 'No plays yet';
      let score = null, accuracy = null, combo = null;
      for (const play of plays) {
        if (Number.isFinite(play.score)) score = Math.max(score ?? 0, play.score);
        if (Number.isFinite(play.accuracy)) accuracy = Math.max(accuracy ?? 0, play.accuracy);
        if (Number.isFinite(play.maxCombo)) combo = Math.max(combo ?? 0, play.maxCombo);
      }
      if (score !== null) $('bestScore').textContent = score.toLocaleString();
      if (accuracy !== null) $('bestAccuracy').textContent = accuracy.toFixed(2) + '%';
      if (combo !== null) $('bestCombo').textContent = combo + '×';
    } catch {
      if (request === this.selectedPlays) $('playCount').textContent = 'Scores unavailable';
    }
  }

  keydown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const index = this.filtered.findIndex(song => song.key === this.selected);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = this.filtered[Math.max(0, Math.min(this.filtered.length - 1, index + delta))];
      if (next) {
        this.select(next.key);
        this.rows.get(next.key).scrollIntoView({block:'nearest'});
      }
    } else if (event.key === 'Enter' && (!event.target.closest?.('button') || event.target.closest('.song-row'))) {
      event.preventDefault();
      if (!event.repeat) this.open();
    }
  }
}
