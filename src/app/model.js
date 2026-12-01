// The app's model of one character at one moment: compute()'s result plus the functions screens and view models need
// on top of it (numbers per creature, the reroll model, weekly tasks, the planner). Everything is a function of the
// state, the derived values and `now`, so the same model backs the screens, the view models and the golden capture.
import { VOCATIONS, SLOTS, DIFFICULTIES, tokenCap as capOf } from "../data/rules.js";
import { compute, ownHunts } from "./compute.js";
import { readSources, readSettings, readGoal, readBounty, readOfferOdds, readOfferLog, readTalisman, readBountyUpgrades, readEbp, readCompareElite } from "../store/schema.js";
import { norm } from "../core/text.js";
import { effective } from "../core/numbers.js";
import { metrics } from "../core/metrics.js";
import { poolModel as corePoolModel, readReroll, solvePlan, planKey, commonMax, blendedOdds, loggedOdds } from "../core/reroll.js";
import { compareDifficulties } from "../core/difficulty.js";
import { scoringWeights } from "../core/score.js";
import { weeklyBonus as coreWeeklyBonus, serverDay, ANY_CREATURE } from "../core/weekly.js";
import { weeklyState, weeklyTaskRows, openWeeklyTasks } from "./weekly.js";
import { spotIndex as coreSpotIndex, spotNumbers, lensCheck as coreLensCheck, huntCheck } from "../core/spots.js";
import { noNumsWhy as coreNoNumsWhy } from "../core/explain.js";
import { eliteNums, eliteHuntsAt, eliteRec } from "../core/elite.js";
import { spotRates } from "../core/rates.js";
import { heldTask as coreHeldTask, spotValue as coreSpotValue, scaleSpots, spotScores as coreSpotScores, planOffers as corePlanOffers,
  planOptions as corePlanOptions, planChain as corePlanChain, todayFactor as coreTodayFactor, preyAdvice as corePreyAdvice } from "../core/plan.js";
import { GOAL_KEYS } from "../core/score.js";
import { EN } from "../core/i18n.js";

// Reroll tokens assumed while the player hasn't set theirs: enough that the plan suggests rerolling bad offers.
export const ASSUMED_TOKENS = 5;

// A reroll plan cache shared across models (solvePlan is the slow part); keyed by planKey.
export function makePlanCache() { return { key: "", plan: null, diffs: {} }; }

// state: compute()'s state plus {creatures (shared creature settings), planner {state, marks, occupancy}, spotMeta,
// expTable (PL_EXP), hpTable (PL_HP)}. derived: compute(state, now), or null to compute it here. opts.planCache: makePlanCache().
export function makeModel(state, derived, now, opts) {
  const d = derived || compute(state, now), p = state.profile || {}, catalog = state.catalog, entries = state.entries, t = state.t || EN;
  const cache = (opts && opts.planCache) || makePlanCache(), at = new Date(now);
  const pl = state.planner || {}, plState = pl.state || {};
  const vocation = p.vocation || VOCATIONS[0], sources = readSources(p), refOn = sources.reference && state.reference.length > 0, otherOn = refOn && sources.otherVocation;
  const settings = readSettings(p, plState);

  const weights = () => scoringWeights(readGoal(p));
  const chalRates = () => (p.chalRates && typeof p.chalRates === "object" ? p.chalRates : {});
  const slots = () => {
    const sl = p.slots || {}, known = (x) => catalog.bySlug[x];
    return { preferred: Array.isArray(sl.preferred) ? sl.preferred.filter(known).slice(0, SLOTS.max) : [],
      unwanted: Array.isArray(sl.unwanted) ? sl.unwanted.filter(known).slice(0, SLOTS.max) : [] };
  };
  const minLevelFor = (c) => { const doc = (state.creatures || {})[c.slug], v = doc && doc.minLevel && doc.minLevel[vocation]; return typeof v === "number" && v > 0 ? v : null; };
  const lockedFor = (c) => { const ml = minLevelFor(c), lvl = Number(p.level) || 0; return !!(ml && lvl && lvl < ml); };
  const ratingOf = (c) => { const r = entries[c.slug]; return (r && r.rating) || null; };
  const eff = (c) => effective(entries[c.slug], d.derived[c.slug]);
  // elite: the metrics on an Elite task (rec turned into its Elite numbers: the creature's Elite hunts, else the estimate).
  const metricsFor = (c, rec, diff, kills, mult, rewardExp, elite) => {
    const cx = d.ctx(diff);
    if (elite) rec = eliteRec(rec, c.slug, { own: d.eliteDerived[c.slug] ? effective(null, d.eliteDerived[c.slug]) : null, spotKph: cx.spotKph, expTable: state.expTable });
    return metrics(c, rec, Object.assign(cx, { kills, mult, rewardExp, elite: !!elite }));
  };
  const boardDiff = () => (state.difficulty === "all" ? "master" : state.difficulty);
  // The Elite Bounty Points shop's upgrades the character bought, and its Elite Bounty Points (null when not typed).
  const upgrades = () => Object.assign(readBountyUpgrades(p), { ebp: readEbp(p) });
  // The character's reroll token cap: 10, or 20 with the Double Reroll Token Cap.
  const tokenCap = () => capOf(readBountyUpgrades(p).doubleTokenCap);
  // The bounty (store readBounty): difficulty, reroll tokens (at most the cap), offers or the active bounty. Tokens never
  // set are assumed (ASSUMED_TOKENS, with assumed: true), so the plan still weighs a reroll until the player sets theirs.
  const bounty = () => {
    const b = readBounty(plState, p, { known: (s) => !!catalog.bySlug[s], slugOf: (name) => { const c = catalog.byName[norm(name || "")]; return c ? c.slug : null; } });
    return Object.assign(b, b.tokens == null ? { tokens: ASSUMED_TOKENS, assumed: true, cap: tokenCap(), level: Number(p.level) || null, compareElite: readCompareElite(p) }
      : { tokens: Math.min(b.tokens, tokenCap()), assumed: false, cap: tokenCap(), level: Number(p.level) || null, compareElite: readCompareElite(p) });
  };
  // Reroll settings: tokens from the bounty; hours per day and the unknown-creature assumption from the profile.
  const rerollSettings = () => { const b = bounty(); return readReroll(Object.assign({}, p.reroll, { left: b.tokens }), tokenCap()); };
  // Silver and Gold: the character's own odds (typed), else the guess blended with its logged offers (n of them; 0:
  // the guess as it is); the logged offers.
  const offerOdds = () => {
    const o = readOfferOdds(p.offerOdds);
    if (o) return { odds: o, typed: true, n: 0 };
    const b = blendedOdds(readOfferLog(p.rewardObs));
    // Platinum only once the log has one (its share starts at 0%: decision of 2026-12-01).
    return { odds: Object.assign({ silver: b.silver, gold: b.gold }, b.platinum > 0 ? { platinum: b.platinum } : {}), typed: false, n: b.n };
  };
  const offerLog = () => readOfferLog(p.rewardObs);
  // Whether the board's three offers are the last three logged for its difficulty (a board is logged once).
  const boardLogged = () => {
    const b = bounty(), last = (offerLog()[b.difficulty] || []).slice(-3);
    if (b.mode !== "offers" || last.length < 3 || b.offers.some((o) => !o.slug)) return false;
    return b.offers.every((o, i) => norm(last[i].name || "") === norm(catalog.bySlug[o.slug].name));
  };
  const poolModels = {};
  const poolArgs = (diff) => {
    const sl = slots();
    return { weights: weights(), preferred: sl.preferred, unwanted: sl.unwanted, unknown: rerollSettings().unknown,
      odds: offerOdds().odds, elite: readCompareElite(p),
      pool: catalog.poolOf(diff).map((c) => ({ it: c, e: eff(c), blocked: ratingOf(c) === "X" || lockedFor(c) })),
      metricsFor: (it, e, kills, mult, elite) => metricsFor(it, e, diff, kills, mult, null, elite) };
  };
  const poolModel = (diff) => {
    if (!(diff in poolModels)) poolModels[diff] = corePoolModel(diff, poolArgs(diff));
    return poolModels[diff];
  };
  // The bounty difficulties compared on one scale (core/difficulty.js), once per model; null without a goal.
  let compared;
  const difficultyCompare = () => {
    if (compared !== undefined) return compared;
    const own = DIFFICULTIES.map((x) => poolModel(x));
    if (!own.some(Boolean)) return (compared = null);
    const scale = commonMax(own), models = {}, set = rerollSettings(), b = bounty(), diffs = cache.diffs || (cache.diffs = {});
    DIFFICULTIES.forEach((x, i) => { models[x] = own[i] && corePoolModel(x, Object.assign(poolArgs(x), { scale })); });
    const solve = (m) => {
      const key = planKey(m, set.hpd, tokenCap()), c = diffs[m.diff];
      if (!c || c.key !== key) diffs[m.diff] = { key, plan: solvePlan(m, set.hpd, tokenCap()) };
      return diffs[m.diff].plan;
    };
    return (compared = compareDifficulties(models, solve, { tokens: set.left, current: b.difficulty, active: b.mode === "active" && !!b.active }));
  };
  const rerollPlan = (model, hpd) => {
    const key = planKey(model, hpd, tokenCap());
    if (cache.key !== key) { cache.key = key; cache.plan = solvePlan(model, hpd, tokenCap()); }
    return cache.plan;
  };
  // The offers being chosen from (none once a bounty is picked), as {slug, name, kills, kind, exp}.
  const boardOffers = () => {
    const b = bounty();
    return b.mode === "active" ? [] : b.offers.map((o) => Object.assign({ name: o.slug && catalog.bySlug[o.slug] ? catalog.bySlug[o.slug].name : "" }, o));
  };

  // Weekly kill tasks.
  const weekly = () => weeklyState(p, ownHunts(state.sessions, state.pid), catalog, at);
  const weeklyRows = () => weeklyTaskRows(weekly(), catalog);
  const openWeeklies = () => openWeeklyTasks(weekly(), catalog);
  const weeklyBonus = (spot, hours, selfSlug, selfKills) => coreWeeklyBonus(d.weeklyNow, spot && d.spotKph[spot], hours, selfSlug, selfKills);

  // The planner.
  // The active bounty as the plan values it: {slug, kills, done (kills − kills left), killsLeft, kind, exp}; null while
  // choosing offers.
  const held = () => {
    const a = bounty().active;
    if (!a || bounty().mode !== "active") return null;
    const kills = a.kills || a.killsLeft;
    return { slug: a.slug, kills, done: kills != null && a.killsLeft != null ? kills - a.killsLeft : 0, killsLeft: a.killsLeft, kind: a.kind, exp: a.exp, ...(a.elite ? { elite: true } : {}) };
  };
  const today = () => {
    // The boosted creature changes at every server save, so yesterday's entry doesn't count.
    const t = plState.today || {};
    return { boosted: t.boostedDay === serverDay(now) ? t.boosted : null, prey: t.prey || [], event: t.event || 0 };
  };
  const todayFactor = (kph, td) => coreTodayFactor(kph, td, { catalog, expTable: state.expTable, t });
  // Every spot with the hunts that count for the character. lens (the Spots list's All vocations and Any level) widens
  // which of them count there as it widens the reference spots shown (core huntCheck), for that list's numbers only.
  const indexes = {};
  const spotIndex = (lens) => {
    const key = lens ? (lens.allVocations ? "v" : "") + (lens.anyLevel ? "l" : "") : "";
    if (!indexes[key]) indexes[key] = coreSpotIndex({ reference: state.reference, sessions: state.sessions, catalog, spotMeta: state.spotMeta, userSpots: state.userSpots,
      skip: key ? (x, sp) => huntCheck(x, sp, d.huntCtx, lens) : (x) => d.hunts.why.get(x) || "" });
    return indexes[key];
  };
  // The share of a hunt at a spot spent killing: 0 where the character says respawn is the limit, else the default.
  const killTime = (sp) => (plState.respawnLimit && plState.respawnLimit[sp.id] ? 0 : null);
  const spotNums = (sp) => spotNumbers(sp, { catalog, xpMode: p.xpMode, refOn, otherOn, picks: d.picks, calib: d.calib, calibOther: d.calibOther, vocation, xpBoost: d.xpBoost, expTable: state.expTable,
    killTime: killTime(sp), hpTable: state.hpTable });
  const heldTask = (h, diff) => coreHeldTask(h, diff, { catalog, chalRates: chalRates() });
  // Which creature to put Prey on at a spot, and what the biggest Prey of each kind adds there.
  const preyAdvice = (sp) => corePreyAdvice(spotNums(sp), { expTable: state.expTable, hpTable: state.hpTable }, killTime(sp));
  const tal = readTalisman(p);
  // A spot's numbers on an Elite task on slug (core/elite.js): its Elite hunts on that creature when the character logged
  // any there, else the estimate. active: the task is already picked, so its Elite setting is fixed: untested profit
  // then stays the spot's normal profit (flagged), as there's nothing to choose; for an offer it stays untested (null).
  const eliteSpotNums = (sp, nums, slug, active) => {
    const hunts = eliteHuntsAt(sp.sessions, slug);
    const own = hunts.length ? spotRates(hunts, catalog, () => sp.id, p.xpMode === "xp" ? "xp" : "rawXp", state.expTable, () => killTime(sp), state.hpTable)[sp.id] : null;
    const en = eliteNums(nums, slug, { own, expTable: state.expTable });
    return en && en.profitUntested && active ? Object.assign({}, en, { pph: en.normalPph, lph: nums.lph }) : en;
  };
  const spotValue = (sp, o) => {
    o = o || {};
    let nums = spotNums(sp);
    if (!nums) return null;
    if (o.held && o.held.elite) nums = eliteSpotNums(sp, nums, o.held.slug, !!o.held.held) || nums;
    return coreSpotValue(sp, nums, { hours: o.hours, held: o.held, diff: o.diff || boardDiff(), today: o.today, travel: o.travel, weekly: o.weekly || openWeeklies(), killTime: killTime(sp), talismanWeekly: readBountyUpgrades(p).weeklyTalisman },
      { catalog, chalRates: chalRates(), entries, bestiaryBonus: tal.bestiary, talismanLoot: tal.loot, talismanDamage: tal.damage, raidP: d.raidP, expTable: state.expTable, hpTable: state.hpTable, t });
  };
  const scaleArgs = (diff) => { const w = weights(); return { weights: w, model: GOAL_KEYS.some((k) => w[k] > 0) ? poolModel(diff) : null }; };
  const plScale = (values, diff) => scaleSpots(values, scaleArgs(diff));
  const spotScores = (values, diff) => coreSpotScores(values, scaleArgs(diff || boardDiff()));
  const planOffers = (board, h, diff) => corePlanOffers(board, h, diff, catalog, { compareElite: readCompareElite(p) });
  // Whether Elite points matter to this character yet (the goal mixer shows their weight): weighed already, an Elite
  // offer or task now, a hunt it logged on an Elite task, or a shop upgrade not bought yet (decision of 2026-12-01).
  // With the Bounty Talisman for Weekly Tasks: the open weekly tasks' creatures (not Any Creature) among kills
  // ([{slug}], all of them when not given), which the Talisman applies to; none without the upgrade.
  const talismanWeekly = (kills) => {
    if (!readBountyUpgrades(p).weeklyTalisman) return [];
    const open = openWeeklies().map((w) => w.key).filter((k) => k !== ANY_CREATURE && catalog.bySlug[k]);
    return kills ? open.filter((k) => kills.some((x) => x.slug === k)) : open;
  };
  const eliteRelevant = () => {
    const b = bounty(), u = readBountyUpgrades(p);
    return readGoal(p).elite > 0 || (b.active && b.active.elite) || b.offers.some((o) => o.elite) || !u.weeklyTalisman || !u.doubleTokenCap
      || ownHunts(state.sessions || [], state.pid).some((x) => x.elite);
  };
  const lensCheck = (sp, lens) => coreLensCheck(sp, lens, { level: p.level, vocation, otherOn });
  const noNumsWhy = (sp) => coreNoNumsWhy(sp, { level: p.level, vocation, refOn, otherOn, t });
  const planOptions = (o) => {
    o = o || {};
    const diff = o.diff || boardDiff(), H = o.hours > 0 ? o.hours : null, wk = o.weekly || openWeeklies();
    const offers = planOffers(o.offers || boardOffers(), o.held, diff), idx = o.index || spotIndex();
    const po = corePlanOptions({ index: idx, offers, hours: H, team: o.team,
      inLens: (sp) => (o.blocked && o.blocked[sp.id] ? "blocked" : lensCheck(sp, o.lens)),
      valueAt: (sp, offer) => spotValue(sp, { hours: H, held: offer, diff, weekly: wk, today: o.today, travel: o.travel }),
      scale: (all) => plScale(all, diff) });
    po.diff = diff;
    return po;
  };
  const planChain = (o) => {
    o = o || {};
    const set = rerollSettings(), po = planOptions(o);
    return corePlanChain(po, { t, diff: po.diff, now: o.now != null ? o.now : now, marks: o.marks, tokens: o.tokens != null ? o.tokens : set.left, tokenCap: tokenCap(), rarityNote: loggedOdds(offerLog()).nNew > 0,
      tokensUnknown: o.tokensUnknown, hpd: set.hpd, solve: rerollPlan, occupancy: o.occupancy, world: o.world, markMinutes: settings.takenMinutes });
  };
  // The planner's own context for planChain and planOptions: its saved session length, difficulty, held offer, today's
  // bonuses, travel times, the spots it can't go to (blocked: left out of the options), occupancy and world (from the
  // character settings).
  const plannerCtx = (extra) => Object.assign({ hours: plState.fixedHours, tokensUnknown: !rerollSettings().hasLeft, diff: bounty().difficulty, held: held(), today: today(),
    travel: plState.travel, blocked: plState.noAccess, occupancy: pl.occupancy, world: settings.world }, extra || {});

  return { derived: d, now, sources, settings, bounty, weights, chalRates, slots, minLevelFor, lockedFor, ratingOf, eff, metricsFor, boardDiff, upgrades, tokenCap, talismanWeekly, eliteRelevant, rerollSettings, offerOdds, offerLog, boardLogged, poolModel, rerollPlan, difficultyCompare,
    boardOffers, weekly, weeklyRows, openWeeklies, weeklyBonus, held, today, todayFactor, spotIndex, spotNums, heldTask, spotValue, plScale, spotScores,
    planOffers, lensCheck, noNumsWhy, planOptions, planChain, plannerCtx, preyAdvice };
}
