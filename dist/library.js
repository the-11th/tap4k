import { setDropdownValue } from './dropdowns.js';
import { setSongTitle, releaseSongTitle } from './song-title.js';
import { fmt } from './core.js';
import { ratingText, starBand } from './difficulty.js';
import { bundledSongs, orderedBeatmaps } from './songs.js';

const $ = (id) => document.getElementById(id);
const fallbackArt = './assets/unmapped-cover.svg';
const starLabel = (song) => (Number.isFinite(song.stars) ? '★ ' + song.stars.toFixed(2) : 'Unrated');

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
    const sort = $('songSort');
    try {
      const order = localStorage.getItem('tap4k-song-sort');
      if (Array.from(sort.options).some((o) => o.value === order)) setDropdownValue(sort, order);
    } catch {}
    sort.onchange = () => {
      try {
        localStorage.setItem('tap4k-song-sort', sort.value);
      } catch {}
      this.drawList();
      this.revealSelection();
    };
    $('songDifficulty').onchange = () => {
      const chart = this.entries.find((entry) => entry.key === $('songDifficulty').value);
      if (!chart) return;
      this.stopPreview();
      this.selected = chart.key;
      if (!this.matchesSearch(chart)) $('songSearch').value = '';
      this.drawList();
      this.revealSelection();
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
    this.urls.forEach((url) => URL.revokeObjectURL(url));
    this.urls = new Map();
    const songs = new Map(bundledSongs);
    for (const song of saved) {
      let art = song.artwork || bundledSongs.get(song.key)?.artwork || fallbackArt;
      if (art instanceof Blob) {
        art = URL.createObjectURL(art);
        this.urls.set(song.key, art);
      }
      songs.set(song.key, { ...song, artwork: art });
    }
    for (const key of deleted) songs.delete(key);
    const mapped = new Set(
      [...songs.values()].filter((song) => !song.songOnly).map((song) => song.songId || song.key)
    );
    this.entries = [...songs.values()].filter((song) => !song.songOnly || !mapped.has(song.key));
    this.selected = activeKey;
    $('songSearch').value = '';
    $('songSelect').hidden = false;
    document.body.classList.add('selecting');
    this.visible = true;
    this.drawList();
    this.revealSelection(false);
  }

  updateDetails(songId, title, artist, artwork) {
    const song = this.entries.find((entry) => (entry.songId || entry.key) === songId);
    if (!song) return;
    // Bundled entries are shared defaults. Replace the library entry with a local copy.
    let art = song.artwork;
    if (artwork) {
      const old = this.urls.get(song.key);
      if (old) URL.revokeObjectURL(old);
      art = URL.createObjectURL(artwork);
      this.urls.set(song.key, art);
    }
    this.entries = this.entries.map((entry) =>
      (entry.songId || entry.key) === songId ? { ...entry, title, artist, artwork: art } : entry
    );
    this.drawList();
  }

  renameDifficulty(key, version) {
    this.entries = this.entries.map((entry) => (entry.key === key ? { ...entry, version } : entry));
    const renamed = this.entries.find((entry) => entry.key === key);
    if (renamed && !this.matchesSearch(renamed)) $('songSearch').value = '';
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
    this.onOpen(this.selected, mode);
  }

  matchesSearch(song) {
    return [song.title, song.artist, song.version, song.creator]
      .join(' ')
      .toLowerCase()
      .includes($('songSearch').value.trim().toLowerCase());
  }

  drawList() {
    const groups = new Map();
    for (const song of this.entries) {
      const songId = song.songId || song.key;
      if (!groups.has(songId)) groups.set(songId, []);
      groups.get(songId).push(song);
    }
    this.groups = groups;
    // The first matching difficulty in sort order determines the song's position.
    const matches = new Map();
    for (const chart of orderedBeatmaps(
      this.entries.filter((song) => this.matchesSearch(song)),
      $('songSort').value
    )) {
      const songId = chart.songId || chart.key;
      if (!matches.has(songId)) matches.set(songId, []);
      matches.get(songId).push(chart);
    }
    this.filtered = Array.from(matches.values()).flat();
    const selected = this.filtered.some((song) => song.key === this.selected)
      ? this.selected
      : this.filtered[0]?.key;
    const count = this.filtered.filter((song) => !song.songOnly).length;
    $('songCount').textContent = count + (count === 1 ? ' beatmap' : ' beatmaps');
    $('songEmpty').textContent = this.entries.length ? 'No matching beatmaps.' : 'Your library is empty.';
    const list = $('songList');
    for (const title of list.querySelectorAll('strong.song-title')) releaseSongTitle(title);
    this.rows.clear();
    const content = document.createDocumentFragment();
    this.expanded = null;
    for (const [songId, charts] of matches) {
      const song = charts[0],
        allCharts = groups.get(songId);
      const header = this.songRow(song, allCharts);
      if (song.songOnly) {
        this.bindRow(header, song);
        content.append(header);
      } else {
        const group = document.createElement('div');
        group.className = 'beatmap-group';
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', song.title);
        const options = document.createElement('div');
        options.className = 'beatmap-options';
        options.id = 'song-options-' + songId;
        options.hidden = true;
        if (allCharts.length === 1) header.dataset.singleBeatmap = 'true';
        header.setAttribute('aria-controls', options.id);
        header.setAttribute('aria-expanded', 'false');
        header.onclick = () => {
          const key = charts.find((c) => c.key === this.difficulties.get(songId))?.key || song.key;
          this.selectFromList(key, header);
        };
        header.ondblclick = () => this.open();
        group.append(header, options);
        for (const chart of charts) {
          const row = document.createElement('button');
          row.className = 'song-row beatmap-option';
          row.type = 'button';
          row.innerHTML =
            '<span class="difficulty-heading"><span class="beatmap-name"></span><span class="mapper-credit"></span></span><span class="difficulty-rating song-diff"></span>';
          row.querySelector('.beatmap-name').textContent = chart.version;
          const credit = chart.creator ? 'mapped by ' + chart.creator : '';
          row.querySelector('.mapper-credit').textContent = credit;
          row.title = [chart.version, credit, starLabel(chart)].filter(Boolean).join(' · ');
          const rating = row.lastElementChild;
          if (Number.isFinite(chart.stars)) {
            row.dataset.starBand = starBand(chart.stars);
            const badge = ratingText(chart.stars);
            badge.className = 'rating-pill';
            const meter = document.createElement('span');
            meter.className = 'star-meter';
            meter.setAttribute('aria-hidden', 'true');
            const stars = Number(chart.stars.toFixed(2));
            for (let i = 0; i < 10; i++) {
              const mark = document.createElement('i');
              const fill = Math.max(0, Math.min(1, stars - i));
              mark.style.setProperty('--fill', fill * 100 + '%');
              if (fill === 0) mark.className = 'empty-star';
              meter.append(mark);
            }
            rating.append(badge, meter);
          } else rating.textContent = 'Unrated';
          row.style.setProperty('--step', Math.min(options.childElementCount, 3));
          this.bindRow(row, chart);
          options.append(row);
        }
        content.append(group);
      }
    }
    list.replaceChildren(content);
    $('songEmpty').hidden = Boolean(this.filtered.length);
    this.select(selected);
  }

  songRow(song, charts) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'song-row song-header';
    button.innerHTML = '<img alt=""><span class="song-row-copy"><strong></strong><small></small></span>';
    button.querySelector('img').src = song.artwork;
    setSongTitle(button.querySelector('strong'), song.title);
    button.querySelector('small').textContent = song.artist;
    const markers = document.createElement('span');
    markers.className = 'difficulty-markers';
    markers.setAttribute('aria-hidden', 'true');
    for (const chart of charts
      .filter((c) => !c.songOnly)
      .sort((a, b) => (a.stars ?? Infinity) - (b.stars ?? Infinity))) {
      const pip = document.createElement('i');
      if (Number.isFinite(chart.stars)) pip.dataset.starBand = starBand(chart.stars);
      markers.append(pip);
    }
    button.querySelector('.song-row-copy').append(markers);
    const summary = document.createElement('span');
    summary.className = 'song-summary';
    const count = charts.filter((c) => !c.songOnly).length;
    let low = Infinity,
      high = -Infinity;
    for (const chart of charts) {
      if (chart.songOnly || !Number.isFinite(chart.stars)) continue;
      low = Math.min(low, chart.stars);
      high = Math.max(high, chart.stars);
    }
    const rating = document.createElement('b'),
      total = document.createElement('small');
    rating.className = 'song-diff';
    if (Number.isFinite(low)) {
      rating.append(ratingText(low));
      if (low.toFixed(2) !== high.toFixed(2)) rating.append('–', ratingText(high, high.toFixed(2)));
    } else rating.textContent = count ? 'Unrated' : 'Unmapped';
    total.textContent = count + (count === 1 ? ' beatmap' : ' beatmaps');
    summary.append(rating, total);
    button.append(summary);
    return button;
  }

  bindRow(button, song) {
    button.dataset.key = song.key;
    button.setAttribute('aria-pressed', 'false');
    button.onclick = () => this.selectFromList(song.key, button);
    button.ondblclick = () => this.open();
    this.rows.set(song.key, button);
  }

  selectFromList(key, button) {
    const list = $('songList');
    const before = button.getBoundingClientRect().top;
    this.select(key);
    // Collapsing a group above the click can otherwise pull the new card out from under the pointer.
    const shift = button.getBoundingClientRect().top - before;
    if (shift) list.scrollTop += shift;
    this.revealSelection();
  }

  revealSelection(animate = true) {
    const row = this.rows.get(this.selected);
    if (!row) return;
    const list = $('songList'),
      viewport = list.getBoundingClientRect();
    const card = row.getBoundingClientRect();
    const group = row.closest('.beatmap-group')?.getBoundingClientRect() || card;
    const height = viewport.height - 8;
    // Keep the whole group visible when possible, then prioritize the selected difficulty.
    const top = card.bottom - group.top <= height ? group.top : card.top;
    const bottom = group.height <= height ? group.bottom : card.bottom;
    const delta = Math.min(0, top - viewport.top - 4) || Math.max(0, bottom - viewport.bottom + 4);
    const smooth = animate && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.scrollTo({ top: list.scrollTop + delta, behavior: smooth && delta ? 'smooth' : 'instant' });
  }

  select(key) {
    if (key !== this.selected) this.stopPreview();
    this.rows.get(this.selected)?.setAttribute('aria-pressed', 'false');
    this.selected = key;
    const row = this.rows.get(key);
    row?.setAttribute('aria-pressed', 'true');
    const options = row?.closest('.beatmap-options');
    if (this.expanded !== options) {
      if (this.expanded) {
        this.expanded.hidden = true;
        this.expanded.previousElementSibling.setAttribute('aria-expanded', 'false');
      }
      if (options) {
        options.hidden = false;
        options.previousElementSibling.setAttribute('aria-expanded', 'true');
      }
      this.expanded = options;
    }
    const song = this.filtered.find((entry) => entry.key === key);
    $('songHero').hidden = !song;
    $('songScores').disabled = true;
    this.completedPlays = [];
    this.selectedPlays = null;
    if (!song) {
      $('selectBackdrop').removeAttribute('src');
      return;
    }
    const songId = song.songId || key,
      charts = this.groups.get(songId);
    this.difficulties.set(songId, key);
    $('difficultyPicker').hidden = !!song.songOnly;
    $('songDifficulty').disabled = charts.length < 2;
    $('songDifficulty').replaceChildren(
      ...charts.map((chart) => new Option(chart.version + ' · ' + starLabel(chart), chart.key))
    );
    setDropdownValue($('songDifficulty'), key);
    $('songScores').hidden = !!song.songOnly;
    if (!song.songOnly) this.showBests(key);
    $('songArt').src = song.artwork;
    $('selectBackdrop').src = song.artwork;
    setSongTitle($('selectTitle'), song.title);
    $('selectArtist').textContent = song.artist;
    $('selectVersion').replaceChildren(
      song.songOnly ? 'No beatmaps' : Number.isFinite(song.stars) ? ratingText(song.stars) : 'Unrated'
    );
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
      $('playCount').textContent = plays.length
        ? plays.length + (plays.length === 1 ? ' play' : ' plays')
        : 'No plays yet';
      let score = null,
        accuracy = null,
        combo = null;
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

  keydown(event, action) {
    if (event.target.closest?.('select')) return;
    if (action === 'songPrev' || action === 'songNext') {
      event.preventDefault();
      const index = this.filtered.findIndex((song) => song.key === this.selected);
      const delta = action === 'songNext' ? 1 : -1;
      const next = this.filtered[Math.max(0, Math.min(this.filtered.length - 1, index + delta))];
      if (next) {
        this.select(next.key);
        const row = this.rows.get(next.key);
        if (event.target.closest?.('.song-row')) row.focus({ preventScroll: true });
        this.revealSelection();
      }
    } else if (
      action === 'songOpen' &&
      (event.key !== 'Enter' || !event.target.closest?.('button') || event.target.closest('.song-row'))
    ) {
      event.preventDefault();
      if (!event.repeat) {
        const row = event.target.closest?.('.song-row');
        if (row) row.click();
        if (!row?.hasAttribute('aria-expanded') || row.dataset.singleBeatmap === 'true') this.open();
      }
    }
  }
}
