/* Crescendo — motivation: XP and levels (which unlock Tempo Rush and Song Mix), a weekly streak with streak freezes,
   and December's Festive Challenge, with a certificate to keep. */
'use strict';

/* ---------- XP and levels ---------- */
const XP_RULES = { lesson: 50, study: 40, song: 10, star: 25, step: 10, plan: 30, workout: 20, rush: 5, mix: 30, drillMax: 20 };
// XP needed to reach level n: 100 for level 2, then 150 more, 200 more, and so on.
const levelAt = n => 25 * (n - 1) * (n + 2);
function levelInfo(xp = S.xp || 0) {
  let n = 1;
  while (levelAt(n + 1) <= xp) n++;
  const lo = levelAt(n), hi = levelAt(n + 1);
  return { n, xp, lo, hi, into: xp - lo, need: hi - lo, pct: (xp - lo) / (hi - lo) };
}
const LEVEL_REWARDS = [
  { lvl: 3, id: 'rush', icon: 'bolt', name: 'Tempo Rush', about: 'Play a song you know in time, 10% faster every round, up to double speed.' },
  { lvl: 5, id: 'mix', icon: 'redo', name: 'Song Mix', about: 'Three of your songs back to back, in time with the band.' },
];
const rewardOn = id => levelInfo().n >= LEVEL_REWARDS.find(r => r.id === id).lvl;
const rushUnlocked = () => rewardOn('rush');
function gainXp(n) {
  n = Math.round(+n || 0);
  if (n <= 0) return 0;
  const before = levelInfo().n;
  S.xp = (S.xp || 0) + n;
  const after = levelInfo().n;
  if (after > before) setTimeout(() => levelUpFx(after), 900);
  return n;
}
function levelUpFx(n) {
  const r = LEVEL_REWARDS.find(x => x.lvl === n);
  confetti(34);
  toast(`${icon('bolt')} <b>Level ${n}!</b> ${r ? `You’ve unlocked ${esc(r.name)}.` : 'Keep it up.'}`, { ms: 5200, cls: 'gold' });
  if (n >= 5) { award('level5'); save(); }
}
// XP for what you'd already done before XP arrived in 1.3: lessons, theory studies, stars, songs played (up to ten
// plays each) and days you finished your practice plan.
function initialXp(s) {
  let xp = Object.values(s.lessons).filter(l => l.done).length * XP_RULES.lesson + Object.values(s.theory).filter(t => t.done).length * XP_RULES.study;
  for (const v of Object.values(s.songs)) xp += (v.stars || 0) * XP_RULES.star + Math.min(10, v.plays || 0) * XP_RULES.song;
  return xp + Object.values(s.log).filter(l => l.sessions > 0).length * XP_RULES.plan;
}
// A song's XP: a play once a day, plus each star you haven't earned yet.
const songXpLeft = s => { const sp = S.songs[s.id] || {}; return (sp.xpDay === today() ? 0 : XP_RULES.song) + (3 - (sp.stars || 0)) * XP_RULES.star; };
// Called when a song is played (or rated) all the way through.
function onSongPlayed(id, r, gained, rated) {
  const sp = S.songs[id];
  let xp = 0;
  if (!rated && sp && sp.xpDay !== today()) { sp.xpDay = today(); xp += XP_RULES.song; }
  if (gained > 0) xp += gained * XP_RULES.star;
  gainXp(xp);
  challengeSong(id, r && typeof r.stars === 'number' ? r.stars : 0);
}
function openLevel() {
  const L = levelInfo();
  openSheet(`${sheetHead(`Level ${L.n}`, `${L.xp} XP in all`)}
    <div class="lvl-big"><div class="bar big"><i style="width:${Math.round(L.pct * 100)}%"></i></div><p class="small">${L.need - L.into} XP to level ${L.n + 1}</p></div>
    <h3>Rewards</h3><div class="rewards">${LEVEL_REWARDS.map(r => `<div class="rw${L.n >= r.lvl ? ' on' : ''}"><span>${icon(L.n >= r.lvl ? r.icon : 'lock')}</span><div><b>${esc(r.name)}</b><small>${L.n >= r.lvl ? esc(r.about) : `Unlocks at level ${r.lvl}`}</small></div>
      ${L.n >= r.lvl ? (r.id === 'mix' ? '<a class="btn sm" href="#/mix">Play</a>' : '<a class="btn sm ghost" href="#/songs">Pick a song</a>') : ''}</div>`).join('')}</div>
    <h3>How to earn XP</h3><ul class="xp-list small">
      <li><b>${XP_RULES.lesson}</b> finishing a lesson · <b>${XP_RULES.study}</b> a theory study</li>
      <li><b>${XP_RULES.song}</b> playing a song through (once a day each) · <b>${XP_RULES.star}</b> every new star</li>
      <li><b>${XP_RULES.step}</b> each step of learning a song · <b>${XP_RULES.plan}</b> finishing today’s plan · <b>${XP_RULES.workout}</b> a 5-minute workout</li>
      <li><b>1</b> for each right answer in a drill (up to ${XP_RULES.drillMax}) · <b>${XP_RULES.rush}</b> each Tempo Rush round</li></ul>`, { label: `Level ${L.n}` });
}

/* ---------- streaks: days and weeks, with streak freezes ---------- */
// A week (Monday to Sunday) counts when you practised on at least one day of it. You start with two streak freezes:
// one is used up for you when a week goes by without practice, and you earn another for every five weeks in a row.
// Weeks with nothing planned at all (every day a rest day) are skipped. It's worked out from your practice log, so
// it can't go out of step with it.
function weekStreak() {
  const t = today(), thisW = weekStartOf(t);
  const res = { cur: 0, best: 0, freezes: 2, used: [], thisWeek: false };
  const days = Object.keys(S.log).filter(dayCounts).sort();
  if (!days.length) return res;
  const practised = w => { for (let i = 0; i < 7; i++) if (dayCounts(addDays(w, i))) return true; return false; };
  const rest = w => { for (let i = 0; i < 7; i++) if (plannedFor(addDays(w, i)) > 0) return false; return true; };
  const counted = () => { res.cur++; if (res.cur % 5 === 0) res.freezes++; res.best = Math.max(res.best, res.cur); };
  for (let w = weekStartOf(days[0]), i = 0; w < thisW && i < 1000; w = addDays(w, 7), i++) {
    if (practised(w)) counted();
    else if (rest(w)) continue;
    else if (res.freezes > 0) { res.freezes--; res.used.push(w); }
    else res.cur = 0;
  }
  res.thisWeek = practised(thisW);
  if (res.thisWeek) counted();
  return res;
}
function openStreaks() {
  const d = streakInfo(), w = weekStreak();
  openSheet(`${sheetHead('Your streaks')}
    <div class="streaks"><div class="sk-card"><span>${icon('flame')}</span><b>${d.cur}</b><small>${d.cur === 1 ? 'day' : 'days'} in a row · best ${d.best}</small></div>
      <div class="sk-card wk"><span>${icon('cal')}</span><b>${w.cur}</b><small>${w.cur === 1 ? 'week' : 'weeks'} in a row · best ${w.best}</small></div></div>
    <div class="card pad freeze"><div class="fz-head">${icon('snow')}<b>${plural(w.freezes, 'streak freeze')}</b></div>
      <p class="small">If a week goes by without any practice, a freeze is used up for you and your week streak carries on. You start with two and earn another for every five weeks in a row.${w.used.length ? ` Used so far: ${w.used.slice(-4).map(x => `the week of ${fmtShort(x)}`).join(', ')}.` : ''}</p></div>
    <p class="small muted">${w.thisWeek ? 'This week already counts. ' : 'Practise once this week to keep your week streak going. '}A day counts when you practise for 5 minutes (or any time at all on a rest day). Rest days in your plan never break a streak.</p>`, { label: 'Your streaks' });
}

/* ---------- the Festive Challenge (every December) ---------- */
// Six carols and festive songs, a couple more each week. Stars you earn on them in December count towards three
// badges and a certificate.
const FESTIVE = {
  songs: [['jingle-bells', 1], ['merry-christmas', 1], ['silent-night', 8], ['deck-halls', 8], ['joy-world', 15], ['auld-lang-syne', 22]],
  goals: [[3, 'festive1'], [9, 'festive2'], [15, 'festive3']],
  cert: 9,
};
const festiveOn = (d = today()) => d.slice(5, 7) === '12';
const festiveYear = (d = today()) => d.slice(0, 4);
const festiveDay = id => { const x = FESTIVE.songs.find(s => s[0] === id); return x ? x[1] : 0; };
const festiveOpen = (id, d = today()) => !!festiveDay(id) && festiveOn(d) && +d.slice(8) >= festiveDay(id);
const festiveRec = (y = festiveYear()) => (S.chal[y] || (S.chal[y] = { stars: {}, cert: '' }));
const festiveStars = (y = festiveYear()) => sum(Object.values((S.chal[y] || { stars: {} }).stars));
function challengeSong(id, stars) {
  if (!festiveOpen(id) || !(stars > 0)) return;
  const before = festiveStars(), rec = festiveRec();
  rec.stars[id] = Math.max(rec.stars[id] || 0, stars);
  const after = festiveStars();
  for (const [n, badge] of FESTIVE.goals) if (before < n && after >= n) award(badge);
  if (before < FESTIVE.cert && after >= FESTIVE.cert) setTimeout(() => toast(`${icon('trophy')} Your Festive Challenge certificate is ready. It’s on the challenge page.`, { ms: 5200, cls: 'gold' }), 2200);
}
function festiveCard() {
  if (!festiveOn()) return '';
  const n = festiveStars(), max = FESTIVE.songs.length * 3, day = +today().slice(8);
  const fresh = FESTIVE.songs.filter(([, d]) => d <= day && d > day - 7).map(([id]) => SONG_BY_ID[id].title);
  const next = FESTIVE.goals.find(([g]) => n < g);
  return `<a class="card festive" href="#/challenge"><span class="fe-ico">${icon('gift')}</span><div><p class="eyebrow">Festive Challenge · December</p><h3>${n} of ${max} stars</h3>
    <div class="bar"><i style="width:${Math.round((n / max) * 100)}%"></i></div><p class="small muted">${next ? `${next[0] - n} more for your next badge` : 'Every badge earned!'}${fresh.length && day <= 28 ? ` · new this week: ${esc(fresh.join(', '))}` : ''}</p></div>${icon('chev-r')}</a>`;
}
VIEWS.challenge = {
  title: 'Festive Challenge',
  tab: 'songs',
  render() {
    const t = today(), on = festiveOn(t), y = festiveYear(t), rec = S.chal[y] || { stars: {}, cert: '' }, n = festiveStars(y), max = FESTIVE.songs.length * 3;
    const day = +t.slice(8);
    return `<section class="page-head"><a class="back-link" href="#/today">${icon('chev-l')} Today</a><h1>Festive Challenge</h1>
      <p class="muted">${on ? `December ${y}. Play the season’s songs and collect stars. A new one arrives most weeks.` : 'The Festive Challenge runs every December. The songs are always in your library.'}</p></section>
      <section class="card"><div class="row-head"><h3>${n} of ${max} stars</h3><span class="small muted">${y}</span></div>
        <div class="goal-bar"><div class="bar big"><i style="width:${Math.round((n / max) * 100)}%"></i></div>${FESTIVE.goals.map(([g]) => `<span class="gm${n >= g ? ' on' : ''}" style="left:${(g / max) * 100}%">${g}</span>`).join('')}</div>
        <div class="badges fe-badges">${FESTIVE.goals.map(([g, id]) => { const b = BADGES.find(x => x.id === id); return `<div class="bdg${S.badges[id] ? ' got' : ''}"><span aria-hidden="true">${b.e}</span><b>${esc(b.name)}</b><small>${g} stars</small></div>`; }).join('')}</div>
        <div class="btn-row">${n >= FESTIVE.cert ? `<button type="button" class="btn primary" data-act="cert">${icon('trophy')} Your certificate</button>` : `<p class="small muted">Earn ${FESTIVE.cert} stars for a certificate to keep (${FESTIVE.cert - n} to go).</p>`}</div></section>
      <h3 class="sec">The songs</h3><div class="card list">${FESTIVE.songs.map(([id, d]) => {
        const s = SONG_BY_ID[id], open = on && day >= d, st = rec.stars[id] || 0;
        return open ? `<a class="song" href="#/songs/${id}">${songCover(s)}<span class="s-txt"><b>${esc(s.title)}</b><small>${esc(s.by)} · level ${s.level}</small></span>${starRow(st)}</a>`
          : `<div class="song locked">${songCover(s)}<span class="s-txt"><b>${esc(s.title)}</b><small>${on ? `Arrives on ${d} December` : 'Comes back in December'}</small></span>${icon('lock')}</div>`;
      }).join('')}</div>
      <p class="small muted center">Stars count when you play a song in December: ★ play it through, ★★ 85% right with both hands (or one hand in time at 90% speed), ★★★ 95% in time, hands together, at full speed. Too hard with both hands? Pick <b>Right</b> in the player.</p>`;
  },
  act: { cert() { makeCertificate(); } },
};

// The certificate: drawn on a canvas, then saved or shared as a picture.
async function makeCertificate() {
  const y = festiveYear(), n = festiveStars(y), rec = festiveRec(y);
  try { await Promise.race([Promise.all([document.fonts.load('700 60px Fredoka'), document.fonts.load('600 30px Figtree')]), sleep(1500)]); } catch (e) { /* fonts are optional */ }
  const W = 1600, H = 1130, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#ECEDE8'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#2D5241'; g.lineWidth = 14; g.strokeRect(40, 40, W - 80, H - 80);
  g.strokeStyle = '#E28F01'; g.lineWidth = 4; g.strokeRect(70, 70, W - 140, H - 140);
  const star = (x, yy, r, fill) => {
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, yy + Math.sin(a) * rr); }
    g.closePath(); g.fillStyle = fill; g.fill();
  };
  for (let i = 0; i < 26; i++) star(120 + ((i * 263) % (W - 240)), 120 + ((i * 151) % 120), 6 + (i % 4) * 3, i % 3 ? '#D7A0A6' : '#E28F01');
  g.textAlign = 'center';
  g.fillStyle = '#2D5241'; g.font = '700 46px Figtree, sans-serif'; g.fillText('CERTIFICATE OF ACHIEVEMENT', W / 2, 300);
  g.fillStyle = '#1E3329'; g.font = '700 96px Fredoka, Figtree, sans-serif'; g.fillText(`Festive Challenge ${y}`, W / 2, 420);
  g.font = '500 40px Figtree, sans-serif'; g.fillStyle = '#3E5247'; g.fillText('This certifies that', W / 2, 520);
  g.font = '700 84px Fredoka, Figtree, sans-serif'; g.fillStyle = '#9C474D'; g.fillText(S.name || 'A Crescendo pianist', W / 2, 625);
  g.font = '500 40px Figtree, sans-serif'; g.fillStyle = '#3E5247'; g.fillText(`played the season’s songs and earned ${n} stars`, W / 2, 705);
  FESTIVE.songs.forEach(([id], i) => {
    const x = 330 + (i % 3) * 470, yy = 800 + Math.floor(i / 3) * 90, st = (S.chal[y] || { stars: {} }).stars[id] || 0;
    g.font = '600 30px Figtree, sans-serif'; g.fillStyle = '#1E3329'; g.fillText(SONG_BY_ID[id].title, x, yy);
    for (let k = 0; k < 3; k++) star(x - 40 + k * 40, yy + 34, 15, k < st ? '#E28F01' : '#C9CBC1');
  });
  g.font = '600 30px Figtree, sans-serif'; g.fillStyle = '#56645C'; g.fillText(`Crescendo · ${fmtDay(today())} ${y}`, W / 2, 1020);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  if (!blob) { toast('Couldn’t make the certificate on this device.'); return; }
  rec.cert = rec.cert || today();
  save();
  const file = new File([blob], `crescendo-festive-${y}.png`, { type: 'image/png' }), url = URL.createObjectURL(blob);
  // Sharing needs a fresh tap on iPhone, so the picture is made first and shared from the button below it.
  openSheet(`${sheetHead('Your certificate')}<img class="cert-img" src="${url}" alt="Festive Challenge certificate for ${esc(S.name || 'you')}, ${n} stars">
    <div class="btn-row"><button type="button" class="btn primary" data-act="save">${icon('down')} Save or share</button></div>`, {
    label: 'Your certificate',
    onClose: () => setTimeout(() => URL.revokeObjectURL(url), 1000),
    act: {
      async save() {
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: `Festive Challenge ${y}` }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
        }
        const a = document.createElement('a');
        a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove();
        toast('Certificate saved to your downloads');
      },
    },
  });
}

/* ---------- Tempo Rush (level 3): faster every round ---------- */
const RUSH = { on: false, pl: null, song: null, pct: 100, round: 0, best: 0 };
const rushRow = html => { const r = $('.rush-row'); if (r) r.innerHTML = html; };
function startRush(pl, song) {
  if (!rushUnlocked()) return;
  Object.assign(RUSH, { on: true, pl, song, pct: 100, round: 1, best: 0 });
  rushRow(`<b class="rush-now">${icon('bolt')} Tempo Rush · round 1 · 100%</b><button type="button" class="btn sm ghost" data-act="rushstop">Stop</button>`);
  // Tempo Rush plays the notes, so Chords mode switches back to the song's hands.
  pl.configure({ hands: pl.state.hands === 'C' ? (song.lh ? 'RL' : 'R') : undefined, range: null, loop: false, tempo: song.tempo, mode: 'time' });
}
function stopRush() { RUSH.on = false; }
function rushResult(r) {
  if (!RUSH.on || !r || r.mode !== 'time' || r.part) return;
  const s = RUSH.song, rec = songRec(s.id);
  if (r.chords) { RUSH.on = false; rushRow(`<b class="rush-now">${icon('bolt')} Tempo Rush stopped: it’s for the notes, not Chords mode.</b><button type="button" class="btn sm ghost" data-act="rush">Again</button>`); return; }
  // A round only counts at its own speed (or faster): slowing down doesn't climb the ladder. Compared as tempos, the
  // same way the round set it, so rounding can never shut out a play at exactly that speed.
  const target = Math.round((s.tempo * RUSH.pct) / 100), played = Math.round((r.tempo / (r.base || s.tempo)) * 100);
  if (r.tempo < target) {
    rushRow(`<b class="rush-now">${icon('bolt')} Round ${RUSH.round} is at ${RUSH.pct}%: that play was ${played}%, so it doesn’t count.</b><button type="button" class="btn sm ghost" data-act="rushstop">Stop</button>`);
    return;
  }
  if (typeof r.acc === 'number' && r.acc >= 0.8) {
    RUSH.best = RUSH.pct;
    rec.rush = Math.max(rec.rush || 0, RUSH.pct);
    gainXp(XP_RULES.rush);
    save();
    if (RUSH.pct >= 200) { RUSH.on = false; confetti(40); rushRow(`<b class="rush-now">${icon('trophy')} Double speed! Tempo Rush complete.</b>`); return; }
    RUSH.pct += 10;
    RUSH.round++;
    rushRow(`<b class="rush-now">${icon('bolt')} Round ${RUSH.round} · ${RUSH.pct}%</b><button type="button" class="btn sm ghost" data-act="rushstop">Stop</button>`);
    setTimeout(() => { if (RUSH.on && RUSH.pl) RUSH.pl.configure({ tempo: Math.round((s.tempo * RUSH.pct) / 100), mode: 'time' }); }, 1800);
    return;
  }
  RUSH.on = false;
  rushRow(`<b class="rush-now">${icon('bolt')} Tempo Rush over: ${RUSH.best ? `you made it to ${RUSH.best}%` : 'try again when you’re ready'}.</b><button type="button" class="btn sm ghost" data-act="rush">Again</button>`);
  save();
}
if (typeof VIEWS !== 'undefined' && VIEWS.songs) VIEWS.songs.act.rushstop = () => { stopRush(); rushRow(`<button type="button" class="btn sm ghost" data-act="rush">${icon('bolt')} Tempo Rush</button><small class="muted">Stopped. Your best is ${songRec(UI.param).rush || 0}%</small>`); };

/* ---------- Song Mix (level 5): three of your songs back to back ---------- */
function mixSongs() {
  const good = unlockedSongs().filter(s => (S.songs[s.id] || {}).stars >= 2);
  const pool = good.length >= 3 ? good : unlockedSongs().filter(s => (S.songs[s.id] || {}).stars >= 1);
  return shuffle(rng(`mix:${today()}`), pool).slice(0, 3);
}
VIEWS.mix = {
  title: 'Song Mix',
  tab: 'songs',
  stage: () => true,
  render() {
    const list = mixSongs();
    const head = `<header class="st-head"><a class="icon-btn" href="#/today" aria-label="Back">${icon('chev-l')}</a><div><h1>Song Mix</h1><p class="muted small">Three songs back to back, in time with the band</p></div></header>`;
    if (!rewardOn('mix')) return `<div class="stage-wrap">${head}<div class="card empty">${mascot('think')}<p>Song Mix unlocks at level 5. You’re level ${levelInfo().n}.</p></div></div>`;
    if (list.length < 2) return `<div class="stage-wrap">${head}<div class="card empty">${mascot('think')}<p>Earn a star or two on a few more songs first, then come back for a mix.</p></div></div>`;
    return `<div class="stage-wrap">${head}<div class="mix-steps">${list.map((s, i) => `<span class="mx" data-i="${i}">${i + 1}. ${esc(s.title)}</span>`).join('')}</div><div class="mix-host"></div><div class="mix-foot"></div></div>`;
  },
  after(view) {
    const list = mixSongs();
    if (!rewardOn('mix') || list.length < 2) return null;
    let i = 0, pl = null;
    const show = () => {
      if (pl) pl.destroy();
      const s = list[i];
      $$('.mx', view).forEach((x, j) => { x.classList.toggle('on', j === i); x.classList.toggle('done', j < i); });
      $('.mix-foot', view).innerHTML = '';
      pl = createPlayer($('.mix-host', view), pieceOf(s), { level: s.level, tempo: s.tempo, baseTempo: s.tempo, title: s.title,
        prompt: `${icon('metro')} ${i + 1} of ${list.length}: <b>${esc(s.title)}</b>. Tap <b>In time</b> to play it with the band.`,
        onFinish: r => {
          recordSong(s.id, r);
          if (r.mode !== 'time' || r.part) return;
          $('.mix-foot', view).innerHTML = i + 1 < list.length ? `<button type="button" class="btn primary grow" data-mix="next">Next: ${esc(list[i + 1].title)} ${icon('chev-r')}</button>` : `<button type="button" class="btn primary grow" data-mix="end">${icon('check')} Finish the mix</button>`;
        } });
      trackStart('song', s.id);
    };
    $('.mix-foot', view).addEventListener('click', e => {
      const b = e.target.closest('[data-mix]');
      if (!b) return;
      if (b.dataset.mix === 'next') { i++; show(); return; }
      const lg = S.log[today()] || (S.log[today()] = { mins: 0, parts: {}, sessions: 0, feel: 0, note: '', xp: 0 });
      if (!(lg.xp & 4)) { lg.xp |= 4; gainXp(XP_RULES.mix); }
      save();
      confetti(30);
      $('.mix-host', view).innerHTML = `<div class="card empty">${mascot('cheer')}<h3>Mix complete!</h3><p>${list.map(s => esc(s.title)).join(', ')}. Lovely playing.</p></div>`;
      $('.mix-foot', view).innerHTML = `<a class="btn primary grow" href="#/today">${icon('home')} Back to Today</a>`;
      $$('.mx', view).forEach(x => x.classList.add('done'));
      if (pl) { pl.destroy(); pl = null; }
    });
    show();
    return () => { if (pl) pl.destroy(); };
  },
};
