import {fmt} from './core.js';
import {bundledSongs} from './songs.js';
import {icons} from './icons.js';
const $ = id => document.getElementById(id);
const fallbackArt='./assets/mark.svg';

export class SongSelect {
  constructor(onOpen, onPreview, stopPreview) {
    this.onOpen=onOpen;
    this.stopPreview=stopPreview;
    this.onPreview=onPreview;
    this.entries=[];
    this.urls=[];
    this.selected=null;
    this.visible=false;
    $('songSearch').oninput=()=>this.drawList();
    $('songPlay').onclick=()=>this.open('practice');
    $('songEdit').onclick=()=>this.open('edit');
    $('songPreview').onclick=()=>this.onPreview(this.selected);
    $('songImport').onclick=()=>$('importBtn').click();
  }
  show(saved, activeKey) {
    this.urls.forEach(url=>URL.revokeObjectURL(url));
    this.urls=[];
    const songs=new Map(bundledSongs);
    for(const song of saved) {
      let art=song.artwork || bundledSongs.get(song.key)?.artwork || fallbackArt;
      if(art instanceof Blob) { art=URL.createObjectURL(art); this.urls.push(art); }
      songs.set(song.key,{...song,artwork:art});
    }
    this.entries=[...songs.values()];
    this.selected=activeKey;
    $('songSearch').value='';
    $('songSelect').hidden=false;
    document.body.classList.add('selecting');
    this.visible=true;
    this.drawList();
  }
  hide() {
    this.visible=false;
    document.body.classList.remove('selecting');
    $('songSelect').hidden=true;
  }
  open(mode) {
    if(this.selected && (mode!=='practice' || !$('songPlay').disabled)) this.onOpen(this.selected,mode);
  }
  drawList() {
    const query=$('songSearch').value.trim().toLowerCase();
    this.filtered=this.entries.filter(s=>[s.title,s.artist,s.version,s.creator].join(' ').toLowerCase().includes(query));
    const selected=this.filtered.some(s=>s.key===this.selected) ? this.selected : this.filtered[0]?.key;
    $('songCount').textContent=this.filtered.length+' '+(this.filtered.length===1?'beatmap':'beatmaps');
    $('songList').replaceChildren(...this.filtered.map(song=>{
      const button=document.createElement('button');
      button.type='button';button.className='song-row';button.dataset.key=song.key;
      button.innerHTML='<img alt=""><span class="song-row-copy"><strong></strong><small></small></span><span class="song-diff"><i data-i="columns"></i><span></span></span>';
      button.querySelector('img').src=song.artwork;
      button.querySelector('strong').textContent=song.title;
      button.querySelector('small').textContent=song.artist;
      button.querySelector('.song-diff span').textContent=song.version;
      button.onclick=()=>this.select(song.key);
      button.ondblclick=()=>this.open('practice');
      icons(button);
      return button;
    }));
    $('songEmpty').hidden=Boolean(this.filtered.length);
    this.select(selected);
  }
  select(key) {
    if(key!==this.selected) this.stopPreview();
    this.selected=key;
    const song=this.filtered.find(s=>s.key===key);
    for(const button of $('songList').children) button.setAttribute('aria-pressed',button.dataset.key===key);
    $('songHero').hidden=!song;
    if(!song) return;
    $('songArt').src=song.artwork;
    $('selectBackdrop').src=song.artwork;
    $('selectTitle').textContent=song.title;
    $('selectArtist').textContent=song.artist;
    $('selectVersion').textContent=song.version;
    $('selectMapper').textContent='Mapped by '+song.creator;
    $('selectTempo').textContent=song.tempo+' BPM';
    $('selectLength').textContent=fmt(song.duration);
    $('selectNotes').textContent=song.notes+' notes';
    $('songPlay').disabled=song.notes===0;
  }
  keydown(e) {
    if(e.metaKey || e.ctrlKey || e.altKey) return;
    if(['ArrowUp','ArrowDown'].includes(e.key)) {
      e.preventDefault();
      const i=this.filtered.findIndex(s=>s.key===this.selected);
      const next=this.filtered[Math.min(this.filtered.length-1, Math.max(0,i+(e.key==='ArrowDown'?1:-1)))];
      if(next) {
        this.select(next.key);
        $('songList').querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
      }
    } else if(e.key==='Enter' && (!e.target.closest?.('button') || e.target.closest('.song-row'))) {
      e.preventDefault(); if(!e.repeat && !$('songPlay').disabled) this.open('practice');
    }
  }
}
