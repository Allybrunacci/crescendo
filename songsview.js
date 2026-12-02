/* Crescendo — Songs: the library (search, favourites, songs by level, what to play next) and each song's page (learn
   it step by step, play it, print it, Tempo Rush) */
'use strict';

const starRow = n => `<span class="stars" aria-label="${n} of 3 stars">${[1, 2, 3].map(i => icon(i <= n ? 'star' : 'star-o', i <= n ? 'on' : '')).join('')}</span>`;
const SONG_TAGS = [['all', 'All'], ['fav', 'Favourites'], ['classical', 'Classical'], ['folk', 'Folk'], ['festive', 'Festive'], ['original', 'Originals']];
const TAG_ICON = { classical: 'crown', folk: 'guitar', festive: 'gift', original: 'spark' };
const TAG_NAME = { classical: 'Classical', folk: 'Folk', festive: 'Festive', original: 'Crescendo original' };
const SONGS_UI = { tag: 'all', q: '' };
const songCover = s => `<span class="s-cov t-${s.tag || 'folk'}" aria-hidden="true">${icon(TAG_ICON[s.tag] || 'note')}<b>${s.level}</b></span>`;
// Search ignores capitals and accents, so “frere” finds Frère Jacques.
const fold = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const isFav = id => !!(S.songs[id] && S.songs[id].fav);
const songRec = id => S.songs[id] || (S.songs[id] = { stars: 0, best: 0, plays: 0, last: '', mins: 0 });
function toggleFav(id) { const s = songRec(id); s.fav = !s.fav; save(); return s.fav; }
const teachProgress = s => { const n = Object.keys(teachOf(s.id).done).length; return n ? [n, teachSteps(s).length] : null; };

// What to play next: a song you're part-way through learning, the newest song you haven't mastered, and the next
// song a lesson will unlock.
function upNext() {
  const out = [], seen = new Set();
  const add = (s, why) => { if (s && !seen.has(s.id)) { seen.add(s.id); out.push([s, why]); } };
  const open = unlockedSongs();
  const learning = open.filter(s => { const p = teachProgress(s); return p && p[0] < p[1]; }).sort((a, b) => (songRec(b.id).last || '').localeCompare(songRec(a.id).last || ''));
  add(learning[0], 'Carry on learning');
  add(focusSong(open), 'Ready for more stars');
  const soon = SONGS.filter(s => !lessonDone(s.unlock)).sort((a, b) => lessonPos(a.unlock) - lessonPos(b.unlock))[0];
  if (soon) add(soon, `Comes with lesson ${lessonNo(LESSON_BY_ID[soon.unlock])}`);
  return out.slice(0, 3);
}
function songRow(s) {
  const sp = S.songs[s.id] || {}, locked = !lessonDone(s.unlock), tp = teachProgress(s);
  const sub = locked ? `Unlocks with lesson ${lessonNo(LESSON_BY_ID[s.unlock])}` : `${esc(s.by)}${tp && tp[0] < tp[1] ? ` · ${tp[0]} of ${tp[1]} steps learned` : ''}`;
  return `<a class="song${locked ? ' locked' : ''}" href="#/songs/${s.id}">${songCover(s)}<span class="s-txt"><b>${esc(s.title)}${isFav(s.id) ? ` ${icon('heart', 'fav-ico')}` : ''}</b><small>${sub}</small></span>${locked ? icon('lock') : starRow(sp.stars || 0)}</a>`;
}
function songResults() {
  const q = fold(SONGS_UI.q.trim());
  const tagOk = s => SONGS_UI.tag === 'all' || (SONGS_UI.tag === 'fav' ? isFav(s.id) : s.tag === SONGS_UI.tag);
  const list = SONGS.filter(s => tagOk(s) && (!q || fold(`${s.title} ${s.by}`).includes(q)))
    .sort((a, b) => a.level - b.level || lessonPos(a.unlock) - lessonPos(b.unlock) || a.title.localeCompare(b.title));
  let html = '';
  if (!q && SONGS_UI.tag === 'all') {
    const un = upNext();
    if (un.length) html += `<h3 class="sec">Up next for you</h3><div class="upnext">${un.map(([s, why]) => `<a class="un-card" href="#/songs/${s.id}">${songCover(s)}<b>${esc(s.title)}</b><small>${esc(why)}</small></a>`).join('')}</div>`;
  }
  if (!list.length) {
    html += SONGS_UI.tag === 'fav' && !q
      ? `<div class="card empty">${mascot('think')}<p>No favourites yet. Tap the heart on any song to keep it here.</p></div>`
      : `<div class="card empty">${mascot('think')}<p>No songs match “${esc(SONGS_UI.q.trim())}”. Crescendo’s songs are public domain classics, folk songs and carols, plus a few originals.</p></div>`;
    return html;
  }
  for (const lv of [...new Set(list.map(s => s.level))]) {
    const rows = list.filter(s => s.level === lv);
    html += `<h3 class="sec">Level ${lv}${UNITS[lv - 1] ? ` <small class="muted">· ${esc(UNITS[lv - 1].title)}</small>` : ''}</h3><div class="card list">${rows.map(songRow).join('')}</div>`;
  }
  return html;
}

// A clean copy of the music to print (or save as a PDF from the print screen).
function printSong(s) {
  let root = $('#print-root');
  if (!root) { root = document.createElement('div'); root.id = 'print-root'; document.body.append(root); }
  root.innerHTML = `<div class="pr-page"><h1>${esc(s.title)}</h1><p class="pr-by">${esc(s.by)} · ${keyName(s.key)} · ${s.time}</p><div class="pr-music"></div>
    <p class="pr-about">${esc(s.about)}</p><p class="pr-foot">Crescendo · ${s.tag === 'original' ? 'a Crescendo original' : 'a public domain melody in Crescendo’s own arrangement'}</p></div>`;
  drawPiece($('.pr-music', root), pieceOf(s), { width: 690, scale: 7, fingers: S.prefs.fingers, labels: false, label: s.title, maxBars: 4, tempo: s.tempo });
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); window.removeEventListener('hashchange', done); };
  window.addEventListener('afterprint', done);
  window.addEventListener('hashchange', done);
  setTimeout(() => {
    try { window.print(); } catch (e) { done(); toast('Printing isn’t available here. Try Crescendo in your browser instead.'); }
    if (IOS && navigator.standalone) toast('Nothing came up? Open Crescendo in Safari, then print from there.', { ms: 5000 });
  }, 80);
}

VIEWS.songs = {
  title: 'Songs',
  stage: p => !!p,
  render(param) {
    if (param && SONG_BY_ID[param]) {
      const s = SONG_BY_ID[param], sp = S.songs[s.id] || {};
      const xp = typeof songXpLeft === 'function' ? songXpLeft(s) : 0;
      const rushOn = typeof rushUnlocked === 'function' && rushUnlocked();
      return `<div class="stage-wrap song-page"><header class="st-head"><a class="icon-btn" href="#/songs" aria-label="Back">${icon('chev-l')}</a>
        <div><h1>${esc(s.title)}</h1><p class="muted small">${esc(s.by)} · ${keyName(s.key)} · ${s.time}</p></div>${starRow(sp.stars || 0)}</header>
        <div class="song-acts"><button type="button" class="chip fav${isFav(s.id) ? ' on' : ''}" data-act="fav" aria-pressed="${isFav(s.id)}">${icon(isFav(s.id) ? 'heart' : 'heart-o')} Favourite</button>
          <button type="button" class="chip" data-act="print">${icon('print')} Print</button>
          ${xp ? `<span class="xp-chip" title="XP you can still earn on this song">${icon('bolt')} Up to ${xp} XP</span>` : ''}</div>
        <p class="song-about small">${esc(s.about)}</p>${!lessonDone(s.unlock) ? `<p class="note small">${icon('info')} This song comes with lesson ${lessonNo(LESSON_BY_ID[s.unlock])}: ${esc(LESSON_BY_ID[s.unlock].title)}. You can try it now anyway.</p>` : ''}
        <div id="teach-host"></div>
        <div id="song-host"></div>
        <div class="rush-row">${rushOn ? `<button type="button" class="btn sm ghost" data-act="rush">${icon('bolt')} Tempo Rush</button><small class="muted">Faster every round, up to double speed${sp.rush ? ` · your best ${sp.rush}%` : ''}</small>` : `<small class="muted">${icon('lock')} Tempo Rush unlocks at level 3</small>`}</div>
        <div class="song-stats small muted">${sp.plays ? `Played ${plural(sp.plays, 'time')}${sp.best ? ` · best speed in time ${sp.best}%` : ''}${sp.chords ? ` · Chords mode ${sp.chords}%` : ''} · ${fmtMins(sp.mins || 0)} practised` : 'Not played yet'}</div></div>`;
    }
    const open = SONGS.filter(s => lessonDone(s.unlock));
    const count = t => SONGS.filter(s => t === 'all' || (t === 'fav' ? isFav(s.id) : s.tag === t)).length;
    return `<section class="page-head"><h1>Songs</h1><p class="muted">${open.length} of ${SONGS.length} unlocked · ${Object.values(S.songs).filter(x => x.stars >= 3).length} mastered</p></section>
      <label class="search">${icon('search')}<input type="search" name="q" placeholder="Search songs or composers" value="${esc(SONGS_UI.q)}" autocomplete="off" enterkeyhint="search" aria-label="Search songs"></label>
      <div class="chips scroll song-filters" role="group" aria-label="Show">${SONG_TAGS.map(([t, l]) => `<button type="button" class="chip${SONGS_UI.tag === t ? ' on' : ''}" data-act="tag" data-t="${t}" aria-pressed="${SONGS_UI.tag === t}">${t === 'fav' ? icon('heart') : ''}${l} <span class="muted">${count(t)}</span></button>`).join('')}</div>
      <div class="song-results">${songResults()}</div>
      <p class="small muted center">Stars: ★ play it through · ★★ 85%+ right with both hands · ★★★ 95%+ in time, hands together, at full speed.</p>
      <p class="fine center">Every song is a public domain melody in Crescendo’s own arrangement, or a Crescendo original.</p>`;
  },
  act: {
    tag: a => { SONGS_UI.tag = a.dataset.t; render(); },
    fav() {
      const on = toggleFav(UI.param), b = $('[data-act="fav"]');
      if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.innerHTML = `${icon(on ? 'heart' : 'heart-o')} Favourite`; }
      toast(on ? `${icon('heart')} Added to your favourites` : 'Removed from your favourites');
    },
    print() { const s = SONG_BY_ID[UI.param]; if (s) printSong(s); },
    rush() { const s = SONG_BY_ID[UI.param]; if (s && VIEWS.songs._pl && typeof startRush === 'function') startRush(VIEWS.songs._pl, s); },
  },
  after(view, param) {
    if (!param || !SONG_BY_ID[param]) {
      const q = $('input[name="q"]', view);
      if (q) q.addEventListener('input', () => { SONGS_UI.q = q.value; const r = $('.song-results', view); if (r) r.innerHTML = songResults(); });
      return null;
    }
    const s = SONG_BY_ID[param], sp = S.songs[s.id] || {};
    const tempo = Math.round(s.tempo * (sp.best >= 95 ? 1 : sp.best ? Math.max(0.6, sp.best / 100 + 0.05) : 0.75));
    let tc = null;
    const pl = createPlayer($('#song-host', view), pieceOf(s), { level: s.level, tempo, baseTempo: s.tempo, showTempo: false,
      onFinish: res => { recordSong(s.id, res); if (tc) tc.result(res); if (typeof rushResult === 'function') rushResult(res); },
      onListen: info => { if (tc) tc.listened(info); },
      onRate: (n, last) => {
        // A play Crescendo couldn't hear: your own rating stands in for its stars (and counts for the Festive Challenge).
        if (last && last.acc === null && !last.part && !last.chords) {
          const x = songRec(s.id), before = x.stars;
          x.stars = Math.max(x.stars, n);
          if (typeof onSongPlayed === 'function') onSongPlayed(s.id, { ...last, stars: n }, x.stars - before, true);
          save();
        }
        if (tc) tc.rated(n, last);
      } });
    tc = teachCard($('#teach-host', view), s, pl);
    VIEWS.songs._pl = pl;
    VIEWS.songs._tc = tc;
    trackStart('song', s.id);
    return () => { if (typeof stopRush === 'function') stopRush(); VIEWS.songs._pl = null; VIEWS.songs._tc = null; pl.destroy(); };
  },
};
