/* Recuperare genunchi (MPFL repair).
   Personal details (name, surgeon, dates) live only on the phone, in state.profile / state.surgeryDate:
   app updates downloaded from the internet carry no personal data.
   All exercise content comes from exercises.json (or a plan imported by a parent/physio).
   Nothing here invents exercises, doses or limits. */
(function () {
'use strict';

const STORE_KEY = 'tudor-rehab-v1';
const DAY_MS = 86400000;
const cap = window.Capacitor;
const isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
const Plugins = (cap && cap.Plugins) || {};
const LN = Plugins.LocalNotifications;

let BASE_PLAN = null;   // bundled exercises.json
let RO = {};            // exercises.ro.json: exact English text -> Romanian
let state = null;
let tab = 'today';

/* ---------------- dates ---------------- */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const todayStr = () => ymd(new Date());
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const diffDays = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / DAY_MS);
const RO_MONTHS = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const RO_DAYS = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'];
const fmtDate = s => { const d = parseYmd(s); return `${d.getDate()} ${RO_MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
const fmtShort = s => { const d = parseYmd(s); return `${d.getDate()} ${RO_MONTHS[d.getMonth()]}`; };
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/* ---------------- state ---------------- */
function defaultState() {
  return {
    installDate: todayStr(),
    surgeryDate: null,          // set on first run from the bundled plan, or on the parent screen
    profile: null,              // {patient, surgeon, protocolDate}: stays on the phone
    confirmedPhase: 0,
    phaseHistory: [{ phase: 0, date: todayStr() }],
    overrides: {},              // exId -> {dose, cue, hidden, perDay}
    log: {},                    // date -> {counts:{id:n}, targets:{id:n}, names:{id:name}}
    reminders: {
      sessions: [{ time: '08:30', on: true }, { time: '13:30', on: true }, { time: '18:30', on: true }],
      hourly: { on: true, start: '09:00', end: '21:00' },
      quiet: { on: false, start: '21:30', end: '07:30' },
      checkups: true,
    },
    checkups: null,             // filled from plan on first run
    pin: '0000',
    lang: 'ro',               // 'ro' = translated plan text, 'en' = original English
    voice: true,              // spoken cues in the exercise player
    customPlan: null,
  };
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(STORE_KEY)); if (s) return Object.assign(defaultState(), s); } catch (e) {}
  return defaultState();
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }

/* ---------------- plan helpers ---------------- */
const rawPlan = () => state.customPlan || BASE_PLAN;
/* Translation is display only: text with no exact match in exercises.ro.json stays as written. */
const tr = s => (state.lang === 'en' || typeof s !== 'string') ? s : (RO[s] || s);
let _tp = null, _tpRaw = null, _tpLang = null;
function plan() {
  const raw = rawPlan();
  if (_tp && _tpRaw === raw && _tpLang === state.lang) return _tp;
  const P = JSON.parse(JSON.stringify(raw));
  P.globalRules = P.globalRules.map(tr);
  P.returnToRunningChecklist = (P.returnToRunningChecklist || []).map(tr);
  P.returnToSportNote = tr(P.returnToSportNote); P.surgery = tr(P.surgery);
  P.phases.forEach(ph => {
    ph.title = tr(ph.title); ph.limits = ph.limits.map(tr); ph.goals = tr(ph.goals);
    ph.exercises.forEach(e => { e.doseEn = e.dose; e.name = tr(e.name); e.dose = tr(e.dose); e.cue = tr(e.cue); });
  });
  _tp = P; _tpRaw = raw; _tpLang = state.lang;
  return P;
}
const surgeryDate = () => state.surgeryDate || rawPlan().surgeryDate || null;
const profile = () => state.profile || {};
const dayNo = (date = todayStr()) => surgeryDate() ? diffDays(surgeryDate(), date) : 0;       // surgery day = day 0 (0 until the date is set)
const weekNo = (date = todayStr()) => Math.floor(dayNo(date) / 7) + 1;
function duePhaseIndex(date = todayStr()) {
  const w = weekNo(date), ph = plan().phases;
  for (let i = 0; i < ph.length; i++) if (ph[i].weeks.includes(w)) return i;
  return w < ph[0].weeks[0] ? 0 : ph.length - 1;
}
const curPhase = () => plan().phases[Math.min(state.confirmedPhase, plan().phases.length - 1)];

function exercisesFor(phaseIdx) {
  const ph = plan().phases;
  const p = ph[phaseIdx];
  let list = p.exercises.slice();
  if (p.keepsPreviousPhaseExercises && phaseIdx > 0) list = exercisesFor(phaseIdx - 1).concat(list);
  return list;
}
function applyOv(e) {
  const o = state.overrides[e.id] || {};
  return Object.assign({}, e, {
    dose: o.dose || e.dose, cue: o.cue || e.cue, hidden: !!o.hidden,
    doseSrc: o.dose || e.doseEn || e.dose,
    perDay: o.perDay || defaultPerDay(o.dose || e.doseEn || e.dose),
  });
}
const todaysExercises = () => exercisesFor(state.confirmedPhase).map(applyOv).filter(e => !e.hidden);
const allExercises = () => { const seen = {}, out = []; plan().phases.forEach(p => p.exercises.forEach(e => { if (!seen[e.id]) { seen[e.id] = 1; out.push({ e, phase: p.title }); } })); return out; };

/* How many times a day, read only from the dose text ("2 times a day", "3–4 times a day" → lower bound).
   Anything else = once; extra ticks are always allowed. A parent can change it. */
function defaultPerDay(dose) {
  const m = /(\d+)(?:\s*[–-]\s*(\d+))?\s*(?:times a day|ori pe zi)/i.exec(dose || '');
  return m ? parseInt(m[1], 10) : 1;
}
const isHourly = e => /every hour|în fiecare oră/i.test(e.doseSrc || e.doseEn || e.dose);

/* ---------------- day log ---------------- */
function dayLog(date) {
  if (!state.log[date]) state.log[date] = { counts: {}, targets: {}, names: {} };
  return state.log[date];
}
function snapshotTargets() {
  const d = dayLog(todayStr());
  d.targets = {}; d.names = d.names || {};
  todaysExercises().forEach(e => { d.targets[e.id] = e.perDay; d.names[e.id] = e.name; });
  d.phase = state.confirmedPhase;
}
function dayStatus(date) {
  const t = todayStr();
  if (date > t) return 'future';
  if (date < state.installDate || dayNo(date) < 0) return 'none';
  const d = state.log[date];
  if (!d || !Object.keys(d.targets || {}).length) return date === t ? 'miss' : 'miss';
  const ids = Object.keys(d.targets);
  const full = ids.every(id => (d.counts[id] || 0) >= d.targets[id]);
  const any = ids.some(id => (d.counts[id] || 0) > 0);
  return full ? 'full' : any ? 'part' : 'miss';
}
function streak() {
  let n = 0, d = todayStr();
  if (dayStatus(d) !== 'full') d = addDays(d, -1);
  while (dayStatus(d) === 'full') { n++; d = addDays(d, -1); }
  return n;
}
function markDone(id, delta = 1) {
  const d = dayLog(todayStr());
  d.counts[id] = Math.max(0, (d.counts[id] || 0) + delta);
  save(); scheduleAll();
}

/* ---------------- UI utils ---------------- */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2600); }
/* opts.locked: no close button and the back button does nothing (session screen) */
function openSheet(html, onClose, opts = {}) {
  const s = $('#sheet');
  s.innerHTML = (opts.locked ? '' : `<button class="close" aria-label="Închide">✕</button>`) + html;
  s.classList.remove('hidden'); s.scrollTop = 0;
  s.dataset.locked = opts.locked ? '1' : '';
  if (!opts.locked) s.querySelector('.close').onclick = () => closeSheet();
  openSheet.onClose = onClose || null;
  document.body.style.overflow = 'hidden';
  return s;
}
function closeSheet() {
  const s = $('#sheet'); s.classList.add('hidden'); s.innerHTML = '';
  document.body.style.overflow = '';
  if (openSheet.onClose) { const f = openSheet.onClose; openSheet.onClose = null; f(); }
}

/* ---------------- header ---------------- */
function renderHeader() {
  if (!surgeryDate()) { $('#dayline').textContent = 'Configurare'; $('#phaseline').textContent = ''; return; }
  const dn = dayNo(), wn = weekNo();
  $('#dayline').textContent = dn >= 0 ? `Ziua ${dn} de la operație · Săptămâna ${wn}` : `Operația: ${fmtDate(surgeryDate())}`;
  $('#phaseline').textContent = curPhase().title;
}

/* ---------------- TODAY ---------------- */
function renderToday(v) {
  if (!surgeryDate()) {
    v.innerHTML = `<div class="banner"><b>Bun venit!</b><p>Un părinte trebuie să seteze data operației o singură dată.</p><button class="btn pri" id="setupBtn">🔒 Deschide ecranul pentru părinte</button></div>`;
    $('#setupBtn').onclick = openParentGate; return;
  }
  snapshotTargets(); save();
  const p = curPhase(), due = duePhaseIndex(), ph = plan().phases;
  const ex = todaysExercises(), d = dayLog(todayStr());
  const doneN = ex.filter(e => (d.counts[e.id] || 0) >= e.perDay).length;
  let html = updateBannerHtml() + sessionCardHtml();

  if (due > state.confirmedPhase && state.confirmedPhase < ph.length - 1) {
    const next = ph[state.confirmedPhase + 1];
    html += `<div class="banner"><b>${esc(next.title)} începe săptămâna aceasta.</b>
      <p>A confirmat medicul sau kinetoterapeutul trecerea la faza nouă? Greutatea pe picior și unghiul ortezei se schimbă doar după control, nu doar după calendar.</p>
      <div class="pills">${next.limits.map((l, j) => `<span class="pill${j ? ' o' : ''}">${esc(l)}</span>`).join('')}</div>
      <div class="row"><button class="btn pri" id="confirmPhase">Da, confirmat</button><button class="btn ghost" id="laterPhase">Încă nu</button></div></div>`;
  }

  html += `<div class="box phase-box"><h3>${esc(p.title)}</h3>
    <div class="pills">${p.limits.map((l, j) => `<span class="pill${j ? ' o' : ''}">${esc(l)}</span>`).join('')}</div>
    <p class="mut small">${esc(p.goals)}</p></div>`;

  if (weekNo() > 12) html += `<div class="banner"><b>Au trecut 3 luni.</b> <p>Alergarea și sportul NU se deblochează automat. Vezi lista de verificare în <a href="#" id="toSport">Info → Întoarcerea la sport</a>.</p></div>`;

  html += `<div class="box"><div class="row spread"><b>Azi: ${doneN} din ${ex.length} exerciții gata</b><span class="mut small">${RO_DAYS[new Date().getDay()]}, ${fmtShort(todayStr())}</span></div>
    <div class="bar"><i style="width:${ex.length ? Math.round(100 * doneN / ex.length) : 0}%"></i></div></div>`;

  html += ex.map((e, i) => {
    const c = d.counts[e.id] || 0, done = c >= e.perDay;
    const countTxt = isHourly(e) ? `${c} ${c === 1 ? 'dată' : 'ori'} azi (la fiecare oră)` : e.perDay > 1 ? `${Math.min(c, 99)} din ${e.perDay}` : (done ? 'Gata ✓' : 'De făcut');
    return `<article class="ex${done ? ' done' : ''}" data-i="${i}">
      ${window.figureSVG(e.figure)}
      <h3>${esc(e.name)}</h3>
      <div class="dose">${esc(e.dose)}</div>
      <div class="mut small">${e.perDay > 1 ? `de ${e.perDay} ori pe zi` : ''}</div>
      <p class="cue">${esc(e.cue)}</p>
      <div class="acts"><span class="count">${countTxt}</span>
        ${c > 0 ? `<button class="btn ghost" data-undo="${esc(e.id)}" aria-label="Anulează o bifă">↶</button>` : ''}
        <button class="btn acc" data-start="${i}">▶ Start</button>
        ${needsTimer(e) ? '' : `<button class="btn ok" data-done="${esc(e.id)}">✓ Gata</button>`}</div>
    </article>`;
  }).join('');
  if (!ex.length) html += `<p class="mut">Niciun exercițiu în această fază.</p>`;
  html += `<p class="mut small">Desenele sunt schițe. Kinetoterapeutul confirmă tehnica și doza. Dacă ceva diferă de protocolul medicului, urmează protocolul.</p>`;
  v.innerHTML = html;

  wireUpdateBanner();
  wireSessionCard();
  const cp = $('#confirmPhase');
  if (cp) cp.onclick = () => askPin('Confirmă faza nouă (părinte)').then(ok => { if (!ok) return; setPhase(state.confirmedPhase + 1); logEvent('phase', { phase: state.confirmedPhase }); toast('Faza nouă a fost confirmată.'); });
  const lp = $('#laterPhase');
  if (lp) lp.onclick = () => toast('Rămâi în faza actuală până la confirmare.');
  const ts = $('#toSport'); if (ts) ts.onclick = ev => { ev.preventDefault(); switchTab('info'); };
  v.querySelectorAll('[data-done]').forEach(b => b.onclick = () => { markDone(b.dataset.done); render(); toast('Bravo! Bifat.'); });
  v.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { markDone(b.dataset.undo, -1); render(); });
  v.querySelectorAll('[data-start]').forEach(b => b.onclick = () => openPlayer(+b.dataset.start));
}
function setPhase(i) {
  const n = plan().phases.length;
  state.confirmedPhase = Math.max(0, Math.min(n - 1, i));
  state.phaseHistory.push({ phase: state.confirmedPhase, date: todayStr() });
  save(); scheduleAll(); render();
}

/* ---------------- EXERCISE PLAYER + TIMER ---------------- */
/* Turns the dose text into timer steps. Durations use the LOWER bound of a range; +/- buttons let him adjust. */
function buildProgram(dose) {
  const sides = /each (side|leg|way)|pe fiecare|în fiecare direcție/i.test(dose) ? 2 : 1;
  const sideWord = /each leg|fiecare picior/i.test(dose) ? ['Piciorul stâng', 'Piciorul drept'] : ['Partea 1', 'Partea 2'];
  let m;
  if ((m = /(\d+)\s*×\s*(\d+)(?:\s*[–-]\s*(\d+))?\s*s\s*(?:hold|menținere)/i.exec(dose)))
    return { kind: 'holds', reps: +m[1], work: +m[2], work0: +m[2], workMax: +(m[3] || m[2]), rest: 5, sides: 1 };
  if ((m = /(\d+)\s*×\s*(\d+)(?:\s*[–-]\s*(\d+))?\s*s\b/i.exec(dose)))
    return { kind: 'timedSets', sets: +m[1], work: +m[2], work0: +m[2], workMax: +(m[3] || m[2]), rest: 30, sides, sideWord };
  if ((m = /(\d+)(?:\s*[–-]\s*(\d+))?\s*min/i.exec(dose)))
    return { kind: 'minutes', work: +m[1] * 60, work0: +m[1] * 60, workMax: +(m[2] || m[1]) * 60 };
  if ((m = /(\d+)\s*×\s*(\d+)(?:\s*[–-]\s*(\d+))?/i.exec(dose)))
    return { kind: 'repSets', sets: +m[1], reps: m[3] ? `${m[2]}–${m[3]}` : m[2], rest: 30, sides, sideWord, what: /steps|pași/i.test(dose) ? 'pași' : 'repetări' };
  if ((m = /(\d+)(?:\s*[–-]\s*(\d+))?\s*(?:reps|repetări|de repetări)/i.exec(dose)))
    return { kind: 'repSets', sets: 1, reps: m[2] ? `${m[1]}–${m[2]}` : m[1], rest: 0, sides: 1, what: 'repetări' };
  return { kind: 'stopwatch' };
}
function programSteps(p) {
  const s = [];
  if (p.kind === 'holds') for (let i = 1; i <= p.reps; i++) { s.push({ t: 'work', sec: p.work, label: `Ține ${i} din ${p.reps}` }); if (i < p.reps) s.push({ t: 'rest', sec: p.rest, label: 'Relaxează' }); }
  if (p.kind === 'timedSets') for (let i = 1; i <= p.sets; i++) for (let k = 0; k < p.sides; k++) {
    s.push({ t: 'work', sec: p.work, label: `Seria ${i} din ${p.sets}` + (p.sides > 1 ? ` · ${p.sideWord[k]}` : '') });
    if (!(i === p.sets && k === p.sides - 1)) s.push({ t: 'rest', sec: p.rest, label: 'Pauză' });
  }
  if (p.kind === 'minutes') s.push({ t: 'work', sec: p.work, label: 'Timp' });
  if (p.kind === 'repSets') for (let i = 1; i <= p.sets; i++) for (let k = 0; k < p.sides; k++) {
    s.push({ t: 'reps', label: `Seria ${i} din ${p.sets}` + (p.sides > 1 ? ` · ${p.sideWord[k]}` : ''), reps: `${p.reps} ${p.what}` });
    if (p.rest && !(i === p.sets && k === p.sides - 1)) s.push({ t: 'rest', sec: p.rest, label: 'Pauză' });
  }
  return s;
}
const fmtClock = sec => { sec = Math.max(0, Math.ceil(sec)); return sec >= 60 ? `${Math.floor(sec / 60)}:${pad(sec % 60)}` : `${sec}`; };

let audioCtx = null;
function beep(freq = 880, ms = 160, vol = 0.25) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = freq; g.gain.value = vol; o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + ms / 1000);
  } catch (e) {}
}
function buzz(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} }
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) {}
}

/* ---------- voice (Romanian text-to-speech) ---------- */
const TTS = Plugins.TextToSpeech;
let roVoiceOk = null;
async function checkVoice() {
  if (roVoiceOk !== null) return roVoiceOk;
  try {
    if (isNative && TTS) roVoiceOk = (await TTS.isLanguageSupported({ lang: 'ro-RO' })).supported;
    else roVoiceOk = !!window.speechSynthesis;
  } catch (e) { roVoiceOk = false; }
  return roVoiceOk;
}
function say(text) {
  if (!state.voice || !text) return;
  try {
    if (isNative && TTS) { TTS.speak({ text, lang: 'ro-RO', rate: 1.0, pitch: 1.0, volume: 1.0 }).catch(() => {}); return; }
    if (window.speechSynthesis) {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.lang = 'ro-RO'; u.rate = 1.0;
      const v = speechSynthesis.getVoices().find(x => /^ro/i.test(x.lang)); if (v) u.voice = v;
      speechSynthesis.speak(u);
    }
  } catch (e) {}
}
function hush() { try { if (isNative && TTS) TTS.stop(); else if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {} }
const roN = (n, w) => (n % 100 >= 20 || n % 100 === 0 && n > 0) ? `${n} de ${w}` : `${n} ${w}`;   // 5 secunde, 20 de secunde
function stepCue(T, st) {
  const P = T.prog;
  if (!st) return '';
  const last = !T.steps.slice(T.i + 1).some(x => x.t === st.t);
  if (P.kind === 'holds') return st.t === 'work' ? (last ? 'Ultima. Ține' : 'Ține') : 'Relaxează';
  if (st.t === 'rest') return `Pauză, ${roN(st.sec, 'secunde')}`;
  if (st.t === 'reps') return `${st.label.replace(' · ', ', ')}. ${roN(T.repTarget, P.what)}.`;
  if (P.kind === 'minutes') return `Începe. ${roN(Math.round(st.sec / 60), 'minute')}.`;
  return `${st.label.replace(' · ', ', ')}. Ține ${roN(st.sec, 'secunde')}.`;
}

/* ---------- player ---------- */
let timer = null;
/* opts.session: opened from a session (closing returns to the session screen, no prev/next) */
function openPlayer(index, opts = {}) {
  stopAnim();
  const list = opts.list || todaysExercises();
  const e = list[index]; if (!e) return;
  const untimed = buildProgram(e.doseSrc).kind === 'stopwatch';
  const prog = buildProgram(e.doseSrc);
  if (prog.kind === 'repSets') prog.repN = parseInt(prog.reps, 10);
  const T = timer = { e, prog, steps: programSteps(prog), i: 0, left: 0, running: false, started: false, last: 0, elapsed: 0, iv: null, finished: false, repElapsed: 0, repTarget: prog.repN || 0, said: '' };
  const s = openSheet(`<div class="player">
      <button class="btn ghost voice-btn" id="pVoice" aria-label="Voce pornită sau oprită">${state.voice ? '🔊' : '🔇'}</button>
      <div class="fig-wrap">${window.figureSVG(e.figure)}</div>
      <div id="voiceNote" class="mut small hidden"></div>
      <h2>${esc(e.name)}</h2>
      <div class="dose">${esc(e.dose)}</div>
      <p class="cue">${esc(e.cue)}</p>
      <div class="timer">
        <div class="phase" id="tPhase"></div>
        <div class="clock" id="tClock"></div>
        <div class="step" id="tStep"></div>
        <div class="ring"><i id="tRing" style="width:0"></i></div>
        <div id="tAdj"></div>
        <div class="row" style="justify-content:center;margin-top:10px" id="tBtns"></div>
      </div>
      <button class="btn ok big" id="pDone" style="width:100%" ${untimed ? '' : 'disabled'}>✓ Gata – bifează (${(dayLog(todayStr()).counts[e.id] || 0)} din ${e.perDay})</button>
      <p class="mut small" id="pDoneHint">${untimed ? '' : 'Butonul „Gata” se activează după ce termini tot timpul exercițiului.'}</p>
      ${opts.session ? '' : `<div class="nav"><button class="btn ghost" id="pPrev" ${index ? '' : 'disabled'}>← Anterior</button><button class="btn ghost" id="pNext" ${index < list.length - 1 ? '' : 'disabled'}>Următorul →</button></div>`}
      <div class="row spread" style="margin-top:14px"><button class="btn danger" id="pPain">⛔ Mă doare – mă opresc</button><button class="btn ghost" id="pParent">🔒 Părinte</button></div>
    </div>`, () => { stopTimer(); stopAnim(); hush(); if (opts.session) openSessionSheet(); else render(); });

  T.motion = window.bindFigureMotion(s.querySelector('.fig-wrap svg'), e.figure);
  T.period = (T.motion && T.motion.mode === 'rep') ? T.motion.period : 3;
  const finish = () => { hush(); closeSheet(); };
  s.querySelector('#pDone').onclick = () => { if (!(untimed || T.finished)) return; markDone(e.id); logEvent('exercise_done', { ex: e.id, name: e.name }); toast('Bravo! Bifat.'); finish(); };
  if (!opts.session) {
    s.querySelector('#pPrev').onclick = () => { stopTimer(); hush(); openPlayer(index - 1); };
    s.querySelector('#pNext').onclick = () => { stopTimer(); hush(); openPlayer(index + 1); };
  }
  s.querySelector('#pPain').onclick = () => { if (T.running) pauseTimer(); hush(); painStop(e); };
  s.querySelector('#pParent').onclick = () => askPin('Bifează exercițiul fără timer (părinte)').then(ok => { if (!ok) return; markDone(e.id); logEvent('override', { what: 'exercise', ex: e.id, name: e.name }); toast('Bifat de părinte.'); finish(); });
  s.querySelector('#pVoice').onclick = ev => { state.voice = !state.voice; save(); ev.currentTarget.textContent = state.voice ? '🔊' : '🔇'; if (!state.voice) hush(); else { say('Vocea este pornită'); showVoiceNote(); } };
  if (state.voice) showVoiceNote();
  resetStep(T); drawTimer(); startAnim();
}
async function showVoiceNote() {
  const ok = await checkVoice(), n = $('#voiceNote'); if (!n) return;
  if (ok) { n.classList.add('hidden'); return; }
  n.classList.remove('hidden');
  n.innerHTML = isNative && TTS ? 'Vocea în română nu e instalată pe telefon. <a href="#" id="instVoice">Instalează vocea</a>' : 'Vocea nu este disponibilă aici.';
  const a = $('#instVoice'); if (a) a.onclick = ev => { ev.preventDefault(); TTS.openInstall().catch(() => {}); };
}
function resetStep(T) { const st = T.steps[T.i]; T.left = st && st.sec ? st.sec : 0; T.repElapsed = 0; T.lead = 0; }
function stopTimer() { if (timer) { clearInterval(timer.iv); timer.running = false; } keepAwake(false); }
function startTimer(silent) {
  const T = timer; if (!T) return;
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  const first = !T.started;
  T.running = true; T.started = true; T.last = Date.now(); keepAwake(true);
  if (first && T.steps[T.i] && T.steps[T.i].t === 'reps') T.lead = state.voice ? 4 : 1;
  clearInterval(T.iv); T.iv = setInterval(tick, 100);
  if (silent) { /* the step cue was already spoken */ }
  else if (!state.voice) beep(660, 120);
  else if (first) say((state.lang !== 'en' ? T.e.name + '. ' : '') + (T.prog.kind === 'stopwatch' ? 'Începe.' : stepCue(T, T.steps[T.i])));
  else say('Continuăm');
  drawTimer();
}
function pauseTimer() { const T = timer; T.running = false; clearInterval(T.iv); keepAwake(false); hush(); drawTimer(); }
function tick() {
  const T = timer; if (!T || !T.running) return;
  const now = Date.now(), dt = (now - T.last) / 1000; T.last = now;
  if (T.prog.kind === 'stopwatch') { T.elapsed += dt; return drawTimer(); }
  const st = T.steps[T.i];
  if (!st) return;
  if (st.t === 'reps') {
    // guided counting, in step with the moving drawing (after a short lead-in so the cue can be heard)
    if (T.lead > 0) { T.lead -= dt; return drawTimer(); }
    const before = Math.floor(T.repElapsed / T.period);
    T.repElapsed += dt;
    const after = Math.floor(T.repElapsed / T.period);
    if (after > before && after <= T.repTarget) {
      if (state.voice) say(after === T.repTarget ? `${after}. Seria gata.` : String(after)); else beep(after === T.repTarget ? 988 : 700, 90, 0.15);
      if (after === T.repTarget) setTimeout(() => { if (timer === T && T.running && T.steps[T.i] === st) nextStep(true, true); }, 900);
    }
    return drawTimer();
  }
  const before = Math.ceil(T.left);
  T.left -= dt;
  const after = Math.ceil(T.left);
  if (after !== before && after > 0) {
    if (state.voice && st.sec >= 10 && after <= 3) say(st.t === 'rest' ? (after === 3 ? 'Pregătește-te' : '') : String(after));
    else if (!state.voice && after <= 3) beep(880, 90, 0.15);
    if (state.voice && T.prog.kind === 'minutes' && after % 60 === 0 && after < st.sec) {
      const m = after / 60;
      if (m === 1) say('Încă un minut'); else if (m % 5 === 0) say(`Mai sunt ${roN(m, 'minute')}`);
    }
  }
  if (T.left <= 0) nextStep(true);
  drawTimer();
}
function nextStep(auto, quiet) {
  const T = timer; T.i++;
  if (T.i >= T.steps.length) {
    T.running = false; clearInterval(T.iv); T.finished = true; keepAwake(false);
    if (state.voice) setTimeout(() => say('Gata! Bravo! Apasă Gata ca să bifezi.'), quiet ? 1200 : 0);
    else { beep(988, 200); setTimeout(() => beep(1319, 350), 220); }
    buzz([200, 100, 200, 100, 400]);
    return drawTimer();
  }
  resetStep(T);
  const st = T.steps[T.i];
  if (st.t === 'reps') T.lead = state.voice ? 3.5 : 1;
  if (state.voice) { const c = stepCue(T, st); if (quiet) setTimeout(() => { if (timer === T && T.steps[T.i] === st) say(c); }, 1200); else say(c); }
  else if (auto || st.t !== 'reps') beep(st.t === 'rest' ? 523 : 1046, 260);
  buzz(st.t === 'rest' ? [120, 80, 120] : [300]);
  drawTimer();
}

/* ---------- moving drawing ---------- */
let animRaf = 0;
function stopAnim() { cancelAnimationFrame(animRaf); animRaf = 0; }
function startAnim() {
  const T = timer; if (!T || !T.motion) return;
  const M = T.motion; let lastT = performance.now(), v = 0, phase = 0;
  const wave = (x, plateau) => { x = x - Math.floor(x); let t = x < 0.5 ? x * 2 : 2 - 2 * x; t = Math.min(1, Math.max(0, (t - plateau / 2) / (1 - plateau))); return (1 - Math.cos(Math.PI * t)) / 2; };
  const frame = now => {
    if (timer !== T || !$('#tClock')) return;
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    const st = T.steps[T.i], ease = target => { v += (target - v) * Math.min(1, dt * 5); };
    if (T.finished) ease(0);
    else if (!T.started) { phase += dt / (M.mode === 'rep' ? M.period * 1.25 : 4); v = wave(phase, M.mode === 'rep' ? M.plateau : 0.45); }   // preview
    else if (!T.running) { /* paused: freeze */ }
    else if (st && st.t === 'reps' && T.lead > 0) ease(0);
    else if (st && st.t === 'reps') v = wave(T.repElapsed / T.period, M.plateau);
    else if (st && st.t === 'rest') ease(0);
    else if (M.mode === 'rep') { phase += dt / M.period; v = wave(phase, M.plateau); }
    else ease(1);
    M.set(v);
    animRaf = requestAnimationFrame(frame);
  };
  animRaf = requestAnimationFrame(frame);
}

function drawTimer() {
  const T = timer; if (!T || !$('#tClock')) return;
  const P = T.prog, st = T.steps[T.i];
  const ph = $('#tPhase'), cl = $('#tClock'), sp = $('#tStep'), rg = $('#tRing'), bt = $('#tBtns'), adj = $('#tAdj');
  let buttons = '';
  if (P.kind === 'stopwatch') {
    ph.className = 'phase work'; ph.textContent = 'Cronometru';
    cl.textContent = fmtClock(T.elapsed) + (T.elapsed < 60 ? ' s' : '');
    sp.textContent = 'Fă exercițiul după indicațiile de mai sus.';
    rg.style.width = '0';
    buttons = T.running ? `<button class="btn big" data-a="pause">⏸ Pauză</button>` : `<button class="btn acc big" data-a="start">▶ ${T.elapsed ? 'Continuă' : 'Pornește'}</button>`;
    if (T.elapsed) buttons += `<button class="btn ghost" data-a="reset">↺</button>`;
    adj.innerHTML = '';
  } else if (T.finished) {
    ph.className = 'phase'; ph.textContent = 'Terminat! 🎉';
    cl.textContent = '✓'; sp.textContent = 'Apasă „Gata” ca să bifezi exercițiul.';
    rg.style.width = '100%';
    buttons = `<button class="btn ghost" data-a="restart">↺ Încă o dată</button>`;
    adj.innerHTML = '';
  } else {
    const total = T.steps.length, workTotal = T.steps.filter(x => x.t !== 'rest').length;
    const workIdx = T.steps.slice(0, T.i + 1).filter(x => x.t !== 'rest').length;
    ph.className = 'phase ' + (st.t === 'rest' ? 'rest' : 'work');
    ph.textContent = st.label;
    if (st.t === 'reps') {
      const done = Math.min(T.repTarget, Math.floor(T.repElapsed / T.period));
      cl.textContent = T.running ? `${done} / ${T.repTarget}` : String(T.repTarget);
      sp.textContent = T.running ? `${P.what} · numărăm împreună` : `${P.what} · apasă ▶ și numărăm împreună`;
      rg.style.width = Math.round(100 * (workIdx - 1 + done / T.repTarget) / workTotal) + '%';
    } else { cl.textContent = fmtClock(T.left) + (T.left < 60 ? ' s' : ''); sp.textContent = `Pasul ${T.i + 1} din ${total}`; rg.style.width = Math.round(100 * (1 - T.left / st.sec)) + '%'; }
    if (st.t === 'reps') buttons = T.running ? `<button class="btn big" data-a="pause">⏸ Pauză</button>` : `<button class="btn acc big" data-a="start">▶ ${T.started ? 'Continuă' : 'Pornește'}</button>`;
    else if (st.t === 'rest') buttons = (T.running ? `<button class="btn big" data-a="pause">⏸</button>` : `<button class="btn acc big" data-a="start">▶</button>`);
    else buttons = T.running ? `<button class="btn big" data-a="pause">⏸ Pauză</button>` : `<button class="btn acc big" data-a="start">▶ ${T.started ? 'Continuă' : 'Pornește'}</button>`;
    if (T.started) buttons += `<button class="btn ghost" data-a="restart" aria-label="De la început">↺</button>`;
    // adjusters, only before starting
    let a = '';
    if (!T.started) {
      if (P.work != null) a += `<div class="adj"><span class="lbl">${P.kind === 'holds' ? 'Menținere' : 'Durată'}</span><button class="btn ghost" data-a="w-">−</button><b>${fmtClock(P.work)}${P.work < 60 ? ' s' : ' min'}</b><button class="btn ghost" data-a="w+">+</button></div>`;
      if (P.kind === 'repSets') a += `<div class="adj"><span class="lbl">Repetări</span><button class="btn ghost" data-a="n-">−</button><b>${T.repTarget}</b><button class="btn ghost" data-a="n+">+</button></div>`;
      if (P.rest) a += `<div class="adj"><span class="lbl">${P.kind === 'holds' ? 'Relaxare' : 'Pauză'}</span><button class="btn ghost" data-a="r-">−</button><b>${P.rest} s</b><button class="btn ghost" data-a="r+">+</button></div>`;
      if (P.workMax && P.workMax !== (P.work0 || P.work) && P.kind !== 'minutes') a += `<p class="mut small">Planul spune ${P.work0 || P.work}–${P.workMax} s.</p>`;
      if (P.kind === 'repSets' && /–/.test(P.reps)) a += `<p class="mut small">Planul spune ${P.reps} ${P.what}.</p>`;
    }
    adj.innerHTML = a;
  }
  bt.innerHTML = buttons;
  bt.querySelectorAll('[data-a]').forEach(b => b.onclick = () => timerAction(b.dataset.a));
  adj.querySelectorAll('[data-a]').forEach(b => b.onclick = () => timerAction(b.dataset.a));
  // "Gata" only once the whole exercise has run (no shortcut to finish faster than the plan)
  const pd = $('#pDone'), hint = $('#pDoneHint');
  if (pd && P.kind !== 'stopwatch') { pd.disabled = !T.finished; if (hint) hint.classList.toggle('hidden', T.finished); }
}
function timerAction(a) {
  const T = timer, P = T.prog;
  const stepW = P.kind === 'minutes' ? 60 : 5;
  if (a === 'start') startTimer();
  else if (a === 'pause') pauseTimer();
  else if (a === 'next') { const wasRunning = T.running; nextStep(false); if (!T.finished && (wasRunning || T.steps[T.i].t === 'rest') && !T.running) startTimer(true); }
  else if (a === 'reset') { T.elapsed = 0; T.started = false; pauseTimer(); }
  else if (a === 'restart') { stopTimer(); hush(); T.i = 0; T.finished = false; T.started = false; resetStep(T); drawTimer(); }
  else if (a === 'w-' || a === 'w+') {
    P.work = Math.max(P.work0 || stepW, P.work + (a === 'w+' ? stepW : -stepW));   // never below the plan's minimum
    T.steps = programSteps(P); resetStep(T); drawTimer();
  } else if (a === 'r-' || a === 'r+') {
    P.rest = Math.max(5, P.rest + (a === 'r+' ? 5 : -5));
    T.steps = programSteps(P); resetStep(T); drawTimer();
  } else if (a === 'n-' || a === 'n+') {
    T.repTarget = Math.max(P.repN || 1, T.repTarget + (a === 'n+' ? 1 : -1)); drawTimer();   // never below the plan's minimum
  }
}

/* ---------------- EVENTS, PIN, PAIN STOP ---------------- */
const needsTimer = e => buildProgram(e.doseSrc).kind !== 'stopwatch';
function logEvent(type, data = {}) {
  state.events = state.events || [];
  state.events.push(Object.assign({ t: Date.now(), date: todayStr(), type }, data));
  if (state.events.length > 1000) state.events = state.events.slice(-1000);
  save();
  if (window.onRehabEvent) try { window.onRehabEvent(state.events[state.events.length - 1]); } catch (e) {}
}
/* PIN overlay on top of everything (works over the session screen too). Resolves true for the right PIN. */
function askPin(title) {
  return new Promise(resolve => {
    const o = document.createElement('div');
    o.className = 'pinpad';
    o.innerHTML = `<div class="box stack"><h3>🔒 ${esc(title)}</h3><p class="mut small">Doar pentru părinte.</p>
      <input type="password" inputmode="numeric" maxlength="8" autocomplete="off" id="pinIn">
      <div class="row"><button class="btn pri" id="pinOk">OK</button><button class="btn ghost" id="pinNo">Renunță</button></div></div>`;
    document.body.appendChild(o);
    const inp = o.querySelector('#pinIn'), done = v => { o.remove(); resolve(v); };
    const check = () => { if (inp.value === state.pin) done(true); else { inp.value = ''; toast('PIN greșit.'); logEvent('pin_wrong', { where: title }); } };
    o.querySelector('#pinOk').onclick = check;
    inp.onkeydown = e => { if (e.key === 'Enter') check(); };
    o.querySelector('#pinNo').onclick = () => done(false);
    setTimeout(() => inp.focus(), 50);
  });
}
function painStop(e) {
  if (!confirm('Te oprești din cauza durerii? Exercițiul nu se bifează, iar părinții vor afla.')) return;
  logEvent('pain', { ex: e && e.id, name: e && e.name });
  if (activeSession()) endSession('pain');
  openSheet(`<h2>⛔ Oprește-te și odihnește-te</h2>
    <div class="box stack"><p>Pune piciorul sus și ține gheață 15–20 minute (înfășurată într-un prosop).</p>
    <p><b>Spune-le părinților</b> că te-a durut.</p></div>
    <div class="box" style="border:2px solid #b3261e"><p><b>⚠️ Sună medicul dacă:</b> ${esc(callDoctorRule())}</p></div>`, () => render());
}

/* ---------------- SESSIONS + PHONE LOCK ----------------
   Each enabled reminder time is a session. Exercises done several times a day are spread over the sessions.
   While a session runs, the phone is pinned to this app (Android screen pinning). It ends when every exercise
   of the session is done, with the pain stop, or with the parent PIN. */
const Lock = Plugins.SessionLock;
function sessionPlan() {
  const slots = state.reminders.sessions.filter(s => s.on).map(s => s.time).sort((a, b) => toMin(a) - toMin(b));
  const S = slots.length, out = slots.map((time, idx) => ({ time, idx, items: [] }));
  if (!S) return out;
  todaysExercises().filter(e => !isHourly(e) && needsTimer(e)).forEach(e => {
    const n = e.perDay, at = [];
    for (let k = 0; k < n; k++) at.push(Math.min(S - 1, Math.floor(k * S / n)));
    let cum = 0;
    out.forEach((sl, i) => { const c = at.filter(x => x === i).length; cum += c; if (c) sl.items.push({ e, need: cum }); });
  });
  return out;
}
const sessState = idx => ((dayLog(todayStr()).sessions || {})[idx]) || {};
function setSessState(idx, patch) { const d = dayLog(todayStr()); d.sessions = d.sessions || {}; d.sessions[idx] = Object.assign({}, d.sessions[idx], patch); save(); }
const itemDone = it => (dayLog(todayStr()).counts[it.e.id] || 0) >= it.need;
const sessionDone = sl => sl.items.every(itemDone);
function sessionWindowEnd(plan, i) { return i + 1 < plan.length ? toMin(plan[i + 1].time) : 24 * 60; }
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
/* the session to show: the one running now, else the earliest unfinished one whose time has come, else the next one */
function currentSession() {
  const P = sessionPlan(), n = nowMin();
  const a = P.find(sl => sessState(sl.idx).status === 'active');
  if (a) return a;
  return P.find(sl => sl.items.length && !sessionDone(sl) && !sessState(sl.idx).status && toMin(sl.time) <= n && n < sessionWindowEnd(P, sl.idx))
      || P.find(sl => sl.items.length && !sessionDone(sl) && !sessState(sl.idx).status && toMin(sl.time) > n) || null;
}
function activeSession() { return sessionPlan().find(sl => sessState(sl.idx).status === 'active') || null; }
function checkMissedSessions() {
  const P = sessionPlan(), n = nowMin();
  P.forEach(sl => {
    if (sl.items.length && !sessState(sl.idx).status && n >= sessionWindowEnd(P, sl.idx) && !sessionDone(sl)) {
      setSessState(sl.idx, { status: 'missed' }); logEvent('session_missed', { session: sl.time });
    }
  });
}
function sessionCardHtml() {
  if (!surgeryDate()) return '';
  checkMissedSessions();
  const sl = currentSession();
  if (!sl) {
    const P = sessionPlan();
    return P.length && P.every(s => !s.items.length || sessionDone(s) || sessState(s.idx).status) ? `<div class="box"><b>Sesiunile de azi s-au încheiat 🎉</b></div>` : '';
  }
  const left = sl.items.filter(it => !itemDone(it)).length, early = toMin(sl.time) > nowMin();
  return `<div class="banner"><b>${early ? 'Următoarea sesiune' : 'Sesiunea'} de la ${sl.time}</b>
    <p>${left} ${left === 1 ? 'exercițiu' : 'exerciții'}: ${sl.items.filter(it => !itemDone(it)).map(it => esc(it.e.name)).join(', ')}</p>
    <p class="mut small">În timpul sesiunii telefonul rămâne în această aplicație până termini.</p>
    <button class="btn pri big" id="sessBtn">▶ ${sessState(sl.idx).status === 'active' ? 'Continuă' : early ? 'Începe acum' : 'Începe'} sesiunea</button></div>`;
}
function wireSessionCard() { const b = $('#sessBtn'); if (b) b.onclick = startSession; }
async function lockPhone(on) {
  if (!isNative || !Lock) return false;
  try { if (on) await Lock.start(); else await Lock.stop(); return true; } catch (e) { return false; }
}
async function startSession() {
  const sl = currentSession(); if (!sl) return;
  if (sessState(sl.idx).status !== 'active') { setSessState(sl.idx, { status: 'active', startedAt: Date.now() }); logEvent('session_start', { session: sl.time }); }
  await lockPhone(true);
  openSessionSheet();
}
function endSession(how, extra) {
  const sl = activeSession(); if (!sl) return;
  setSessState(sl.idx, { status: how, endedAt: Date.now() });
  logEvent('session_' + how, Object.assign({ session: sl.time }, extra));
  lockPhone(false);
}
function openSessionSheet() {
  const sl = activeSession();
  if (!sl) { closeSheet(); render(); return; }
  if (sessionDone(sl)) {
    endSession('done');
    say('Sesiunea s-a terminat. Bravo!');
    openSheet(`<div class="player"><h2>🎉 Sesiune terminată!</h2><p>Bravo! Telefonul este din nou liber.</p></div>`, () => render());
    return;
  }
  const items = sl.items, list = items.map(it => it.e);
  const next = items.findIndex(it => !itemDone(it));
  const s = openSheet(`<h2>Sesiunea de la ${sl.time}</h2>
    <p class="mut small">${Lock && isNative ? '📌 Telefonul rămâne în aplicație până termini toate exercițiile.' : 'Termină toate exercițiile sesiunii.'}</p>
    <ul class="list">${items.map((it, i) => `<li class="row spread"><span>${itemDone(it) ? '✅' : i === next ? '▶️' : '⬜'} ${esc(it.e.name)}</span>${itemDone(it) ? '' : `<button class="btn ${i === next ? 'acc' : 'ghost'}" data-si="${i}">Start</button>`}</li>`).join('')}</ul>
    <button class="btn pri big" id="sessNext" style="width:100%;margin-top:12px">▶ ${esc(items[next].e.name)}</button>
    <div class="row spread" style="margin-top:18px"><button class="btn danger" id="sessPain">⛔ Mă doare – mă opresc</button><button class="btn ghost" id="sessParent">🔒 Părinte</button></div>`, null, { locked: true });
  s.querySelector('#sessNext').onclick = () => openPlayer(next, { list, session: true });
  s.querySelectorAll('[data-si]').forEach(b => b.onclick = () => openPlayer(+b.dataset.si, { list, session: true }));
  s.querySelector('#sessPain').onclick = () => painStop(null);
  s.querySelector('#sessParent').onclick = () => askPin('Oprește sesiunea (părinte)').then(ok => { if (!ok) return; endSession('override'); toast('Sesiunea a fost oprită de părinte.'); closeSheet(); render(); });
}
/* if the pinning was undone by hand during a session, note it and pin again */
let pinnedSeen = false, lastPinTry = 0;
async function watchLock() {
  const sl = activeSession(); if (!sl || !isNative || !Lock) { pinnedSeen = false; return; }
  try {
    const r = await Lock.status();
    if (r.state !== 'none') { pinnedSeen = true; return; }
    if (pinnedSeen) { pinnedSeen = false; logEvent('unpinned', { session: sl.time }); }
    if (Date.now() - lastPinTry > 30000) { lastPinTry = Date.now(); await lockPhone(true); }
  } catch (e) {}
}
setInterval(watchLock, 5000);
/* after a restart or when coming back: continue a running session, or make sure nothing stays pinned */
function resumeSession() {
  if (!state || !surgeryDate()) return;
  if (activeSession()) { lockPhone(true); if ($('#sheet').classList.contains('hidden')) openSessionSheet(); }
  else lockPhone(false);
}

/* ---------------- PROGRESS ---------------- */
function renderProgress(v) {
  const sd = surgeryDate(), t = todayStr(), lastWeek = Math.max(12, weekNo() );
  const st = streak();
  let html = `<div class="box"><div class="row spread"><div><div class="mut small">Zile complete la rând</div><div class="streak">${st} ${st === 1 ? 'zi' : 'zile'}</div></div><div style="font-size:42px">${st >= 7 ? '🏆' : st >= 3 ? '💪' : '🌱'}</div></div>
    <p class="mut small">${st ? 'Super, continuă tot așa!' : 'Fiecare zi contează. Azi e o zi bună de început.'}</p></div>`;
  html += `<div class="legend"><span><i class="full"></i>tot</span><span><i class="part"></i>parțial</span><span><i class="miss"></i>nimic</span><span><i class="future"></i>urmează</span></div>`;
  html += `<div class="box">`;
  for (let w = 1; w <= lastWeek; w++) {
    const start = addDays(sd, (w - 1) * 7);
    html += `<div class="week"><span class="wl">S${w}<br><span style="font-weight:400">${fmtShort(start)}</span></span>`;
    for (let k = 0; k < 7; k++) {
      const date = addDays(start, k), s = dayStatus(date);
      html += `<button class="day ${s}${date === t ? ' today' : ''}" data-day="${date}" aria-label="${fmtDate(date)}">${parseYmd(date).getDate()}</button>`;
    }
    html += `</div>`;
  }
  html += `</div>`;
  html += `<div class="box stack"><h3>Raport pentru kinetoterapeut</h3><p class="mut small">Trimite un rezumat și un tabel CSV cu exercițiile bifate (prin WhatsApp, e-mail etc.). Datele rămân pe telefon până când le trimiți tu.</p>
    <button class="btn pri" id="exportBtn">📤 Trimite raportul</button></div>`;
  v.innerHTML = html;
  v.querySelectorAll('[data-day]').forEach(b => b.onclick = () => showDay(b.dataset.day));
  $('#exportBtn').onclick = exportReport;
}
function showDay(date) {
  const d = state.log[date], s = dayStatus(date);
  let body = '';
  if (!d || !Object.keys(d.targets || {}).length) body = `<p class="mut">${s === 'future' ? 'Ziua nu a venit încă.' : s === 'none' ? 'Înainte de instalarea aplicației.' : 'Nimic bifat în această zi.'}</p>`;
  else body = `<ul class="list">${Object.keys(d.targets).map(id => { const c = d.counts[id] || 0, tg = d.targets[id]; return `<li class="row spread"><span>${esc((d.names || {})[id] || id)}</span><b style="color:${c >= tg ? 'var(--ok)' : 'var(--mut)'}">${c} / ${tg}</b></li>`; }).join('')}</ul>`;
  openSheet(`<h2>${RO_DAYS[parseYmd(date).getDay()]}, ${fmtDate(date)}</h2><p class="mut">Ziua ${dayNo(date)} · Săptămâna ${weekNo(date)}</p>${body}`);
}
function buildCsv() {
  const rows = [['data', 'ziua', 'saptamana', 'faza', 'exercitiu', 'facut', 'tinta']];
  Object.keys(state.log).sort().forEach(date => {
    const d = state.log[date];
    Object.keys(d.targets || {}).forEach(id => rows.push([date, dayNo(date), weekNo(date), (plan().phases[d.phase || 0] || {}).id || '', (d.names || {})[id] || id, d.counts[id] || 0, d.targets[id]]));
  });
  return rows.map(r => r.map(x => /[",;\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : x).join(',')).join('\n');
}
function buildSummary() {
  const P = plan(), from = state.installDate > surgeryDate() ? state.installDate : surgeryDate();
  let full = 0, part = 0, miss = 0;
  for (let d = from; d < todayStr(); d = addDays(d, 1)) { const s = dayStatus(d); if (s === 'full') full++; else if (s === 'part') part++; else if (s === 'miss') miss++; }
  let txt = `Raport recuperare – ${profile().patient || ''}\n${P.surgery || ''}\nOperație: ${fmtDate(surgeryDate())}${profile().surgeon ? ` (${profile().surgeon})` : ''}\n` +
    `Azi: ziua ${dayNo()} / săptămâna ${weekNo()}\nFaza confirmată: ${curPhase().title}\n` +
    `Zile încheiate: ${full} complete, ${part} parțiale, ${miss} fără exerciții (de la ${fmtDate(from)})\n\nUltimele 7 zile:\n`;
  for (let k = 7; k >= 1; k--) {
    const date = addDays(todayStr(), -k), d = state.log[date];
    if (!d || !Object.keys(d.targets || {}).length) { if (date >= from) txt += `${fmtShort(date)}: –\n`; continue; }
    txt += `${fmtShort(date)}: ` + Object.keys(d.targets).map(id => `${(d.names || {})[id] || id} ${d.counts[id] || 0}/${d.targets[id]}`).join('; ') + '\n';
  }
  const ov = Object.keys(state.overrides).filter(k => Object.keys(state.overrides[k]).length);
  if (ov.length) txt += `\nModificări față de plan: ${ov.join(', ')}\n`;
  return txt;
}
async function exportReport() {
  const text = buildSummary(), csv = buildCsv(), name = `tudor-recuperare-${todayStr()}.csv`;
  try {
    if (isNative && Plugins.Filesystem && Plugins.Share) {
      const r = await Plugins.Filesystem.writeFile({ path: name, data: csv, directory: 'CACHE', encoding: 'utf8' });
      await Plugins.Share.share({ title: `Raport recuperare ${profile().patient || ''}`.trim(), text, files: [r.uri], dialogTitle: 'Trimite raportul' });
      return;
    }
    if (navigator.share) { await navigator.share({ title: `Raport recuperare ${profile().patient || ''}`.trim(), text: text + '\n\n' + csv }); return; }
  } catch (e) { if (e && /cancel/i.test(String(e.message || e))) return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text + '\n\n' + csv], { type: 'text/plain' })); a.download = name.replace('.csv', '.txt'); a.click();
}

/* ---------------- CHECK-UPS ---------------- */
function ensureCheckups() {
  const offs = [12, 42, 90];   // fallback when the plan carries no dates: days after surgery
  if (!state.checkups && surgeryDate()) state.checkups = (rawPlan().checkups || []).map((c, i) => ({ when: c.when, date: c.approxDate ? c.approxDate.split('/')[0] : addDays(surgeryDate(), offs[i] || 90), checks: c.checks, done: false }));
  if (!state.checkups) state.checkups = [];
}
function renderCheckups(v) {
  ensureCheckups();
  v.innerHTML = `<h2>Controale la medic</h2><p class="mut small">Datele sunt aproximative – schimbă-le când aveți programarea exactă. Primești un memento în seara dinainte.</p>` +
    state.checkups.map((c, i) => `<div class="box stack">
      <div class="row spread"><h3>${esc(tr(c.when))}</h3><label class="row small"><input type="checkbox" data-cd="${i}" ${c.done ? 'checked' : ''}> făcut</label></div>
      <p>${esc(tr(c.checks))}</p>
      <div class="field"><label>Data</label><input type="date" value="${c.date}" data-cdate="${i}"></div>
      ${c.date >= todayStr() ? `<p class="mut small">Peste ${diffDays(todayStr(), c.date)} zile</p>` : ''}
    </div>`).join('');
  v.querySelectorAll('[data-cd]').forEach(x => x.onchange = () => { state.checkups[+x.dataset.cd].done = x.checked; save(); });
  v.querySelectorAll('[data-cdate]').forEach(x => x.onchange = () => { if (x.value) { state.checkups[+x.dataset.cdate].date = x.value; save(); scheduleAll(); render(); toast('Data controlului a fost salvată.'); } });
}

/* ---------------- INFO ---------------- */
const doctorIdx = () => rawPlan().globalRules.findIndex(r => /call the doctor/i.test(r));
const callDoctorRule = () => (plan().globalRules[doctorIdx()] || '').replace(/^(Call the doctor if|Sună medicul dacă):\s*/i, '');
function rulesHtml() {
  return `<ul class="list rules">${plan().globalRules.map((r, i) => `<li class="${i === doctorIdx() ? 'stop' : ''}">${esc(r)}</li>`).join('')}</ul>`;
}
function renderInfo(v) {
  const P = plan();
  v.innerHTML = `<div class="box stack"><h3>⚠️ Sună medicul dacă</h3><p><b>${esc(callDoctorRule())}</b></p></div>
    <h2>Reguli pentru toată recuperarea</h2><div class="box">${rulesHtml()}</div>
    <h2>Întoarcerea la alergare și sport</h2>
    <div class="box stack"><p class="mut small">Doar informativ. Nimic nu se deblochează automat – ${profile().surgeon ? 'decide ' + esc(profile().surgeon.replace(/^Univ\.-Prof\.\s*/, '').replace(/,.*/, '')) : 'decide chirurgul'}.</p>
      <p>${esc(P.returnToSportNote || '')}</p>
      <ul class="list">${(P.returnToRunningChecklist || []).map(x => `<li>☐ ${esc(x)}</li>`).join('')}</ul></div>
    <h2>Despre operație</h2>
    <div class="box small"><p><b>Pacient:</b> ${esc(profile().patient || '–')}</p><p><b>Operație:</b> ${esc(P.surgery || '–')}</p><p><b>Data:</b> ${surgeryDate() ? fmtDate(surgeryDate()) : '–'}</p><p><b>Chirurg:</b> ${esc(profile().surgeon || '–')}</p><p><b>Protocol din:</b> ${profile().protocolDate ? fmtDate(profile().protocolDate) : '–'}</p></div>
    <h2>Toate fazele</h2>` +
    P.phases.map((p, i) => `<details class="box"><summary>${esc(p.title)}${i === state.confirmedPhase ? ' · acum' : ''}</summary>
      <div class="pills">${p.limits.map((l, j) => `<span class="pill${j ? ' o' : ''}">${esc(l)}</span>`).join('')}</div><p class="mut small">${esc(p.goals)}</p>
      <ul class="list">${p.exercises.map(e => applyOv(e)).map(e => `<li><b>${esc(e.name)}</b> – ${esc(e.dose)}${e.hidden ? ' <i class="mut">(ascuns)</i>' : ''}</li>`).join('')}</ul>
      ${p.keepsPreviousPhaseExercises ? '<p class="mut small">+ toate exercițiile din faza anterioară</p>' : ''}</details>`).join('');
}
function showDoctorSheet() {
  openSheet(`<h2>⚠️ Sună medicul dacă</h2>
    <div class="box" style="border:2px solid #b3261e"><p style="font-size:18px"><b>${esc(callDoctorRule())}</b></p></div>
    <h2>Reguli</h2><div class="box">${rulesHtml()}</div>
    ${profile().surgeon ? `<p class="mut small">Chirurg: ${esc(profile().surgeon)}</p>` : ''}`);
}

/* ---------------- REMINDER SETTINGS ---------------- */
async function permStatus() {
  if (!isNative || !LN) return !('Notification' in window) ? 'web' : Notification.permission === 'granted' ? 'web-granted' : 'web-off';
  try { const p = await LN.checkPermissions(); return p.display; } catch (e) { return 'unknown'; }
}
async function exactStatus() {
  if (!isNative || !LN || !LN.checkExactNotificationSetting) return 'granted';
  try { const r = await LN.checkExactNotificationSetting(); return r.exact_alarm; } catch (e) { return 'unknown'; }
}
async function renderSettings(v) {
  const R = state.reminders, phase1 = curPhase().exercises.some(isHourly);
  const ps = await permStatus(), ex = await exactStatus();
  let html = `<h2>Mementouri</h2>`;
  if (ps.startsWith('web')) html += `<div class="banner small"><b>Versiunea din Chrome:</b> mementourile apar doar cât timp aplicația e deschisă sau lăsată în fundal (nu închisă din lista de aplicații). Pune și alarme pe ceasul telefonului la orele sesiunilor.
    ${ps === 'web-off' ? '<br><button class="btn pri" id="askPerm" style="margin-top:8px">Permite notificările</button>' : ''}</div>`;
  else if (ps !== 'granted') html += `<div class="banner"><b>Notificările sunt oprite.</b><p>Fără ele, aplicația nu îți poate aminti de exerciții.</p><button class="btn pri" id="askPerm">Permite notificările</button></div>`;
  if (ps === 'granted' && ex !== 'granted') html += `<div class="banner"><b>Mementourile pot întârzia.</b><p>Permite „alarme și mementouri” ca să sune exact la oră.</p><button class="btn pri" id="askExact">Deschide setarea</button></div>`;

  html += `<div class="box"><h3>Sesiuni de exerciții</h3><p class="mut small">Mesajul spune ce exerciții mai ai de făcut azi. Dacă le-ai făcut pe toate, nu mai sună.</p>
    ${R.sessions.map((s, i) => `<div class="toggle"><input type="time" value="${s.time}" data-st="${i}"><span class="row"><input type="checkbox" data-so="${i}" ${s.on ? 'checked' : ''} aria-label="Pornit"><button class="btn ghost" data-sd="${i}" aria-label="Șterge">🗑</button></span></div>`).join('')}
    <button class="btn ghost" id="addSess">+ Adaugă o oră</button></div>`;

  html += `<div class="box"><div class="toggle"><div><h3>Pompe de gleznă – din oră în oră</h3><p class="mut small">Doar în faza 1 („20 reps every hour awake”).${phase1 ? '' : ' <b>Acum nu se aplică.</b>'}</p></div><input type="checkbox" id="hrOn" ${R.hourly.on ? 'checked' : ''}></div>
    <div class="row"><label class="small">de la</label><input type="time" id="hrS" value="${R.hourly.start}"><label class="small">până la</label><input type="time" id="hrE" value="${R.hourly.end}"></div></div>`;

  html += `<div class="box"><div class="toggle"><div><h3>Ore de liniște</h3><p class="mut small">Niciun memento în acest interval.</p></div><input type="checkbox" id="qOn" ${R.quiet.on ? 'checked' : ''}></div>
    <div class="row"><label class="small">de la</label><input type="time" id="qS" value="${R.quiet.start}"><label class="small">până la</label><input type="time" id="qE" value="${R.quiet.end}"></div></div>`;

  html += `<div class="box"><div class="toggle"><div><h3>Control la medic</h3><p class="mut small">Memento cu o zi înainte, la 18:00.</p></div><input type="checkbox" id="cuOn" ${R.checkups ? 'checked' : ''}></div></div>`;

  html += `<div class="box stack"><button class="btn" id="testN">🔔 Testează (notificare în 5 secunde)</button>
    <div class="mut small" id="pendInfo"></div></div>
    <div class="box"><div class="toggle"><div><h3>Textul exercițiilor</h3><p class="mut small">Traducere în română sau textul original din plan (engleză), de ex. pentru kinetoterapeut.</p></div>
      <select id="langSel" style="width:auto"><option value="ro" ${state.lang !== 'en' ? 'selected' : ''}>Română</option><option value="en" ${state.lang === 'en' ? 'selected' : ''}>English</option></select></div></div>
    <div class="box"><button class="btn ghost" id="parentBtn">🔒 Setări părinte</button></div>
    ${updateBannerHtml()}
    <div class="box stack"><div class="row spread"><span>Versiunea aplicației: <b>${esc(LOCAL_VER.version)}</b></span><button class="btn ghost" id="updBtn">🔄 Caută actualizări</button></div></div>
    <p class="mut small">Datele rămân pe telefon. Dacă aplicația e legată de aplicația părintelui, progresul ajunge doar la părinte. Fără nume și fără date personale.</p>`;
  v.innerHTML = html;
  wireUpdateBanner();
  $('#updBtn').onclick = () => checkForUpdate(true);

  const ch = () => { save(); scheduleAll().then(updatePending); };
  v.querySelectorAll('[data-st]').forEach(x => x.onchange = () => { if (x.value) { R.sessions[+x.dataset.st].time = x.value; R.sessions.sort((a, b) => toMin(a.time) - toMin(b.time)); ch(); render(); } });
  v.querySelectorAll('[data-so]').forEach(x => x.onchange = () => { R.sessions[+x.dataset.so].on = x.checked; ch(); });
  v.querySelectorAll('[data-sd]').forEach(x => x.onclick = () => { R.sessions.splice(+x.dataset.sd, 1); ch(); render(); });
  $('#addSess').onclick = () => { R.sessions.push({ time: '20:00', on: true }); R.sessions.sort((a, b) => toMin(a.time) - toMin(b.time)); ch(); render(); };
  $('#hrOn').onchange = e => { R.hourly.on = e.target.checked; ch(); };
  $('#hrS').onchange = e => { if (e.target.value) { R.hourly.start = e.target.value; ch(); } };
  $('#hrE').onchange = e => { if (e.target.value) { R.hourly.end = e.target.value; ch(); } };
  $('#qOn').onchange = e => { R.quiet.on = e.target.checked; ch(); };
  $('#qS').onchange = e => { if (e.target.value) { R.quiet.start = e.target.value; ch(); } };
  $('#qE').onchange = e => { if (e.target.value) { R.quiet.end = e.target.value; ch(); } };
  $('#cuOn').onchange = e => { R.checkups = e.target.checked; ch(); };
  const ap = $('#askPerm'); if (ap) ap.onclick = async () => { if (isNative) { await LN.requestPermissions(); await scheduleAll(); } else await Notification.requestPermission(); render(); };
  const ae = $('#askExact'); if (ae) ae.onclick = async () => { try { await LN.changeExactNotificationSetting(); } catch (e) {} render(); };
  $('#testN').onclick = testNotification;
  $('#parentBtn').onclick = openParentGate;
  $('#langSel').onchange = e => { state.lang = e.target.value; save(); scheduleAll(); render(); toast(state.lang === 'en' ? 'Text original (engleză).' : 'Text în română.'); };
  updatePending();
}
async function updatePending() {
  const el = $('#pendInfo'); if (!el || !isNative || !LN) return;
  try {
    const p = await LN.getPending();
    const next = p.notifications.map(n => n.schedule && n.schedule.at ? new Date(n.schedule.at) : null).filter(Boolean).sort((a, b) => a - b)[0];
    el.textContent = `${p.notifications.length} mementouri programate` + (next ? ` · următorul: ${RO_DAYS[next.getDay()]} ${pad(next.getHours())}:${pad(next.getMinutes())}` : '');
  } catch (e) {}
}
async function testNotification() {
  if (!isNative) { if (await webNotify('🔔 Test', 'Așa arată mementourile.')) toast('Trimis.'); else toast('Notificările nu sunt permise în Chrome.'); return; }
  if (!isNative || !LN) { toast('Funcționează doar în aplicația de pe telefon.'); return; }
  const p = await LN.requestPermissions();
  if (p.display !== 'granted') { toast('Notificările nu sunt permise.'); return; }
  await LN.schedule({ notifications: [{ id: 999999, title: 'Test 🔔', body: 'Așa arată un memento. Atinge-l ca să deschizi aplicația.', channelId: 'rehab', schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true } }] });
  toast('Notificarea vine în 5 secunde.');
}

/* ---------------- NOTIFICATION SCHEDULING ---------------- */
const DAYS_AHEAD = 14;
function inQuiet(min) {
  const q = state.reminders.quiet; if (!q.on) return false;
  const s = toMin(q.start), e = toMin(q.end);
  return s <= e ? (min >= s && min < e) : (min >= s || min < e);
}
const lowerFirst = s => s.charAt(0).toLowerCase() + s.slice(1);
let scheduling = Promise.resolve();
function scheduleAll() { scheduling = scheduling.then(doSchedule, doSchedule); return scheduling; }
async function doSchedule() {
  if (!isNative || !LN || !surgeryDate()) return;
  try {
    const perm = await LN.checkPermissions();
    if (perm.display !== 'granted') return;
    const pend = await LN.getPending();
    if (pend.notifications.length) await LN.cancel({ notifications: pend.notifications.map(n => ({ id: n.id })) });

    const R = state.reminders, now = Date.now(), list = [], t = todayStr();
    const ex = todaysExercises();
    // hourly nudge only while the confirmed phase itself lists the hourly exercise (phase 1)
    const pump = curPhase().exercises.some(isHourly) ? ex.find(isHourly) : null;
    const regular = ex.filter(e => !(pump && R.hourly.on && e.id === pump.id));
    const todayCounts = dayLog(t).counts;
    const at = (date, hm) => { const d = parseYmd(date); const [h, m] = hm.split(':').map(Number); d.setHours(h, m, 0, 0); return d; };

    for (let k = 0; k < DAYS_AHEAD; k++) {
      const date = addDays(t, k);
      R.sessions.forEach((s, si) => {
        if (!s.on || inQuiet(toMin(s.time))) return;
        const when = at(date, s.time); if (when.getTime() <= now + 30000) return;
        const todo = k === 0 ? regular.filter(e => (todayCounts[e.id] || 0) < e.perDay) : regular;
        if (!todo.length) return;
        list.push({ id: k * 1000 + si + 1, title: `Timpul pentru exerciții 💪`, body: 'E timpul pentru: ' + todo.map(e => lowerFirst(e.name)).join(', '), channelId: 'rehab', schedule: { at: when, allowWhileIdle: true }, extra: { go: 'today' } });
      });
      if (pump && R.hourly.on) {
        for (let m = toMin(R.hourly.start); m <= toMin(R.hourly.end); m += 60) {
          if (inQuiet(m) || R.sessions.some(s => s.on && Math.abs(toMin(s.time) - m) < 20)) continue;
          const when = at(date, `${pad(Math.floor(m / 60))}:${pad(m % 60)}`); if (when.getTime() <= now + 30000) continue;
          list.push({ id: k * 1000 + 100 + Math.floor(m / 60), title: `${pump.name} 🦶`, body: `${pump.dose}. ${pump.cue}`, channelId: 'rehab', schedule: { at: when, allowWhileIdle: true }, extra: { go: 'today' } });
        }
      }
    }
    if (R.checkups) {
      ensureCheckups();
      state.checkups.forEach((c, i) => {
        if (c.done) return;
        const when = at(addDays(c.date, -1), '18:00');
        if (when.getTime() > now) list.push({ id: 900000 + i, title: '🩺 Mâine: control la medic', body: `${tr(c.when)}: ${tr(c.checks)}`, channelId: 'rehab', schedule: { at: when, allowWhileIdle: true }, extra: { go: 'checkups' } });
      });
    }
    // safety net: if the app is not opened for ~12 days the plan above runs out
    list.push({ id: 950000, title: 'Deschide aplicația de recuperare', body: 'Ca mementourile să continue, deschide aplicația o dată.', channelId: 'rehab', schedule: { at: at(addDays(t, DAYS_AHEAD - 2), '19:00'), allowWhileIdle: true } });

    for (let i = 0; i < list.length; i += 100) await LN.schedule({ notifications: list.slice(i, i + 100) });
  } catch (e) { console.error('schedule failed', e); }
}
async function initNative() {
  if (!isNative || !LN) return;
  try {
    await LN.createChannel({ id: 'rehab', name: 'Exerciții', description: 'Mementouri pentru exerciții și controale', importance: 5, visibility: 1, vibration: true });
  } catch (e) {}
  LN.addListener('localNotificationActionPerformed', a => {
    const go = (a.notification && a.notification.extra && a.notification.extra.go) || 'today';
    closeSheet(); switchTab(go === 'checkups' ? 'checkups' : 'today');
  });
  if (Plugins.App) Plugins.App.addListener('resume', () => { if (!timer || !timer.running) render(); scheduleAll(); });
  let p = await LN.checkPermissions();
  if (p.display !== 'granted') p = await LN.requestPermissions();
  await scheduleAll();
}

/* ---------------- PARENT / PHYSIO ---------------- */
function openParentGate() {
  const s = openSheet(`<h2>🔒 Părinte / kinetoterapeut</h2><p class="mut">Introdu codul PIN (implicit 0000).</p>
    <div class="field"><input type="password" inputmode="numeric" id="pin" autocomplete="off" maxlength="8"></div>
    <button class="btn pri" id="pinOk">Intră</button>`);
  const go = () => { if (s.querySelector('#pin').value === state.pin) openParent(); else toast('PIN greșit.'); };
  s.querySelector('#pinOk').onclick = go;
  s.querySelector('#pin').onkeydown = e => { if (e.key === 'Enter') go(); };
  setTimeout(() => s.querySelector('#pin').focus(), 50);
}
function openParent() {
  const P = plan(), ph = P.phases;
  const s = openSheet(`<h2>Părinte / kinetoterapeut</h2>
    ${linkSectionHtml()}
    <div class="box stack"><h3>Faza curentă</h3><p><b>${esc(curPhase().title)}</b></p>
      <p class="mut small">După calendar ar fi: ${esc(ph[duePhaseIndex()].title)}</p>
      <div class="row"><button class="btn" id="phPrev" ${state.confirmedPhase ? '' : 'disabled'}>← Faza anterioară</button><button class="btn pri" id="phNext" ${state.confirmedPhase < ph.length - 1 ? '' : 'disabled'}>Faza următoare →</button></div>
      <details><summary>Istoric</summary><ul class="list small">${state.phaseHistory.map(h => `<li>${fmtDate(h.date)}: ${esc((ph[h.phase] || {}).title || h.phase)}</li>`).join('')}</ul></details></div>
    <div class="box stack"><h3>Date personale</h3><p class="mut small">Rămân doar pe acest telefon.</p>
      <div class="field"><label>Data operației</label><input type="date" id="sDate" value="${surgeryDate() || ''}"></div>
      <div class="field"><label>Nume</label><input id="pfName" value="${esc(profile().patient || '')}"></div>
      <div class="field"><label>Chirurg</label><input id="pfSurgeon" value="${esc(profile().surgeon || '')}"></div>
      <div class="field"><label>Data protocolului</label><input type="date" id="pfProto" value="${profile().protocolDate || ''}"></div>
      <button class="btn" id="pfSave">Salvează datele</button></div>
    <div class="box stack"><h3>Exerciții</h3><p class="mut small">Poți schimba doza sau indicația, poți ascunde un exercițiu sau schimba de câte ori pe zi se bifează. Lasă gol ca să revii la textul din plan.</p>
      ${ph.map(p => `<details><summary>${esc(p.title)}</summary>${p.exercises.map(e => { const o = state.overrides[e.id] || {}; return `<div class="box" data-ex="${esc(e.id)}">
        <div class="toggle"><b>${esc(e.name)}</b><label class="row small"><input type="checkbox" data-k="hidden" ${o.hidden ? 'checked' : ''}> ascuns</label></div>
        <div class="field"><label>Doză (plan: ${esc(e.dose)}${e.doseEn !== e.dose ? ` · EN: ${esc(e.doseEn)}` : ''})</label><input data-k="dose" value="${esc(o.dose || '')}" placeholder="${esc(e.dose)}"></div>
        <div class="field"><label>Indicație</label><textarea data-k="cue" rows="2" placeholder="${esc(e.cue)}">${esc(o.cue || '')}</textarea></div>
        <div class="field"><label>Bife pe zi (implicit ${defaultPerDay(o.dose || e.dose)})</label><input type="number" min="1" max="20" data-k="perDay" value="${o.perDay || ''}" placeholder="${defaultPerDay(o.dose || e.dose)}"></div>
      </div>`; }).join('')}</details>`).join('')}
      <button class="btn pri" id="saveEx">Salvează exercițiile</button></div>
    <div class="box stack"><h3>Plan actualizat (JSON)</h3><p class="mut small">Importă un fișier exercises.json nou, de la kinetoterapeut. ${state.customPlan ? '<b>Acum se folosește un plan importat.</b>' : 'Acum se folosește planul inclus în aplicație.'}</p>
      <input type="file" id="impFile" accept=".json,application/json">
      ${state.customPlan ? '<button class="btn ghost" id="impReset">Revino la planul inclus</button>' : ''}</div>
    <div class="box stack"><h3>Schimbă PIN-ul</h3><div class="row"><input type="password" inputmode="numeric" id="newPin" maxlength="8" style="width:140px" placeholder="PIN nou"><button class="btn" id="savePin">Salvează</button></div></div>
    <div class="box stack"><h3>Resetare</h3><button class="btn danger" id="resetAll">Șterge toate datele</button></div>`, () => render());

  wireLinkSection(s);
  s.querySelector('#phNext').onclick = () => { if (confirm(`Treci la ${ph[state.confirmedPhase + 1].title}?`)) { setPhase(state.confirmedPhase + 1); openParent(); } };
  s.querySelector('#phPrev').onclick = () => { if (confirm(`Înapoi la ${ph[state.confirmedPhase - 1].title}?`)) { setPhase(state.confirmedPhase - 1); openParent(); } };
  s.querySelector('#sDate').onchange = e => { if (e.target.value) { state.surgeryDate = e.target.value; ensureCheckups(); save(); scheduleAll(); renderHeader(); toast('Data salvată.'); } };
  s.querySelector('#pfSave').onclick = () => { state.profile = { patient: s.querySelector('#pfName').value.trim(), surgeon: s.querySelector('#pfSurgeon').value.trim(), protocolDate: s.querySelector('#pfProto').value }; save(); toast('Datele au fost salvate.'); };
  s.querySelector('#saveEx').onclick = () => {
    s.querySelectorAll('[data-ex]').forEach(box => {
      const id = box.dataset.ex, o = {};
      const hid = box.querySelector('[data-k=hidden]').checked, dose = box.querySelector('[data-k=dose]').value.trim(),
        cue = box.querySelector('[data-k=cue]').value.trim(), pd = parseInt(box.querySelector('[data-k=perDay]').value, 10);
      if (hid) o.hidden = true; if (dose) o.dose = dose; if (cue) o.cue = cue; if (pd > 0) o.perDay = pd;
      if (Object.keys(o).length) state.overrides[id] = o; else delete state.overrides[id];
    });
    save(); scheduleAll(); toast('Exercițiile au fost salvate.');
  };
  s.querySelector('#impFile').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(r.result);
        const okPh = Array.isArray(j.phases) && j.phases.length && j.phases.every(p => p.id && p.title && Array.isArray(p.weeks) && Array.isArray(p.limits) && Array.isArray(p.exercises) && p.exercises.every(x => x.id && x.name && x.dose && x.cue));
        if (!okPh || !Array.isArray(j.globalRules)) throw new Error('format');
        if (!confirm(`Importi planul cu ${j.phases.length} faze? Faza confirmată rămâne ${Math.min(state.confirmedPhase + 1, j.phases.length)}.`)) return;
        state.customPlan = j; state.confirmedPhase = Math.min(state.confirmedPhase, j.phases.length - 1);
        if (!j.checkups) j.checkups = BASE_PLAN.checkups;
        _tp = null;
        save(); scheduleAll(); toast('Planul nou a fost importat.'); openParent();
      } catch (err) { toast('Fișierul nu este un plan valid.'); }
    };
    r.readAsText(f);
  };
  const ir = s.querySelector('#impReset'); if (ir) ir.onclick = () => { if (confirm('Revii la planul inclus în aplicație?')) { state.customPlan = null; state.confirmedPhase = Math.min(state.confirmedPhase, BASE_PLAN.phases.length - 1); save(); scheduleAll(); openParent(); } };
  s.querySelector('#savePin').onclick = () => { const v = s.querySelector('#newPin').value.trim(); if (/^\d{4,8}$/.test(v)) { state.pin = v; save(); toast('PIN schimbat.'); } else toast('PIN-ul trebuie să aibă 4–8 cifre.'); };
  s.querySelector('#resetAll').onclick = () => { if (confirm('Sigur ștergi tot progresul și setările? Nu se poate anula.')) { localStorage.removeItem(STORE_KEY); state = defaultState(); save(); scheduleAll(); closeSheet(); toast('Datele au fost șterse.'); } };
}

/* ---------------- link with the parent app (Firebase Realtime Database, REST) ----------------
   state.link = { db: 'https://<project>.firebasedatabase.app', fid: '<secret family id>' }, set by pasting the code
   the parent app shows. Only this phone and the parent's phone know the family id. Sent: a summary of today
   (no name, no dates of birth/surgery) and the events (session started/done/missed, pain stop, unpinned,
   wrong PIN, parent overrides). Received: commands from the parent (unlock the session, change phase, new PIN). */
const linkUrl = p => state.link && `${state.link.db}/families/${state.link.fid}/${p}.json`;
async function cloud(method, path, body) {
  const r = await fetch(linkUrl(path), { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
function parseLinkCode(code) {
  const m = String(code).trim().match(/^(?:https:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:firebasedatabase\.app|firebaseio\.com))\/([A-Za-z0-9]{22,})$/);
  return m ? { db: 'https://' + m[1], fid: m[2] } : null;
}
function statusSummary() {
  const ex = surgeryDate() ? todaysExercises() : [], d = dayLog(todayStr());
  const P = surgeryDate() ? sessionPlan() : [];
  return {
    at: Date.now(), date: todayStr(), version: LOCAL_VER.version, appOpen: !document.hidden,
    phase: state.confirmedPhase, phaseTitle: surgeryDate() ? curPhase().title : '', week: surgeryDate() ? weekNo() : 0,
    streak: surgeryDate() ? streak() : 0,
    exercises: ex.map(e => ({ name: e.name, done: d.counts[e.id] || 0, perDay: e.perDay, hourly: isHourly(e) })),
    sessions: P.map(sl => ({ time: sl.time, status: sessState(sl.idx).status || (sl.items.length && sessionDone(sl) ? 'done' : ''), left: sl.items.filter(it => !itemDone(it)).length, total: sl.items.length })),
    pinned: pinnedSeen
  };
}
let syncBusy = false, lastStatusPush = 0;
async function syncNow() {
  if (!state.link || syncBusy || !navigator.onLine) return;
  syncBusy = true;
  try {
    state.outbox = state.outbox || [];
    while (state.outbox.length) { await cloud('POST', 'events', state.outbox[0]); state.outbox.shift(); save(); }
    await cloud('PUT', 'status', statusSummary()); lastStatusPush = Date.now();
    const cmds = await cloud('GET', 'commands');
    for (const [id, c] of Object.entries(cmds || {})) {
      await cloud('DELETE', 'commands/' + id);
      applyCommand(c);
    }
  } catch (e) { /* offline or not reachable: try again later */ }
  finally { syncBusy = false; if ((state.outbox || []).length) setTimeout(syncNow, 1000); }
}
function applyCommand(c) {
  if (!c || !c.type) return;
  if (c.type === 'unlock') {
    if (activeSession()) { endSession('override', { remote: true }); if ($('#sheet').dataset.locked || !$('#sheet').classList.contains('hidden')) { stopTimer(); closeSheet(); } render(); toast('Sesiunea a fost deblocată de părinte.'); }
    else lockPhone(false);
  } else if (c.type === 'setPhase' && Number.isInteger(c.phase)) {
    if (c.phase >= 0 && c.phase < plan().phases.length) { setPhase(c.phase); toast('Părintele a schimbat faza: ' + curPhase().title); }
  } else if (c.type === 'setPin' && /^\d{4,8}$/.test(c.pin || '')) { state.pin = c.pin; save(); }
  logEvent('command_done', { cmd: c.type });
}
window.onRehabEvent = ev => { if (!state.link) return; state.outbox = state.outbox || []; state.outbox.push(ev); if (state.outbox.length > 300) state.outbox = state.outbox.slice(-300); save(); syncNow(); };
setInterval(() => { if (!state || !state.link) return; if (activeSession() || Date.now() - lastStatusPush > 60000) syncNow(); }, 10000);
document.addEventListener('visibilitychange', () => { if (state && state.link) syncNow(); });
function linkSectionHtml() {
  return `<div class="box stack"><h3>📱 Aplicația părintelui</h3>
    ${state.link ? `<p>✅ Legat. Părintele vede progresul și alertele.</p><button class="btn ghost" id="unlinkBtn">Desfă legătura</button>`
      : `<p class="mut small">În aplicația părintelui apasă „🔗 Codul de legătură”, trimite codul pe acest telefon și lipește-l aici.</p>
         <div class="field"><input id="linkCode" placeholder="cod de legătură" autocomplete="off" autocapitalize="off"></div><button class="btn pri" id="linkBtn">Leagă</button>`}</div>`;
}
function wireLinkSection(s) {
  const lb = s.querySelector('#linkBtn');
  if (lb) lb.onclick = async () => {
    const l = parseLinkCode(s.querySelector('#linkCode').value);
    if (!l) { toast('Codul nu este valid.'); return; }
    state.link = l; save();
    try { await cloud('PUT', 'status', statusSummary()); logEvent('linked'); toast('Telefonul a fost legat.'); openParent(); }
    catch (e) { state.link = null; save(); toast('Nu mă pot conecta. Verifică internetul și codul.'); }
  };
  const ub = s.querySelector('#unlinkBtn');
  if (ub) ub.onclick = () => { if (confirm('Desfaci legătura cu telefonul părintelui?')) { logEvent('unlinked'); syncNow().then(() => { state.link = null; state.outbox = []; save(); openParent(); }); } };
}

/* ---------------- web version (Chrome, "Add to home screen") ----------------
   No native reminders there: while the page is alive (open or in the background) it checks every 30 s and shows
   the session reminders itself. Also keeps a copy for offline use (sw.js). */
async function webNotify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  try { const reg = await navigator.serviceWorker.ready; await reg.showNotification(title, { body, icon: 'icon-192.png', badge: 'icon-192.png', tag: title, renotify: true }); return true; }
  catch (e) { try { new Notification(title, { body }); return true; } catch (e2) { return false; } }
}
function webReminderTick() {
  if (isNative || !state || !surgeryDate() || !('Notification' in window) || Notification.permission !== 'granted') return;
  const t = todayStr(), n = nowMin(); state.webNotified = state.webNotified || {};
  Object.keys(state.webNotified).forEach(k => { if (!k.startsWith(t)) delete state.webNotified[k]; });
  sessionPlan().forEach(sl => {
    const key = t + '|' + sl.time, m = toMin(sl.time);
    if (!sl.items.length || sessionDone(sl) || sessState(sl.idx).status || state.webNotified[key] || n < m || n > m + 30) return;
    if (inQuiet(m)) return;
    state.webNotified[key] = 1; save();
    webNotify('Exerciții – sesiunea de la ' + sl.time, sl.items.filter(it => !itemDone(it)).map(it => it.e.name).join(', '));
  });
}
if (!isNative) {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  setInterval(webReminderTick, 30000);
}

/* ---------------- app updates (over the air) ----------------
   www/version.json says which version this bundle is and where to look for newer ones (a GitHub release).
   A newer bundle is downloaded in the background and used from the next start. If a new bundle fails to
   start (notifyAppReady never called), the updater plugin goes back to the previous one by itself.
   Only the update check and download touch the internet; nothing is sent. */
const Updater = Plugins.CapacitorUpdater;
let LOCAL_VER = { version: '0' }, pendingUpdate = null;
const verCmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
async function getJson(url) {
  if (isNative && Plugins.CapacitorHttp) {
    const r = await Plugins.CapacitorHttp.get({ url, headers: { 'Cache-Control': 'no-cache' }, responseType: 'text' });
    if (r.status < 200 || r.status >= 300) throw new Error('HTTP ' + r.status);
    return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
  }
  const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json();
}
async function checkForUpdate(manual) {
  if (!isNative || !Updater || !LOCAL_VER.manifest) { if (manual) toast('Actualizările funcționează doar în aplicația de pe telefon.'); return; }
  if (!manual && Date.now() - (state.lastUpdateCheck || 0) < 3 * 3600 * 1000) return;
  state.lastUpdateCheck = Date.now(); save();
  try {
    const m = await getJson(LOCAL_VER.manifest + '?t=' + Date.now());
    if (!m.version || verCmp(m.version, LOCAL_VER.version) <= 0) { if (manual) toast(`Ai deja ultima versiune (${LOCAL_VER.version}).`); return; }
    const info = Plugins.App ? await Plugins.App.getInfo() : { build: '0' };
    if (m.minNative && +info.build < +m.minNative) {
      state.needsApk = m.version; save(); render();
      if (manual) toast('Versiunea nouă trebuie instalată din fișierul APK.');
      return;
    }
    let bundle = ((await Updater.list()).bundles || []).find(b => b.version === m.version && b.status === 'success');
    if (!bundle) { if (manual) toast('Se descarcă actualizarea…'); bundle = await Updater.download({ url: m.url, version: m.version, checksum: m.checksum }); }
    await Updater.next({ id: bundle.id });
    pendingUpdate = { id: bundle.id, version: m.version, notes: m.notes || '' };
    if (tab === 'today' || tab === 'settings') render();
    if (manual) toast(`Versiunea ${m.version} este gata.`);
  } catch (e) {
    console.warn('update check failed', e);
    if (manual) toast('Nu am putut verifica actualizările (internet?).');
  }
}
async function applyUpdateNow() {
  if (!pendingUpdate || (timer && timer.running)) return;
  try { await Updater.set({ id: pendingUpdate.id }); } catch (e) { toast('Actualizarea se aplică la următoarea pornire.'); }
}
function updateBannerHtml() {
  if (pendingUpdate) return `<div class="banner"><b>Versiune nouă: ${esc(pendingUpdate.version)}</b>${pendingUpdate.notes ? `<p class="small">${esc(pendingUpdate.notes)}</p>` : ''}<p class="mut small">Se aplică singură la următoarea pornire, sau acum:</p><button class="btn pri" id="applyUpd">Actualizează acum</button></div>`;
  if (state.needsApk && verCmp(state.needsApk, LOCAL_VER.version) > 0) return `<div class="banner small"><b>Versiunea ${esc(state.needsApk)} are nevoie de o instalare nouă</b> (fișierul APK din depozitul privat GitHub). Progresul se păstrează.</div>`;
  return '';
}
function wireUpdateBanner() { const b = $('#applyUpd'); if (b) b.onclick = applyUpdateNow; }

/* ---------------- shell ---------------- */
function switchTab(t) {
  tab = t;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  render(); window.scrollTo(0, 0);
}
function render() {
  renderHeader();
  const v = $('#view');
  if (!surgeryDate() && tab !== 'settings' && tab !== 'info') renderToday(v);   // shows the one-time setup
  else if (tab === 'today') renderToday(v);
  else if (tab === 'progress') renderProgress(v);
  else if (tab === 'checkups') renderCheckups(v);
  else if (tab === 'info') renderInfo(v);
  else if (tab === 'settings') renderSettings(v);
}
let lastDay = null;
setInterval(() => { const t = todayStr(); if (lastDay && t !== lastDay) { if (!activeSession()) { lockPhone(false); if ($('#sheet').dataset.locked) closeSheet(); } if ((!timer || !timer.running) && $('#sheet').classList.contains('hidden')) { render(); scheduleAll(); } } lastDay = t; }, 60000);

async function boot() {
  try { BASE_PLAN = await (await fetch('exercises.json', { cache: 'no-store' })).json(); }
  catch (e) { $('#view').innerHTML = '<p>Nu pot încărca planul (exercises.json).</p>'; return; }
  try { RO = (await (await fetch('exercises.ro.json', { cache: 'no-store' })).json()).strings || {}; } catch (e) { RO = {}; }
  try { LOCAL_VER = await (await fetch('version.json', { cache: 'no-store' })).json(); } catch (e) {}
  state = load();
  // first run on a phone: take the personal details from the plan bundled in the APK; from then on they live only here
  if (!state.profile) state.profile = { patient: BASE_PLAN.patient || '', surgeon: BASE_PLAN.surgeon || '', protocolDate: BASE_PLAN.protocolDate || '' };
  if (!state.surgeryDate && BASE_PLAN.surgeryDate) state.surgeryDate = BASE_PLAN.surgeryDate;
  ensureCheckups(); save();
  lastDay = todayStr();
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
  $('#warnBtn').onclick = showDoctorSheet;
  if (Plugins.App) Plugins.App.addListener('backButton', () => { if ($('.pinpad')) return; if ($('#sheet').dataset.locked) return; if (!$('#sheet').classList.contains('hidden')) closeSheet(); else if (tab !== 'today') switchTab('today'); else Plugins.App.minimizeApp && Plugins.App.minimizeApp(); });
  render();
  // this bundle started fine: tell the updater, so it does not roll back to the previous version
  if (isNative && Updater) Updater.notifyAppReady().catch(() => {});
  initNative();
  if (Plugins.App) Plugins.App.addListener('resume', () => { checkForUpdate(false); resumeSession(); });
  resumeSession();
  setTimeout(() => checkForUpdate(false), 4000);
}
boot();
// exposed for testing in the browser console only
window.__rehab = { buildProgram, programSteps, defaultPerDay, state: () => state, timer: () => timer, drawTimer, sessionPlan, markDone, openSessionSheet };
})();
