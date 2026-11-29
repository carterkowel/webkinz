// Replays real games through the live camera helper and checks it kept up with them.
//   node site/test_replay.js            (add "v" to print each game's timeline)
// test_data/*.jsonl.gz are the camera readings (jbf-camera.js output, 6 a second) of screen recordings of the
// helper in use, sideways and upright. Only the numbers are kept, no pictures. What the game actually showed
// comes from the same readings, looking at the whole game at once (which the live helper can't): a box was scored
// from the first moment it reads filled most of the time from then on. Then two moments that once went wrong.
const fs = require('fs'), path = require('path'), zlib = require('zlib');

let T = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => T }, configurable: true });
globalThis.HTMLElement = class { attachShadow() { return { innerHTML: '', querySelector: () => null }; } };
let Advisor = null;
globalThis.customElements = { get: () => undefined, define: (n, c) => { Advisor = c; } };
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
globalThis.window = globalThis;
globalThis.BerryEngine = require(path.join(__dirname, 'src', 'jbf-engine.js'));
require(process.env.ADVISOR || path.join(__dirname, 'src', 'jbf-advisor.js'));
Object.assign(Advisor.prototype, { render() {}, renderLive() {}, renderProgress() {} });
const BOX = ['Jumbleberry', 'Sugarberry', 'Pickleberry', 'Moonberry', 'Basket of 3', 'Basket of 4', 'Basket of 5', 'Mixed Basket', 'Free Roll'];

const GAMES = [
  { file: 'sideways-1', boxes: 8 },
  // upright, the camera rarely sees Jumbleberry's and Sugarberry's numbers; the SCORE shows when they were scored (36->40, 40->44)
  { file: 'upright', boxes: 8, fix: { 0: 68.5, 1: 94 } },
  { file: 'sideways-2', boxes: 8 },
  { file: 'sideways-3', boxes: 8 },
  { file: 'sideways-4', boxes: 8 },
];
const load = (file) => zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'test_data', file + '.jsonl.gz'))).toString().trim().split('\n').map((l) => JSON.parse(l));
const fresh = () => { for (const k in store) delete store[k]; const a = new Advisor(); a.s.goal = 'avg'; a.liveOn = true; a.liveReset(); return a; };
const verbose = process.argv[2] === 'v';
let failed = false;

for (const game of GAMES) {
  const rows = load(game.file);
  const n = rows.length, cellAt = (i, c) => (rows[i].r.board ? rows[i].r.board.cells[c] : null);
  // when each box was scored: it reads filled then, mostly filled over the next 10 s, and at least half the time from then on
  const filledFrom = Array(9).fill(Infinity);
  for (let c = 0; c < 9; c++) {
    let tr = 0, all = 0;
    const after = Array(n), trAfter = Array(n);
    for (let i = n - 1; i >= 0; i--) { const v = cellAt(i, c); if (v !== null) { all++; if (v) tr++; } after[i] = all >= 6 ? tr / all : null; trAfter[i] = tr; }
    const soon = (i) => { let t = 0, a = 0; for (let k = i; k < n && rows[k].t < rows[i].t + 10; k++) { const v = cellAt(k, c); if (v !== null) { a++; if (v) t++; } } return a >= 6 ? t / a : 0; };
    for (let i = 0; i < n; i++) if (cellAt(i, c) === true && after[i] !== null && after[i] >= 0.5 && trAfter[i] >= 10 && soon(i) >= 0.6) { filledFrom[c] = rows[i].t; break; }
  }
  Object.entries(game.fix || {}).forEach(([c, t]) => { filledFrom[+c] = t; });
  const truthMask = (t) => filledFrom.reduce((m, f, c) => (f <= t ? m | (1 << c) : m), 0);

  const a = fresh();
  let judged = 0, wrong = 0, run = 0, longest = 0, lastChange = -99, prevTruth = 0;
  const log = [];
  let pm = -1;
  rows.forEach((x) => {
    T = 1000 + x.t * 1000;
    a.liveFrame(x.r, false);
    const tm = truthMask(x.t);
    if (tm !== prevTruth) { lastChange = x.t; prevTruth = tm; }
    if (a.mask !== pm) { log.push(`  ${x.t.toFixed(1).padStart(6)} s  round ${a.round}  ${a.L.note || ''}`); pm = a.mask; }
    // judged while the game is in view, from 3 s after its scorecard changed (time to see the click)
    if (x.r.status === 'ok' && x.t - lastChange >= 3) {
      judged++;
      if (a.mask !== tm) { wrong++; run += 1 / 6; longest = Math.max(longest, run); } else run = 0;
    }
  });
  // every box the game showed scored, the helper has too, each recorded once (the last click ends the game)
  const missed = filledFrom.map((f, c) => (f < Infinity && a.s.boxes[c] === null ? BOX[c] : null)).filter(Boolean);
  const scoredByGame = filledFrom.filter((f) => f < Infinity).length;
  const ok = wrong / judged < 0.03 && longest < 3 && !missed.length && scoredByGame >= game.boxes;
  if (verbose) console.log(log.join('\n'));
  console.log(`${game.file.padEnd(11)} scorecard wrong ${(100 * wrong / judged).toFixed(1)}% of the time (longest ${longest.toFixed(1)} s), ` +
    `${missed.length ? 'MISSED ' + missed.join(', ') : 'no box missed'}${ok ? '' : '  <- FAILED'}`);
  if (!ok) failed = true;
}
// 1. Upright, x3 sign cut off, first roll of a game: ROLL greys while the dice spin, and on the phone it read greyed
//    a moment longer than in the recording (fewer frames a second). That once made the helper take it for the last
//    roll ("Roll 3, click Jumbleberry"). Here ROLL reads greyed until 10.7 s, as on the phone; it must stay roll 1.
{
  const rows = load('upright-2').filter((x) => x.t < 20);
  rows.forEach((x) => { if (x.t >= 10.1 && x.t <= 10.7 && x.r.board) x.r.board.rollActive = false; });
  const a = fresh();
  let bad = 0;
  rows.forEach((x) => { T = 1000 + x.t * 1000; a.liveFrame(x.r, true); if (x.t > 9.5 && a.s.jars.every((j) => j !== null) && a.s.roll !== 1) bad++; });
  const ok = bad === 0;
  console.log(`first roll, upright, sign cut off: ${ok ? 'stays roll 1' : `took it for roll ${a.s.roll} (${bad} frames)  <- FAILED`}`);
  if (!ok) failed = true;
}
// 2. Three games back to back. When a game ends and the next one's board comes up, its jars stay empty until the first
//    roll; the helper must still see the new game (blank scorecard) within 5 s of the board, not wait for the roll.
//    On the phone the scorecard was unclear for the first moment (the phone aimed a little low), so here it reads
//    "can't tell" for the board's first 1.5 s. Each game's total: 139, 117 and 127.
{
  const a = fresh();
  let off = 0;
  const notes = [];
  ['upright-2', 'sideways-3', 'sideways-4'].forEach((file, gi) => {
    const rows = load(file), total = [139, 117, 127][gi];
    const first = rows.find((x) => x.r.status === 'empty'), boardAt = gi > 0 && first ? first.t : null;
    if (boardAt !== null) rows.forEach((x) => { if (x.t >= boardAt && x.t < boardAt + 1.5 && x.r.board) x.r.board.cells = Array(9).fill(null); });
    let newAt = gi === 0 ? 0 : null;
    rows.forEach((x) => {
      T = 1000 + (x.t + off) * 1000;
      a.liveFrame(x.r, file.startsWith('upright'));
      if (newAt === null && a.mask === 0) newAt = x.t;
    });
    const late = gi > 0 && (newAt === null || boardAt === null || newAt - boardAt > 5);
    const ok = !late && a.mask === 511 && a.score === total;
    notes.push(`${file} ${gi ? `seen ${newAt === null || boardAt === null ? 'never' : (newAt - boardAt).toFixed(1) + ' s after its board'}, ` : ''}ended ${a.score}${ok ? '' : ` (want ${total})  <- FAILED`}`);
    if (!ok) failed = true;
    off += rows[rows.length - 1].t + 3;
  });
  console.log('back to back: ' + notes.join('; '));
}
if (failed) { console.error('FAILED'); process.exit(1); }
