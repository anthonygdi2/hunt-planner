// Where to hunt: what a session at a spot is worth, the ranked options, and the chain of steps.
import { norm } from "./text.js";
import { creatureInPool } from "./catalog.js";
import { taskReward, kindMult, eliteBountyPoints } from "./rewards.js";
import { bestiaryOf, bestiaryRate, expShares, hpShares, lootMult, killMult } from "./metrics.js";
import { GOAL_KEYS, weightedValue, goalValue } from "./score.js";
import { RHO, taskShape, rateThreshold } from "./reroll.js";
import { markAge, markActive, occOdds, orderByOdds } from "./occupancy.js";
import { offerLetter, goWhy, rerollWhy, seeSpotsWhy } from "./explain.js";
import { EN } from "./i18n.js";
import { ANY_CREATURE, allKph } from "./weekly.js";
import { BOOSTED_EXP_MULT, BOOSTED_LOOT_MULT, PREY, RAID, TASK, TOKEN_CAP } from "../data/rules.js";

// The chain shows at most this many spots.
export const MAX_STEPS = 5;
// With no session length the plan scores hourly rates; a wasted trip to a taken spot is then costed against a session
// this long when ordering spots by how often they're free.
export const CHECK_HOURS = 2;

// How much today's bonuses raise a spot's hunting exp: each creature's share of the spot's exp (kills/h × base exp from
// ctx.expTable, or kill shares when a creature's exp is unknown) times its own bonus (Boosted Creature, exp Prey), then
// any exp event. The loot is raised the same way (lootMult in metrics.js): the creature's share of the loot (taken as
// its share of the exp, an estimate: there's no loot value per creature) doubled for the boosted creature, times 1 + its
// loot Preys' percents (loot chances add, rules.js TALISMAN). today: {boosted (slug), prey [{slug, kind, pct}], event
// (percent)} or null. Returns {mult, notes, loot (the loot multiplier), lootNotes}.
export function todayFactor(kph, today, ctx) {
  const out = { mult: 1, notes: [], loot: 1, lootNotes: [] }, t = ctx.t || EN;
  if (!today) return out;
  const keys = Object.keys(kph), share = expShares(kph, ctx.expTable), tot = keys.length && share[keys[0]] != null, chances = {};
  let per = 0;
  keys.forEach((k) => {
    let m = 1;
    const name = ctx.catalog.bySlug[k] ? ctx.catalog.bySlug[k].name : k;
    if (today.boosted === k) { m *= BOOSTED_EXP_MULT; out.notes.push(t("{creature} is boosted (double exp and loot)", { creature: name })); }
    (today.prey || []).forEach((p) => { if (p.slug === k && p.kind === "xp" && p.pct > 0) { m *= 1 + p.pct / 100; out.notes.push(t("{creature} prey +{pct}% exp", { creature: name, pct: p.pct })); } });
    (today.prey || []).forEach((p) => { if (p.slug === k && p.kind === "loot" && p.pct > 0) { chances[k] = (chances[k] || 0) + p.pct; out.lootNotes.push(t("{creature} prey +{pct}% loot", { creature: name, pct: p.pct })); } });
    per += tot ? share[k] * m : 0;
  });
  if (tot) { out.mult = per; out.loot = lootMult(share, today.boosted, chances); }
  if (today.event > 0) { out.mult *= 1 + today.event / 100; out.notes.push(t("+{pct}% exp event", { pct: today.event })); }
  return out;
}

// The held offer {slug, kills, done, kind, exp, elite}: its whole reward, bounty points and Elite Bounty Points (ebp,
// 0 unless Elite), and the kills still needed. ctx: {catalog, chalRates}. Null for no offer or an unknown creature.
export function heldTask(held, diff, ctx) {
  const c = held && ctx.catalog.bySlug[held.slug];
  if (!c) return null;
  const r = taskReward({ diff, creature: c, kills: held.kills, kind: held.kind, exp: held.exp, chalRates: ctx.chalRates, elite: !!held.elite });
  const out = { slug: c.slug, it: c, kills: r.kills, left: Math.max(0, r.kills - (Number(held.done) || 0)), reward: r.reward, points: r.points };
  if (held.elite) Object.assign(out, { elite: true, ebp: r.ebp });
  return out;
}

// What a session of opts.hours at this spot is worth per hour, holding opts.held: the spot's own exp/h, profit/h and
// charm/h, plus each remaining kill's share of the held task's reward and bounty points and of each open weekly's
// reward (reward / kills left, as the weekly model does), capped at what the session can finish. Travel eats into the
// hunting time but not the session: value = what the hunting hours earn / session hours. Today's loot bonuses add to
// the profit (lootBonus: the spot's loot/h × what they raise it by) when the spot's loot/h is known, and so does the
// Bounty Talisman's more-loot chance on the held creature (talismanLoot: loot/h × its share × the chance, while the bounty
// lasts; doubled on the boosted creature), unless the spot's numbers are the character's own hunts and some were logged
// on that bounty without the bonuses on during them (nums.tasks: they include it; hunts with boosts have it taken out,
// rates.js huntLootBonus). With no session length
// (the default): hourly rates, every remaining kill worth reward / kills left with no cap, and no travel.
// Damage bonuses raise the spot's kill rate, and every rate with it (killMult in metrics.js): today's damage Preys on
// creatures that die here, and the Talisman's damage on the held creature while the bounty lasts (not when the spot's
// own hunts include some on that bounty logged before bonuses were recorded). killBonus is what they add, as a fraction.
// nums: spotNumbers(sp). opts: {hours, held, diff, today, travel (spot id → the character's minutes), weekly (open
// weeklies), killTime (the share of a hunt here spent killing; null for the default), talismanWeekly (the Bounty
// Talisman for Weekly Tasks is bought: its loot, damage and double bestiary also count on each open weekly task's
// creature, not Any Creature, for the share of the session its kills last; once on a creature that is also the held
// one, open question 6)}. ctx: {catalog, chalRates,
// entries, bestiaryBonus, talismanLoot, talismanDamage, raidP, expTable, hpTable (slug → hit points: each creature's
// share of the killing, for the damage bonuses)}.
export function spotValue(sp, nums, opts, ctx) {
  if (!nums) return null;
  // Travel: the character's own minutes for this spot, else the spot's meta.
  const own = opts.travel && opts.travel[sp.id], tm = own > 0 ? own : sp.meta.travelMin;
  const rate = !(opts.hours > 0), H = rate ? 1 : opts.hours, travel = tm > 0 ? tm : 0;
  const Hh = rate ? 1 : Math.max(0, H - travel / 60), diff = opts.diff, held = heldTask(opts.held, diff, ctx);
  // Damage bonuses: faster kills, so every rate of the spot rises together.
  const share = hpShares(nums.kph, ctx.hpTable, ctx.expTable), dmg = {}, dmgNotes = [], t = ctx.t || EN;
  ((opts.today && opts.today.prey) || []).forEach((p) => {
    if (p.kind !== "damage" || !(p.pct > 0) || !(nums.kph[p.slug] > 0)) return;
    dmg[p.slug] = (dmg[p.slug] || 0) + p.pct;
    dmgNotes.push(t("{creature} prey +{pct}% damage", { creature: ctx.catalog.bySlug[p.slug] ? ctx.catalog.bySlug[p.slug].name : p.slug, pct: p.pct }));
  });
  const kmPrey = killMult(share, dmg, opts.killTime), td = Number(ctx.talismanDamage) || 0;
  // The Talisman's open weekly creatures here (with the weekly upgrade): kills left, the held creature counted once.
  const tWeekly = !opts.talismanWeekly ? [] : (opts.weekly || []).filter((w) => w.key !== ANY_CREATURE && nums.kph[w.key] > 0 && w.rem > 0 && !(held && held.slug === w.key))
    .map((w) => ({ slug: w.key, left: w.rem }));
  // The share of the hunting time a task on this creature lasts, at k kills/h: all of it, unless the session finishes it.
  const onFor = (k, left) => (rate || !(k * Hh > 0) ? 1 : Math.min(1, left / (k * Hh)));
  let km = kmPrey;
  if (td > 0 && held && held.left > 0 && nums.kph[held.slug] > 0 && !(nums.src === "own" && (nums.tasks || []).indexOf(held.slug) !== -1)) {
    const both = Object.assign({}, dmg, { [held.slug]: (dmg[held.slug] || 0) + td }), kmAll = killMult(share, both, opts.killTime), hk = nums.kph[held.slug] * kmAll;
    // Only for the share of the hunting time the bounty is still on.
    km = kmPrey + (kmAll - kmPrey) * onFor(hk, held.left);
  }
  // Each weekly creature's damage adds its own gain, for the share of the time its kills last.
  if (td > 0) tWeekly.forEach((w) => {
    const kw = killMult(share, Object.assign({}, dmg, { [w.slug]: (dmg[w.slug] || 0) + td }), opts.killTime);
    km += (kw - kmPrey) * onFor(nums.kph[w.slug] * kw, w.left);
  });
  if (km > 1) {
    const kph = {};
    Object.keys(nums.kph).forEach((k) => { kph[k] = nums.kph[k] * km; });
    nums = Object.assign({}, nums, { kph, xph: nums.xph * km, pph: nums.pph != null ? nums.pph * km : nums.pph, lph: nums.lph != null ? nums.lph * km : nums.lph });
  }
  const tf = todayFactor(nums.kph, opts.today, ctx);
  const v = { id: sp.id, name: sp.name, src: nums.src, entry: nums.entry, profitStale: !!nums.profitStale, hours: rate ? null : H, huntHours: rate ? null : Hh,
    travelMin: travel, kph: nums.kph, xph: nums.xph, pph: nums.pph, held: null, weekly: [], today: tf.notes,
    parts: { hunt: nums.xph * Hh / H, today: nums.xph * (tf.mult - 1) * Hh / H, held: 0, weekly: 0 } };
  // On an Elite task the caller passes the Elite numbers (elite.js eliteNums): where they come from, and whether the
  // profit is still untested for Elite.
  if (nums.elite) { v.elite = nums.elite; if (nums.profitUntested) v.profitUntested = true; }
  // Loot bonuses raise the loot, not the supplies, so they need the spot's loot/h; without it they aren't counted or named.
  const lootOn = nums.pph != null && nums.lph > 0 && tf.loot > 1;
  v.lootBonus = lootOn ? nums.lph * (tf.loot - 1) * Hh / H : 0;
  if (lootOn) v.today = tf.notes.concat(tf.lootNotes);
  if (km > 1) { v.killBonus = km - 1; if (kmPrey > 1) v.today = v.today.concat(dmgNotes); }
  let bounty = 0;
  v.talismanLoot = 0;
  if (held && held.left > 0 && nums.kph[held.slug] > 0) {
    const hk = nums.kph[held.slug], hf = rate ? hk / held.left : Math.min(1, hk * Hh / held.left);
    v.parts.held = held.reward * hf / H;
    bounty = held.points * hf / H;
    v.held = { slug: held.slug, kph: hk, kills: rate ? null : Math.min(held.left, hk * Hh), left: held.left, finishes: !rate && hf >= 1, hoursLeft: held.left / hk };
    if (held.elite) Object.assign(v.held, { elite: true, ebp: held.ebp * hf / H });
    const tl = Number(ctx.talismanLoot) || 0, logged = nums.src === "own" && (nums.tasks || []).indexOf(held.slug) !== -1;
    if (tl > 0 && nums.pph != null && nums.lph > 0 && !logged) {
      // The share of the hunting time the bounty is still on: all of it, unless the session finishes it.
      const on = rate || !(hk * Hh > 0) ? 1 : Math.min(1, held.left / (hk * Hh));
      // On the boosted creature the chance is of a doubled set of loot.
      const boost = opts.today && opts.today.boosted === held.slug ? BOOSTED_LOOT_MULT : 1;
      v.talismanLoot = nums.lph * (expShares(nums.kph, ctx.expTable)[held.slug] || 0) * boost * tl / 100 * on * Hh / H;
    }
  }
  // The Talisman's more loot on the open weekly creatures (weekly upgrade), while each one's kills last.
  const tlw = Number(ctx.talismanLoot) || 0;
  if (tWeekly.length && tlw > 0 && nums.pph != null && nums.lph > 0) {
    const es = expShares(nums.kph, ctx.expTable);
    tWeekly.forEach((w) => {
      const boost = opts.today && opts.today.boosted === w.slug ? BOOSTED_LOOT_MULT : 1;
      v.talismanLoot += nums.lph * (es[w.slug] || 0) * boost * tlw / 100 * onFor(nums.kph[w.slug], w.left) * Hh / H;
    });
  }
  (opts.weekly || []).forEach((w) => {
    const k = w.key === ANY_CREATURE ? allKph(nums.kph) : nums.kph[w.key];
    if (!(k > 0)) return;
    const f = rate ? k / w.rem : Math.min(1, k * Hh / w.rem);
    v.parts.weekly += w.exp * f / H;
    v.weekly.push({ key: w.key, name: w.name, kph: k, kills: rate ? null : Math.min(w.rem, k * Hh), left: w.rem, exp: w.exp * f });
  });
  // Charm as metrics counts it for every creature at a spot (a typed bestiary count: each kill left is worth points ÷
  // kills left, capped at finishing it in the hunting time); the Talisman's double bestiary only for the held creature
  // (and the open weekly ones with the weekly upgrade).
  let charm = 0;
  const bonus = Number(ctx.bestiaryBonus) || 0, raidP = ctx.raidP;
  Object.keys(nums.kph).forEach((key) => {
    const o = ctx.catalog.bySlug[key];
    if (!o) return;
    const k = nums.kph[key], rec = ctx.entries[key] || {}, b = bestiaryOf(o);
    const tal = (held && key === held.slug) || tWeekly.some((w) => w.slug === key);
    charm += bestiaryRate(o, rec, k * (tal ? 1 + bonus / 100 : 1), rate ? 1 : Hh);
    if (!rec.wardenDone && !o.r && raidP > 0) charm += k * raidP * (rec.bestiaryDone ? RAID.wardenShareDone : RAID.wardenShare) * b.warden;
  });
  v.m = { xp: v.parts.hunt + v.parts.today + v.parts.held + v.parts.weekly, profit: nums.pph != null ? nums.pph * Hh / H + v.lootBonus + v.talismanLoot : null,
    charm: charm * Hh / H, bounty };
  // Elite Bounty Points per hour, only on an Elite task (a metric without it scores it as 0).
  if (v.held && v.held.elite) v.m.elite = v.held.ebp;
  return v;
}

// Which creature a Prey is worth most on at a spot: the one with the largest share of its exp (and so, as estimated,
// of its loot), with what the biggest Prey of each kind would add there (the damage Prey by its share of the hit
// points killed). nums: spotNumbers(sp); ctx: {expTable, hpTable}; killTime: the share of a hunt there spent killing (null for the default).
// Returns {slug, share, xp {pct, xph}, loot {pct, pph} (null when the spot's loot/h is unknown), damage {pct, kills
// (the fraction more kills), xph, pph} (null where more damage adds nothing)}, or null when nothing dies there.
export function preyAdvice(nums, ctx, killTime) {
  if (!nums) return null;
  const share = expShares(nums.kph, ctx.expTable), keys = Object.keys(share);
  if (!keys.length) return null;
  let top = keys[0];
  keys.forEach((k) => { if (share[k] > share[top]) top = k; });
  const s = share[top], hs = hpShares(nums.kph, ctx.hpTable, ctx.expTable)[top] || 0, km = killMult({ [top]: hs }, { [top]: PREY.damage.hi }, killTime);
  return { slug: top, share: s, xp: { pct: PREY.xp.hi, xph: nums.xph * s * PREY.xp.hi / 100 },
    loot: nums.lph > 0 ? { pct: PREY.loot.hi, pph: nums.lph * s * PREY.loot.hi / 100 } : null,
    damage: km > 1 ? { pct: PREY.damage.hi, kills: km - 1, xph: nums.xph * (km - 1), pph: nums.pph != null ? nums.pph * (km - 1) : null } : null };
}

// Puts spot values (each with m) on the Score's scale: each goal's factor over the best creature in the task pool
// (model: reroll.js poolModel, or null), so spot values (v), creature scores and reroll thresholds share one scale and
// 100 is the best creature on a normal task. With no logged pool yet, the factors are scaled over these spots and 100
// is the best of them. Sets v and score (0..100) on each value. Returns {keys, model (when pooled), ref, pct(v)}.
export function scaleSpots(values, { weights: w, model }) {
  const keys = GOAL_KEYS.filter((g) => w[g] > 0);
  const pooled = !!(model && model.known && model.best > 0), max = {};
  let best = 0;
  keys.forEach((k) => {
    max[k] = pooled ? model.max[k] : 0;
    if (!pooled) values.forEach((x) => { const a = goalValue(x.m, k); if (a != null) max[k] = Math.max(max[k], Math.abs(a)); });
  });
  values.forEach((x) => { x.v = keys.length ? weightedValue(x.m, w, keys, max) : null; if (x.v != null && x.v > best) best = x.v; });
  const ref = pooled ? model.best : best;
  values.forEach((x) => { x.score = x.v != null && ref > 0 ? Math.round(x.v / ref * 100) : null; });
  return { keys, model: pooled ? model : null, ref, pct: (v) => (ref > 0 ? Math.max(0, Math.round(v / ref * 100)) : 0) };
}
// Best value first; no value last.
export function byValue(a, b) { return (b.v == null ? -Infinity : b.v) - (a.v == null ? -Infinity : a.v); }
// Spot values on the Score's scale, best first. Spots missing a weighted factor (a reference with no profit, say) get
// no score and sort last. scale: scaleSpots' second argument.
export function spotScores(values, scale) {
  const out = values.filter((x) => x);
  scaleSpots(out, scale);
  return out.sort(byValue);
}

// The board's offers in the task pool, plus the held offer if it isn't one of them. The held one carries its progress
// (kills done). Each: {key, i (board position, -1 for the held one off the board), slug, name, kills, kind, exp, done,
// held}.
// opts.compareElite (Winter Update 2026): each board offer also as the other Elite setting (key "o<i>e", flipped: true),
// so a spot's option is the better of the two; the active bounty's Elite setting is fixed and never flipped.
export function planOffers(board, held, diff, catalog, opts) {
  const out = [], both = !!(opts && opts.compareElite);
  (board || []).forEach((o, i) => {
    const c = o && (o.slug ? catalog.bySlug[o.slug] : catalog.byName[norm(o.name || "")]);
    if (!c || !creatureInPool(c, diff)) return;
    out.push({ key: "o" + i, i, slug: c.slug, name: c.name, kills: o.kills, kind: o.kind, exp: o.exp, elite: !!o.elite, done: 0, held: false });
    if (both) out.push({ key: "o" + i + "e", i, slug: c.slug, name: c.name, kills: o.kills, kind: o.kind, exp: o.exp, elite: !o.elite, flipped: true, done: 0, held: false });
  });
  const h = held && catalog.bySlug[held.slug];
  if (h) {
    const on = out.filter((o) => !o.flipped && o.slug === h.slug && (!o.kills || !held.kills || Number(o.kills) === Number(held.kills)))[0];
    if (on) { on.held = true; on.done = Number(held.done) || 0; on.elite = !!held.elite; if (!on.kills) on.kills = held.kills; }
    else out.push({ key: "held", i: -1, slug: h.slug, name: h.name, kills: held.kills, kind: held.kind, exp: held.exp, elite: !!held.elite, done: Number(held.done) || 0, held: true });
  }
  return out;
}

// Every spot in the lens valued holding each offer; a spot's option is its best offer to hold (ties go to the offer
// worth most where its creature lives, then the one already held). Best first, on the Score's scale.
// args: {index (spotIndex), offers (planOffers), hours, team ("solo" default, or "any"), inLens(sp) → "" when in,
// valueAt(sp, offer or null) → spotValue or null, scale(values) → scaleSpots' result}.
// Returns {options, offers, sc, worth (offer key → its best value), idx, hours}.
export function planOptions({ index, offers, hours, team, inLens, valueAt, scale }) {
  const H = hours > 0 ? hours : null, t0 = team || "solo";
  const perSpot = [];
  let all = [];
  index.list.forEach((sp) => {
    if (inLens(sp)) return;
    const vals = (offers.length ? offers : [null]).map((o) => {
      const v = valueAt(sp, o);
      if (v) v.offer = o;
      return v;
    }).filter((v) => v);
    if (!vals.length) return;
    // Solo by default: a reference recorded as a duo or team hunt (or the spot's meta saying so) needs team "any".
    const t = sp.meta.team || (vals[0].entry && vals[0].entry.team) || "solo";
    if (t0 !== "any" && t !== "solo") return;
    vals.forEach((v) => { v.team = t; });
    perSpot.push(vals);
    all = all.concat(vals);
  });
  const sc = scale(all);
  // Each offer's worth: its best value at a spot where its creature lives.
  const worth = {};
  all.forEach((v) => { if (v.held && v.v != null && !(worth[v.offer.key] >= v.v)) worth[v.offer.key] = v.v; });
  const rank = (o) => (o ? (worth[o.key] != null ? worth[o.key] : -Infinity) : 0);
  const options = [];
  perSpot.forEach((vals) => {
    let best = null;
    vals.forEach((v) => {
      if (v.v == null) return;
      if (!best || v.v > best.v + 1e-12 || (Math.abs(v.v - best.v) <= 1e-12 &&
        (rank(v.offer) > rank(best.offer) || (rank(v.offer) === rank(best.offer) && v.offer && v.offer.held && !best.offer.held)))) best = v;
    });
    if (best) options.push(best);
  });
  options.sort(byValue);
  return { options, offers, sc, worth, idx: index, hours: H };
}

// "Where should I hunt right now?" as steps. Options (planOptions' result) run best first, skipping spots marked taken
// lately, until one is worth less than a reroll; spots marked free lately move to the front. The chain then ends with
// Reroll, or with no tokens, Hunt.
// ctx: {diff, now (ms), marks (spot id → {state, at}), tokens (0..tokenCap), tokenCap (10, or 20 with the upgrade; 10 when missing),
// rarityNote (the character plays since the Winter Update 2026: the reroll's Why? says skipped creatures come back rarer), tokensUnknown (rerolls left never set),
// hpd (hours per day), solve(model, hpd) → reroll plan, occupancy (counts, optional), world, markMinutes}.
// Returns {steps [{kind, text, why, ...}], notes, options, chosen, skipped, cutoff, tokens, hours, pct, pool}.
export function planChain(po, ctx) {
  const now = ctx.now, marks = ctx.marks || {}, unknown = !!ctx.tokensUnknown;
  const tokens = Math.max(0, Math.min(ctx.tokenCap || TOKEN_CAP.base, Math.floor(ctx.tokens)));
  const options = po.options, offers = po.offers, sc = po.sc, worth = po.worth, H = po.hours, pct = sc.pct;

  // The reroll threshold for each option, on the same scale. Hunting the held task's creature is the Take decision for
  // the kills left at that spot's rate; a spot without it is measured against what a fresh board is worth per hour
  // (the same threshold for a task with no end).
  const plan = !unknown && sc.model && sc.model.pts && tokens > 0 ? ctx.solve(sc.model, ctx.hpd) : null;
  options.forEach((o) => {
    o.thr = !plan ? null : o.held ? rateThreshold(plan, tokens, taskShape(o.held.left / o.held.kph, ctx.hpd)) : RHO * plan.h[tokens - 1];
    o.mark = markActive(marks[o.id], now, ctx.markMinutes) ? marks[o.id] : null;
  });
  const skipped = [];
  let keep = [], cutoff = null;
  for (let i = 0; i < options.length; i++) {
    const o = options[i];
    if (o.thr != null && o.v < o.thr) { cutoff = o; break; }
    if (o.mark && o.mark.state === "taken") { skipped.push({ id: o.id, name: o.name, mins: Math.round(markAge(o.mark, now)) }); continue; }
    keep.push(o);
  }
  // With occupancy counts, spots worth checking go in the order with the best expected value.
  if (ctx.occupancy) {
    keep.forEach((o) => { o.odds = occOdds(ctx.occupancy, o.id, ctx.world, now); });
    keep = orderByOdds(keep, H || CHECK_HOURS, plan ? RHO * plan.h[tokens - 1] : 0);
  }
  keep = keep.filter((o) => o.mark && o.mark.state === "free").concat(keep.filter((o) => !(o.mark && o.mark.state === "free")));
  const chosen = keep.slice(0, MAX_STEPS), more = keep.length > chosen.length;

  // The active bounty, when one is picked (planOffers marks it held); otherwise the offers being chosen from.
  const active = offers.filter((o) => o.held)[0] || null;
  const t = ctx.t || EN, steps = [], why = { sc, pct, tokens, options, chosen, order: keep, offers, worth, now, active, t, rarityNote: !!ctx.rarityNote };
  if (active && Number(active.kills) > 0 && active.done >= Number(active.kills)) steps.push({ kind: "finish", offer: active, text: t("Claim {creature}’s task reward", { creature: active.name }),
    why: active.elite ? t("No kills left. Claiming it pays the reward, {points} bounty points, {ebp} Elite Bounty Points and a reroll token; then choose from new offers.", { points: TASK[ctx.diff].points * kindMult(active.kind), ebp: eliteBountyPoints(ctx.diff, active.kind) })
      : t("No kills left. Claiming it pays the reward, {points} bounty points and a reroll token; then choose from new offers.", { points: TASK[ctx.diff].points * kindMult(active.kind) }) });
  if (tokens === 0 && !unknown) steps.push({ kind: "claim", text: t("Claim your daily reroll token if you haven’t today, then re-plan"),
    why: t("You have no reroll tokens left. Each day gives one to claim, and each finished bounty gives another.") });
  chosen.forEach((o, n) => {
    const bounty = !o.offer ? null : o.offer.held ? t("counts for your active bounty") : t("for offer {letter}, pick once the spot is free", { letter: offerLetter(o.offer) });
    steps.push({ kind: "go", option: o, offer: o.offer || null, bounty, taken: n > 0, text: n ? t("Taken? → {spot}", { spot: o.name }) : t("Go to {spot}", { spot: o.name }), why: goWhy(o, n, why) });
  });
  // The end of the chain: label is its text without the "Taken? →" lead.
  const end = (label) => ({ label, text: chosen.length ? t("Taken? → {spot}", { spot: label }) : label });
  if (more) steps.push(Object.assign({ kind: "seeSpots", taken: true, why: t("More spots still beat a reroll than fit here.") }, end(t("See Spots for more"))));
  else if (plan) steps.push(Object.assign({ kind: "reroll", taken: chosen.length > 0, tokens, dropsBounty: !!active, why: rerollWhy(cutoff, skipped, why) }, end(t("Reroll and re-plan"))));
  else steps.push(Object.assign({ kind: "seeSpots", taken: chosen.length > 0, why: seeSpotsWhy({ unknown, tokens, model: !!sc.model, t }) },
    end(skipped.length && !chosen.length ? t("See Spots for more, or free a spot below") : t("See Spots for more"))));
  const notes = skipped.map((x) => t("Skipped {spot}: marked taken {min} min ago.", { spot: x.name, min: x.mins }));
  return { steps, notes, options, chosen, skipped, cutoff, tokens, hours: H, pct,
    pool: sc.model ? { known: sc.model.known, size: sc.model.rows.length } : null };
}
