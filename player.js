/* Crescendo — the score player: listen, play along at your own pace (“wait for me”), or play in time with a band.
   Colours on the music: green = right first time (and on time), orange = right after a hint or a slip (or a little
   early or late), red = missed. Gold marks what to play now. */
'use strict';

const NAME_MODES = ['off', 'tap', 'all'];
const notationScale = w => (w < 380 ? 7.4 : w < 520 ? 8 : 9) * (S.prefs.size || 1);
function showLabels(level) {
  if (S.prefs.labels === 'always') return true;
  if (S.prefs.labels === 'never') return false;
  return (level || 1) <= 1 && !(S.lessons.u2l2 && S.lessons.u2l2.done);
}
const INPUT_HINT = () => (S.prefs.input === 'midi' && IN.midi.status === 'on' ? 'Play it on your keyboard' : S.prefs.input === 'mic' && (IN.mic.on || MIC.pending) ? 'Play it on your piano — I’m listening' : 'Play it on your piano, or tap the keys below');
const HINT_MS = 3000; // “When stuck”: how long before the key to play lights up
const MIC_DELAY = 0.08; // the microphone reports a note about this long after it's played
const SVGNS = 'http://www.w3.org/2000/svg';
// Through the phone's speaker the microphone would hear Crescendo's own piano (and it ignores everything while that
// sounds), so with the microphone the band plays drums only, unless you're wearing headphones.
const canPlayAlong = () => S.prefs.input !== 'mic' || !!S.prefs.phones;

// Sections to learn a piece in: four bars each (eight in a long piece). A pick-up bar joins the first section, and a
// short last section joins the one before it.
function pieceSections(piece) {
  const n = piece.bars.length;
  if (!n) return [];
  const size = n > 24 ? 8 : 4;
  const pick = piece.pickup && piece.bars[0].len < parseTime(piece.time).barLen - 1e-6 ? 1 : 0;
  const out = [];
  for (let a = 0; a < n;) {
    const z = Math.min(n - 1, a + size - 1 + (a === 0 ? pick : 0));
    out.push([a, z]);
    a = z + 1;
  }
  if (out.length > 1) {
    const last = out[out.length - 1];
    if (last[1] - last[0] + 1 < size / 2) { out.pop(); out[out.length - 1][1] = last[1]; }
  }
  return out;
}
const barsLabel = ([a, z]) => (a === z ? `Bar ${a + 1}` : `Bars ${a + 1}–${z + 1}`);

/* ---------- Chords mode: play the chord symbols while Crescendo plays the tune ---------- */
const hasChords = piece => !!piece.staves.length && piece.staves[0].events.filter(e => e.chord && parseChord(e.chord)).length >= 2;
const pcOf = n => mod(LETTER_PC[n.L] + n.a, 12);
// The notes a chord needs. In a chord of four or more notes the plain 5th can be left out, as pianists often do
// (unless it's the bass note).
function chordNeed(sym) {
  const c = parseChord(sym);
  if (!c) return [];
  const pcs = chordPcs(sym), fifth = mod(pcOf(c.root) + 7, 12);
  if (pcs.length >= 4 && CHORD_TYPES[c.type].st.some(([n, s]) => n === 5 && s === 7) && !(c.bass && pcOf(c.bass) === fifth)) return pcs.filter(p => p !== fifth);
  return pcs;
}
// One step per chord symbol, lasting until the next. The keys shown are smooth voicings around Middle C.
function chordStepsOf(piece, fromBar = 0, toBar = Infinity) {
  const list = [];
  piece.staves[0].events.forEach((ev, i) => { if (ev.chord && parseChord(ev.chord)) list.push({ t: ev.t, sym: ev.chord, i, bar: ev.bar }); });
  if (!list.length) return [];
  const vs = voiceLead(list.map(c => c.sym), 60, 48, 72);
  return list.map((c, j) => {
    let notes = vs[j] && vs[j].ps.length ? vs[j].ps.map(p => p.m) : chordPitches(c.sym, 3).map(p => p.m);
    notes = [...new Set(notes)].sort((a, b) => a - b);
    const pc = parseChord(c.sym);
    if (pc.bass && !notes.some(m => mod(m, 12) === pcOf(pc.bass))) notes.unshift(notes[0] - (mod(notes[0] - pcOf(pc.bass), 12) || 12));
    return { t: c.t, d: (j + 1 < list.length ? list[j + 1].t : piece.len) - c.t, sym: c.sym, all: chordPcs(c.sym), need: chordNeed(c.sym), notes, evs: [[0, c.i]], bar: c.bar };
  }).filter(s => s.bar >= fromBar && s.bar <= toBar);
}

// Stars for one play of a whole piece: Play along earns up to two, In time up to three (hands together at full speed,
// 95% of the notes and 80% of them on time). Part of a piece, or Chords mode, earns none.
function starsFor(r, twoHands) {
  if (!r || typeof r.acc !== 'number' || r.chords || r.part) return 0;
  const both = !twoHands || r.hands === 'RL';
  const speed = r.base ? r.tempo / r.base : 1;
  if (r.mode === 'time' && r.acc >= 0.95 && both && speed >= 0.95 && (r.onTime === null || r.onTime === undefined || r.onTime >= 0.8)) return 3;
  if (r.acc >= 0.85 && (both || (r.mode === 'time' && speed >= 0.9))) return 2;
  return r.acc >= 0.6 ? 1 : 0;
}
const starIcons = (n, of = 3) => `<span class="stars" aria-label="${n} of 3 stars">${[1, 2, 3].slice(0, of).map(i => icon(i <= n ? 'star' : 'star-o', i <= n ? 'on' : '')).join('')}</span>`;

function createPlayer(host, piece, opts = {}) {
  // opts.names (sight-reading): a “Note names” switch — Off, Tap a note (write in just the names you want) or All.
  const namesUi = !!opts.names;
  const two = piece.staves.length > 1;
  const chordable = opts.chords !== false && hasChords(piece);
  const tools = opts.tools !== undefined ? !!opts.tools : !opts.compact;
  const nBars = piece.bars.length;
  const time = parseTime(piece.time);
  const base = opts.baseTempo || piece.tempo || 80;
  const hintsPref = S.prefs.hints || 'auto';
  const maxTempo = Math.max(220, Math.round(base * 2));
  const st = {
    hands: opts.hands || (two ? 'RL' : piece.staves[0].hand),
    tempo: opts.tempo || piece.tempo || 80,
    mode: null, k: 0, wrong: 0, first: 0, got: new Set(), pcs: new Set(), started: 0,
    labels: opts.labels !== undefined ? opts.labels : showLabels(opts.level),
    penciled: new Set(),
    range: null, loop: false, pass: 0,
    hints: opts.hints || (hintsPref === 'auto' ? ((opts.level || 1) <= 1 ? 'always' : 'stuck') : hintsPref),
    backing: S.prefs.backing || 'band',
    fingers: S.prefs.fingers !== false,
    probs: {}, trick: [], open: false, clock: null, raf: 0, hintT: 0,
  };
  if (st.hands === 'C' && !chordable) st.hands = two ? 'RL' : piece.staves[0].hand;
  st.names = namesUi ? (NAME_MODES.includes(opts.names) ? opts.names : S.prefs.sightNames) : st.labels ? 'all' : 'off';
  st.labels = st.names === 'all';
  const handsList = two ? [['R', 'Right'], ['L', 'Left'], ['RL', 'Both']] : [[piece.staves[0].hand, 'Tune']];
  if (chordable) handsList.push(['C', 'Chords']);
  host.innerHTML = `<div class="player${opts.compact ? ' compact' : ''}">
    <div class="pl-top">
      ${handsList.length > 1 && opts.handsPick !== false ? `<div class="seg sm hands" role="radiogroup" aria-label="What you play">${handsList.map(([h, l]) => `<button type="button" role="radio" data-h="${h}">${l}</button>`).join('')}</div>` : ''}
      <div class="tempo" role="group" aria-label="Speed"><button type="button" class="icon-btn sm" data-t="-5" aria-label="Slower">${icon('minus')}</button><span><b class="tv">${st.tempo}</b><small>bpm</small></span><button type="button" class="icon-btn sm" data-t="5" aria-label="Faster">${icon('plus')}</button></div>
      ${namesUi ? '' : `<button type="button" class="icon-btn sm opt-lab${st.labels ? ' on' : ''}" aria-pressed="${st.labels}" aria-label="Show note names" title="Note names"><span class="lab-txt">A–G</span></button>`}
      ${tools ? `<button type="button" class="icon-btn sm opt-more" aria-expanded="false" aria-label="Practice options" title="Practice options">${icon('sliders')}</button>` : ''}
    </div>
    ${tools ? '<button type="button" class="pl-sum small" data-po="more" hidden></button><div class="pl-opts" hidden></div>' : ''}
    ${namesUi ? `<div class="pl-names"><span class="pl-names-l">${icon('pencil')}Note names</span><div class="seg sm" role="radiogroup" aria-label="Note names">${[['off', 'Off'], ['tap', 'Tap a note'], ['all', 'All']].map(([k, l]) => `<button type="button" role="radio" data-names="${k}" aria-checked="${st.names === k}" class="${st.names === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <p class="pl-names-hint small"${st.names === 'tap' ? '' : ' hidden'}>Tap any note to write its name in. Tap it again to rub it out.</p>` : ''}
    <div class="pl-score" aria-live="off"></div>
    <p class="pl-legend small" hidden></p>
    <div class="pl-status" role="status"></div>
    <div class="pl-modes">
      <button type="button" class="btn sm ghost" data-mode="listen">${icon('play')} Listen</button>
      <button type="button" class="btn sm primary" data-mode="wait">${icon('hand')} Play along</button>
      <button type="button" class="btn sm ghost" data-mode="time">${icon('metro')} In time</button>
    </div>
    ${opts.kb === false ? '' : '<div class="pl-kb"></div>'}
  </div>`;
  const root = host.firstElementChild;
  const scoreEl = $('.pl-score', root), statusEl = $('.pl-status', root), optsEl = $('.pl-opts', root), sumEl = $('.pl-sum', root), legendEl = $('.pl-legend', root);
  let sc = null, kb = null, sched = null, timers = [], unsub = null, steps = [], nowEl = null;
  const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
  // Highlights on the music are remembered, so the score can be redrawn (say, to show note names) without losing your place.
  const marks = new Map();
  const rangeOf = () => st.range || [0, nBars - 1];
  const isPart = () => !!st.range;
  const barT = b => piece.bars[b].start;
  const barEnd = b => piece.bars[b].start + piece.bars[b].len;
  const stepBar = s => (s.bar !== undefined ? s.bar : piece.staves[s.evs[0][0]].events[s.evs[0][1]].bar);
  const sections = nBars >= 6 ? pieceSections(piece) : [];
  function setRange(r) {
    if (!r) { st.range = null; return; }
    const a = clamp(Math.round(r[0]) || 0, 0, nBars - 1), z = clamp(Math.round(r[1]), a, nBars - 1);
    st.range = a === 0 && z === nBars - 1 ? null : [a, z];
  }
  if (opts.range) setRange(opts.range);

  function draw() {
    const w = scoreEl.clientWidth || host.clientWidth || 340;
    const keepTop = scoreEl.scrollTop;
    const labels = st.names === 'all' ? true : st.names === 'tap' ? (s, i) => st.penciled.has(`${s}:${i}`) : false;
    sc = drawPiece(scoreEl, piece, { hands: st.hands === 'C' ? piece.staves[0].hand : st.hands, width: w, scale: notationScale(w), labels, fingers: st.fingers, tempo: opts.showTempo ? st.tempo : null, label: opts.title });
    sc.svg.addEventListener('click', e => {
      const g = e.target.closest('.ev, .lb');
      if (!g) return;
      const s = sc.staffMap[+g.dataset.s], i = +g.dataset.i, ev = piece.staves[s] && piece.staves[s].events[i];
      if (!ev || ev.rest) return;
      if (namesUi && st.names === 'tap') {
        const k = `${s}:${i}`;
        if (st.penciled.has(k)) st.penciled.delete(k); else st.penciled.add(k);
        draw();
      }
      // Not while you're playing: through the microphone, its sound could be taken for your note.
      if (!st.mode) playChord(eventMidis(ev), 0.9, 0, 0.7);
    });
    for (const [k, set] of marks) { const [s, i] = k.split(':').map(Number); const g = sc.elFor(s, i); if (g) set.forEach(c => g.classList.add(c)); }
    drawOverlay();
    scoreEl.scrollTop = keepTop;
    $$('.hands [data-h]', root).forEach(b => b.setAttribute('aria-checked', b.dataset.h === st.hands));
  }
  // Drawn over the music: the bars you've picked, the bars that tripped you up, and the line that moves with the music.
  function drawOverlay() {
    if (!sc) return;
    const svg = sc.svg, U = v => fx(v * NSP);
    svg.querySelectorAll('.ov').forEach(g => g.remove());
    const band = (b, cls) => {
      const bar = sc.bars[b];
      if (!bar || bar.x === undefined) return '';
      const box = sc.sysBox(bar.line);
      return `<rect class="${cls}" x="${U(bar.x)}" y="${U(box.top - 1.4)}" width="${U(bar.w)}" height="${U(box.bottom - box.top + 2.8)}" rx="${U(0.6)}"/>`;
    };
    let h = '';
    if (isPart()) { const [a, z] = rangeOf(); for (let b = a; b <= z; b++) h += band(b, 'ov-band'); }
    st.trick.forEach(b => { h += band(b, 'ov-trick'); });
    const back = document.createElementNS(SVGNS, 'g');
    back.setAttribute('class', 'ov ov-back');
    back.innerHTML = h;
    svg.insertBefore(back, svg.firstChild);
    const front = document.createElementNS(SVGNS, 'g');
    front.setAttribute('class', 'ov ov-front');
    front.innerHTML = '<line class="ov-now" x1="0" x2="0" y1="0" y2="0" style="display:none"/>';
    svg.append(front);
    nowEl = front.firstChild;
  }
  const showNow = on => { if (nowEl) nowEl.style.display = on ? '' : 'none'; };
  function nowLoop() {
    cancelAnimationFrame(st.raf);
    st.nowLine = -1;
    const tick = () => {
      const c = st.clock;
      if (!c || !st.mode || !sc) { showNow(false); return; }
      const beat = c.from + (audioNow() - c.t0) / c.spb;
      if (beat > c.to + 0.05) { showNow(false); return; }
      const p = sc.xAt(clamp(beat, c.from, c.to - 1e-6));
      if (p && nowEl) {
        const box = sc.sysBox(p.line), x = fx(p.x * NSP);
        nowEl.setAttribute('x1', x);
        nowEl.setAttribute('x2', x);
        nowEl.setAttribute('y1', fx((box.top - 1.8) * NSP));
        nowEl.setAttribute('y2', fx((box.bottom + 1.8) * NSP));
        nowEl.classList.toggle('wait', beat < c.from);
        showNow(true);
        if (p.line !== st.nowLine) { st.nowLine = p.line; scrollToLine(p.line); }
      }
      st.raf = requestAnimationFrame(tick);
    };
    st.raf = requestAnimationFrame(tick);
  }
  function allNotes() {
    if (st.hands === 'C') return [].concat(...chordStepsOf(piece).map(s => s.notes));
    return [].concat(...piece.staves.filter(s => st.hands.includes(s.hand)).map(s => [].concat(...s.events.map(eventMidis))));
  }
  function setupKb() {
    const el = $('.pl-kb', root);
    if (!el) return;
    const ms = allNotes();
    if (!ms.length) return;
    let lo = Math.min(...ms), hi = Math.max(...ms);
    if (hi - lo < 14) { const mid = Math.round((lo + hi) / 2); lo = mid - 8; hi = mid + 8; }
    if (!kb) kb = createKeyboard(el, { from: lo - 1, to: hi + 1, labels: 'c' });
    else kb.fit([lo, hi], 1);
  }
  const say = (html, cls = '') => { statusEl.className = 'pl-status ' + cls; statusEl.innerHTML = html; };
  const setLegend = mode => {
    if (!legendEl) return;
    legendEl.hidden = !mode;
    if (mode) legendEl.innerHTML = mode === 'time'
      ? '<i class="lg-ok"></i> on time <i class="lg-help"></i> early or late <i class="lg-miss"></i> missed'
      : '<i class="lg-ok"></i> right first time <i class="lg-help"></i> after a hint or a slip';
  };
  function idle() {
    const where = isPart() ? `<b>${barsLabel(rangeOf())}</b>${st.loop ? ', on repeat' : ''}. ` : '';
    say(opts.prompt && !isPart() ? opts.prompt : `${icon('info')} ${where}Tap <b>Listen</b> to hear it, then <b>Play along</b>: I’ll wait for each ${st.hands === 'C' ? 'chord' : 'note'}.`);
    $$('.pl-modes [data-mode]', root).forEach(b => b.classList.remove('active'));
  }
  function stop(quiet) {
    if (sched) sched.stop();
    sched = null;
    timers.forEach(clearTimeout);
    timers = [];
    clearTimeout(st.hintT);
    cancelAnimationFrame(st.raf);
    st.clock = null;
    showNow(false);
    if (unsub) unsub();
    unsub = null;
    hush();
    if (sc) ['on', 'done', 'help', 'bad', 'miss'].forEach(c => sc.unmark(c));
    marks.clear();
    if (kb) kb.clear();
    st.mode = null;
    $$('.pl-modes [data-mode]', root).forEach(b => b.classList.remove('active'));
    if (!quiet) idle();
  }
  function scrollTo(top, h) {
    if (scoreEl.scrollHeight > scoreEl.clientHeight + 4) {
      if (top < scoreEl.scrollTop || top + h > scoreEl.scrollTop + scoreEl.clientHeight) scoreEl.scrollTo({ top: Math.max(0, top - 6), behavior: reduceMotion() ? 'auto' : 'smooth' });
    } else {
      const r = sc.svg.getBoundingClientRect(), y = r.top + top;
      if (y < 60 || y + h > window.innerHeight - 160) window.scrollTo({ top: window.scrollY + y - 90, behavior: reduceMotion() ? 'auto' : 'smooth' });
    }
  }
  function scrollToEv(s, i) {
    const p = sc && sc.pos(sc.staffMap.indexOf(s), i);
    if (!p) return;
    const ln = sc.lines[p.line];
    scrollTo(ln.y * sc.scale, ln.h * sc.scale);
  }
  function scrollToLine(li) { const ln = sc && sc.lines[li]; if (ln) scrollTo(ln.y * sc.scale, ln.h * sc.scale); }
  const markEv = ([s, i], cls) => { const k = `${s}:${i}`; if (!marks.has(k)) marks.set(k, new Set()); marks.get(k).add(cls); const g = sc && sc.elFor(s, i); if (g) g.classList.add(cls); };
  const unmarkEv = ([s, i], cls) => { const m = marks.get(`${s}:${i}`); if (m) m.delete(cls); const g = sc && sc.elFor(s, i); if (g) g.classList.remove(cls); };
  function stepFingers(step) {
    return step.notes.map(m => {
      for (const [s, i] of step.evs) {
        const ev = piece.staves[s].events[i], j = ev.ps.findIndex(p => p.m === m);
        if (j >= 0 && ev.fing && ev.fing[j]) return String(ev.fing[j]);
      }
      return '';
    });
  }
  const addProb = (b, w = 1) => { st.probs[b] = (st.probs[b] || 0) + w; };
  // The bar that tripped you up most, plus its busier neighbour if that had trouble too.
  function trickyBars() {
    const [a, z] = rangeOf();
    let worst = -1, w = 0;
    for (let b = a; b <= z; b++) if ((st.probs[b] || 0) > w) { w = st.probs[b]; worst = b; }
    if (worst < 0 || w < 1) return null;
    const left = worst - 1 >= a ? st.probs[worst - 1] || 0 : 0, right = worst + 1 <= z ? st.probs[worst + 1] || 0 : 0;
    if (!left && !right) return [worst, worst];
    return right >= left ? [worst, worst + 1] : [worst - 1, worst];
  }
  const chordTag = sym => `<b class="chord-now">${esc(pretty(sym))}</b>`;

  /* ---- Listen ---- */
  function listen() {
    stop(true);
    st.mode = 'listen';
    const [b0, b1] = rangeOf(), fromT = barT(b0), toT = barEnd(b1);
    const chordsMode = st.hands === 'C', band = st.backing === 'band';
    say(`${icon('play')} Listening… follow the line and the notes as they light up.`);
    const items = [];
    piece.staves.forEach((sv, s) => {
      const mine = chordsMode ? s === 0 : st.hands.includes(sv.hand);
      if (!mine && !band) return;
      sv.events.forEach((ev, i) => {
        if (ev.rest || ev.tied || ev.t < fromT - 1e-9 || ev.t >= toT - 1e-9) return;
        let d = ev.d, j = i;
        while (sv.events[j].tie && sv.events[j + 1]) { j++; d += sv.events[j].d; }
        items.push({ at: ev.t - fromT, d, ms: eventMidis(ev), s, i, art: ev.art, vel: mine ? 0.66 : 0.4, mark: mine });
      });
    });
    if (chordsMode) chordStepsOf(piece, b0, b1).forEach(c => items.push({ at: c.t - fromT, d: Math.min(c.d, toT - c.t), ms: c.notes, vel: 0.46, kbOnly: true, sym: c.sym }));
    if (band) grooveItems(piece, b0, b1).forEach(g => items.push({ at: g.at - fromT, drum: g.k, v: g.v }));
    items.sort((a, b) => a.at - b.at);
    const spb = secPerQ(st.tempo, time);
    sched = scheduler(items, spb, {
      lead: 0.25,
      end: toT - fromT,
      fn: (t, it) => {
        if (it.drum) { drum(t, it.drum, it.v); return; }
        playChord(it.ms, it.art === 'stacc' ? spb * 0.4 : Math.max(0.12, it.d * spb * 0.95), t, it.vel);
        if (!it.mark && !it.kbOnly) return;
        later(() => {
          if (it.mark) markEv([it.s, it.i], 'on');
          if (kb && (it.mark ? !chordsMode : true)) kb.mark(it.ms, 'target');
          if (it.sym) say(`${icon('play')} Listening… now ${chordTag(it.sym)}`);
          later(() => { if (it.mark) unmarkEv([it.s, it.i], 'on'); if (kb) kb.unmark(it.ms, 'target'); }, Math.max(120, it.d * spb * 1000 - 40));
        }, Math.max(0, (t - audioNow()) * 1000));
      },
      done: () => {
        if (st.mode !== 'listen') return;
        if (st.loop) { later(() => { if (st.mode === 'listen') { listen(); activate('listen'); } }, 120); return; }
        st.mode = null;
        st.clock = null;
        showNow(false);
        say(`${icon('check')} That’s how it goes. Now try <b>Play along</b>.`, 'ok');
        $$('.pl-modes [data-mode]', root).forEach(b => b.classList.remove('active'));
        if (opts.onListen) opts.onListen({ hands: st.hands, range: rangeOf(), part: isPart() });
      },
    });
    st.clock = { t0: sched.t0, spb, from: fromT, to: toT };
    nowLoop();
  }

  /* ---- Play along: waits for each note (or chord) ---- */
  const stepPcs = step => [...new Set(step.notes.map(n => mod(n, 12)))];
  function wait() {
    stop(true);
    st.mode = 'wait';
    const [b0, b1] = rangeOf();
    const chordsMode = st.hands === 'C';
    steps = chordsMode ? chordStepsOf(piece, b0, b1) : pieceSteps(piece, st.hands, b0, b1);
    if (!steps.length) { st.mode = null; say(`${icon('info')} Nothing to play in these bars with this hand.`); return; }
    Object.assign(st, { k: 0, wrong: 0, first: 0, got: new Set(), pcs: new Set(), started: 0, chordAt: 0, probs: {}, trick: [] });
    drawOverlay();
    setLegend('wait');
    const u1 = onInput(ev => {
      if (ev.type !== 'on' || st.mode !== 'wait') return;
      const step = steps[st.k];
      if (!step) return;
      if (!st.started) st.started = performance.now();
      const m = ev.m, pc = mod(m, 12);
      if (chordsMode) {
        if (step.all.includes(pc)) {
          st.pcs.add(pc);
          if (kb && m >= kb.from && m <= kb.to) kb.flash(m, 'ok', 300);
          if (step.need.every(p => st.pcs.has(p))) advance();
        } else if (ev.src !== 'mic') slip(m, step);
        return;
      }
      // Through the microphone a chord needs all its notes heard. Single notes heard along the way count towards it
      // (for chords played one note at a time); others are ignored, as they're as likely to be overtones as slips.
      if (ev.src === 'mic' && step.notes.length > 1) {
        const want = stepPcs(step);
        if (!want.includes(pc)) return;
        st.pcs.add(pc);
        if (kb) kb.flash(step.notes.find(n => mod(n, 12) === pc), 'ok', 300);
        if (want.every(p => st.pcs.has(p))) advance();
        return;
      }
      const hit = step.notes.find(n => n === m || (ev.src === 'mic' && mod(n - m, 12) === 0));
      if (hit !== undefined) {
        st.got.add(hit);
        if (kb) { kb.unmark(hit, 'target'); kb.flash(hit, 'ok', 300); }
        if (st.got.size >= step.notes.length || ev.src === 'mic') advance();
      } else slip(m, step);
    }, true);
    const u2 = onChord(e => {
      const step = steps[st.k];
      if (!e || st.mode !== 'wait' || !step || (!chordsMode && step.notes.length < 2) || e.onset <= st.chordAt) return;
      if (!st.started) st.started = performance.now();
      if (e.has(chordsMode ? step.need : stepPcs(step))) { st.chordAt = e.onset; if (kb) step.notes.forEach(n => kb.flash(n, 'ok', 300)); advance(); }
    });
    unsub = () => { u1(); u2(); };
    showStep();
  }
  function slip(m, step) {
    st.wrong++;
    if (!st.slip) addProb(stepBar(step));
    st.slip = true;
    if (kb && m >= kb.from && m <= kb.to) kb.flash(m, 'bad', 380);
    if (st.hints !== 'always') showHint();
    say(`${icon('x')} That was ${noteLabel(spell(m))}. ${st.hands === 'C' ? `Play ${chordTag(step.sym)}: the gold keys show one way.` : `Look for the ${step.notes.length > 1 ? 'gold keys' : 'gold key'}.`}`, 'bad');
    buzz(25);
  }
  function showHint(quiet) {
    const step = steps[st.k];
    if (!step || st.mode !== 'wait') return;
    clearTimeout(st.hintT);
    if (!quiet) st.hinted = true;
    if (kb) { kb.clear('target'); kb.mark(step.notes, 'target', st.hands === 'C' ? undefined : stepFingers(step)); kb.scrollTo(step.notes[0]); }
  }
  function showStep() {
    const step = steps[st.k];
    if (!step) return;
    st.slip = false;
    st.hinted = false;
    step.evs.forEach(e => markEv(e, 'on'));
    scrollToEv(step.evs[0][0], step.evs[0][1]);
    if (kb) kb.clear('target');
    clearTimeout(st.hintT);
    if (st.hints === 'always') showHint(true);
    else st.hintT = setTimeout(() => showHint(), HINT_MS);
    const count = `<span class="pl-count">${st.k + 1}/${steps.length}</span>`;
    if (st.hands === 'C') { say(`${count} Play ${chordTag(step.sym)}${st.hints === 'always' ? '' : ' <small class="muted">(the keys light up if you get stuck)</small>'}`); return; }
    const names = step.notes.map(m => noteLabel(spell(m, piece.key && KEY_SIGS[piece.key] < 0))).join(' + ');
    say(`${count} ${INPUT_HINT()}${st.names === 'all' ? `: <b>${names}</b>` : ''}`);
  }
  function advance() {
    clearTimeout(st.hintT);
    const step = steps[st.k];
    const help = st.slip || st.hinted;
    if (st.hinted && !st.slip) addProb(stepBar(step), 0.5);
    if (!help) st.first++;
    step.evs.forEach(e => { unmarkEv(e, 'on'); markEv(e, 'done'); if (help) markEv(e, 'help'); });
    st.got = new Set();
    st.pcs = new Set();
    st.k++;
    if (st.k >= steps.length) { endWait(); return; }
    showStep();
  }
  function endWait() {
    const acc = steps.length / (steps.length + st.wrong);
    const res = { mode: 'wait', acc, first: st.first, n: steps.length, slips: st.wrong, secs: st.started ? (performance.now() - st.started) / 1000 : 0 };
    if (st.loop) {
      st.pass++;
      say(`${icon('redo')} Round ${st.pass}: ${Math.round(acc * 100)}% right${st.wrong ? ` · ${plural(st.wrong, 'slip')}` : ''}. Again from the top…`, acc >= 0.9 ? 'ok' : '');
      later(() => { if (st.mode === 'wait') { wait(); activate('wait'); } }, 1600);
      return;
    }
    finish(res);
  }

  /* ---- In time: a count-in, then the music moves on with the beat (and the band) ---- */
  function inTime() {
    stop(true);
    st.mode = 'time';
    const [b0, b1] = rangeOf(), fromT = barT(b0), toT = barEnd(b1), len = toT - fromT;
    const chordsMode = st.hands === 'C';
    steps = chordsMode ? chordStepsOf(piece, b0, b1) : pieceSteps(piece, st.hands, b0, b1);
    if (!steps.length) { st.mode = null; say(`${icon('info')} Nothing to play in these bars with this hand.`); return; }
    st.probs = {};
    st.trick = [];
    drawOverlay();
    setLegend('time');
    const spb = secPerQ(st.tempo, time), beatQ = time.beat;
    const pk = b0 === 0 && piece.pickup ? piece.bars[0].len : 0;
    const band = st.backing === 'band', clickAll = st.backing === 'click', along = band && canPlayAlong();
    // A bar of count-in clicks (a pick-up comes in at the end of it), then the band, the clicks, or nothing.
    const items = [];
    const c0 = -time.beats * beatQ + pk;
    for (let n = 0, at = c0; at < len - 1e-6; n++, at += beatQ) {
      if (n >= time.beats && !clickAll) break;
      items.push({ at, click: n % time.beats === 0 ? 0 : 1 });
    }
    if (band) {
      grooveItems(piece, b0, b1).forEach(g => items.push({ at: g.at - fromT, drum: g.k, v: g.v }));
      if (along) piece.staves.forEach((sv, s) => {
        if (chordsMode ? s !== 0 : st.hands.includes(sv.hand)) return;
        sv.events.forEach((ev, i) => {
          if (ev.rest || ev.tied || ev.t < fromT - 1e-9 || ev.t >= toT - 1e-9) return;
          let d = ev.d, j = i;
          while (sv.events[j].tie && sv.events[j + 1]) { j++; d += sv.events[j].d; }
          items.push({ at: ev.t - fromT, d, ms: eventMidis(ev), art: ev.art, note: true });
        });
      });
    }
    items.sort((a, b) => a.at - b.at);
    const from = Math.min(0, items[0].at);
    sched = scheduler(items, spb, {
      lead: 0.15, from, end: len + 0.01,
      fn: (t, it) => {
        if (it.click !== undefined) click(t, it.click);
        else if (it.drum) drum(t, it.drum, it.v);
        else if (it.note) playChord(it.ms, it.art === 'stacc' ? spb * 0.4 : Math.max(0.12, it.d * spb * 0.95), t, 0.5);
      },
    });
    const startT = sched.t0; // when the first beat of these bars sounds
    const total = startT + len * spb;
    st.clock = { t0: startT, spb, from: fromT, to: toT };
    nowLoop();
    say(`${icon('metro')} Count in: listen for ${time.beats} clicks, then play.`);
    const win = Math.min(0.35, spb * 0.45), tol = clamp(spb * 0.22, 0.08, 0.14);
    const lat = () => (S.prefs.latency || 0) / 1000;
    const judge = steps.map(s => ({ ...s, time: startT + (s.t - fromT) * spb, hit: new Set(), ok: false, off: null, at: null, bar: stepBar(s) }));
    const nearest = t => judge.reduce((a, j) => (!a || Math.abs(j.time - t) < Math.abs(a.time - t) ? j : a), null);
    let wrongs = 0;
    const done = (j, tHit) => {
      j.ok = true;
      j.off = (j.at === null ? tHit : j.at) - j.time;
      const help = Math.abs(j.off) > tol;
      j.evs.forEach(e => { markEv(e, 'done'); if (help) markEv(e, 'help'); });
      if (help) addProb(j.bar, 0.5);
    };
    const u1 = onInput(ev => {
      if (ev.type !== 'on' || st.mode !== 'time') return;
      const tAudio = audioNow() - lat() - (ev.src === 'mic' ? MIC_DELAY : 0);
      const near = judge.filter(j => !j.ok && Math.abs(tAudio - j.time) < win);
      const pc = mod(ev.m, 12);
      const cand = chordsMode ? near.find(j => j.all.includes(pc)) : near.find(j => j.notes.some(n => n === ev.m || (ev.src === 'mic' && mod(n - ev.m, 12) === 0)));
      if (cand) {
        if (cand.at === null) cand.at = tAudio;
        cand.hit.add(chordsMode || ev.src === 'mic' ? pc : ev.m);
        const need = chordsMode ? cand.need : ev.src === 'mic' ? stepPcs(cand) : cand.notes;
        if (need.every(x => cand.hit.has(x))) done(cand, tAudio);
        if (kb && ev.m >= kb.from && ev.m <= kb.to) kb.flash(ev.m, 'ok', 250);
      } else if (ev.src === 'mic' && (chordsMode || near.some(j => j.notes.length > 1))) {
        // Probably an overtone of the chord being played: not counted either way.
      } else {
        wrongs++;
        const nb = nearest(tAudio);
        if (nb) addProb(nb.bar);
        if (kb && ev.m >= kb.from && ev.m <= kb.to) kb.flash(ev.m, 'bad', 300);
      }
    }, true);
    const u2 = onChord(e => {
      if (!e || st.mode !== 'time') return;
      const tOn = audioNow() - (performance.now() - e.onset) / 1000 - lat();
      const cand = judge.find(j => !j.ok && (chordsMode || j.notes.length > 1) && Math.abs(tOn - j.time) < win && e.has(chordsMode ? j.need : stepPcs(j)));
      if (cand) { done(cand, tOn); if (kb) cand.notes.forEach(n => kb.flash(n, 'ok', 250)); }
    });
    unsub = () => { u1(); u2(); };
    // What to play now: the notes light up (and, with hints always on or in Chords mode, the keys too).
    judge.forEach((j, n) => {
      later(() => {
        if (st.mode !== 'time') return;
        j.evs.forEach(e => markEv(e, 'on'));
        if (kb) { kb.clear('target'); if (st.hints === 'always' || chordsMode) kb.mark(j.notes, 'target', chordsMode ? undefined : stepFingers(j)); }
        if (chordsMode) say(`${icon('metro')} Now ${chordTag(j.sym)}${judge[n + 1] ? ` <small class="muted">then ${esc(pretty(judge[n + 1].sym))}</small>` : ''}`);
        later(() => j.evs.forEach(e => { unmarkEv(e, 'on'); if (!j.ok) markEv(e, 'miss'); }), Math.max(150, spb * 900));
      }, Math.max(0, (j.time - audioNow()) * 1000));
    });
    later(() => {
      if (st.mode !== 'time' || chordsMode) return;
      say(`${icon('metro')} ${band ? (along ? 'Play along with the band.' : 'Play along with the drums.') : clickAll ? 'Play along with the clicks.' : 'Keep the beat going in your head.'}${band && !along ? ' <small class="muted">With the microphone the band plays drums only, so Crescendo can hear you. Wearing headphones? Say so in Settings.</small>' : ''}`);
    }, Math.max(0, (startT - audioNow()) * 1000));
    later(() => {
      if (st.mode !== 'time') return;
      const okN = judge.filter(j => j.ok).length;
      judge.forEach(j => { if (!j.ok) addProb(j.bar); });
      const heard = IN.midi.status === 'on' || IN.mic.on || okN > 0 || wrongs > 0;
      const offs = judge.filter(j => j.ok).map(j => j.off);
      const res = !heard ? { mode: 'time', acc: null } : {
        mode: 'time', acc: okN / Math.max(1, judge.length + wrongs * 0.5), hitN: okN, n: judge.length, wrongs,
        onTime: okN ? offs.filter(o => Math.abs(o) <= tol).length / okN : null, early: offs.filter(o => o < -tol).length, late: offs.filter(o => o > tol).length,
        secs: len * spb,
      };
      if (st.loop && heard) {
        st.pass++;
        say(`${icon('redo')} Round ${st.pass}: ${Math.round(res.acc * 100)}% of the notes${res.onTime !== null ? ` · ${Math.round(res.onTime * 100)}% on time` : ''}. Again…`, res.acc >= 0.9 ? 'ok' : '');
        later(() => { if (st.mode === 'time') { inTime(); activate('time'); } }, 900);
        return;
      }
      finish(res);
    }, Math.max(0, (total - audioNow()) * 1000 + 600));
  }

  function finish(res) {
    if (unsub) unsub();
    unsub = null;
    clearTimeout(st.hintT);
    cancelAnimationFrame(st.raf);
    st.clock = null;
    showNow(false);
    st.mode = null;
    if (kb) kb.clear();
    $$('.pl-modes [data-mode]', root).forEach(b => b.classList.remove('active'));
    const r = { ...res, secs: res.secs || 0, hands: st.hands, tempo: st.tempo, base, part: isPart(), range: rangeOf(), chords: st.hands === 'C' };
    r.stars = starsFor(r, two);
    st.last = r;
    const tb = res.acc === null ? null : trickyBars();
    st.trick = tb && res.acc < 0.999 ? Array.from({ length: tb[1] - tb[0] + 1 }, (_, i) => tb[0] + i) : [];
    drawOverlay();
    const pct = r.acc === null || r.acc === undefined ? null : Math.round(r.acc * 100);
    const praise = pct === null ? 'How did that feel?' : pct >= 95 ? 'Brilliant!' : pct >= 80 ? 'Nice work!' : pct >= 60 ? 'Getting there.' : 'Good start. Try it slower.';
    let line = '';
    if (pct !== null) {
      line = r.mode === 'wait'
        ? ` ${pct}% right${r.slips ? ` · ${plural(r.slips, 'slip')}` : ''}${r.secs ? ` · ${Math.round(r.secs)} s` : ''}`
        : ` ${pct}% of the ${r.chords ? 'chords' : 'notes'}${r.onTime !== null && r.onTime !== undefined ? ` · ${Math.round(r.onTime * 100)}% on time` : ''}`;
    }
    const tips = [];
    if (pct !== null && r.mode === 'time' && r.early + r.late >= 3) {
      if (r.early > r.late * 1.5) tips.push('You’re rushing a little: a few notes came early. Listen to the beat and let it carry you.');
      else if (r.late > r.early * 1.5) tips.push('A few notes came late. Look ahead to the next note while you play this one.');
    }
    if (r.part) tips.push(`Practising ${barsLabel(r.range).toLowerCase()}. Stars come from playing the whole piece.`);
    else if (r.chords) tips.push('Chords mode doesn’t earn stars, but your best is saved with the song.');
    else if (pct !== null && r.mode === 'wait' && r.stars >= 2) tips.push('Play it <b>In time</b> for the third star.');
    if (tb && st.trick.length) tips.push(`Trickiest: ${barsLabel(tb).toLowerCase()}, marked on the music.`);
    const btns = [];
    if (pct !== null) btns.push(`<button type="button" class="btn sm ghost" data-res="again">${icon('redo')} Again</button>`);
    if (pct !== null && r.mode === 'time' && pct < 80 && st.tempo > 30) btns.push(`<button type="button" class="btn sm ghost" data-res="slower">${icon('minus')} Slower</button>`);
    if (tb && st.trick.length) btns.push(`<button type="button" class="btn sm" data-res="tricky">${icon('redo')} Practise ${barsLabel(tb).toLowerCase()}</button>`);
    if (pct !== null && r.mode === 'wait' && pct >= 80) btns.push(`<button type="button" class="btn sm" data-res="time">${icon('metro')} Try it in time</button>`);
    say(`<div class="pl-res">${pct !== null && !r.chords && !r.part ? starIcons(r.stars, 3) : ''}<b>${praise}</b>${line}
      ${tips.length ? `<p class="res-tips">${tips.join(' ')}</p>` : ''}
      ${btns.length ? `<div class="res-btns">${btns.join('')}</div>` : ''}
      ${pct === null ? `<div class="rate" role="group" aria-label="How did it go?">${[[1, 'Tricky'], [2, 'Getting there'], [3, 'Nailed it']].map(([n, l]) => `<button type="button" class="btn sm ghost" data-rate="${n}">${'★'.repeat(n)} ${l}</button>`).join('')}</div>` : ''}</div>`, pct !== null && pct >= 80 ? 'ok' : '');
    if (pct !== null && pct >= 95 && !r.part) confetti(16);
    if (opts.onFinish) opts.onFinish({ ...r, rated: false });
  }

  /* ---- the options panel: speed, bars, loop, sections, hints, backing, fingering ---- */
  function optsHtml() {
    const [a, z] = rangeOf();
    const pct = Math.round((st.tempo / base) * 100);
    const sp = [50, 75, 100].map(p => `<button type="button" class="chip${pct === p ? ' on' : ''}" data-speed="${p}" aria-pressed="${pct === p}">${p}%</button>`).join('');
    const stp = (k, v, lbl) => `<div class="stepper sm" role="group" aria-label="${lbl}"><button type="button" data-po="${k}-" aria-label="${lbl}: earlier">${icon('minus')}</button><output>${v + 1}</output><button type="button" data-po="${k}+" aria-label="${lbl}: later">${icon('plus')}</button></div>`;
    const along = canPlayAlong();
    return `<div class="po-row"><span class="po-l">Speed</span><div class="chips">${sp}</div><small class="po-v">${st.tempo} bpm · ${pct}%</small></div>
      ${nBars > 1 ? `<div class="po-row po-bars"><span class="po-l">Bars</span>${stp('from', a, 'First bar')}<span class="muted small">to</span>${stp('to', z, 'Last bar')}
        <label class="po-loop"><input type="checkbox" name="loop" ${st.loop ? 'checked' : ''}><span>Repeat</span></label>
        ${isPart() ? '<button type="button" class="chip" data-po="whole">Whole piece</button>' : ''}</div>` : ''}
      ${sections.length > 1 ? `<div class="chips scroll po-secs" role="group" aria-label="Sections">${sections.map((s, i) => { const on = isPart() && st.range[0] === s[0] && st.range[1] === s[1]; return `<button type="button" class="chip${on ? ' on' : ''}" data-sec="${i}" aria-pressed="${on}">${barsLabel(s)}</button>`; }).join('')}</div>` : ''}
      <div class="po-row"><span class="po-l">Key hints</span><div class="seg sm" role="radiogroup" aria-label="Key hints">${[['stuck', 'When stuck'], ['always', 'Always']].map(([k, l]) => `<button type="button" role="radio" class="${st.hints === k ? 'on' : ''}" aria-checked="${st.hints === k}" data-hints="${k}">${l}</button>`).join('')}</div></div>
      <div class="po-row"><span class="po-l">In time with</span><div class="seg sm" role="radiogroup" aria-label="Backing when playing in time">${[['band', 'Band'], ['click', 'Clicks'], ['off', 'Silence']].map(([k, l]) => `<button type="button" role="radio" class="${st.backing === k ? 'on' : ''}" aria-checked="${st.backing === k}" data-back="${k}">${l}</button>`).join('')}</div></div>
      <p class="po-note small muted">${st.backing === 'band' ? (along ? `Drums, plus ${st.hands === 'C' ? 'the tune' : 'the hand you’re not playing'}.` : 'Drums only: with the microphone, Crescendo mustn’t hear its own piano. Wearing headphones? Turn on <b>Headphones</b> in Settings for the full band.') : st.backing === 'click' ? 'A metronome click on every beat.' : 'Just the count-in. Keep the beat in your head.'}</p>
      <label class="switch-row po-fing"><span><b>Finger numbers</b></span><span class="switch"><input type="checkbox" name="fingers" ${st.fingers ? 'checked' : ''}><span></span></span></label>`;
  }
  function syncUi() {
    $('.tv', root).textContent = st.tempo;
    $$('.hands [data-h]', root).forEach(b => b.setAttribute('aria-checked', b.dataset.h === st.hands));
    if (optsEl) { optsEl.hidden = !st.open; if (st.open) optsEl.innerHTML = optsHtml(); }
    const more = $('.opt-more', root);
    if (more) { more.setAttribute('aria-expanded', st.open); more.classList.toggle('on', st.open); }
    if (sumEl) {
      const bits = [];
      if (st.tempo !== base) bits.push(`${Math.round((st.tempo / base) * 100)}% speed`);
      if (isPart()) bits.push(barsLabel(rangeOf()));
      if (st.loop) bits.push('on repeat');
      sumEl.hidden = st.open || !bits.length;
      sumEl.innerHTML = `${icon('sliders')} ${bits.join(' · ')}`;
    }
  }
  const activate = m => { const b = $(`.pl-modes [data-mode="${m}"]`, root); if (b) b.classList.add('active'); };
  function startMode(m) {
    st.pass = 0;
    if (m === 'listen') listen(); else if (m === 'wait') wait(); else inTime();
    if (st.mode) activate(m);
  }
  function configure(o = {}) {
    stop(true);
    if (o.hands && (o.hands !== 'C' || chordable)) st.hands = o.hands;
    if (o.tempo) st.tempo = clamp(Math.round(o.tempo), 30, maxTempo);
    if ('range' in o) setRange(o.range);
    if ('loop' in o) st.loop = !!o.loop;
    st.trick = [];
    draw();
    setupKb();
    syncUi();
    idle();
    if (o.mode) startMode(o.mode);
  }
  // Changing a setting mid-play starts that mode again, so what you hear always matches what's set.
  const restartIfPlaying = () => { const m = st.mode; if (m) startMode(m); };

  root.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.dataset.mode) {
      if (st.mode === b.dataset.mode) { stop(); return; }
      startMode(b.dataset.mode);
      return;
    }
    if (b.dataset.h) { stop(true); st.hands = b.dataset.h; st.trick = []; draw(); setupKb(); syncUi(); idle(); return; }
    if (b.dataset.t) { st.tempo = clamp(st.tempo + +b.dataset.t, 30, maxTempo); syncUi(); if (st.mode === 'listen' || st.mode === 'time') stop(); return; }
    if (b.classList.contains('opt-more') || b.dataset.po === 'more') { st.open = !st.open; syncUi(); return; }
    if (b.dataset.speed) { st.tempo = clamp(Math.round((base * +b.dataset.speed) / 100), 30, 220); syncUi(); if (st.mode === 'listen' || st.mode === 'time') stop(); return; }
    if (b.dataset.po) {
      const [a, z] = rangeOf(), k = b.dataset.po;
      if (k === 'whole') setRange(null);
      else if (k === 'from-') setRange([a - 1, z]);
      else if (k === 'from+') setRange([a + 1, Math.max(z, a + 1)]);
      else if (k === 'to-') setRange([Math.min(a, z - 1), z - 1]);
      else if (k === 'to+') setRange([a, z + 1]);
      stop(true); st.trick = []; drawOverlay(); syncUi(); idle();
      return;
    }
    if (b.dataset.sec) { setRange(sections[+b.dataset.sec]); stop(true); st.trick = []; drawOverlay(); syncUi(); idle(); return; }
    if (b.dataset.hints) { st.hints = b.dataset.hints; S.prefs.hints = st.hints; save(); syncUi(); if (st.mode === 'wait' && st.hints === 'always') showHint(true); return; }
    if (b.dataset.back) { st.backing = b.dataset.back; S.prefs.backing = st.backing; save(); syncUi(); if (st.mode === 'time' || st.mode === 'listen') restartIfPlaying(); return; }
    if (b.classList.contains('opt-lab') || b.dataset.names) {
      // Showing or hiding names redraws the music but keeps your place, even mid-song.
      st.names = b.dataset.names || (st.names === 'all' ? 'off' : 'all');
      st.labels = st.names === 'all';
      if (namesUi) { S.prefs.sightNames = st.names; save(); }
      $$('[data-names]', root).forEach(x => { const on = x.dataset.names === st.names; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
      const lab = $('.opt-lab', root);
      if (lab) { lab.classList.toggle('on', st.labels); lab.setAttribute('aria-pressed', st.labels); }
      const hint = $('.pl-names-hint', root);
      if (hint) hint.hidden = st.names !== 'tap';
      draw();
      if (st.mode === 'wait' && steps[st.k]) showStep();
      return;
    }
    if (b.dataset.res) {
      const k = b.dataset.res;
      if (k === 'again' && st.last) { startMode(st.last.mode); return; }
      if (k === 'slower') { st.tempo = clamp(st.tempo > base * 0.8 ? Math.round(base * 0.75) : Math.round(st.tempo * 0.85), 30, 220); syncUi(); startMode('time'); return; }
      if (k === 'time') { startMode('time'); return; }
      if (k === 'tricky' && st.trick.length) { setRange([st.trick[0], st.trick[st.trick.length - 1]]); st.loop = true; st.trick = []; draw(); syncUi(); startMode('wait'); return; }
      return;
    }
    if (b.dataset.rate) {
      $$('.rate button', root).forEach(x => x.classList.toggle('on', x === b));
      if (opts.onRate) opts.onRate(+b.dataset.rate, st.last);
    }
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.name === 'loop') { st.loop = t.checked; syncUi(); idle(); }
    if (t.name === 'fingers') { st.fingers = t.checked; draw(); }
  });
  draw();
  setupKb();
  syncUi();
  idle();
  if (opts.autoMode) startMode(opts.autoMode);
  let lastW = scoreEl.clientWidth;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { const w = scoreEl.clientWidth; if (Math.abs(w - lastW) > 8 && !st.mode) { lastW = w; draw(); } }) : null;
  if (ro) ro.observe(scoreEl);
  return {
    stop,
    configure,
    start: startMode,
    get state() { return st; },
    get steps() { return steps; },
    destroy() { stop(true); cancelAnimationFrame(st.raf); if (ro) ro.disconnect(); if (kb) kb.destroy(); },
  };
}
