// Rates from logged sessions: per creature and spot, per spot, and the Echo Raid chance.
import { RAID } from "../data/rules.js";
import { expShares, hpShares, lootMult, killMult } from "./metrics.js";

// A session's length in hours, 0 when unknown.
export const sessHours = (x) => (x && x.hours > 0 ? x.hours : 0);
// The spot a session was logged at, as typed ("Unnamed spot" when blank).
export const sessionSpot = (x) => (x.spot || "Unnamed spot").trim();
// The exp field a character's numbers use: "xp" (with bonuses) or "rawXp".
export const xpField = (xpMode) => (xpMode === "xp" ? "xp" : "rawXp");

// The Echo Raid chance per kill: rules' prior blended with the raids logged on sessions (raidsBy {slug: n} or a raids
// total); rare creatures' kills don't count, since they can't start raids. Returns {p, info: {raids, kills, n sessions}
// or null when no session has raids logged}.
export function raidRate(sessions, catalog) {
  let raids = 0, kills = 0, n = 0;
  sessions.forEach((x) => {
    if (!Array.isArray(x.kills)) return;
    const hasBy = x.raidsBy && typeof x.raidsBy === "object", hasTotal = typeof x.raids === "number";
    if (!hasBy && !hasTotal) return;
    n++;
    raids += hasBy ? Object.keys(x.raidsBy).reduce((a, k) => a + (Number(x.raidsBy[k]) || 0), 0) : x.raids;
    x.kills.forEach((k) => { const c = k.slug && catalog.bySlug[k.slug]; if (!(c && c.r)) kills += k.count || 0; });
  });
  return { p: (raids + RAID.priorPerKill * RAID.priorKills) / (kills + RAID.priorKills), info: n ? { raids, kills, n } : null };
}

// The loot a logged hunt's bonuses added, so its numbers can be base rates: x.boosts {boosted (slug or null), prey
// [{slug, pct}] (loot Preys), talisman (the logging character's Talisman loot %, on its bounty creature x.task)}, as
// they were on during the hunt. Each creature's share of the hunt's loot is its share of the exp (kills × base exp,
// expShares over expTable); the loot is divided by what they multiply it by (lootMult) and the difference returned.
// 0 for a hunt without boosts (logged before they were recorded) or without logged loot.
export function huntLootBonus(x, catalog, expTable) {
  const b = x && x.boosts;
  if (!b || typeof b !== "object" || !(x.loot > 0) || !Array.isArray(x.kills)) return 0;
  const kills = {}, chances = {};
  x.kills.forEach((k) => { const key = catalog.killKey(k); kills[key] = (kills[key] || 0) + (k.count || 0); });
  (Array.isArray(b.prey) ? b.prey : []).forEach((p) => { if (p && p.slug && p.pct > 0) chances[p.slug] = (chances[p.slug] || 0) + Number(p.pct); });
  if (b.talisman > 0) talismanSlugs(x).forEach((s) => { chances[s] = (chances[s] || 0) + Number(b.talisman); });
  const m = lootMult(expShares(kills, expTable), b.boosted || null, chances);
  return m > 1 ? x.loot * (1 - 1 / m) : 0;
}
// What a logged hunt's damage bonuses multiplied its kill rate by (metrics.js killMult): x.boosts.damage (the Talisman's
// damage % on its bounty creature x.task) and x.boosts.preyDamage [{slug, pct}], over each creature's share of the
// hit points killed in the hunt (hpShares over hpTable, else its exp shares). killTime: the share of a hunt there spent killing (null: the default). The hunt's hours times this are
// the hours the same kills would have taken without them, so its rates become base rates. 1 with none recorded.
export function huntKillMult(x, catalog, expTable, killTime, hpTable) {
  const b = x.boosts, bonuses = {};
  if (!b || typeof b !== "object" || !Array.isArray(x.kills)) return 1;
  if (b.damage > 0) talismanSlugs(x).forEach((s) => { bonuses[s] = Number(b.damage); });
  (Array.isArray(b.preyDamage) ? b.preyDamage : []).forEach((p) => { if (p && p.slug && p.pct > 0) bonuses[p.slug] = (bonuses[p.slug] || 0) + Number(p.pct); });
  if (!Object.keys(bonuses).length) return 1;
  const kills = {};
  x.kills.forEach((k) => { const key = catalog.killKey(k); kills[key] = (kills[key] || 0) + (k.count || 0); });
  return killMult(hpShares(kills, hpTable, expTable), bonuses, killTime);
}
// The creatures a hunt's recorded Talisman applied to: its bounty creature, and the open weekly tasks' creatures it
// recorded (boosts.talismanOn, with the Bounty Talisman for Weekly Tasks), each once.
function talismanSlugs(x) {
  const out = x.task ? [x.task] : [];
  ((x.boosts && x.boosts.talismanOn) || []).forEach((s) => { if (out.indexOf(s) === -1) out.push(s); });
  return out;
}
// A hunt logged on a bounty before boosts were recorded: its loot includes the Talisman's, and nothing says how much.
const talismanIn = (x) => !!x.task && !(x.boosts && typeof x.boosts === "object");

// Per spot (sessions grouped by keyOf(session)): each creature's kills/h (its share of all kills × the clean kill
// rate, keyed by catalog.killKey), and exp/h (the `mode` field) and profit/h per kill scaled the same way, plus clean
// hours and kills, loot/h (lph) the same way over the sessions that logged their loot (null when none did), and tasks
// (the creatures whose bounty any of these sessions was on, logged before boosts were recorded, so they include the
// Talisman's loot). Loot and profit are without the bonuses each hunt recorded (huntLootBonus over expTable, slug → base
// exp), and every rate is without its damage bonuses (huntKillMult: its hours count as that many times longer;
// killTime(session) → the share of a hunt there spent killing, optional; hpTable: slug → hit points, optional).
// Spots with no clean time are left out.
export function spotRates(sessions, catalog, keyOf, mode, expTable, killTime, hpTable) {
  const acc = {}, out = {};
  sessions.forEach((x) => {
    const h = sessHours(x);
    if (!h || !Array.isArray(x.kills)) return;
    let tot = 0;
    x.kills.forEach((k) => { tot += k.count || 0; });
    if (!tot) return;
    const s = keyOf(x), a = acc[s] || (acc[s] = { kills: {}, total: 0, xp: 0, bal: 0, loot: 0, lootTotal: 0, cTotal: 0, cHours: 0, tasks: {} });
    const extra = huntLootBonus(x, catalog, expTable);
    a.total += tot; a.xp += (x[mode] != null ? x[mode] : (x.rawXp || 0)); a.bal += (x.balance || 0) - extra;
    if (x.loot != null) { a.loot += x.loot - extra; a.lootTotal += tot; }
    if (talismanIn(x)) a.tasks[x.task] = true;
    x.kills.forEach((k) => { const key = catalog.killKey(k); a.kills[key] = (a.kills[key] || 0) + (k.count || 0); });
    if (!x.breaks) { a.cTotal += tot; a.cHours += h * huntKillMult(x, catalog, expTable, killTime ? killTime(x) : null, hpTable); }
  });
  Object.keys(acc).forEach((s) => {
    const a = acc[s];
    if (!(a.cHours > 0)) return;
    const spk = a.cTotal / a.cHours, kph = {};
    Object.keys(a.kills).forEach((slug) => { kph[slug] = a.kills[slug] / a.total * spk; });
    out[s] = { kph, xph: a.xp / a.total * spk, pph: a.bal / a.total * spk, lph: a.lootTotal ? a.loot / a.lootTotal * spk : null,
      hours: a.cHours, kills: a.cTotal, tasks: Object.keys(a.tasks) };
  });
  return out;
}

// Each known creature's numbers at every spot it was logged at: slug → [{spot, taskBonus, n, nBreak, hours, share,
// kph, xph, pph, last, sample, sampleHours}]. The kill rate comes from clean sessions only; exp, profit and kill share
// are taken per kill from every session (breaks included), then scaled by the clean kill rate. When the creature was
// the session's bounty task at a spot (with clean time), only those sessions count there; taskBonus says their profit
// includes the Talisman's loot (some were logged before boosts were recorded). Profit is without the loot bonuses each
// hunt recorded (huntLootBonus over expTable), and every rate without its damage bonuses (huntKillMult; killTime as in
// and hpTable as in spotRates). Creatures with no clean time anywhere are left out. elite (Winter Update 2026): false
// leaves out an Elite hunt's task creature (its other creatures still count), true keeps only that creature of each
// Elite hunt (its Elite numbers); not given, every hunt counts as before.
export function deriveRates(sessions, { catalog, xpMode, expTable, killTime, hpTable, elite }) {
  const mode = xpField(xpMode), acc = {};
  const blank = () => ({ kills: 0, cKills: 0, total: 0, n: 0, xp: 0, bal: 0, cTotal: 0, cHours: 0, nClean: 0, last: null, talisman: false });
  sessions.forEach((x) => {
    const h = sessHours(x);
    if (!h || !Array.isArray(x.kills)) return;
    let total = 0;
    x.kills.forEach((k) => { total += k.count || 0; });
    if (!total) return;
    const spot = sessionSpot(x), clean = !x.breaks, bal = (x.balance || 0) - huntLootBonus(x, catalog, expTable), tal = talismanIn(x);
    const hBase = h * huntKillMult(x, catalog, expTable, killTime ? killTime(x) : null, hpTable);
    x.kills.forEach((k) => {
      if (!k.slug || !catalog.bySlug[k.slug]) return;
      const onElite = !!x.elite && x.task === k.slug;
      if ((elite === false && onElite) || (elite === true && !onElite)) return;
      const c = acc[k.slug] || (acc[k.slug] = {});
      const sp = c[spot] || (c[spot] = { all: blank(), task: blank() });
      [sp.all].concat(x.task === k.slug ? [sp.task] : []).forEach((b) => {
        b.kills += k.count || 0; b.total += total; b.n++;
        if (clean) b.cKills += k.count || 0;
        b.xp += (x[mode] != null ? x[mode] : (x.rawXp || 0)); b.bal += bal;
        if (tal) b.talisman = true;
        if (clean) { b.cTotal += total; b.cHours += hBase; b.nClean++; if (!b.last || x.end > b.last) b.last = x.end; }
      });
    });
  });
  const result = {};
  Object.keys(acc).forEach((slug) => {
    const spots = [];
    Object.keys(acc[slug]).forEach((name) => {
      const sp = acc[slug][name], useTask = sp.task.cHours > 0, b = useTask ? sp.task : sp.all;
      if (!(b.cHours > 0)) return;
      const spotKph = b.cTotal / b.cHours, perKill = (v) => v / b.total * spotKph;
      spots.push({ spot: name, taskBonus: useTask && b.talisman, n: b.n, nBreak: b.n - b.nClean, hours: b.cHours, share: b.kills / b.total,
        kph: Math.round(b.kills / b.total * spotKph), xph: Math.round(perKill(b.xp)), pph: Math.round(perKill(b.bal)), last: b.last, sample: b.cKills, sampleHours: b.cHours });
    });
    if (spots.length) result[slug] = spots;
  });
  return result;
}
