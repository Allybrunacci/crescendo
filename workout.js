/* Crescendo — the 5-minute workout: a quick, fresh mix of what you've already learned, at the piano or on the go.
   A new mix every day, it counts towards your practice time, and it never teaches anything new. */
'use strict';

const WORKOUT_MINS = 5;
// Ready once you've finished two lessons (so there's something to practise).
const workoutReady = () => LESSONS.filter(l => lessonDone(l.id)).length >= 2;
// Up to three different activities: 2 + 2 + 1 minutes. New lessons and theory studies are left for your plan.
function buildWorkout(d, away) {
  const cands = (away ? awayCandidates(d, 18, `work:${d}`) : candidates(d, 20, `work:${d}`)).filter(c => !['lesson', 'study', 'free'].includes(c.k));
  const picked = [], kinds = new Set();
  for (const c of cands) {
    if (kinds.has(c.k)) continue;
    kinds.add(c.k);
    picked.push(c);
    if (picked.length === 3) break;
  }
  if (!picked.length) return null;
  const mins = picked.length === 3 ? [2, 2, 1] : picked.length === 2 ? [3, 2] : [WORKOUT_MINS];
  const blocks = picked.map((c, i) => ({ id: `w${c.k}${i}`, k: c.k, ref: c.ref || '', mins: mins[i] }))
    .sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k) || a.id.localeCompare(b.id));
  return { m: WORKOUT_MINS, blocks, done: {}, v: 2, away: !!away, wk: 1 };
}
// Today's workout. It stays the same through the day unless you switch between at the piano and on the go.
function workoutFor(d, away) {
  let p = S.workouts[d];
  if (away === undefined) away = p ? !!p.away : isAway(d);
  if (!p || !!p.away !== !!away) {
    p = buildWorkout(d, away);
    if (p) S.workouts[d] = p;
  }
  return p;
}
function workoutCard() {
  if (!workoutReady()) return '';
  const t = today(), p = S.workouts[t], done = p && p.blocks.length && p.blocks.every(b => p.done[b.id]);
  return `<section class="card workout"><div class="wo-top"><span class="wo-ico">${icon('bolt')}</span><div><h3>5-minute workout</h3>
      <p class="small muted">${done ? 'Done today. Fancy another? It’s the same mix until tomorrow.' : 'A quick mix of what you know, picked for today. Handy when time is short.'}</p></div></div>
    <div class="btn-row"><button type="button" class="btn sm${done ? ' ghost' : ' primary'}" data-act="workout" data-v="piano">${icon('piano')} At the piano</button>
      <button type="button" class="btn sm ghost" data-act="workout" data-v="away">${icon('pencil')} On the go</button></div></section>`;
}
function startWorkout(away) {
  const p = workoutFor(today(), away);
  if (!p) { toast('Finish a couple of lessons first, then there’s something to practise.'); return; }
  save();
  const i = p.blocks.findIndex(b => !p.done[b.id]);
  go(`#/workout/${i < 0 ? 0 : i}`);
}
