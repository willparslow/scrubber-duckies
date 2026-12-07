// ------------------------------------------------------------------
//  Scrubber Duckies: house jobs, with a duckie for every one done.
//  Built on the app template: sign-in, houses, invites, syncing, offline,
//  Settings, updates and notifications all come from core/.
//  This file is just the jobs, the duckies and the celebrations.
//
//  Data (one document per house, homes/{id}):
//    jobs:     { [id]: { name, freq: daily|weekly|fortnightly|monthly|oneoff, order, pts?, days?, bin?, duck?, by?, created? } }
//    log:      { [entryId]: { job, by, at, pts, name?, sweep?, unlocks? } }   one entry per job done, so phones never clash
//    ducks:    { [personKey]: number }                                      added to with INC, never overwritten
//    unlocked: { [monthlyJobId]: true }                                     rare ducks collected
//    skips:    { [jobId]: { at, by } }                                      'not needed today / this week' (daily and weekly jobs)
//  plus name, members, memberEmails, pendingInvites (looked after by core/).
// ------------------------------------------------------------------
import { startApp, ctx, update, render, openSheet, closeSheet, refreshSheet, openConfirm } from './core/framework.js';
import { DEL, INC, esc, rid, slug, plural, toast, appLink, ls } from './core/util.js';
import { swipeable } from './core/swipe.js';

// Keys from before the template: keep the house id (so it opens offline straight away) and the Pond tab
try {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith('sd.hid:') && !localStorage.getItem(`sd.space:${k.slice(7)}`)) localStorage.setItem(`sd.space:${k.slice(7)}`, localStorage.getItem(k));
  }
  if (localStorage.getItem('sd.tab') === 'pond') localStorage.setItem('sd.tab', 'settings');
} catch { /* private browsing */ }

let S = null;                                   // the house document (same as ctx.S)
const me = () => ctx.me;
const ui = { sound: ls.get('sound') !== '0' };
let seenLog = null;                             // log ids already seen, so others' new jobs can pop up a note
let pruned = false, ensured = false;
const celEl = document.getElementById('cel');

/* ---------------- the jobs ---------------- */
const FREQS = {
  daily: { label: 'Every day', pts: 1 },
  weekly: { label: 'Weekly', pts: 3 },
  fortnightly: { label: 'Fortnightly', pts: 5 },
  monthly: { label: 'Monthly checks', pts: 10 },
};
/** Duckies a job earns: its own score if one's been set, otherwise the default for how often it happens */
const ONEOFF_PTS = 2;
const defaultPts = (freq) => FREQS[freq]?.pts ?? ONEOFF_PTS;
const ptsOf = (job) => Number(job.pts) > 0 ? Number(job.pts) : defaultPts(job.freq);
const sumPts = (jobs) => jobs.reduce((a, j) => a + ptsOf(j), 0);
const FREQ_SHORT = { daily: 'Daily', weekly: 'Weekly', fortnightly: 'Fortnightly', monthly: 'Monthly' };
const RARE = [
  ['Binjamin', '#7FD1AE', 'bandana'], ['Frosty Quackers', '#9AD7F5', 'goggles'], ['Duvet Duchess', '#C9A7F0', 'crown'],
  ['Pillow Fighter', '#FF9E7A', 'bandana'], ['Fluffy McTowel', '#F7A8C8', 'foam'], ['Captain Suds', '#FFC93C', 'captain'],
  ['Spin Cycle Sid', '#8FB8FF', 'goggles'], ['Sir Splashalot', '#6FD3C9', 'crown'], ['Squeegee Sam', '#B8E986', 'captain'],
  ['Knobbly Nora', '#FFB347', 'foam'],
];
const SPARE_DUCKS = [
  ['Bubbles Bartholomew', '#A0E7E5', 'foam'], ['Mopsy', '#FBC4AB', 'bandana'], ['Dusty Springfield', '#D4C1EC', 'goggles'],
  ['Lady Lather', '#FFDAC1', 'crown'], ['Polly Polish', '#B5EAD7', 'captain'], ['Admiral Scrub', '#9FC5F8', 'captain'],
  ['Hoover Hattie', '#F9C6D3', 'bandana'], ['Grout Expectations', '#C3E88D', 'goggles'],
];
function defaultJobs() {
  const list = {
    daily: ['Dishwasher', 'Laundry: wash', 'Laundry: hang up', 'Laundry: put away', 'Reset kitchen', 'Reset lounge', 'Reset master bedroom', 'Reset boys’ room'],
    weekly: ['Recycling', 'Food bin', 'Clean hallway', 'Clean kitchen', 'Clean lounge', 'Clean bathroom', 'Clean en-suite'],
    fortnightly: ['Black bin', 'Clean master bedroom', 'Clean boys’ room', 'Clean office'],
    monthly: ['Bathroom bins', 'Clean fridge', 'Change master bedding', 'Change boys’ bedding', 'Change towels', 'Clean dishwasher', 'Clean washing machine', 'Clean downstairs bathroom', 'Clean windows', 'Clean doors and handles'],
  };
  const jobs = {};
  let order = 0;
  for (const [freq, names] of Object.entries(list)) {
    names.forEach((name, i) => {
      const id = `${freq[0]}-${slug(name)}`;
      jobs[id] = { name, freq, order: order++ };
      if (name === 'Recycling') jobs[id].bin = true;
      if (name === 'Black bin') jobs[id].bin = true;
      if (freq === 'monthly') { const [dn, color, hat] = RARE[i]; jobs[id].duck = { name: dn, color, hat }; }
    });
  }
  return jobs;
}
/** The first rare duck not already given to a job */
function spareDuck() {
  const used = new Set(Object.values(S.jobs).map((j) => j.duck?.name).filter(Boolean));
  const [name, color, hat] = [...RARE, ...SPARE_DUCKS].find(([n]) => !used.has(n)) || ['Mystery Duck', '#FFC93C', 'captain'];
  return { name, color, hat };
}
/** A copy of a house's jobs for others to start from: no one-offs, no set days, nothing personal */
function starterFrom(jobs) {
  const out = {};
  for (const [id, j] of Object.entries(jobs || {})) {
    if (j.freq === 'oneoff') continue;
    const c = { name: j.name, freq: j.freq, order: j.order ?? 0 };
    if (Number(j.pts) > 0) c.pts = Number(j.pts);
    if (j.bin) c.bin = true;
    if (j.duck) c.duck = j.duck;
    out[id] = c;
  }
  return { jobs: out, jobCount: Object.keys(out).length };
}

const LEVELS = [
  { at: 0, name: 'Duckling' }, { at: 25, name: 'Puddle Paddler' }, { at: 75, name: 'Pond Patroller' },
  { at: 150, name: 'Bath Baron' }, { at: 300, name: 'Admiral of Suds' }, { at: 600, name: 'Grand Quackmaster' },
  { at: 1000, name: 'Legend of the Lather' },
];
const levelOf = (n) => LEVELS.filter((l) => n >= l.at).at(-1);
const nextLevel = (n) => LEVELS.find((l) => n < l.at) || null;

const PALETTE = [
  { color: '#2B6CB0', soft: '#E3EEFA', ink: '#1E4E80' },   // first to join: blue
  { color: '#C05621', soft: '#FBEADF', ink: '#8A3A12' },   // second: orange
  { color: '#2F855A', soft: '#E2F4EA', ink: '#22543D' },
  { color: '#6B46C1', soft: '#EEE8FA', ink: '#4C2F94' },
];

/* ---------------- helpers ---------------- */
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.random() * (b - a);
const tick = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

function startOfDay(t = Date.now()) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
function startOfWeek(t = Date.now()) { const d = new Date(startOfDay(t)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];
/** "Mondays and Thursdays" */
function daysLabel(days) {
  const names = MON_FIRST.filter((d) => days.includes(d)).map((d) => DAY_NAMES[d] + 's');
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '';
}
/** For a job on set days: when the current round started (the evening before its day counts,
 *  so putting the bins out the night before ticks it off) and when it's next due. */
function setDayRound(days) {
  const today = new Date(startOfDay());
  let start = null, next = null;
  for (let k = 0; k <= 7 && start == null; k++) {
    const d = new Date(today); d.setDate(d.getDate() - k);
    const dayAfter = (d.getDay() + 1) % 7;
    if (days.includes(dayAfter)) start = d.getTime();
  }
  for (let k = 0; k <= 7 && next == null; k++) {
    const d = new Date(today); d.setDate(d.getDate() + k);
    if (days.includes(d.getDay())) next = k;
  }
  return { start, next };
}
const nextLabel = (k) => k === 0 ? 'today' : k === 1 ? 'tomorrow' : DAY_NAMES[(new Date().getDay() + k) % 7];
const daysAgo = (at) => Math.round((startOfDay() - startOfDay(at)) / 864e5);
const hhmm = (at) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
function when(at) {
  const d = daysAgo(at);
  if (d === 0) return `today ${hhmm(at)}`;
  if (d === 1) return 'yesterday';
  if (d < 7) return new Date(at).toLocaleDateString('en-GB', { weekday: 'long' });
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
const duckies = (n) => `+${n} ${n === 1 ? 'duckie' : 'duckies'}`;

/* ---------------- the duck ---------------- */
function duck(color = '#FFC93C', hat = 'foam', label = '') {
  const hats = {
    foam: '<g><circle cx="58" cy="26" r="7" fill="#fff" stroke="#9ED8E6" stroke-width="2"/><circle cx="68" cy="18" r="9" fill="#fff" stroke="#9ED8E6" stroke-width="2"/><circle cx="80" cy="18" r="8" fill="#fff" stroke="#9ED8E6" stroke-width="2"/><circle cx="89" cy="26" r="6" fill="#fff" stroke="#9ED8E6" stroke-width="2"/><circle cx="100" cy="12" r="4" fill="#fff" stroke="#9ED8E6" stroke-width="1.5"/><circle cx="106" cy="22" r="2.5" fill="#fff" stroke="#9ED8E6" stroke-width="1.5"/></g>',
    crown: '<g><path d="M58 25 L61 9 L69 19 L75 5 L81 19 L89 9 L91 25 Z" fill="#FFD54A" stroke="#B88A00" stroke-width="2" stroke-linejoin="round"/><circle cx="75" cy="18" r="2.6" fill="#E0457B"/></g>',
    captain: '<g><path d="M55 25 C57 10 92 10 94 25 Z" fill="#1F3B57"/><rect x="50" y="23" width="48" height="6" rx="3" fill="#12263A"/><circle cx="74.5" cy="17" r="3.4" fill="#FFD54A"/></g>',
    bandana: '<g><path d="M52 34 C56 16 92 14 97 32 C82 27 66 28 52 34 Z" fill="#E05A47"/><path d="M53 33 L42 30 L46 38 Z" fill="#E05A47"/><circle cx="70" cy="24" r="1.6" fill="#fff"/><circle cx="82" cy="23" r="1.6" fill="#fff"/></g>',
    goggles: '<g><path d="M52 34 C62 30 92 30 97 36" stroke="#12343B" stroke-width="3" fill="none"/><circle cx="81" cy="38" r="8" fill="#BFE9F5" fill-opacity=".55" stroke="#12343B" stroke-width="2.5"/></g>',
  };
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
  return `<svg class="duck" viewBox="0 0 120 120" ${a11y}>
    <ellipse cx="58" cy="106" rx="38" ry="5" fill="#12343B" opacity=".10"/>
    <path d="M14 62 L26 70 L22 58 Z" fill="${color}"/>
    <path d="M18 76 C16 58 32 54 46 60 C56 64 66 64 76 60 C92 54 104 64 100 80 C96 96 80 103 58 103 C36 103 20 94 18 76 Z" fill="${color}"/>
    <circle cx="74" cy="42" r="23" fill="${color}"/>
    <path d="M40 76 C48 64 68 66 72 77 C64 88 48 89 40 76 Z" fill="#12343B" opacity=".09"/>
    <path d="M93 44 C105 41 111 47 107 52 C103 57 93 56 90 51 Z" fill="#FF8A3D"/>
    <path d="M92 50 C98 51 104 51 107 52" stroke="#C8621F" stroke-width="1.5" fill="none" stroke-linecap="round"/>
    <circle cx="81" cy="38" r="3.8" fill="#12343B"/><circle cx="82.3" cy="36.7" r="1.3" fill="#fff"/>
    <circle cx="84" cy="50" r="4.2" fill="#FF8FA3" opacity=".55"/>
    ${hats[hat] || ''}</svg>`;
}
const LOCKED = '#C9D3D6';

/* ---------------- derived data ---------------- */
const jobsOf = (freq) => Object.entries(S.jobs).filter(([, j]) => j.freq === freq).map(([id, j]) => ({ id, ...j })).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const entries = () => Object.entries(S.log).map(([eid, e]) => ({ eid, ...e })).sort((a, b) => b.at - a.at);
function lastFor(jobId) { let best = null; for (const [eid, e] of Object.entries(S.log)) if (e.job === jobId && (!best || e.at > best.at)) best = { eid, ...e }; return best; }
function memberList() {
  const inHouse = (m) => !S.memberEmails?.length || S.memberEmails.includes(m.email);
  return Object.entries(S.members).map(([key, m]) => ({ key, ...m })).filter(inHouse).sort((a, b) => (a.joined || 0) - (b.joined || 0))
    .map((m, i) => ({ ...m, ...PALETTE[i % PALETTE.length] }));
}
function person(key) {
  const m = memberList().find((x) => x.key === key);
  return m || { key, name: 'Someone', ...PALETTE[3] };
}
const totalDucks = () => Object.values(S.ducks).reduce((a, b) => a + Math.max(0, Number(b) || 0), 0);

/** How many times a job's been done since `since`, and by whom (in order, no repeats) */
function roundOf(jobId, since) {
  const es = Object.values(S.log).filter((e) => e.job === jobId && e.at >= since).sort((a, b) => a.at - b.at);
  return { count: es.length, doers: [...new Set(es.map((e) => e.by))] };
}
/** Marked 'not needed' in the current round (today, this week or this collection), and not done since */
function skippedSince(jobId, since) {
  const k = S.skips?.[jobId];
  return !!k && k.at >= since && !Object.values(S.log).some((e) => e.job === jobId && e.at >= k.at);
}
/** Where a job stands right now */
function status(job) {
  const last = lastFor(job.id);
  const days = last ? daysAgo(last.at) : null;
  if (job.freq === 'oneoff') return { last, days, done: !!last, doneToday: !!last && last.at >= startOfDay() };
  if (job.freq === 'daily') return { last, days, done: !!last && last.at >= startOfDay(), skipped: skippedSince(job.id, startOfDay()), ...roundOf(job.id, startOfDay()) };
  if (job.freq === 'weekly' && job.days?.length) {
    const r = setDayRound(job.days);
    return { last, days, done: !!last && last.at >= r.start, skipped: skippedSince(job.id, r.start), setDays: true, next: r.next, ...roundOf(job.id, r.start) };
  }
  if (job.freq === 'weekly') return { last, days, done: !!last && last.at >= startOfWeek(), skipped: skippedSince(job.id, startOfWeek()), ...roundOf(job.id, startOfWeek()) };
  if (job.freq === 'fortnightly') {
    const done = last != null && days < 14;
    return { last, days, done, dueIn: last ? 14 - days : 0, overdue: !done, soon: !last || days >= 10 };
  }
  return { last, days, done: last != null && days === 0 };
}

/* ---------------- sounds ---------------- */
let actx = null;
function squeak(times = 1) {
  if (!ui.sound) return;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < times; i++) {
      const t = actx.currentTime + i * 0.17;
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(950 + i * 60, t);
      o.frequency.exponentialRampToValueAtTime(1500 + i * 80, t + 0.05);
      o.frequency.exponentialRampToValueAtTime(700, t + 0.14);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.16);
    }
  } catch { /* no sound available */ }
  try { navigator.vibrate?.(times > 1 ? [30, 40, 30, 40, 60] : 25); } catch {}
}

/* ---------------- celebrations ---------------- */
const CONF = ['#FFC93C', '#4FC3F7', '#FF7A59', '#7FD1AE', '#B39DDB', '#FFFFFF', '#F7A8C8'];
const confetti = (n) => Array.from({ length: n }, () => `<i class="confetti" style="left:${rnd(0, 100).toFixed(1)}%;width:${Math.round(rnd(6, 11))}px;height:${Math.round(rnd(10, 16))}px;background:${pick(CONF)};border-radius:${Math.random() > 0.6 ? '50%' : '2px'};animation-duration:${rnd(2.4, 4.2).toFixed(2)}s;animation-delay:${rnd(-3, 1).toFixed(2)}s"></i>`).join('');
const bubbles = (n) => Array.from({ length: n }, () => { const s = Math.round(rnd(10, 30)); return `<i class="bubble" style="left:${rnd(2, 95).toFixed(1)}%;width:${s}px;height:${s}px;animation-delay:${rnd(0, 2.2).toFixed(2)}s"></i>`; }).join('');
const stars = () => Array.from({ length: 40 }, () => `<i class="star" style="left:${rnd(0, 100).toFixed(1)}%;top:${rnd(0, 60).toFixed(1)}%;animation-delay:${rnd(0, 2).toFixed(2)}s"></i>`).join('');
function sparks() {
  const bursts = [[22, 18, '#FFC93C'], [74, 14, '#4FC3F7'], [50, 32, '#FF7A59'], [18, 40, '#B39DDB'], [82, 38, '#7FD1AE']];
  return bursts.map(([x, y, c], bi) => Array.from({ length: 14 }, (_, k) =>
    `<span class="spark-arm" style="left:${x}%;top:${y}%;transform:rotate(${k * (360 / 14)}deg)"><i class="spark" style="background:${c};box-shadow:0 0 8px ${c};animation-delay:${(bi * 0.45).toFixed(2)}s;animation-duration:${1.2 + (bi % 2) * 0.3}s"></i></span>`).join('')).join('');
}
const DAILY_TITLES = ['Quack-tastic!', 'Squeaky clean!', 'Nice one!', 'Bubbly brilliant!', 'Splish splash!', 'Duck-tastic!'];
let celTimer = null;

/** tier: daily | weekly | sweep | fort | monthly */
function celebrate(tier, info) {
  clearTimeout(celTimer);
  if (info.levelUp && tier === 'daily') tier = 'weekly';   // a level-up is always a big moment
  const level = info.levelUp ? `<span class="levelup">Level up! The house is now ${esc(info.levelUp)}</span>` : '';
  const carry = '<span class="carry">Tap anywhere to carry on</span>';
  let html = '';
  if (tier === 'daily') {
    html = `<button class="cel-toast" data-action="close-cel" aria-label="Dismiss">${bubbles(8)}
      <span class="bob cel-duck-s">${duck('#FFC93C', 'foam')}</span>
      <span class="cel-text"><b>${esc(info.title)}</b><small>${esc(info.sub)}</small></span>
      <span class="pts pop">${duckies(info.pts)}</span></button>`;
    squeak(1);
    celTimer = setTimeout(closeCel, 2600);
  } else if (tier === 'weekly' || tier === 'sweep') {
    html = `<button class="cel-full cel-weekly" data-action="close-cel" aria-label="Dismiss">${bubbles(18)}${confetti(tier === 'sweep' ? 40 : 26)}
      <span class="cel-card pop">
        <span class="trio"><span class="bob" style="width:70px;height:70px">${duck('#FFC93C', 'foam')}</span><span class="bob" style="width:92px;height:92px;animation-delay:.25s">${duck('#FFC93C', 'bandana')}</span><span class="bob" style="width:70px;height:70px;animation-delay:.5s">${duck('#FFC93C', 'goggles')}</span></span>
        <b class="cel-title">${esc(info.title)}</b><small>${esc(info.sub)}</small>
        <span class="pts big blue">${duckies(info.pts)}</span>${level}${carry}</span></button>`;
    squeak(2);
  } else if (tier === 'fort') {
    html = `<button class="cel-full cel-gold" data-action="close-cel" aria-label="Dismiss"><i class="rays" aria-hidden="true"></i>${confetti(55)}
      <span class="flip gold-duck">${duck('#F5B800', 'crown')}</span>
      <b class="cel-title pop">${esc(info.title)}</b><small>${esc(info.sub)}</small>
      <span class="pts big gold">${duckies(info.pts)}</span>${level}${carry}</button>`;
    squeak(3);
  } else {
    html = `<button class="cel-full cel-night" data-action="close-cel" aria-label="Dismiss">${stars()}${sparks()}${confetti(45)}
      <span class="kicker">${esc(info.kicker)}</span>
      <span class="cel-card pop"><span class="bob rare-duck">${duck(info.duck.color, info.duck.hat)}</span>
        <b class="cel-title">${esc(info.title)}</b><small>${esc(info.sub)}</small>
        <span class="pts big navy">${duckies(info.pts)}</span>${level}</span>${carry}</button>`;
    squeak(5);
  }
  celEl.innerHTML = html;
}
function closeCel() { clearTimeout(celTimer); celEl.innerHTML = ''; }

/* ---------------- doing a job ---------------- */
function complete(id) {
  const job = { id, ...S.jobs[id] };
  const st = status(job);
  const before = totalDucks();
  let pts = ptsOf(job);
  const overdue = job.freq === 'monthly' && st.days != null && st.days > 45;
  if (overdue) pts *= 2;
  let sweep = false;
  if (job.freq === 'daily') {
    const others = jobsOf('daily').filter((j) => j.id !== id && !status(j).skipped);
    const sweptToday = Object.values(S.log).some((e) => e.sweep && e.at >= startOfDay());
    if (!sweptToday && others.every((j) => status(j).done)) { sweep = true; pts += 5; }
  }
  const eid = `${Date.now().toString(36)}${rid().slice(0, 6)}`;
  const entry = { job: id, by: me().key, at: Date.now(), pts };
  if (job.freq === 'oneoff') entry.name = job.name;
  if (sweep) entry.sweep = true;
  const isNewDuck = job.freq === 'monthly' && job.duck && !S.unlocked[id];
  if (isNewDuck) entry.unlocks = true;
  const ch = { [`log.${eid}`]: entry, [`ducks.${me().key}`]: INC(pts) };
  if (isNewDuck) ch[`unlocked.${id}`] = true;
  if (S.skips?.[id]) ch[`skips.${id}`] = DEL;
  seenLog?.add(eid);
  update(ch);

  const after = before + pts;
  const lb = levelOf(before), la = levelOf(after);
  const levelUp = la.name !== lb.name ? la.name : null;
  const by = person(me().key).name;
  if (sweep) celebrate('sweep', { title: 'Clean sweep!', sub: 'Every daily job that needed doing is done. Bonus duckies!', pts, levelUp });
  else if (job.freq === 'daily') celebrate('daily', { title: pick(DAILY_TITLES), sub: `${job.name} · ${by}`, pts, levelUp });
  else if (job.freq === 'oneoff') {
    const tier = pts >= 10 ? 'fort' : pts >= 3 ? 'weekly' : 'daily';
    const title = tier === 'fort' ? 'Golden Duck!' : tier === 'weekly' ? 'One-off, done and dusted!' : pick(DAILY_TITLES);
    celebrate(tier, { title, sub: tier === 'daily' ? `${job.name} · ${by}` : `${job.name} done by ${by}`, pts, levelUp });
  }
  else if (job.freq === 'weekly') celebrate('weekly', { title: job.bin ? 'Bin day hero!' : 'Splendid splash!', sub: `${job.name} done by ${by}`, pts, levelUp });
  else if (job.freq === 'fortnightly') celebrate('fort', { title: 'Golden Duck!', sub: `${job.name} done by ${by}`, pts, levelUp });
  else {
    const d = job.duck || { name: 'Mystery Duck', color: '#FFC93C', hat: 'captain' };
    celebrate('monthly', {
      kicker: overdue ? 'RESCUE MISSION COMPLETE' : isNewDuck ? 'NEW RARE DUCK UNLOCKED' : 'RARE DUCK SPOTTED',
      title: d.name, duck: d, pts, levelUp,
      sub: `${job.name} · ${by}${overdue ? ` · ${st.days} days, double duckies!` : ''}`,
    });
  }
}
function undo(eid) {
  const e = S.log[eid]; if (!e) return;
  const ch = { [`log.${eid}`]: DEL, [`ducks.${e.by}`]: INC(-(e.pts || 0)) };
  if (e.unlocks) ch[`unlocked.${e.job}`] = DEL;   // that rare duck goes back in its egg
  update(ch);
  toast(`Undone: ${esc(S.jobs[e.job]?.name || e.name || 'job')}`);
}

/* ---------------- screens ---------------- */
function tallies() {
  const total = totalDucks();
  const t = memberList().map((m) => `<span class="tally" style="background:${m.soft};color:${m.ink}"><span class="mini">${duck('#FFC93C', 'none')}</span>${esc(m.name)} ${Math.max(0, S.ducks[m.key] || 0)}</span>`).join('');
  return `<div class="tallies">${t}<span class="tally level">${esc(levelOf(total).name)}</span></div>`;
}

/* ---------------- swiping ----------------
 * Right (left-to-right): done, again and again. Left: not needed today / this week (daily and weekly).
 * Tapping still works exactly as before. */
const ICON_DONE = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const ICON_SKIP = '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
const notNeeded = (job) => job.freq === 'daily' ? 'Not today' : job.days?.length ? 'Not this time' : 'Not this week';
function swipeRow(job, html) {
  const st = status(job);
  const canSkip = (job.freq === 'daily' || job.freq === 'weekly') && !st.done && !st.skipped;
  return swipeable(html, {
    id: job.id,
    right: { action: 'swipe-done', label: st.done ? 'Again' : 'Done', icon: ICON_DONE, color: '#2f855a' },
    left: canSkip ? { action: 'skip', label: notNeeded(job), icon: ICON_SKIP, color: '#64748b', away: true } : null,
  });
}

function jobRow(job) {
  return swipeRow(job, jobRowInner(job));
}
function jobRowInner(job) {
  const st = status(job);
  if (st.skipped) {
    const by = person(S.skips[job.id].by).name;
    return `<button class="job skipped" data-action="unskip" data-id="${esc(job.id)}">
      <span class="check"></span>
      <span class="main"><span class="name">${esc(job.name)}</span><span class="sub">${esc(notNeeded(job))} · ${esc(by)} · tap to bring back</span></span>
      <span class="chip ${job.freq}">+${ptsOf(job)}</span></button>`;
  }
  const p = st.done && st.last ? person(st.last.by) : null;
  let sub;
  if (job.freq === 'fortnightly') {
    if (!st.last) sub = 'Not done yet';
    else if (st.done) sub = `${p.name} · ${st.days === 0 ? 'today' : plural(st.days, 'day') + ' ago'} · due again in ${plural(st.dueIn, 'day')}`;
    else sub = `Overdue · last done ${plural(st.days, 'day')} ago`;
  } else if (job.freq === 'oneoff' && !st.done) {
    sub = `One-off · added by ${person(job.by).name} ${when(job.created || Date.now()).replace(/ \d\d:\d\d$/, '')}`;
  } else if (st.setDays && !st.done) sub = `${daysLabel(job.days)} · next ${nextLabel(st.next)}`;
  else if (st.done && st.count > 1) sub = `Done ${st.count}× · ${st.doers.map((k) => person(k).name).join(' & ')} · last ${when(st.last.at).replace(/^today /, '')}`;
  else sub = st.done ? `Done by ${p.name} · ${when(st.last.at)}` : (job.note || 'To do');
  const style = p ? ` style="--pc:${p.color};--ps:${p.soft};--pi:${p.ink}"` : '';
  const cls = ['job', st.done ? 'done' : '', job.freq === 'fortnightly' && st.overdue && st.last ? 'overdue' : ''].join(' ');
  return `<button class="${cls}" data-action="job" data-id="${esc(job.id)}" aria-pressed="${st.done}"${style}>
    <span class="check">${st.done ? tick : ''}</span>
    <span class="main"><span class="name">${esc(job.name)}</span><span class="sub">${esc(sub)}</span></span>
    <span class="chip ${job.freq}">+${ptsOf(job)}</span></button>`;
}
function dueRow(job) {
  return swipeRow(job, dueRowInner(job));
}
function dueRowInner(job) {
  const st = status(job);
  const sub = st.setDays ? `${daysLabel(job.days)} · next ${nextLabel(st.next)}`
    : job.freq === 'weekly' ? (job.note || 'Weekly')
    : !st.last ? 'Fortnightly · not done yet'
    : st.overdue ? `Fortnightly · overdue (${st.days} days)` : `Fortnightly · due in ${plural(st.dueIn, 'day')}`;
  return `<button class="job" data-action="do" data-id="${esc(job.id)}">
    <span class="check"></span>
    <span class="main"><span class="name">${esc(job.name)}</span><span class="sub ${st.overdue && st.last ? 'warn' : ''}">${esc(sub)}</span></span>
    <span class="chip ${job.freq}">+${ptsOf(job)}</span></button>`;
}
const sectionHead = (title, right) => `<div class="sec"><h2>${title}</h2><span>${right}</span></div>`;

function todayView() {
  const all = jobsOf('daily');
  const daily = all.filter((j) => !status(j).skipped);
  const skipped = all.filter((j) => status(j).skipped);
  const doneN = daily.filter((j) => status(j).done).length;
  const pct = daily.length ? Math.round(doneN / daily.length * 100) : 0;
  const msg = !all.length ? 'No daily jobs set up.'
    : !daily.length ? 'Nothing needed today. Enjoy it!'
    : doneN === daily.length ? `Clean sweep! Everything that needed doing is done${skipped.length ? ` (${skipped.length} not needed)` : ''}.`
    : `${daily.length - doneN} to go. Finish them all for a Clean Sweep bonus (+5).`;
  const hint = ls.get('swiped') ? '' : '<p class="swipe-hint">Swipe a job right when it’s done, or left if it’s not needed today.</p>';

  // Reminders for jobs on set days (like the recycling): the evening before and on the day, until it's done
  let bin = '';
  for (const j of jobsOf('weekly').filter((x) => x.days?.length)) {
    const st = status(j);
    if (st.done || st.next > 1) continue;
    let extra = '';
    const black = j.bin && jobsOf('fortnightly').find((x) => x.bin);
    if (black) extra = status(black).soon ? `${black.name} is due this week too` : `${black.name} isn’t due this week`;
    bin += `<div class="bin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>
      <div><b>${esc(j.name)} goes out ${st.next === 0 ? 'today' : 'tomorrow'}</b><span>${esc(extra || daysLabel(j.days))}</span></div></div>`;
  }

  // One-offs stay until done, then show as done for the rest of that day
  const oneoffs = jobsOf('oneoff').filter((j) => { const st = status(j); return !st.done || st.doneToday; })
    .sort((a, b) => Number(status(a).done) - Number(status(b).done) || (a.created || 0) - (b.created || 0));
  const due = [...jobsOf('weekly').filter((j) => !status(j).done && !status(j).skipped), ...jobsOf('fortnightly').filter((j) => status(j).soon)];
  return `<div class="hero"><div class="row1"><span>Today’s jobs</span><b>${doneN} of ${daily.length} done</b></div>
      <div class="bar"><i style="width:${pct}%"></i></div><p>${msg}</p></div>
    ${bin}
    <section>${sectionHead('One-offs', '<button class="add-link" data-action="add-oneoff">+ Add</button>')}
      ${oneoffs.length ? oneoffs.map((j) => jobRow(j)).join('') : '<button class="add-oneoff" data-action="add-oneoff"><span>+</span>Add a one-off job</button>'}</section>
    <section>${sectionHead('Every day', `${sumPts(daily)} duckies to grab`)}${hint}${daily.map((j) => jobRow(j)).join('')}
      ${skipped.length ? `<div class="skipped-head">Not needed today</div>${skipped.map((j) => jobRow(j)).join('')}` : ''}</section>
    <section>${sectionHead('Still to do this week', `${due.length} left`)}
      ${due.length ? due.map(dueRow).join('') : '<p class="happy">Everything for this week is done. Feet up!</p>'}</section>`;
}

function weekView() {
  return `<section>${sectionHead('Weekly', 'resets Monday')}${jobsOf('weekly').map((j) => jobRow(j)).join('')}</section>
    <section>${sectionHead('Fortnightly', 'golden duck')}${jobsOf('fortnightly').map((j) => jobRow(j)).join('')}</section>`;
}

function monthView() {
  const rows = jobsOf('monthly').map((j) => {
    const st = status(j);
    const unlocked = !!S.unlocked[j.id];
    const d = j.duck || { color: '#FFC93C', hat: 'captain' };
    const p = st.last ? person(st.last.by) : null;
    const age = !st.last ? 'Not done yet' : st.days === 0 ? `Done today by ${p.name}` : `Last done ${plural(st.days, 'day')} ago by ${p.name}`;
    const pct = st.last ? Math.min(100, Math.round(st.days / 60 * 100)) : 100;
    const tone = !st.last ? 'grey' : st.days <= 30 ? 'fresh' : st.days <= 45 ? 'amber' : 'red';
    return `<div class="month">
      <span class="mduck ${unlocked ? '' : 'locked'}">${duck(unlocked ? d.color : LOCKED, unlocked ? d.hat : 'none')}</span>
      <div class="main"><span class="name">${esc(j.name)}</span><span class="sub ${tone}">${esc(age)}</span>
        <span class="bar small ${tone}"><i style="width:${st.days === 0 ? 3 : pct}%"></i></span></div>
      <button class="btn ${st.done ? 'secondary' : 'dark'}" data-action="${st.done ? 'job' : 'do'}" data-id="${esc(j.id)}">${st.done ? 'Undo' : 'Done it'}</button></div>`;
  }).join('');
  return `<section><div class="intro"><h2>Monthly checks</h2><p>Not every month, but here’s how long it’s been. Each one unlocks its own rare duck, and earns double duckies if it’s been more than 45 days.</p></div>${rows}</section>`;
}

/** The top of the Pond tab. core/ adds Your house, Notifications, Admin, Backup and Sign out below it. */
function pondView() {
  const total = totalDucks();
  const lvl = levelOf(total), nxt = nextLevel(total);
  const lpct = nxt ? Math.round((total - lvl.at) / (nxt.at - lvl.at) * 100) : 100;
  const members = memberList();
  const split = members.map((m) => `<i style="background:${m.color};flex:${Math.max(0, S.ducks[m.key] || 0) || 0.0001}"></i>`).join('');
  const names = members.map((m) => `<span style="color:${m.ink}">${esc(m.name)} · ${Math.max(0, S.ducks[m.key] || 0)}</span>`).join('');
  const monthly = jobsOf('monthly');
  const coll = monthly.map((j) => {
    const u = !!S.unlocked[j.id], d = j.duck || { name: 'Mystery Duck', color: '#FFC93C', hat: 'captain' };
    return `<div class="coll ${u ? '' : 'locked'}"><span>${duck(u ? d.color : LOCKED, u ? d.hat : 'none', u ? d.name : 'Locked duck')}</span><b>${u ? esc(d.name) : '???'}</b><small>${esc(j.name)}</small></div>`;
  }).join('');
  const recent = entries().slice(0, 12).map((e) => {
    const p = person(e.by), j = S.jobs[e.job] || (e.name ? { name: e.name } : null);
    return `<li><span class="dot" style="background:${p.color}"></span><span class="main"><b>${esc(j?.name || 'Old job')}</b><small>${esc(p.name)} · ${esc(when(e.at))}</small></span><span class="chip">+${e.pts}</span></li>`;
  }).join('');
  return `<div class="hero level"><span class="bob big-duck">${duck('#FFC93C', 'captain')}</span>
      <div><small>${esc(S.name || 'Household')} level</small><b>${esc(lvl.name)}</b><div class="bar"><i style="width:${lpct}%"></i></div>
      <span class="next">${nxt ? `${nxt.at - total} more duckies to ${esc(nxt.name)}` : 'Top of the pond!'}</span></div></div>
    <div class="card pad"><h3>The pond: ${total} duckies</h3><div class="split">${split}</div><div class="names">${names}</div></div>
    <section>${sectionHead('Rare duck collection', `${monthly.filter((j) => S.unlocked[j.id]).length} of ${monthly.length}`)}<div class="grid3">${coll}</div></section>
    <section>${sectionHead('Recently done', '')}${recent ? `<ul class="recent">${recent}</ul>` : '<p class="happy">Nothing yet. Go on, tick something off!</p>'}</section>
    <div class="card pad"><h3>Preview the celebrations</h3><div class="grid2">
      <button class="btn t-daily" data-action="demo" data-tier="daily">Daily · splash</button>
      <button class="btn t-weekly" data-action="demo" data-tier="weekly">Weekly · bubble party</button>
      <button class="btn t-fort" data-action="demo" data-tier="fort">Fortnightly · golden</button>
      <button class="btn t-month" data-action="demo" data-tier="monthly">Monthly · fireworks</button></div></div>
    <section><div class="card settings">
      <button class="row" data-action="sound"><span class="main">Sounds and buzzes</span><span class="toggle ${ui.sound ? 'on' : ''}" aria-hidden="true"><i></i></span></button>
      <button class="row" data-action="manage"><span class="main">Manage jobs</span><span class="chev">›</span></button>
    </div></section>`;
}

/* ---------------- sheets ---------------- */
const sheets = {
  undo(s) {
    const e = S.log[s.eid]; const j = e && S.jobs[e.job];
    if (!e || !j) return '<p>That’s already been undone.</p>';
    const p = person(e.by), st = status({ id: e.job, ...j });
    const period = j.freq === 'daily' ? 'today' : j.days?.length ? 'for this collection' : 'this week';
    const times = st.count > 1 ? `Done ${st.count} times ${period}. The latest was by ${esc(p.name)}, ${esc(when(e.at))}, earning ${duckies(e.pts)}.` : `Done by ${esc(p.name)}, ${esc(when(e.at))}. That earned ${duckies(e.pts)}.`;
    return `<h2>${esc(j.name)}</h2><p>${times}</p>
      ${j.freq !== 'oneoff' ? `<button class="btn dark" data-action="again" data-id="${esc(e.job)}">Done it again ${j.freq === 'daily' || j.freq === 'weekly' ? '' : 'today '}(${duckies(ptsOf(j))})</button>` : ''}
      <button class="btn danger" data-action="undo" data-eid="${esc(s.eid)}">Undo ${st.count > 1 ? 'the latest one' : 'it'} (take back ${e.pts})</button>
      <button class="btn ghost" data-action="close-sheet">Cancel</button>`;
  },
  oneoff(s) {
    const p = s.pts;
    return `<h2>Add a one-off job</h2><p>It sits at the top of Today until one of you does it.</p>
      <form class="add-job" data-action="save-oneoff">
        <label class="sr" for="oo-name">Job</label><input id="oo-name" class="field" name="name" placeholder="e.g. Clear out the garage" maxlength="80" required autocomplete="off">
        <div class="pts-row"><span class="mini-duck">${duck('#FFC93C', 'none')}</span><span class="pts-label">Duckies</span>
          <span class="stepper" role="group" aria-label="Duckies for this job">
            <button type="button" data-action="oo-pts" data-delta="-1" aria-label="One fewer duckie" ${p <= 1 ? 'disabled' : ''}>−</button>
            <b aria-live="polite">${p}</b>
            <button type="button" data-action="oo-pts" data-delta="1" aria-label="One more duckie" ${p >= 50 ? 'disabled' : ''}>+</button>
          </span></div>
        <button class="btn dark">Add to Today</button></form>
      <button class="btn ghost" data-action="close-sheet">Cancel</button>`;
  },
  jobs() {
    const card = (j, freq) => {
      const p = ptsOf(j), custom = freq !== 'oneoff' && Number(j.pts) > 0 && Number(j.pts) !== defaultPts(freq);
      return `<div class="edit-card">
      <div class="edit-row"><label class="sr" for="jn-${esc(j.id)}">Name</label><input id="jn-${esc(j.id)}" class="field" data-action="rename" data-id="${esc(j.id)}" value="${esc(j.name)}">
      ${freq === 'oneoff' ? '' : `<label class="sr" for="jf-${esc(j.id)}">How often</label><select id="jf-${esc(j.id)}" class="field freq" data-action="refreq" data-id="${esc(j.id)}">${Object.keys(FREQS).map((k) => `<option value="${k}"${k === freq ? ' selected' : ''}>${FREQ_SHORT[k]}</option>`).join('')}</select>`}
      <button class="icon-btn" data-action="del-job" data-id="${esc(j.id)}" aria-label="Remove ${esc(j.name)}"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg></button></div>
      ${freq === 'weekly' ? `<div class="day-pick" role="group" aria-label="Days for ${esc(j.name)}"><span>${j.days?.length ? 'On' : 'Days'}</span>${MON_FIRST.map((d) => `<button class="day ${j.days?.includes(d) ? 'on' : ''}" data-action="toggle-day" data-id="${esc(j.id)}" data-d="${d}" aria-pressed="${!!j.days?.includes(d)}" aria-label="${DAY_NAMES[d]}">${DAY_LETTERS[d]}</button>`).join('')}</div>` : ''}
      <div class="pts-row"><span class="mini-duck">${duck('#FFC93C', 'none')}</span><span class="pts-label">Duckies${custom ? ` <small>(usual ${defaultPts(freq)})</small>` : ''}</span>
        <span class="stepper" role="group" aria-label="Duckies for ${esc(j.name)}">
          <button data-action="pts" data-id="${esc(j.id)}" data-delta="-1" aria-label="One fewer duckie" ${p <= 1 ? 'disabled' : ''}>−</button>
          <b aria-live="polite">${p}</b>
          <button data-action="pts" data-id="${esc(j.id)}" data-delta="1" aria-label="One more duckie" ${p >= 50 ? 'disabled' : ''}>+</button>
        </span></div></div>`;
    };
    const pendingOneoffs = jobsOf('oneoff').filter((j) => !status(j).done);
    const groups = (pendingOneoffs.length ? `<h3>One-offs still to do</h3>${pendingOneoffs.map((j) => card(j, 'oneoff')).join('')}` : '')
      + Object.entries(FREQS).map(([freq, f]) => `<h3>${f.label}</h3>${jobsOf(freq).map((j) => card(j, freq)).join('')}`).join('');
    return `<h2>Manage jobs</h2><p>Rename a job by typing over it, change how often it happens, and set how many duckies it’s worth. Weekly jobs can be set to particular days, like bin days. Removing a job keeps the duckies already earned.</p>${groups}
      <form class="add-job" data-action="add-job"><h3>Add a job</h3>
        <label class="sr" for="new-job">New job</label><input id="new-job" class="field" name="name" placeholder="e.g. Hoover the stairs" required>
        <div class="edit-row">
          <label class="sr" for="new-freq">How often</label><select id="new-freq" class="field" name="freq">${Object.entries(FREQS).map(([k, f]) => `<option value="${k}">${f.label.replace(' checks', '')}</option>`).join('')}</select>
          <label class="sr" for="new-pts">Duckies</label><input id="new-pts" class="field pts-in" name="pts" type="number" inputmode="numeric" min="1" max="50" placeholder="Duckies">
        </div>
        <button class="btn dark">Add job</button></form>
      <button class="btn ghost" data-action="close-sheet">Done</button>`;
  },
};

/* ---------------- buttons and forms ---------------- */
const actions = {
  job(el) {
    const id = el.dataset.id, job = { id, ...S.jobs[id] };
    const st = status(job);
    if (st.done && st.last) openSheet({ type: 'undo', eid: st.last.eid });
    else complete(id);
  },
  do(el) { complete(el.dataset.id); },
  'swipe-done'(el) { ls.set('swiped', '1'); complete(el.dataset.id); },
  skip(el) {
    const id = el.dataset.id, job = S.jobs[id]; if (!job) return;
    ls.set('swiped', '1');
    update({ [`skips.${id}`]: { at: Date.now(), by: me().key } });
    toast(`${esc(job.name)}: ${esc(notNeeded(job).toLowerCase())}`);
  },
  unskip(el) {
    const id = el.dataset.id, job = S.jobs[id]; if (!job) return;
    update({ [`skips.${id}`]: DEL });
    toast(`${esc(job.name)} is back on the list`);
  },
  again(el) { closeSheet(); complete(el.dataset.id); },
  undo(el) { const eid = el.dataset.eid; closeSheet(); undo(eid); },
  'close-cel'() { closeCel(); },
  demo(el) {
    const by = person(me().key).name;
    const t = el.dataset.tier;
    if (t === 'daily') celebrate('daily', { title: 'Squeaky clean!', sub: `Dishwasher · ${by}`, pts: 1 });
    if (t === 'weekly') celebrate('weekly', { title: 'Splendid splash!', sub: `Clean bathroom done by ${by}`, pts: 3 });
    if (t === 'fort') celebrate('fort', { title: 'Golden Duck!', sub: `Clean office done by ${by}`, pts: 5 });
    if (t === 'monthly') celebrate('monthly', { kicker: 'PREVIEW', title: 'Captain Suds', sub: `Clean dishwasher · ${by}`, pts: 10, duck: { color: '#FFC93C', hat: 'captain' } });
  },
  sound() { ui.sound = !ui.sound; ls.set('sound', ui.sound ? '1' : '0'); render(); if (ui.sound) squeak(1); },
  manage() { openSheet({ type: 'jobs' }); },
  'add-oneoff'() { openSheet({ type: 'oneoff', pts: ONEOFF_PTS }); setTimeout(() => document.getElementById('oo-name')?.focus(), 50); },
  'oo-pts'(el) {
    const name = document.getElementById('oo-name')?.value || '';
    ctx.ui.sheet.pts = Math.min(50, Math.max(1, ctx.ui.sheet.pts + Number(el.dataset.delta)));
    refreshSheet();
    document.getElementById('oo-name').value = name;
  },
  'save-oneoff'(form, ev, f) {
    const name = f.name.trim(); if (!name) return;
    const id = `o-${Date.now().toString(36)}${rid().slice(0, 6)}`;
    update({ [`jobs.${id}`]: { name, freq: 'oneoff', pts: ctx.ui.sheet?.pts || ONEOFF_PTS, by: me().key, created: Date.now(), order: Date.now() } });
    closeSheet();
    toast(`Added ${esc(name)} to Today`);
  },
  pts(el) {
    const id = el.dataset.id, job = S.jobs[id]; if (!job) return;
    const n = Math.min(50, Math.max(1, ptsOf(job) + Number(el.dataset.delta)));
    update({ [`jobs.${id}.pts`]: n === FREQS[job.freq]?.pts ? DEL : n });
  },
  'toggle-day'(el) {
    const id = el.dataset.id, d = Number(el.dataset.d), job = S.jobs[id];
    const days = new Set(job.days || []);
    days.has(d) ? days.delete(d) : days.add(d);
    const list = MON_FIRST.filter((x) => days.has(x));
    update({ [`jobs.${id}.days`]: list.length ? list : DEL, ...(job.note && list.length ? { [`jobs.${id}.note`]: DEL } : {}) });
  },
  'del-job'(el) {
    const id = el.dataset.id, name = S.jobs[id]?.name;
    openConfirm(`Remove “${name}”?`, 'It comes off the lists. Duckies already earned are kept.', 'Remove job', () => { update({ [`jobs.${id}`]: DEL }); toast(`Removed ${esc(name)}`); }, { back: { type: 'jobs' } });
  },
  // Typed into a job's name, then left the box
  rename(el, ev, value) {
    const name = value.trim();
    if (name && name !== S.jobs[el.dataset.id]?.name) { update({ [`jobs.${el.dataset.id}.name`]: name }); toast('Renamed'); }
  },
  refreq(el, ev, freq) {
    const id = el.dataset.id, job = S.jobs[id];
    if (!job || job.freq === freq) return;
    const ch = { [`jobs.${id}.freq`]: freq };
    if (Number(job.pts) === FREQS[freq].pts) ch[`jobs.${id}.pts`] = DEL;
    if (freq === 'monthly' && !job.duck) ch[`jobs.${id}.duck`] = spareDuck();
    update(ch);
    toast(`${esc(job.name)} is now ${FREQ_SHORT[freq].toLowerCase()}`);
  },
  'add-job'(form, ev, f) {
    const name = f.name.trim(), freq = f.freq;
    if (!name) return;
    const id = (() => { const base = `${freq[0]}-${slug(name)}`; let k = base, n = 2; while (S.jobs[k]) k = `${base}-${n++}`; return k; })();
    const job = { name, freq, order: Math.max(0, ...Object.values(S.jobs).map((j) => j.order || 0)) + 1 };
    const pts = Math.round(Number(f.pts));
    if (pts >= 1 && pts <= 50 && pts !== FREQS[freq].pts) job.pts = pts;
    if (freq === 'monthly') job.duck = spareDuck();
    update({ [`jobs.${id}`]: job });
    toast(`Added ${esc(name)}`);
    form.reset();
  },
};

/* ---------------- keeping the house tidy ---------------- */
function noticeOthers() {
  const fresh = [];
  for (const [eid, e] of Object.entries(S.log)) {
    if (seenLog.has(eid)) continue;
    seenLog.add(eid);
    if (e.by !== me().key && Date.now() - e.at < 30 * 60_000) fresh.push(e);
  }
  if (fresh.length) {
    const e = fresh.sort((a, b) => b.at - a.at)[0];
    const p = person(e.by), more = fresh.length > 1 ? ` and ${fresh.length - 1} more` : '';
    toast(`<span class="toast-duck">${duck('#FFC93C', 'foam')}</span><span><b>${esc(p.name)}</b> did ${esc(S.jobs[e.job]?.name || e.name || 'a job')}${more} · +${fresh.reduce((a, x) => a + (x.pts || 0), 0)}</span>`, 3500);
  }
}
/** Keeps the document small: log entries over 120 days old go, except each job's latest. */
function prune() {
  if (pruned || ctx.meta.fromCache) return;
  pruned = true;
  const cutoff = Date.now() - 120 * 864e5;
  const latest = {};
  for (const [eid, e] of Object.entries(S.log)) if (!latest[e.job] || e.at > S.log[latest[e.job]].at) latest[e.job] = eid;
  const keepIds = new Set(Object.values(latest));
  const ch = {};
  for (const [eid, e] of Object.entries(S.log)) if (e.at < cutoff && !keepIds.has(eid)) ch[`log.${eid}`] = DEL;
  for (const j of jobsOf('oneoff')) { const st = status(j); if (st.done && st.days > 7) ch[`jobs.${j.id}`] = DEL; }
  if (Object.keys(ch).length) update(ch);
}

/* ---------------- start ---------------- */
startApp({
  newData(person, { starter, wantsStarter }) {
    return { jobs: wantsStarter ? (starter?.jobs || defaultJobs()) : {}, log: {}, ducks: { [person.key]: 0 }, unlocked: {} };
  },
  normalize(d) {
    d.jobs ||= {}; d.log ||= {}; d.ducks ||= {}; d.unlocked ||= {}; d.skips ||= {};
    return d;
  },
  onData(data, prev) {
    if (!prev) { seenLog = null; pruned = false; ensured = false; }   // just opened (or switched) a house
    S = data;
    if (!seenLog) seenLog = new Set(Object.keys(S.log));
    else noticeOthers();
    // Keep an entry in the duck tally, once the server has answered
    if (!ctx.meta.fromCache && !ensured) {
      ensured = true;
      const ch = {};
      if (S.ducks[me().key] == null) ch[`ducks.${me().key}`] = 0;
      if (!S.name) ch.name = 'Our house';
      if (Object.keys(ch).length) update(ch);
    }
    prune();
  },
  views: { today: todayView, week: weekView, month: monthView },
  settings: pondView,
  sheets,
  actions,
  logo: (size) => size === 'big' ? `<span class="logo-big bob">${duck('#FFC93C', 'foam')}</span>` : `<span class="logo">${duck('#FFC93C', 'foam')}</span>`,
  subtitle: () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
  headerExtra: tallies,
  onEscape() { if (celEl.innerHTML) { closeCel(); return true; } return false; },
  starter: {
    label: 'A ready-made job list',
    describe: (info) => `${info?.doc?.jobCount || 29} everyday house jobs (dishwasher, laundry, bins, cleaning and monthly checks) with duckie scores. Rename, change or delete any of them.`,
    emptyLabel: 'An empty list',
    emptyDescribe: 'Add your own jobs from scratch.',
    adminHint: 'New houses can start with a copy of your jobs and duckie scores. They never see your ticks, duckies or one-offs, and set bin days aren’t copied.',
    toDoc: (house) => starterFrom(house.jobs),
  },
  messages: {
    code: (code) => `🦆 You're invited to Scrubber Duckies, an app for keeping on top of house jobs (with a rubber duckie for every job done)!

1. Open this link in your browser: ${appLink()}
2. Sign in with Google, or with an email and password
3. Tap "Start a house" and enter your code: ${code}
4. Choose the ready-made job list or start empty
5. Add it to your home screen (Share → Add to Home Screen) and it will look and behave just like an installed app

The code works once. If Google sign-in won't work, copy the link straight into Safari or Chrome rather than opening it from here.`,
    invite: (email, house) => `🦆 I've added you to ${house.name || 'our house'} on Scrubber Duckies, our house jobs app!

1. Open this link in your browser: ${appLink()}
2. Sign in with Google using ${email}
3. Tap "Join ${house.name || 'the house'}"
4. Add it to your home screen (Share → Add to Home Screen) and it will look and behave just like an installed app

If Google sign-in won't work, copy the link straight into Safari or Chrome rather than opening it from here.`,
  },
});
