// Bramble Dice prize helper: who's on top, did they really play those games, and whose claim code is it.
//   node site/tools/contest.js [--since 2026-12-01] [--until 2026-12-15] [--top 20]
//   node site/tools/contest.js claim ABCD-EFGH [--since ...] [--until ...]
// Reads the public leaderboard (projectId and apiKey from src/leaderboard-config.js); changes nothing.
// "moves" checks the moves saved with an entry: 9 rounds, at most 3 rolls each, held jars unchanged on a
// re-roll, every box used once, and the points and "points given away" add up to what was posted. A forged
// entry that skips the game fails it. It can't tell whether the dice were really random, so look twice at a
// winner who is far ahead of everyone else, and ask for a screenshot of the end screen if in doubt.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const BerryEngine = require(path.join(__dirname, '..', 'src', 'jbf-engine.js'));
const cfgSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'leaderboard-config.js'), 'utf8');
// the API key only works from the site's pages (HTTP referrer restriction), so say we're the site
const SITE = 'https://carterkowel.github.io/webkinz/';
const projectId = /projectId:\s*'([^']+)'/.exec(cfgSrc)[1], apiKey = /apiKey:\s*'([^']+)'/.exec(cfgSrc)[1];

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const since = new Date(opt('since', '2000-01-01')), until = new Date(opt('until', '2100-01-01')), top = +opt('top', 20);
const claimArg = args[0] === 'claim' ? args[1] : null;

// SHA-256 of the code without its dash, first 24 hex digits (same as bramble-dice.js)
const hashCode = (code) => crypto.createHash('sha256').update(code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex').slice(0, 24);

const val = (v) => (v.integerValue !== undefined ? Number(v.integerValue) : v.doubleValue !== undefined ? Number(v.doubleValue)
  : v.stringValue !== undefined ? v.stringValue : v.timestampValue !== undefined ? v.timestampValue : null);

async function fetchAll() {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery?key=${apiKey}`;
  const out = [];
  let after = null;
  for (;;) {
    const q = { from: [{ collectionId: 'scores' }], orderBy: [{ field: { fieldPath: 'ts' }, direction: 'ASCENDING' }], limit: 300,
      where: { compositeFilter: { op: 'AND', filters: [
        { fieldFilter: { field: { fieldPath: 'ts' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: since.toISOString() } } },
        { fieldFilter: { field: { fieldPath: 'ts' }, op: 'LESS_THAN', value: { timestampValue: until.toISOString() } } }] } } };
    if (after) q.startAt = { values: [{ timestampValue: after }], before: false };
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Referer: SITE }, body: JSON.stringify({ structuredQuery: q }) });
    if (!r.ok) throw new Error(`leaderboard said ${r.status}: ${await r.text()}`);
    const rows = (await r.json()).filter((x) => x.document).map((x) => {
      const o = { id: x.document.name.split('/').pop() };
      for (const [k, v] of Object.entries(x.document.fields || {})) o[k] = val(v);
      return o;
    });
    out.push(...rows);
    if (rows.length < 300) return out;
    after = rows[rows.length - 1].ts;
  }
}

const counts = (faces) => { const c = [0, 0, 0, 0, 0]; faces.forEach((f) => c[f]++); return c; };
// replays the saved moves; returns null if they hold up, or what's wrong
function checkMoves(e) {
  if (!e.log) return 'no moves saved (posted from an older page)';
  const rounds = e.log.split(',');
  if (rounds.length !== 9) return `${rounds.length} rounds`;
  let mask = 0, score = 0, lost = 0;
  for (let ri = 0; ri < 9; ri++) {
    const m = /^(.*):([0-8])$/.exec(rounds[ri]);
    if (!m) return `round ${ri + 1} has no box`;
    const box = +m[2], parts = m[1].split('/');
    if (parts.length % 2 !== 1 || parts.length > 5) return `round ${ri + 1} has a bad roll count`;
    if (mask & (1 << box)) return `box ${box + 1} used twice`;
    let dice = null;
    for (let k = 0; k < parts.length; k += 2) {
      const d = parts[k].split('').map(Number);
      if (d.length !== 5 || d.some((x) => !(x >= 0 && x <= 4))) return `round ${ri + 1} has bad dice`;
      if (k > 0) {
        const held = parts[k - 1].split('').map((x) => x === '1');
        if (held.length !== 5 || held.every(Boolean)) return `round ${ri + 1} has a bad hold`;
        if (held.some((h, i) => h && d[i] !== dice[i])) return `round ${ri + 1}: a held jar changed`;
        const st = { mask, score, roll: k / 2, hand: counts(dice) };
        lost += BerryEngine.pointsLost(st, { type: 'keep', keep: counts(dice.filter((_, i) => held[i])) }).lost;
      }
      dice = d;
    }
    const st = { mask, score, roll: (parts.length + 1) / 2, hand: counts(dice) };
    lost += BerryEngine.pointsLost(st, { type: 'score', box }).lost;
    const pts = BerryEngine.scoreBox(counts(dice), box);
    score += pts; mask |= 1 << box;
  }
  if (score !== e.score) return `moves score ${score}, posted ${e.score}`;
  if (Math.abs(Math.min(150, Math.round(lost * 10) / 10) - e.lost) > 0.15) return `moves give away ${lost.toFixed(1)}, posted ${e.lost}`;
  return null;
}

if (require.main !== module) module.exports = { checkMoves, hashCode };
else (async () => {
  BerryEngine.solveEV();
  const all = await fetchAll();
  const when = (e) => new Date(e.ts).toLocaleString();
  if (claimArg) {
    const h = hashCode(claimArg), hit = all.filter((e) => e.claim === h);
    if (!hit.length) { console.log(`No entry in that window has claim code ${claimArg}.`); process.exitCode = 1; return; }
    hit.forEach((e) => console.log(`${claimArg} is ${e.name}'s ${e.score} (gave away ${e.lost}) on ${when(e)}. Moves: ${checkMoves(e) || 'check out'}.`));
    return;
  }
  // highest score first; a tie goes to whoever posted it first
  const ranked = all.slice().sort((a, b) => b.score - a.score || a.ts.localeCompare(b.ts));
  console.log(`${all.length} entries from ${since.toLocaleString()} to ${until.toLocaleString()}\n`);
  ranked.slice(0, top).forEach((e, i) => {
    const bad = checkMoves(e);
    console.log(`${String(i + 1).padStart(3)}. ${String(e.score).padStart(3)}  ${e.name.padEnd(20)} gave away ${Number(e.lost).toFixed(1).padStart(5)}  ${when(e)}` +
      `  ${e.claim ? 'claimable' : 'NO CLAIM CODE'}  moves: ${bad || 'ok'}`);
  });
})().catch((e) => { console.error(e.message); process.exit(1); });
