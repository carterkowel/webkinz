// Bramble Dice leaderboard entries: plays games through <bramble-dice> (page stubbed out), then checks that
// the entry it sends carries a claim code whose hash site/tools/contest.js matches, and moves that replay
// to the posted score and points given away; and that edited entries fail the check.
//   node site/test_claims.js
const path = require('path');
globalThis.HTMLElement = class { attachShadow() { return { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] }; } };
let BD = null;
globalThis.customElements = { get: () => undefined, define: (n, c) => { BD = c; } };
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
globalThis.window = globalThis;
globalThis.BerryEngine = require(path.join(__dirname, 'src', 'jbf-engine.js'));
globalThis.BRAMBLE_LEADERBOARD = { projectId: 'test', apiKey: 'test' };
let sent = [], plays = [], reject2 = false;
globalThis.fetch = async (url, o) => {
  const body = JSON.parse(o.body);
  if (url.includes(':runQuery')) return { ok: true, json: async () => [] };
  if (url.includes('/plays?')) { plays.push(body.fields); return { ok: true, json: async () => ({}) }; }
  if (reject2 && body.fields.v.integerValue === '2') return { ok: false, status: 403 };
  sent.push(body.fields); return { ok: true, json: async () => ({}) };
};
require(path.join(__dirname, 'src', 'bramble-dice.js'));
const { checkMoves, hashCode } = require(path.join(__dirname, 'tools', 'contest.js'));
BD.prototype.render = function () {};
const val = (v) => (v.integerValue !== undefined ? Number(v.integerValue) : v.doubleValue !== undefined ? v.doubleValue : v.stringValue);

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL ' + m); } };
(async () => {
  BerryEngine.solveEV();
  for (let gi = 0; gi < 30; gi++) {
    const b = new BD();
    // mostly the engine's moves, sometimes a random one, and an undo now and then
    while (!b.g.over) {
      b.doRoll();
      while (b.g.roll < 3 && Math.random() < 0.8) {
        const best = BerryEngine.rankOptions('avg', b.state())[0];
        if (best.box !== undefined && best.box !== null && Math.random() < 0.7) break;
        b.g.held = b.g.held.map(() => Math.random() < 0.5);
        if (b.g.held.every(Boolean)) b.g.held[0] = false;
        b.doRoll();
      }
      const open = b.g.boxes.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
      b.scoreBox(open[Math.floor(Math.random() * open.length)]);
      if (!b.g.over && Math.random() < 0.1) { b.undoScore(); b.scoreBox(b.g.boxes.findIndex((v) => v === null)); }
    }
    reject2 = gi === 29;   // last game: rules not updated yet, falls back to an entry without a code
    sent = [];
    await b.submit('Tester_' + gi);
    const e = Object.fromEntries(Object.entries(sent[0]).map(([k, v]) => [k, val(v)]));
    if (reject2) { ok(e.v === 1 && !e.claim && b.g.submitted.ok && !b.g.submitted.code, 'fallback to v1'); continue; }
    ok(e.v === 2 && /^[0-9a-f]{24}$/.test(e.claim), 'v2 entry with claim');
    ok(/^[0-8/:,]+$/.test(e.log) && e.log.length <= 400, 'log fits the rules: ' + e.log.length);
    ok(hashCode(b.g.submitted.code) === e.claim && hashCode(b.g.submitted.code.toLowerCase().replace('-', ' ')) === e.claim, 'code matches hash');
    ok(checkMoves(e) === null, `game ${gi} moves: ${checkMoves(e)}  ${e.log}`);
    ok(checkMoves({ ...e, score: e.score + 5 }) !== null, 'raised score caught');
    ok(checkMoves({ ...e, log: e.log.replace(/:(\d)$/, (m, d) => ':' + ((+d + 1) % 9)) }) !== null, 'edited box caught');
  }
  ok(JSON.parse(store['bramble-dice-claims-v1']).length === 29, 'codes saved on the device');
  // every finished coach-off game is counted once, anonymously; a coached game isn't
  ok(plays.length === 30 && plays.every((p) => Object.keys(p).sort().join() === 'lost,score,ts,v'), `anonymous plays: ${plays.length}`);
  const c = new BD(); c.coachOn = true;
  while (!c.g.over) { c.doRoll(); c.scoreBox(c.g.boxes.findIndex((v) => v === null)); }
  ok(plays.length === 30, 'coached game not counted');
  console.log(fails ? `${fails} failed` : 'claim codes and move checks ok');
  if (fails) process.exit(1);
})();
