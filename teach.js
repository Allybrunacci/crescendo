/* Crescendo — learn a song step by step: a few bars at a time (listen, each hand, hands together, then in time a
   little slower), and finally the whole song in time, a little slower and then at full speed. */
'use strict';

const TEACH_PASS = 0.8;
const teachOf = id => (S.songs[id] && S.songs[id].teach) || { done: {} };
// The steps for a song. A hand that has nothing to play in a section gets no step there, and a song short enough to
// be one section goes straight from hands together to the whole song.
function teachSteps(song) {
  const piece = pieceOf(song), secs = pieceSections(piece), two = piece.staves.length > 1;
  const both = two ? 'RL' : piece.staves[0].hand, one = secs.length <= 1;
  const out = [];
  secs.forEach((r, si) => {
    const range = one ? null : r, tag = `s${si}`, where = one ? 'The whole song' : barsLabel(r);
    out.push({ id: `${tag}:listen`, sec: si, range, mode: 'listen', hands: both, where, label: 'Listen' });
    if (two) {
      for (const [h, l] of [['R', 'Right hand'], ['L', 'Left hand']]) if (pieceSteps(piece, h, r[0], r[1]).length) out.push({ id: `${tag}:${h}`, sec: si, range, mode: 'wait', hands: h, where, label: l });
      out.push({ id: `${tag}:RL`, sec: si, range, mode: 'wait', hands: 'RL', where, label: 'Hands together' });
    } else out.push({ id: `${tag}:${both}`, sec: si, range, mode: 'wait', hands: both, where, label: 'Play along' });
    if (!one) out.push({ id: `${tag}:time`, sec: si, range, mode: 'time', hands: both, speed: 0.75, where, label: 'In time, a little slower' });
  });
  out.push({ id: 'all:75', sec: -1, range: null, mode: 'time', hands: both, speed: 0.75, where: 'The whole song', label: 'In time, a little slower' });
  out.push({ id: 'all:100', sec: -1, range: null, mode: 'time', hands: both, speed: 1, where: 'The whole song', label: 'In time at full speed' });
  return out;
}
const sameRange = (a, b) => (!a && !b) || (a && b && a[0] === b[0] && a[1] === b[1]);
// Did this result pass the step? It has to be the step's own hands, bars, mode and (for In time) speed.
function teachPassed(step, r, song) {
  if (!r || r.mode !== step.mode || r.hands !== step.hands) return false;
  if (!sameRange(step.range, r.part ? r.range : null)) return false;
  if (step.mode === 'time' && r.tempo < Math.round(song.tempo * step.speed) - 1) return false;
  return typeof r.acc === 'number' && r.acc >= TEACH_PASS;
}

// The “Learn it step by step” card above a song's player. It sets the player up for each step and ticks steps off.
function teachCard(host, song, player) {
  const steps = teachSteps(song);
  let active = null, open = false;
  const t = () => teachOf(song.id);
  const isDone = s => t().done[s.id] !== undefined;
  const next = () => steps.find(s => !isDone(s)) || null;
  const doneN = () => steps.filter(isDone).length;
  const secs = [...new Set(steps.filter(s => s.sec >= 0).map(s => s.sec))];
  function render() {
    const nx = next(), n = doneN(), cur = active || nx;
    const pill = s => `<button type="button" class="tc-step${isDone(s) ? ' done' : ''}${cur && cur.id === s.id ? ' cur' : ''}" data-step="${s.id}" aria-label="${esc(`${s.where}: ${s.label}${isDone(s) ? ', done' : ''}`)}">${icon(isDone(s) ? 'check' : s.mode === 'listen' ? 'play' : s.mode === 'time' ? 'metro' : 'hand')}<span>${esc(s.label)}</span></button>`;
    host.innerHTML = `<section class="card teach${open ? ' open' : ''}">
      <div class="tc-head"><div><h3>${icon('list')} Learn it step by step</h3><p class="small muted">${n === steps.length ? 'Every step done. Play it whenever you like!' : `${n} of ${steps.length} steps · a few bars at a time`}</p></div>
        <button type="button" class="btn sm ghost" data-tc="toggle" aria-expanded="${open}">${open ? 'Hide steps' : 'All steps'}</button></div>
      <div class="bar"><i style="width:${Math.round((n / steps.length) * 100)}%"></i></div>
      ${cur ? `<div class="tc-now"><div><small class="muted">${active ? 'This step' : 'Next step'}</small><b>${esc(cur.where)} · ${esc(cur.label)}</b><small>${stepHelp(cur)}</small></div>
        ${active ? `<button type="button" class="btn sm ghost" data-step="${cur.id}" aria-label="Set this step up again">${icon('redo')} Again</button>` : `<button type="button" class="btn sm primary" data-step="${cur.id}">${icon('play')} Start</button>`}</div>` : ''}
      ${open ? `<div class="tc-all">${secs.map(si => { const ss = steps.filter(s => s.sec === si); return `<div class="tc-sec"><b>${esc(ss[0].where)}</b><div class="tc-steps">${ss.map(pill).join('')}</div></div>`; }).join('')}
        <div class="tc-sec"><b>The whole song</b><div class="tc-steps">${steps.filter(s => s.sec < 0).map(pill).join('')}</div></div></div>` : ''}
    </section>`;
  }
  function stepHelp(s) {
    if (s.mode === 'listen') return 'Hear these bars and follow the line.';
    if (s.mode === 'wait') return `Play along: 80% right to pass. ${s.hands === 'L' ? 'Left hand only.' : s.hands === 'R' ? 'Right hand only.' : ''}`;
    return `${s.speed < 1 ? 'At 75% speed' : 'At full speed'}, with the band: 80% of the notes to pass.`;
  }
  function start(id) {
    const s = steps.find(x => x.id === id);
    if (!s) return;
    active = s;
    render();
    player.configure({ hands: s.hands, range: s.range, loop: false, tempo: s.mode === 'time' ? Math.round(song.tempo * s.speed) : undefined, mode: s.mode === 'listen' ? 'listen' : s.mode === 'wait' ? 'wait' : undefined });
    if (s.mode === 'time') toast(`${icon('metro')} Tap <b>In time</b> when you’re ready`, { ms: 2600 });
    host.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
  }
  function pass(s, pct) {
    const sp = S.songs[song.id] || (S.songs[song.id] = { stars: 0, best: 0, plays: 0, last: '', mins: 0 });
    const tt = sp.teach || (sp.teach = { done: {} });
    const first = tt.done[s.id] === undefined;
    tt.done[s.id] = Math.max(tt.done[s.id] || 0, pct);
    if (first && typeof gainXp === 'function') gainXp(XP_RULES.step, 'step');
    save();
    const nx = next();
    active = null;
    render();
    if (first) {
      if (!nx) award('learned1');
      toast(nx ? `${icon('check')} Step done! Next: <b>${esc(nx.where)} · ${esc(nx.label)}</b>` : `${icon('trophy')} You’ve learned <b>${esc(song.title)}</b>, every step!`, { ms: 3600, cls: nx ? '' : 'gold' });
      if (!nx) confetti(30); else buzz(12);
    }
  }
  host.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tc === 'toggle') { open = !open; render(); return; }
    if (b.dataset.step) start(b.dataset.step);
  });
  render();
  return {
    // Results from the player: a step passes when the play matches it and is good enough.
    result(r) { if (active && teachPassed(active, r, song)) pass(active, Math.round(r.acc * 100)); },
    listened(info) { if (active && active.mode === 'listen' && info.hands === active.hands && sameRange(active.range, info.part ? info.range : null)) pass(active, 100); },
    rated(n, r) {
      if (!active || n < 2 || !r || r.acc !== null || r.mode !== active.mode || r.hands !== active.hands || !sameRange(active.range, r.part ? r.range : null)) return;
      if (active.mode === 'time' && r.tempo < Math.round(song.tempo * active.speed) - 1) return;
      pass(active, 80);
    },
    get steps() { return steps; },
  };
}
