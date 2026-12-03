import {setDropdownValue} from './dropdowns.js';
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
    this.difficulties = new Map();
    $('songDifficulty').onchange = () => {
      const chart = this.entries.find(entry => entry.key === $('songDifficulty').value);
      if (!chart) return;
      this.stopPreview();
      this.selected = chart.key;
      if (!this.matchesSearch(chart)) $('songSearch').value = '';
      this.drawList();
    };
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

  show(saved, activeKey, deleted = []) {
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
    for (const key of deleted) songs.delete(key);
    const mapped = new Set([...songs.values()].filter(song => !song.songOnly).map(song => song.songId || song.key));
    this.entries = [...songs.values()].filter(song => !song.songOnly || !mapped.has(song.key));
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
    const songId = song.songId || song.key;
    this.entries = this.entries.map(entry => (entry.songId || entry.key) === songId ?
        {...entry,title,artwork:art} : entry);
    this.drawList();
  }

  hide() {
    this.visible = false;
    document.body.classList.remove('selecting');
    $('songSelect').hidden = true;
  }

  open(mode = this.mode) {
    if (mode !== this.mode || !this.selected) return;
    if ($(mode === 'practice' ? 'songPlay' : 'songEdit').disabled) return;
    this.onOpen(this.selected,mode);
  }

  matchesSearch(song) {
    return [song.title,song.artist,song.version,song.creator].join(' ').toLowerCase().includes($('songSearch').value.trim().toLowerCase());
  }

  drawList() {
    const groups = new Map();
    for (const song of this.entries) {
      const songId = song.songId || song.key;
      if (!groups.has(songId)) groups.set(songId, []);
      groups.get(songId).push(song);
    }
    this.groups = groups;
    this.filtered = [];
    let count = 0;
    for (const [key, charts] of groups) {
      const matches = charts.filter(song => this.matchesSearch(song));
      if (!matches.length) continue;
      const current = matches.find(song => song.key === this.selected) ||
          matches.find(song => song.key === this.difficulties.get(key)) || matches.find(song => song.key === key) || matches[0];
      this.filtered.push(current);
      count += matches.filter(song => !song.songOnly).length;
    }
    const selected = this.filtered.some(song => song.key === this.selected) ? this.selected : this.filtered[0]?.key;
    $('songCount').textContent = count + (count === 1 ? ' beatmap' : ' beatmaps');
    $('songEmpty').textContent = this.entries.length ? 'No matching beatmaps.' : 'Your library is empty.';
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
      const chartCount = groups.get(song.songId || song.key).length;
      button.querySelector('small').textContent = chartCount > 1 ? song.artist + ' · ' + chartCount + ' beatmaps' : song.artist;
      button.querySelector('.song-diff').textContent = song.songOnly ? 'Unmapped' : starLabel(song);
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
    this.selectedPlays = null;
    if (!song) {
      $('selectBackdrop').removeAttribute('src');
      return;
    }
    const songId = song.songId || key, charts = this.groups.get(songId);
    this.difficulties.set(songId,key);
    $('difficultyPicker').hidden = charts.length < 2;
    $('songDifficulty').replaceChildren(...charts.map(chart => new Option(chart.version + ' · ' + starLabel(chart),chart.key)));
    setDropdownValue($('songDifficulty'), key);
    $('songScores').hidden = !!song.songOnly;
    if (!song.songOnly) this.showBests(key);
    $('songArt').src = song.artwork;
    $('selectBackdrop').src = song.artwork;
    setSongTitle($('selectTitle'),song.title);
    $('selectArtist').textContent = song.artist;
    $('selectVersion').textContent = song.songOnly ? 'No beatmaps' : starLabel(song);
    $('selectMapper').textContent = song.songOnly ? '' : 'Mapped by ' + song.creator;
    $('selectTempo').textContent = song.tempo + ' BPM';
    $('selectLength').textContent = fmt(song.duration);
    $('selectNotes').textContent = song.notes + ' notes';
    $('songPlay').disabled = song.notes === 0;
    $('songEdit').disabled = !!song.songOnly;
    $('duplicateDifficulty').hidden = !!song.songOnly;
    $('deleteDifficulty').hidden = !!song.songOnly;
  }

  async showBests(key) {
    const request = this.loadPlays(key);
    this.selectedPlays = request;
    $('bestScore').textContent = $('bestAccuracy').textContent = $('bestCombo').textContent = '—';
    $('playCount').textContent = 'Loading plays';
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
    if (event.metaKey || event.ctrlKey || event.altKey || event.target.closest?.('select')) return;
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
