// View models: plain data shaped for a screen, so the UI makes no decisions. Visible text is in the current language
// (app/lang.js): strings are written in English and translated with t(); tables keep English marked with _() and are
// translated where they're shown.

import { VOCATIONS, PREY, PREY_SLOTS, EXP_EVENTS, SLOTS, TOKEN_CAP } from "../data/rules.js";
import { readSources, readHuntSources, sourcesPreset, SOURCE_PRESETS, readSettings, TAKEN_MINUTES, THEMES, readGoal, readHunting, LEVEL_WINDOWS, readTalisman, readBountyUpgrades, readEbp } from "../store/schema.js";
import { huntKey } from "../store/migrate.js";
import { GOAL_KEYS, PRESET_IDS, presetOf } from "../core/score.js";
import { fmtBig, fmtHours, fmtSmall, fmtField, pct, norm } from "../core/text.js";
import { creatureInPool, poolsOf, topPool } from "../core/catalog.js";
import { bestiaryOf } from "../core/metrics.js";
import { manualNums, NUM_FIELDS } from "../core/numbers.js";
import { staleProfitText } from "../core/reference.js";
import { slotOdds, slotSuggestions } from "../core/slots.js";
import { aVoc } from "../core/explain.js";
import { spotMinLevel } from "../core/spots.js";
import { parseSession, sessionProblems } from "../core/session.js";
import { weekKey, serverDay, weeklyDifficulties } from "../core/weekly.js";
import { markAge, markActive } from "../core/occupancy.js";
import { isChallengingMaster, difficultyLock } from "../core/rewards.js";
import { loggedOdds } from "../core/reroll.js";
import { preferredCheck } from "../core/slots.js";
import { t, _, translator, locale } from "./lang.js";
import { LANGS } from "../core/i18n.js";

// The language options, each in its own language.
const langOptions = () => LANGS.map(([value, label]) => ({ value, label }));

// Short vocation names, as players write them.
export const VOC_SHORT = { "Elite Knight": "EK", "Royal Paladin": "RP", "Elder Druid": "ED", "Master Sorcerer": "MS", "Exalted Monk": "EM" };

// A character's name, or "EK 615" until it has one.
export function displayName(p) {
  p = p || {};
  if (p.name && String(p.name).trim()) return String(p.name).trim();
  return (VOC_SHORT[p.vocation] || t("Character")) + (p.level ? " " + p.level : "");
}

// The header: app name and the character switcher ("Main EK ▾" over "Elite Knight · 615").
export function headerView({ profile }) {
  if (!profile) return { appName: "Hunt Planner", character: null };
  const name = displayName(profile), voc = profile.vocation || VOCATIONS[0], sub = voc + (profile.level ? " · " + profile.level : "");
  return { appName: "Hunt Planner", character: { name, sub,
    label: profile.level ? t("Character: {name}, {voc} level {level}. Change character", { name, voc, level: profile.level }) : t("Character: {name}, {voc}. Change character", { name, voc }) } };
}

// First run: the five vocations and a level; ready once the level is a number.
export function firstRunView({ vocation, level, lang }) {
  vocation = VOCATIONS.indexOf(vocation) !== -1 ? vocation : VOCATIONS[0];
  const lvl = String(level || "").replace(/[^0-9]/g, "").slice(0, 4), ready = !!vocation && Number(lvl) > 0;
  return {
    vocations: VOCATIONS.map((v) => ({ name: v, pressed: v === vocation })), level: lvl, ready, lang, langs: langOptions(),
    note: ready ? t("{voc}, level {level}.", { voc: vocation, level: lvl }) : t("Type your level to continue."),
  };
}

// The goal mixer (Plan's Goal chip and its editor). goal: the character's weights 0-5 (store readGoal).
const GOAL_ROWS = [["xp", _("Exp")], ["profit", _("Profit")], ["charm", _("Charm points")], ["bounty", _("Bounty points")], ["elite", _("Elite points")]];
const PRESET_LABELS = { exp: _("Exp"), profit: _("Profit"), mostly: _("Mostly exp, some profit"), balanced: _("Balanced"), charm: _("Charm points"), bounty: _("Bounty points") };
// showElite: the Elite points row is shown (model.eliteRelevant(); always while its weight is above 0).
export function goalMixView(goal, showElite) {
  const preset = presetOf(goal), total = GOAL_KEYS.reduce((a, k) => a + (goal[k] || 0), 0);
  const rowsShown = GOAL_ROWS.filter(([k]) => k !== "elite" || showElite || goal.elite > 0);
  const split = GOAL_ROWS.filter(([k]) => goal[k] > 0).map(([key, name]) => ({ key, name: t(name), pct: Math.round(goal[key] / total * 100) }));
  return {
    chip: { label: t("Goal"), value: preset === "custom" ? t("Custom mix") : t(PRESET_LABELS[preset]), set: true },
    presets: PRESET_IDS.map((id) => ({ id, label: t(PRESET_LABELS[id]), pressed: id === preset })),
    rows: rowsShown.map(([key, name]) => ({ key, name: t(name), value: goal[key] || 0,
      options: [0, 1, 2, 3, 4, 5].map((n) => ({ n, pressed: (goal[key] || 0) === n, label: n === 0 ? t("{goal} weight 0, off", { goal: t(name) }) : t("{goal} weight {n}", { goal: t(name), n }) })) })),
    split, shareText: total === 0 ? t("Nothing weighted yet, so the plan uses Exp.") : split.map((p) => p.name + " " + p.pct + "%").join(" · "),
  };
}

// The Bounty chip and its editor. b: the model's bounty(); catalog: makeCatalog(...).
const DIFF_LABELS = [["master", _("Master")], ["expert", _("Expert")], ["adept", _("Adept")], ["beginner", _("Beginner")]];
// level: the character's; a difficulty it doesn't reach (core difficultyLock) is disabled, with the reason.
const lockReason = (diff, level) => { const need = difficultyLock(diff, level); return need ? t("{difficulty} needs level {level}", { difficulty: t(DIFF_NAME[diff]), level: need }) : ""; };
const diffOptions = (level) => DIFF_LABELS.map(([value, label]) => {
  const need = difficultyLock(value, level);
  return { value, label: need ? t("{difficulty} (needs level {level})", { difficulty: t(label), level: need }) : t(label), disabled: !!need, reason: lockReason(value, level) };
});
// A signed percentage: "+12%", "−40%".
const signedPct = (g) => (g >= 0 ? "+" : "−") + Math.abs(Math.round(g * 100)) + "%";
// The bounty difficulties compared (model.difficultyCompare()): a line saying what to do, and a row per difficulty with
// its value against the current one (or the best, when the current one has too few numbers) and its coverage.
export function difficultyAdvice(cmp) {
  if (!cmp) return null;
  const name = (d) => t(DIFF_NAME[d]), cur = cmp.rows.filter((r) => r.diff === cmp.current)[0];
  const rated = cmp.rows.filter((r) => r.rate > 0), top = rated.slice().sort((a, b) => b.rate - a.rate)[0];
  const ref = cur && cur.rate > 0 ? cur : top, best = cmp.best ? cmp.rows.filter((r) => r.diff === cmp.best)[0] : null;
  let line;
  if (best && best.gain != null) {
    line = t("{difficulty} looks about {pct}% better for your goal.", { difficulty: name(best.diff), pct: Math.round(best.gain * 100) }) + " "
      + (cmp.free ? t("Switch in game now: it’s free while your bounty is active, and your next board uses it.") : t("That counts the reroll token a switch costs while you choose; it’s free while a bounty is active."));
  } else if (best) line = t("{difficulty} looks best for your goal; {current} has too few numbers to compare.", { difficulty: name(best.diff), current: name(cmp.current) });
  else if (!ref) line = t("Not enough numbers yet to compare difficulties.");
  else line = rated.some((r) => r.diff !== cmp.current && r.rate > ref.rate) ? t("{difficulty} is close to the best for your goal.", { difficulty: name(cmp.current) })
    : t("{difficulty} suits your goal best right now.", { difficulty: name(cmp.current) });
  return {
    line, suggest: !!best,
    rows: cmp.rows.slice().reverse().map((r) => ({ diff: r.diff, name: name(r.diff), current: r.diff === cmp.current, best: r.diff === cmp.best,
      value: !r.enough ? t("Too few numbers") : r.needsToken ? t("Needs a reroll token") : r === ref ? (r.diff === cmp.current ? t("Current") : t("Best"))
        : ref ? signedPct(r.rate / ref.rate - 1) : "–",
      coverage: t("{known} of {size}", { known: r.known, size: r.size }) })),
    note: t("Long-run value per hour for your goal, rerolling as the plan does. Only Master’s task reward is verified in game."),
  };
}

// "Preferred creatures came up in 12 of 60 offers (20%). The ×5 model expects 18.2%; with no extra weight it would be
// 4.1%. Too few offers to tell them apart yet." from core/slots.js preferredCheck; null with nothing to count.
const CHECK_ENOUGH = 300;
export function slotsCheckText(c) {
  if (!c || !c.n) return c && c.unwanted ? unwantedSeen(c.unwanted) : null;
  return [t.n(c.n, "Preferred creatures came up in {pref} of {n} offer ({share}%).", "Preferred creatures came up in {pref} of {n} offers ({share}%).", { pref: c.pref, share: pct1(c.share) }),
    t("The ×{weight} model expects {expected}%; with no extra weight it would be {plain}%.", { weight: SLOTS.preferredWeight, expected: pct1(c.expected), plain: pct1(c.plain) }),
    c.n < CHECK_ENOUGH ? t("Too few offers to tell them apart yet.") : null, c.unwanted ? unwantedSeen(c.unwanted) : null].filter(Boolean).join(" ");
}
const unwantedSeen = (n) => t.n(n, "An Unwanted creature was offered {n} time, so Unwanted doesn’t take a creature out of the pool.",
  "Unwanted creatures were offered {n} times, so Unwanted doesn’t take a creature out of the pool.");

// Silver and Gold odds (Advanced mode): what the plan uses, the logged offers, and logging this board.
// o: model.offerOdds() {odds, typed, n (offers the blend counts)}; log: model.offerLog(); logged: model.boardLogged(); b: the bounty.
const pct1 = (x) => String(Math.round(x * 10) / 10);
export function oddsView(o, log, logged, b) {
  const L = loggedOdds(log), filled = b.offers.every((x) => x.slug);
  const vals = { silver: pct1(o.odds.silver), gold: pct1(o.odds.gold), platinum: pct1(o.odds.platinum || 0) };
  // Platinum (Winter Update 2026) is named once the plan has odds for it.
  const plat = o.odds.platinum > 0;
  return {
    silver: vals.silver, gold: vals.gold, platinum: vals.platinum, typed: o.typed,
    line: plat ? (o.typed ? t("The plan uses your odds: Silver {silver}%, Gold {gold}%, Platinum {platinum}% per offer.", vals)
      : t("The plan follows your log: Silver {silver}%, Gold {gold}%, Platinum {platinum}% per offer.", vals))
      : o.typed ? t("The plan uses your odds: Silver {silver}%, Gold {gold}% per offer.", vals)
      : o.n > 0 ? t("The plan follows your log: Silver {silver}%, Gold {gold}% per offer. It starts from a guess and moves toward your logged boards as they add up.", vals)
      : t("The plan uses a guess: Silver {silver}%, Gold {gold}% per offer. The real odds aren’t published.", vals),
    logged: (L.n ? t.n(L.n, "{n} offer logged: Silver {silver}%, Gold {gold}%.", "{n} offers logged: Silver {silver}%, Gold {gold}%.", { silver: pct1(L.silver), gold: pct1(L.gold) })
      : t("No boards logged yet.")) + (L.nNew ? " " + t.n(L.nNew, "Since the winter update: {n} offer, Platinum {platinum}%.", "Since the winter update: {n} offers, Platinum {platinum}%.", { platinum: pct1(L.newPlatinum) }) : "")
      + (o.typed ? " " + t("Typed odds win over your log.") : ""),
    rarityNote: t("Each creature you skip comes back likelier Silver, Gold or Platinum; picking a rare one resets it. The chances aren’t published, so the plan doesn’t count it."),
    // The ×5 Preferred weight against the logged boards (those logged with their lists), once any counts.
    slots: slotsCheckText(preferredCheck(log)),
    board: !(b.mode === "active" && b.active) ? { canLog: filled && !logged,
      text: logged ? t("This board is logged.") : !filled ? t("Fill in all three offers to log this board.") : t("Picking an offer or rerolling here logs the board by itself. Use this if you won’t.") } : null,
  };
}

// slots: the model's {preferred, unwanted} lists (slugs), or none. cmp: model.difficultyCompare(), when wanted.
// odds: oddsView(…) in Advanced mode, else none.
export function bountyView(b, catalog, slots, cmp, odds) {
  const sl = slots || { preferred: [], unwanted: [] };
  const mark = (slug) => (!slug ? null : sl.preferred.indexOf(slug) !== -1 ? { kind: "pref", text: "★ " + t("Preferred") }
    : sl.unwanted.indexOf(slug) !== -1 ? { kind: "unw", text: "⊘ " + t("Unwanted") } : null);
  const c = (slug) => (slug && catalog.bySlug[slug]) || null, name = (slug) => (c(slug) ? c(slug).name : "");
  const tokens = b.tokens == null ? t("tokens not set") : b.assumed ? t.n(b.tokens, "{n} token (assumed)", "{n} tokens (assumed)") : t.n(b.tokens, "{n} token", "{n} tokens");
  const n = b.offers.filter((o) => o.slug).length;
  const active = b.mode === "active" && b.active;
  const chip = active ? { set: true, value: name(b.active.slug) + " · " + tokens }
    : n ? { set: true, value: t.n(n, "{n} offer", "{n} offers") + " · " + tokens } : b.tokens != null ? { set: true, value: t("No offers") + " · " + tokens } : { set: false, value: "" };
  return {
    chip: Object.assign({ label: t("Bounty"), warn: b.tokens === 0 }, chip), mode: active ? "active" : "offers", difficulty: b.difficulty, tokens: b.tokens,
    tokenCap: b.cap || TOKEN_CAP.base,
    tokensNote: b.assumed ? t("Assumed. Set what you have in game.") : b.tokens === 0 ? t("None left: the plan won’t suggest a reroll.") : "",
    difficulties: diffOptions(b.level),
    diffNote: lockReason(b.difficulty, b.level),
    intro: active ? t("Your active bounty, as the game shows it.") : t("The three offers on your board."),
    advice: difficultyAdvice(cmp),
    lists: sl.preferred.length || sl.unwanted.length ? t("★ Preferred {preferred} of {max} · ⊘ Unwanted {unwanted} of {max}", { preferred: sl.preferred.length, unwanted: sl.unwanted.length, max: SLOTS.max })
      : t("Preferred and Unwanted lists: not set"),
    // Offer kinds, Platinum since the Winter Update 2026 (Silver, Gold and Platinum are the game's names).
    kinds: [{ value: "normal", label: t("Normal") }, { value: "silver", label: "Silver" }, { value: "gold", label: "Gold" }, { value: "platinum", label: "Platinum" }],
    offers: b.offers.map((o, i) => ({ i, letter: "ABC"[i], name: name(o.slug), kills: o.kills, kind: o.kind, exp: o.exp, elite: !!o.elite, mark: mark(o.slug),
      showExp: isChallengingMaster(b.difficulty, c(o.slug)), canPick: !!o.slug })),
    active: active ? { name: name(b.active.slug), kills: b.active.kills, killsLeft: b.active.killsLeft, kind: b.active.kind, exp: b.active.exp, elite: !!b.active.elite,
      showExp: isChallengingMaster(b.difficulty, c(b.active.slug)) } : null,
    note: t("Pick in game only once the spot is free: the other offers disappear."),
    compareElite: !!b.compareElite,
    eliteNote: t("Elite: its creature deals 75% more damage to you and takes 25% less from you. It pays double task exp plus Elite Bounty Points."),
    suggestions: catalog.poolOf(b.difficulty).map((x) => x.name),
    odds: odds || null,
  };
}

// The Plan screen (F2: Goal; F3: Bounty; F4 adds the rest). model: the active character's model; catalog for names.
// compare: work out the difficulty comparison (it's slow, so only while the Bounty editor is open).
export function planView(state, model, catalog, compare) {
  const p = state.profiles[state.pid] || {};
  const odds = model && state.advanced ? oddsView(model.offerOdds(), model.offerLog(), model.boardLogged(), model.bounty()) : null;
  return { goal: goalMixView(readGoal(p), !!(model && model.eliteRelevant())), bounty: model && catalog ? bountyView(model.bounty(), catalog, model.slots(), compare ? model.difficultyCompare() : null, odds) : null };
}

const MINUTES_LABEL = { 30: _("30 minutes"), 45: _("45 minutes"), 60: _("1 hour"), 120: _("2 hours") };
// How the reference is adjusted to this character, in plain words (Characters page).
export function calibrationText({ sources, calib, calibOther }) {
  if (!sources.reference) return t("Reference hunts are off, so only your own logged hunts are used.");
  const others = Object.keys(calibOther || {}).filter((v) => calibOther[v]);
  if (!calib) return t("Not adjusted to you yet: log a clean hunt at a spot with a reference hunt.");
  return sources.otherVocation && others.length
    ? t.n(calib.spots.length, "Adjusted to you from {n} logged spot (other vocations too: {others}).", "Adjusted to you from {n} logged spots (other vocations too: {others}).", { others: others.join(", ") })
    : t.n(calib.spots.length, "Adjusted to you from {n} logged spot.", "Adjusted to you from {n} logged spots.");
}

// The level windows for a character's hunts: [{value (percent; 0 is any level), label}].
function windowOptions(level) {
  return LEVEL_WINDOWS.map((w) => ({ value: w, label: !w ? t("Any level") : Number(level) > 0
    ? t("Within {pct}% of level {level} ({lo}–{hi})", { pct: w, level, lo: Math.ceil(level * (100 - w) / 100), hi: Math.floor(level * (100 + w) / 100) })
    : t("Within {pct}% of its level", { pct: w }) }));
}

// Characters and settings (full page). app: {state, profile()}; model: the active character's model, for the
// calibration line (or null before there is one).
export function charactersPageView(state, model) {
  const p = state.profiles[state.pid] || null, sources = readSources(p || {}), settings = readSettings(p || {}, state.planner && state.planner.state);
  const d = model && model.derived, hs = readHuntSources(p || {});
  return {
    canWrite: state.canWrite && state.status === "ready",
    pills: state.order.map((id) => { const x = state.profiles[id] || {}; return { id, label: displayName(x) + (x.level && x.name ? " · " + x.level : ""), pressed: id === state.pid }; }),
    character: p && { name: p.name || "", vocation: p.vocation || VOCATIONS[0], level: p.level || "", talisman: readTalisman(p), displayName: displayName(p),
      // The Elite Bounty Points shop's upgrades it bought, and its Elite Bounty Points ("" when not typed).
      upgrades: readBountyUpgrades(p), ebp: readEbp(p) == null ? "" : readEbp(p) },
    vocations: VOCATIONS,
    sources: { preset: sourcesPreset(sources), switches: sources,
      presets: [["mine", _("Mine only")], ["reference", _("+ Reference")], ["everything", _("Everything")]].map(([value, label]) => ({ value, label: t(label), switches: SOURCE_PRESETS[value] })),
      calibration: p ? calibrationText({ sources, calib: d && d.calib, calibOther: d && d.calibOther }) : "" },
    // Which of the hunts every character shares count for this one: those logged as another vocation, and how near
    // its level.
    hunts: { otherVocation: hs.otherVocation, window: hs.window, windows: windowOptions(p && p.level) },
    settings: { world: settings.world || "", takenMinutes: settings.takenMinutes, takenOptions: TAKEN_MINUTES.map((m) => ({ value: m, label: t(MINUTES_LABEL[m]) })) },
    advanced: state.advanced, theme: state.theme, themes: THEMES, lang: state.lang, langs: langOptions(),
    langNote: state.lang && state.lang !== "en" ? t("Translations are new: if something reads wrong, please report it.") : "",
    backupNote: state.local ? t("Your data stays in this browser. A backup moves it to another device.") : t("Your data syncs across your devices."),
    notice: state.notice,
  };
}


// ---------- the Plan screen (F4) ----------
const HOURS = [[null, _("No limit")], [0.5, "30 min"], [1, "1 h"], [1.5, "1.5 h"], [2, "2 h"], [3, "3 h"], [4, "4 h"]];
const PREY_KINDS = [["xp", _("Exp")], ["loot", _("Loot")], ["damage", _("Damage")], ["defense", _("Defense")]];
const SOURCE_LABELS = { mine: _("Mine only"), reference: _("+ Reference"), everything: _("Everything"), custom: _("Custom") };

// Whose hunts these are, by vocation and level: "EK 615–631", "EK 615–631, RP 45".
export function huntsWho(list) {
  const by = {}, order = [];
  (list || []).forEach((x) => {
    const v = VOC_SHORT[x.vocation] || "", lvl = Number(x.level) || 0;
    if (!by[v]) { by[v] = { lo: Infinity, hi: 0 }; order.push(v); }
    if (lvl) { by[v].lo = Math.min(by[v].lo, lvl); by[v].hi = Math.max(by[v].hi, lvl); }
  });
  return order.map((v) => { const r = by[v]; return [v, r.hi ? (r.lo === r.hi ? String(r.lo) : r.lo + "–" + r.hi) : ""].filter(Boolean).join(" "); }).filter(Boolean).join(", ");
}

// The badges for a spot's numbers: where they come from, how old, how thin. sessions: the number of hunts logged
// there; who: whose they are (huntsWho).
export function sourceBadges(o, sessions, who) {
  const out = [], e = o.entry || {};
  if (o.src === "own") out.push({ kind: "yours", text: who ? t.n(sessions || 0, "Yours · {n} hunt · {who}", "Yours · {n} hunts · {who}", { who }) : t.n(sessions || 0, "Yours · {n} hunt", "Yours · {n} hunts") });
  else if (o.src === "refAdj") out.push({ kind: "refAdj", text: t("Reference, adjusted to you") });
  else if (o.src === "ref") out.push({ kind: "ref", text: t("Reference") });
  else if (o.src === "other" || o.src === "otherAdj") out.push({ kind: "other", text: t("Other vocation") });
  if (e.source && e.source.postRebalance === false) out.push({ kind: "older", text: t("Older · before the rebalance") });
  if (o.src === "own" && (o.huntHours != null ? o.huntHours : 0) < 1 && sessions < 2) out.push({ kind: "low", text: t("Low sample") });
  return out;
}

// The badges for a spot's value on an Elite task (core/plan.js spotValue's elite and profitUntested): where its kill
// rate comes from, and whether its profit is still untested for Elite. None when it isn't on an Elite task.
export function eliteBadges(o) {
  if (!o || !o.elite) return [];
  const out = [o.elite === "own" ? { kind: "yours", text: t("Elite: your hunts") } : { kind: "low", text: t("Elite: estimated kills") }];
  if (o.profitUntested) out.push({ kind: "older", text: t("Profit untested for Elite") });
  return out;
}

// state: the app state; model: the active character's model; catalog; now (ms).
export function planScreenView(state, model, catalog, now, compare) {
  const p = state.profiles[state.pid] || {}, pl = state.planner || {}, st = pl.state || {};
  const base = planView(state, model, catalog, compare), settings = readSettings(p, st), sources = readSources(p), hunting = readHunting(st);
  const name = (slug) => (slug && catalog.bySlug[slug] ? catalog.bySlug[slug].name : "");
  const idx = model.spotIndex(), spotName = (id) => (idx.spots[id] ? idx.spots[id].name : id), huntsAt = (id) => (idx.spots[id] ? idx.spots[id].sessions : []);

  // The chain.
  const ch = model.planChain(model.plannerCtx({ marks: pl.marks }));
  // Only when the spot has the bounty's (or the offer's) creature.
  const bountyLine = (s) => (!s.offer || !s.option.held ? null : s.offer.held ? t("Counts for your bounty: {creature}", { creature: s.offer.name })
    : s.offer.elite ? t("For offer {letter}: {creature}, Elite. Pick it with Elite on once the spot is free.", { letter: "ABC"[s.offer.i], creature: s.offer.name })
    : s.offer.flipped ? t("For offer {letter}: {creature}. Pick it with Elite off once the spot is free.", { letter: "ABC"[s.offer.i], creature: s.offer.name })
    : t("For offer {letter}: {creature}. Pick it once the spot is free.", { letter: "ABC"[s.offer.i], creature: s.offer.name }));
  const card = (s) => { const o = s.option; return { id: o.id, title: s.text, name: o.name, bounty: bountyLine(s), exp: fmtBig(o.m.xp), profit: o.m.profit != null ? fmtBig(o.m.profit) : "–",
    badges: sourceBadges(o, huntsAt(o.id).length, huntsWho(huntsAt(o.id))).concat(eliteBadges(o)), why: s.why, offer: s.offer && !s.offer.held ? { i: s.offer.i, letter: "ABC"[s.offer.i], name: s.offer.name } : null }; };
  const go = ch.steps.filter((s) => s.kind === "go").map(card), last = ch.steps[ch.steps.length - 1], b = model.bounty();
  const end = last.kind === "reroll" ? { kind: "reroll", title: last.label,
    line: (last.dropsBounty ? t("Drops your bounty.") + " " : "") + t.n(last.tokens, "{n} token left.", "{n} tokens left."), why: last.why }
    : { kind: "seeSpots", title: last.label, line: b.tokens === 0 ? t("No reroll tokens left.") : t("Every spot, best first."), why: last.why };
  // At 0 tokens the player confirms it once per server day (the daily token may be waiting); it replaces the claim step.
  const tokenCheck = b.tokens === 0 && !b.assumed && b.zeroChecked !== serverDay(now) ? { title: t("Out of reroll tokens?"),
    text: t("At 0 the plan can’t suggest a reroll. Claim today’s free token on the Task Board if you haven’t, then set how many you have.") } : null;
  const notices = ch.steps.filter((s) => s.kind === "finish").map((s) => ({ kind: s.kind, text: s.text, why: s.why }));
  const first = go[0] || null;
  const refNote = first && (first.badges[0] || {}).kind !== "yours" && (first.badges[0] || {}).kind !== "refAdj" ? t("Top players’ numbers: expect less until you log a hunt.") : null;

  // Taken spots: marks still in effect.
  const taken = Object.keys(pl.marks || {}).filter((id) => pl.marks[id].state === "taken" && markActive(pl.marks[id], now, settings.takenMinutes)).map((id) => {
    const age = Math.round(markAge(pl.marks[id], now)), left = Math.max(1, Math.ceil(settings.takenMinutes - markAge(pl.marks[id], now)));
    return { id, name: spotName(id), meta: (age < 1 ? t("Marked just now") : t("Marked {min} min ago", { min: age })) + " · " + t("clears in {min} min", { min: left }) };
  });

  // Hunting now: with offers still to choose, the offer this spot is for is the one to pick now.
  let huntingView = null;
  if (hunting) {
    const opt = ch.options.filter((o) => o.id === hunting.spotId)[0], off = opt && opt.offer && !opt.offer.held ? opt.offer : null;
    huntingView = { spotId: hunting.spotId, name: spotName(hunting.spotId), pick: off ? { i: off.i, letter: "ABC"[off.i], name: off.name } : null };
  }

  // The other chips and their editors.
  const wk = model.weekly(), rows = model.weeklyRows().filter((r) => r.name), done = rows.filter((r) => r.done);
  const anyTask = wk.current && wk.any && (wk.any.killsLeft != null || wk.any.done) ? { left: wk.any.killsLeft, done: wk.any.done } : null;
  const weekly = { chip: (rows.length || anyTask) && wk.current ? { set: true, value: t("{done} of {slots} done", { done: done.length, slots: wk.slots }) } : { set: false, value: "" },
    rows: wk.current ? rows.map((r) => ({ i: r.i, name: r.name, left: r.killsLeft, done: r.done })) : [], any: anyTask };
  const td = model.today(), prey = (td.prey || []).filter((q) => q.slug), adviceSpot = go.length ? model.spotIndex().spots[go[0].id] : null;
  const todayParts = [td.boosted ? t("{creature} boosted", { creature: name(td.boosted) }) : null, prey.length ? t.n(prey.length, "{n} prey", "{n} preys") : null,
    td.event ? t("+{pct}% event", { pct: td.event }) : null].filter(Boolean);
  const today = { chip: todayParts.length ? { set: true, value: todayParts.join(" · ") } : { set: false, value: "" },
    boosted: name(td.boosted), prey: ((st.today || {}).prey || []).map((q, i) => ({ i, name: name(q.slug), kind: q.kind, pct: q.pct,
      kinds: PREY_KINDS.map(([value, label]) => ({ value, label: t(label) })), sizes: preySizes(q.kind) })),
    canAddPrey: ((st.today || {}).prey || []).length < PREY_SLOTS, event: td.event || 0,
    events: [{ value: 0, label: t("No exp event") }, { value: EXP_EVENTS.double, label: t("Double experience (+{pct}%)", { pct: EXP_EVENTS.double }) }]
      .concat(EXP_EVENTS.world.map((x) => ({ value: x, label: t("World bonus +{pct}%", { pct: x }) }))), names: catalog.list.map((c) => c.name),
    // Which creature to put Prey on, for the spot the plan sends the character to first.
    advice: adviceSpot && preyAdviceText(model.preyAdvice(adviceSpot), name) ? { spot: adviceSpot.name, text: preyAdviceText(model.preyAdvice(adviceSpot), name) } : null };
  const hourLabel = (h) => { const x = HOURS.filter((y) => y[0] === h)[0]; return x ? t(x[1]) : h + " h"; };
  const time = { chip: st.fixedHours ? { set: true, value: hourLabel(st.fixedHours) } : { set: false, value: "" },
    value: st.fixedHours || null, options: HOURS.map(([value, label]) => ({ value, label: t(label) })) };
  const preset = sourcesPreset(sources);
  const data = { chip: { set: true, value: t(SOURCE_LABELS[preset]) }, preset,
    presets: ["mine", "reference", "everything"].map((value) => ({ value, label: t(SOURCE_LABELS[value]), switches: SOURCE_PRESETS[value] })) };

  return Object.assign(base, { weekly, today, time, data, steps: { first, fallbacks: go.slice(1), end, notices, tokenCheck, refNote, notes: ch.notes }, taken, hunting: huntingView });
}
// "Cobra Assassin, about 75% of the exp here. Biggest Prey: +1.2kk exp/h (40% exp) · +120k profit/h (40% loot) · +4.5%
// kills (25% damage)." from model.preyAdvice(sp); null when there's none.
export function preyAdviceText(a, name) {
  if (!a) return null;
  const parts = [t("+{amount} exp/h ({pct}% exp)", { amount: fmtBig(a.xp.xph), pct: a.xp.pct }),
    a.loot ? t("+{amount} profit/h ({pct}% loot)", { amount: fmtBig(a.loot.pph), pct: a.loot.pct }) : null,
    a.damage ? t("+{kills}% kills ({pct}% damage)", { kills: Math.round(a.damage.kills * 1000) / 10, pct: a.damage.pct }) : null].filter(Boolean);
  return t("{creature}, about {share}% of the exp here.", { creature: name(a.slug), share: Math.round(a.share * 100) }) + " " + t("Biggest Prey: {gains}.", { gains: parts.join(" · ") });
}
function preySizes(kind) { const r = PREY[kind] || PREY.xp, out = []; for (let v = r.lo; v <= r.hi; v += r.step) out.push({ value: v, label: v + "%" }); return out; }

// ---------- the Weekly screen (F5) ----------
const DAY = 864e5;
const fmtDay = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString(locale(), { month: "short", day: "numeric", timeZone: "UTC" });
// w: the model's weekly(); rows: weeklyRows(); now (ms). The week's dates, difficulty and slots, one row per slot.
// level: the character's, for the difficulty table (exp and Hunting Task Points per kill task).
export function weeklyView(w, rows, catalog, now, level) {
  const wd = weeklyDifficulties(level);
  const thisWeek = weekKey(new Date(now)), start = w.current && w.weekStart ? w.weekStart : thisWeek;
  const next = new Date(Date.parse(start + "T08:00:00Z") + 7 * DAY).toISOString().slice(0, 10);
  const slots = [];
  for (let i = 0; i < w.slots; i++) { const r = rows[i] || {}; slots.push({ i, name: r.name || "", killsLeft: r.killsLeft == null ? "" : r.killsLeft, done: !!r.done }); }
  return {
    intro: t("Week of {start} · new tasks {next}", { start: fmtDay(start), next: fmtDay(next) }),
    stale: !w.current, staleText: t("A new week has started."),
    difficulty: w.difficulty, difficulties: diffOptions(level), diffNote: lockReason(w.difficulty, level), slots: w.slots,
    slotOptions: [{ value: 6, label: "6" }, { value: 9, label: t("9 (with expansion)") }],
    any: { killsLeft: w.any && w.any.killsLeft != null ? w.any.killsLeft : "", done: !!(w.any && w.any.done) },
    rows: slots, doneCount: slots.filter((r) => r.done).length, reward: w.exp ? t("{exp} exp each", { exp: fmtBig(w.exp) }) : t("Set your level to see the reward."),
    names: catalog.list.map((c) => c.name),
    diffHint: wd ? {
      summary: t("Best for exp at level {level}: {difficulty}", { level: Number(level), difficulty: t(DIFF_NAME[wd.best]) }),
      why: t("It’s the easiest that pays your full {exp} exp per kill task.", { exp: fmtBig(wd.exp) }),
      rows: wd.rows.map((r) => ({ diff: r.diff, name: t(DIFF_NAME[r.diff]), best: r.diff === wd.best, current: r.diff === w.difficulty,
        exp: r.locked ? t("Level {n}+", { n: r.minLevel }) : fmtBig(r.exp) + (r.capped ? " " + t("(capped)") : ""), points: String(r.points) })),
      note: t("You pick it in game when you collect last week’s rewards, and it stays until the next Monday. Creatures and kill counts per difficulty aren’t published, so only exp and points are compared."),
    } : null,
  };
}

// ---------- The loot bonuses on during a hunt (the Log preview and the saved-hunt editor) ----------
// The editor's draft {boosted (slug or null), prey [{slug, pct, kind "loot" | "damage"}], talisman, damage, leech (the
// Talisman's percents as typed)} from
// stored boosts (store/schema.js readBoosts) and the Talisman percent to show.
// tal: the Talisman to show, {loot, damage, leech} in percent (readTalisman's, or a hunt's boosts as talismanOf reads them).
const pctText = (n) => (n > 0 ? String(n) : "");
export const boostsDraft = (b, tal) => ({ boosted: (b && b.boosted) || null,
  prey: ((b && b.prey) || []).map((q) => ({ slug: q.slug, pct: q.pct, kind: q.kind === "damage" ? "damage" : "loot" }))
    .concat(((b && b.preyDamage) || []).map((q) => ({ slug: q.slug, pct: q.pct, kind: "damage" }))).slice(0, PREY_SLOTS),
  talisman: pctText(tal && tal.loot), damage: pctText(tal && tal.damage), leech: pctText(tal && tal.leech) });
// The Talisman percents a hunt's stored boosts carry, in boostsDraft's shape.
const talismanOf = (b) => ({ loot: b.talisman, damage: b.damage, leech: b.leech });
// A change to the draft: {boosted}, {prey: i, slug and/or pct and/or kind}, {addPrey: slug}, {removePrey: i}, {talisman},
// {damage} or {leech}. A Prey's size stays within its kind's range.
export function boostsPatch(d, patch) {
  const out = { boosted: d.boosted, prey: d.prey.map((q) => Object.assign({}, q)), talisman: d.talisman, damage: d.damage || "", leech: d.leech || "" };
  if ("boosted" in patch) out.boosted = patch.boosted || null;
  if ("prey" in patch && out.prey[patch.prey]) {
    if ("slug" in patch) out.prey[patch.prey].slug = patch.slug || null;
    const q = out.prey[patch.prey];
    if ("kind" in patch) q.kind = patch.kind === "damage" ? "damage" : "loot";
    const r = PREY[q.kind === "damage" ? "damage" : "loot"];
    if ("pct" in patch) q.pct = Number(patch.pct) || r.lo;
    q.pct = Math.min(r.hi, Math.max(r.lo, q.pct));
  }
  if ("addPrey" in patch && out.prey.length < PREY_SLOTS) out.prey.push({ slug: patch.addPrey || null, pct: PREY.loot.lo, kind: "loot" });
  if ("removePrey" in patch) out.prey.splice(patch.removePrey, 1);
  ["talisman", "damage", "leech"].forEach((k) => { if (k in patch) out[k] = String(patch[k] == null ? "" : patch[k]); });
  return out;
}
const preyPcts = (kind) => { const r = PREY[kind === "damage" ? "damage" : "loot"], out = []; for (let x = r.lo; x <= r.hi; x += r.step) out.push({ value: x, label: "+" + x + "%" }); return out; };
// The editor for draft d on a hunt whose kills are `kills` ([{slug, name}]); onBounty: the hunt was on its bounty, so
// the Talisman applies (its loot and damage bonuses, and its life leech, which is only kept with the hunt). value: the
// boosts to store (loot Preys as prey, damage Preys as preyDamage), or null while a Talisman percent doesn't read.
function boostsView(d, kills, onBounty) {
  const seen = {}, killed = [];
  (kills || []).forEach((k) => { if (k && k.slug && !seen[k.slug]) { seen[k.slug] = true; killed.push({ value: k.slug, label: k.name || k.slug }); } });
  const none = [{ value: "", label: t("None") }];
  const pct = (v) => { const raw = String(v || "").trim().replace(",", "."); return raw === "" ? 0 : /^\d+(\.\d+)?$/.test(raw) && Number(raw) <= 50 ? Number(raw) : null; };
  const talisman = pct(d.talisman), damage = pct(d.damage), leech = pct(d.leech);
  const talismanOk = !onBounty || talisman != null, damageOk = !onBounty || damage != null, leechOk = !onBounty || leech != null;
  const live = d.prey.filter((q) => q.slug && seen[q.slug]), isDamage = (q) => q.kind === "damage", pair = (q) => ({ slug: q.slug, pct: q.pct });
  const value = { boosted: null, prey: live.filter((q) => !isDamage(q)).map(pair), talisman: onBounty ? talisman : 0 };
  if (live.some(isDamage)) value.preyDamage = live.filter(isDamage).map(pair);
  if (onBounty && damage > 0) value.damage = damage;
  if (onBounty && leech > 0) value.leech = leech;
  const boosted = d.boosted && seen[d.boosted] ? d.boosted : null, free = killed.filter((c) => !d.prey.some((q) => q.slug === c.value));
  return {
    boosted: boosted || "", boostedOptions: none.concat(killed),
    prey: d.prey.map((q, i) => ({ i, slug: q.slug && seen[q.slug] ? q.slug : "", pct: q.pct, kind: isDamage(q) ? "damage" : "loot", creatures: none.concat(killed), pcts: preyPcts(q.kind) })),
    kinds: [{ value: "loot", label: t("Loot") }, { value: "damage", label: t("Damage") }],
    canAddPrey: d.prey.length < PREY_SLOTS && free.length > 0, nextPrey: free.length ? free[0].value : null,
    talisman: onBounty ? String(d.talisman || "") : null, talismanOk,
    damage: onBounty ? String(d.damage || "") : null, damageOk, leech: onBounty ? String(d.leech || "") : null, leechOk,
    draft: d,
    value: talismanOk && damageOk && leechOk ? Object.assign(value, { boosted }) : null,
  };
}
// A hunt's boosted-creature badge text, or null: its kill rate may be high (the boosted creature respawns twice as fast).
const boostedBadge = (x, name) => (x && x.boosts && x.boosts.boosted ? t("{creature} boosted", { creature: name(x.boosts.boosted) }) : null);

// ---------- Log a clean hunt (F6) and the saved hunts ----------
// draft: the page's own state {text, where "known" | "new", spotId, name, parentId, note, raids {name: n}, dupe (Save
// was pressed on a hunt saved before), filterVoc ("all" or a vocation; null: the character's lens), filterLevel ("any"
// or a window in percent; null: the character's), limit, edit (a saved hunt's id, open in its editor), editDraft
// {vocation, level, spotId, boosts (boostsDraft, once changed)}, armed (a saved hunt's id awaiting the second tap on
// Delete), boosts (the preview's loot bonuses, boostsDraft, once changed)}; model and catalog for the
// spots and numbers; advanced: show raid counts; state: the app state (the saved hunts, the characters).
export function logView(draft, model, catalog, advanced, state) {
  state = state || {};
  const p = draft.text ? parseSession(draft.text, catalog) : null, problem = draft.text ? sessionProblems(p, translator()) : "";
  const idx = model.spotIndex(), byName2 = (a, b) => a.name.localeCompare(b.name);
  const parents = idx.list.filter((s) => !s.parentId).slice().sort(byName2);
  const spots = [];
  parents.forEach((s) => {
    spots.push({ value: s.id, label: s.userMade ? t("{spot} (yours)", { spot: s.name }) : s.name });
    idx.list.filter((v) => v.parentId === s.id).sort(byName2).forEach((v) => spots.push({ value: v.id, label: t("{spot} (yours)", { spot: s.name + " · " + v.name }) }));
  });
  const ok = p && !problem;
  const exp = ok ? ((p.rawXp != null ? p.rawXp : p.xp) || 0) / p.hours : null, profit = ok && p.balance != null ? p.balance / p.hours : null;
  const nameTaken = draft.where === "new" && draft.name && idx.idOf(draft.name) && !(idx.spots[idx.idOf(draft.name)] || {}).userMade;
  const where = draft.where === "new" ? "new" : "known", spotId = draft.spotId && idx.spots[draft.spotId] ? draft.spotId : (spots[0] || {}).value || null;
  const kills = ok ? p.kills.slice().sort((a, b) => b.count - a.count) : [];
  const all = state.hunts || [], when = (x) => String(x.start || x.end || "");
  const spotOf = (x) => (x.spotId && idx.spots[x.spotId] ? x.spotId : idx.idOf(x.spot));
  const spotLabel = (x) => { const id = spotOf(x), sp = id && idx.spots[id], parent = sp && sp.parentId && idx.spots[sp.parentId]; return sp ? (parent ? parent.name + " · " : "") + sp.name : x.spot || t("Unnamed spot"); };
  const dayOf = (x) => (when(x) ? fmtDay(when(x).slice(0, 10)) : t("Undated"));

  // The same hunt saved before (same start, end and exp).
  const key = ok ? huntKey(p) : null, dupe = key ? all.filter((x) => huntKey(x) === key)[0] || null : null;

  // The saved hunts, every character's, newest first, through the vocation and level filters (by default the
  // character's own lens: its vocation, or all with hunts as other vocations on, and its level window).
  const me = (state.profiles || {})[state.pid] || {}, hs = readHuntSources(me), myVoc = me.vocation || VOCATIONS[0], lvl = Number(me.level) || 0;
  const fVoc = draft.filterVoc || (hs.otherVocation ? "all" : myVoc), fLevel = lvl ? (draft.filterLevel != null ? String(draft.filterLevel) : String(hs.window || "any")) : "any";
  const w = fLevel === "any" ? 0 : Number(fLevel) || 0;
  const shown = all.filter((x) => (fVoc === "all" || !x.vocation || x.vocation === fVoc) && (!w || !x.level || Math.abs(x.level - lvl) * 100 <= lvl * w))
    .sort((a, b) => when(b).localeCompare(when(a)));
  const limit = draft.limit > 0 ? draft.limit : 20;
  const rows = shown.slice(0, limit), editing = draft.edit && all.filter((x) => x.id === draft.edit)[0];
  if (editing && rows.indexOf(editing) === -1) rows.unshift(editing);
  const ed = draft.editDraft || {}, nameOf = (s) => (catalog.bySlug[s] ? catalog.bySlug[s].name : s);
  // The loot bonuses on during the previewed hunt: as changed, else today's boosts when it ended on this server day (the
  // boosted creature and loot and damage Preys on creatures killed in it), and on the active bounty the character's Talisman (its
  // loot, damage and life leech percents).
  let boosts = null;
  if (ok) {
    const b = model.bounty(), active = b.mode === "active" && b.active ? b.active.slug : null, on = (s) => !!s && p.kills.some((k) => k.slug === s);
    // The Talisman also applies to open weekly creatures killed in it with the Bounty Talisman for Weekly Tasks.
    const weeklyTal = !!(model.talismanWeekly && model.talismanWeekly(p.kills).length);
    const onBounty = on(active), end = Date.parse(p.end || ""), today = !(end > 0) || serverDay(end) === serverDay(model.now), td = model.today();
    boosts = boostsView(draft.boosts || boostsDraft(today ? { boosted: on(td.boosted) ? td.boosted : null, prey: (td.prey || []).filter((q) => (q.kind === "loot" || q.kind === "damage") && on(q.slug)) } : null,
      onBounty || weeklyTal ? readTalisman(me) : null), p.kills, onBounty || weeklyTal);
    // Logged on an Elite task (Winter Update 2026): shown when the hunt has the bounty creature; the active bounty's setting until changed.
    boosts.elite = onBounty ? (draft.elite != null ? !!draft.elite : !!b.active.elite) : null;
  }
  const saved = {
    filters: {
      vocation: fVoc, vocations: [{ value: "all", label: t("All vocations") }].concat(VOCATIONS.map((v) => ({ value: v, label: v }))),
      level: fLevel, levels: [{ value: "any", label: t("Any level") }].concat(lvl ? LEVEL_WINDOWS.filter(Boolean).map((x) => ({ value: String(x),
        label: t("{lo}–{hi} (±{pct}%)", { pct: x, lo: Math.ceil(lvl * (100 - x) / 100), hi: Math.floor(lvl * (100 + x) / 100) }) })) : []),
    },
    count: all.length ? t.n(all.length, "{shown} of {n} saved hunt", "{shown} of {n} saved hunts", { shown: shown.length }) : "",
    empty: !all.length ? t("No hunts saved yet.") : !shown.length ? t("No saved hunts match these filters.") : "",
    more: Math.max(0, shown.length - limit),
    rows: rows.map((x) => {
      const H = Number(x.hours) || 0, xp = x.rawXp != null ? x.rawXp : x.xp, open = !!editing && editing === x;
      // A hunt logged before bonuses were recorded shows, on its bounty, the Talisman of the character that logged it.
      const by = x.by && x.by.pid && (state.profiles || {})[x.by.pid];
      const bv = open ? boostsView(ed.boosts || boostsDraft(x.boosts, x.boosts ? talismanOf(x.boosts) : x.task && by ? readTalisman(by) : null), x.kills, !!x.task || !!(x.boosts && x.boosts.talismanOn)) : null;
      const level = ed.level != null ? ed.level : x.level != null ? String(x.level) : "", lvlOk = level === "" || (/^\d+$/.test(String(level)) && Number(level) > 0 && Number(level) < 10000);
      return { id: x.id, title: dayOf(x) + " · " + spotLabel(x),
        sub: [huntAt(x), t("by {name}", { name: byName(state, x.by) }), t("{amount} exp/h", { amount: H && xp != null ? fmtBig(xp / H) : "–" }), boostedBadge(x, nameOf)].filter(Boolean).join(" · "),
        label: t("Edit the hunt of {date} at {spot}", { date: dayOf(x), spot: spotLabel(x) }), open,
        editor: open ? { vocation: ed.vocation || x.vocation || myVoc, vocations: VOCATIONS.map((v) => ({ value: v, label: v })), level, levelOk: lvlOk,
          spotId: ed.spotId || spotOf(x) || "", spots: (spotOf(x) ? [] : [{ value: "", label: x.spot || t("Unnamed spot") }]).concat(spots),
          armed: draft.armed === x.id, boosts: bv, boostsChanged: !!ed.boosts, canSave: lvlOk && !!bv.value,
          elite: x.task ? (ed.elite != null ? !!ed.elite : !!x.elite) : null, eliteChanged: ed.elite != null } : null };
    }),
  };
  return {
    text: draft.text || "", problem,
    read: ok ? t.n(p.kills.length, "Read it: {time}, {n} creature type.", "Read it: {time}, {n} creature types.", { time: fmtHours(p.hours) }) : "",
    preview: ok ? p : null, where, spotId, spots, parents: [{ value: "", label: t("None, it’s a new spot") }].concat(parents.map((s) => ({ value: s.id, label: s.name }))),
    name: draft.name || "", parentId: draft.parentId || "", note: draft.note || "",
    nameHint: nameTaken ? t("There’s already a spot called that. Pick it under Known spot, or give this one its own name.") : "",
    exp: exp != null ? fmtBig(exp) : "–", profit: profit != null ? fmtBig(profit) : "–",
    kph: kills.map((k) => ({ name: k.name, perHour: Math.round(k.count / p.hours) + "/h" })),
    raids: advanced && ok ? kills.map((k) => ({ name: k.name, value: (draft.raids || {})[k.name] || "" })) : null,
    boosts,
    canSave: !!ok && (where === "known" ? !!spotId : !!(draft.name && draft.name.trim()) && !nameTaken) && !!(boosts && boosts.value),
    duplicate: dupe ? { id: dupe.id, asked: !!draft.dupe, text: t("You saved this hunt already: {date} at {spot}, by {name}.", { date: dayOf(dupe), spot: spotLabel(dupe), name: byName(state, dupe.by) }) } : null,
    saved,
  };
}

// ---------- Spots and the spot page (F7) ----------
const SORTS = [["score", _("Score")], ["exp", _("Exp/h")], ["profit", _("Profit/h")]];
const LEGEND = [
  ["yours", _("Yours"), _("from your own logged hunts.")],
  ["refAdj", _("Reference, adjusted to you"), _("a published hunt, scaled by how your logged hunts compare.")],
  ["ref", _("Reference"), _("a published hunt as recorded, likely more than you’ll get.")],
  ["other", _("Other vocation"), _("another vocation’s hunt, used only when nothing better exists.")],
  ["older", _("Older"), _("recorded before the last rebalance.")],
  ["low", _("Low sample"), _("one or two hunts, so treat it as a rough guide.")],
];
// What the source badges mean, in the current language.
export const badgeLegend = () => LEGEND.map(([kind, name, text]) => ({ kind, name: t(name), text: t(text) }));
// Every spot's value as the plan sees it (bounty and weekly counted in), once per model and lens: planOptions is the
// slow part, and the model is rebuilt on every state change. The lens widens which hunts count as it widens the
// reference spots shown (model.spotIndex), unless keepHunts (a spot page outside the lens: shown, nothing more counted).
const spotsMemo = new WeakMap();
function spotOptions(model, lens, keepHunts) {
  const wide = (lens.allVocations ? "v" : "") + (lens.anyLevel ? "l" : ""), key = wide + (keepHunts ? "k" : "");
  let m = spotsMemo.get(model);
  if (!m) { m = {}; spotsMemo.set(model, m); }
  if (!m[key]) {
    // Spots the character can't go to keep their numbers here (they're badged); only the plan leaves them out.
    const po = model.planOptions(model.plannerCtx({ lens, blocked: null, index: model.spotIndex(wide && !keepHunts ? lens : null) })), byId = {};
    po.options.forEach((o) => { byId[o.id] = o; });
    m[key] = { idx: po.idx, byId };
  }
  return m[key];
}
// Spots marked taken and still in effect: id → minutes until the mark clears.
function takenLeft(state, now) {
  const p = state.profiles[state.pid] || {}, pl = state.planner || {}, mins = readSettings(p, pl.state).takenMinutes, out = {};
  Object.keys(pl.marks || {}).forEach((id) => {
    const m = pl.marks[id];
    if (m.state === "taken" && markActive(m, now, mins)) out[id] = Math.max(1, Math.ceil(mins - markAge(m, now)));
  });
  return out;
}
// What the bounty and the weekly tasks make of each creature: {kind "bounty" | "offer" | "weekly", letter}.
function creatureTags(model) {
  const b = model.bounty(), tags = {};
  model.openWeeklies().forEach((w) => { tags[w.key] = { kind: "weekly" }; });
  if (b.mode === "active" && b.active) tags[b.active.slug] = { kind: "bounty" };
  else b.offers.forEach((o, i) => { if (o.slug) tags[o.slug] = { kind: "offer", letter: "ABC"[i] }; });
  return tags;
}
// A tag in running text ("your bounty", "offer B", "weekly task") and as a label ("Your bounty", "Bounty offer B", "Weekly task").
const tagText = (g) => (!g ? null : g.kind === "bounty" ? t("your bounty") : g.kind === "weekly" ? t("weekly task") : t("offer {letter}", { letter: g.letter }));
const tagLabel = (g) => (!g ? null : g.kind === "bounty" ? t("Your bounty") : g.kind === "weekly" ? t("Weekly task") : t("Bounty offer {letter}", { letter: g.letter }));
// Only duo or team hunts are recorded at this spot (the plan counts solo hunts).
const teamOnly = (sp) => sp.entries.length > 0 && !sp.sessions.length && sp.entries.every((e) => e.team && e.team !== "solo");
const perHourPair = (o) => t("{exp} exp/h · {profit} profit/h", { exp: fmtBig(o.m.xp), profit: o.m.profit != null ? fmtBig(o.m.profit) : "–" });
// A spot's creatures, most kills per hour first (as listed when there are no numbers).
const byKph = (kph, creatures) => (kph ? Object.keys(kph).filter((s) => kph[s] > 0).sort((a, b) => kph[b] - kph[a]) : Object.keys(creatures));
const takenText = (min) => t("Taken · clears in {min} min", { min });

// The Spots list. ui: {query, sort "score" | "exp" | "profit", allVocations, anyLevel, hideTaken, limit}; now (ms).
export function spotsView(state, model, catalog, ui, now) {
  const lens = { allVocations: !!ui.allVocations, anyLevel: !!ui.anyLevel }, sort = ui.sort || "score";
  const { idx, byId } = spotOptions(model, lens), taken = takenLeft(state, now), tags = creatureTags(model), q = norm(ui.query || "");
  const noAccess = ((state.planner || {}).state || {}).noAccess || {};
  const name = (slug) => (catalog.bySlug[slug] ? catalog.bySlug[slug].name : slug);
  const matches = (sp) => !q || norm(sp.name).indexOf(q) !== -1 || sp.aliases.some((a) => norm(a).indexOf(q) !== -1) ||
    Object.keys(sp.creatures).some((s) => norm(name(s)).indexOf(q) !== -1);
  const all = idx.list.filter((sp) => !model.lensCheck(sp, lens) && !(ui.hideTaken && taken[sp.id]) && matches(sp));
  const key = (sp) => { const o = byId[sp.id]; return !o ? null : sort === "exp" ? o.m.xp : sort === "profit" ? o.m.profit : o.v; };
  all.sort((a, b) => { const x = key(a), y = key(b); return x == null && y == null ? a.name.localeCompare(b.name) : x == null ? 1 : y == null ? -1 : y - x; });
  const limit = ui.limit > 0 ? ui.limit : 50;
  const rows = all.slice(0, limit).map((sp) => {
    const o = byId[sp.id], parent = sp.parentId && idx.spots[sp.parentId];
    const cr = byKph(o && o.kph, sp.creatures).slice(0, 5).map((s) => name(s) + (tags[s] ? " (" + tagText(tags[s]) + ")" : ""));
    return { id: sp.id, name: sp.name, sub: parent ? t("Your variation of {spot}", { spot: parent.name }) : sp.userMade ? t("Your spot") : null,
      score: o && o.score != null ? String(o.score) : null, numbers: o ? perHourPair(o) : null,
      none: o ? null : teamOnly(sp) ? t("Only duo or team hunts recorded here") : t("Not enough data for your vocation"),
      creatures: cr.join(", "), badges: o ? sourceBadges(o, sp.sessions.length, huntsWho(sp.sessions)) : [],
      taken: taken[sp.id] ? takenText(taken[sp.id]) : null, blocked: noAccess[sp.id] ? t("Can’t go there") : null };
  });
  return {
    query: ui.query || "", sort, sorts: SORTS.map(([value, label]) => ({ value, label: t(label) })),
    toggles: [["allVocations", _("All vocations")], ["anyLevel", _("Any level")], ["hideTaken", _("Hide taken")]].map(([k, label]) => ({ key: k, label: t(label), on: !!ui[k] })),
    count: t.n(all.length, "{n} spot", "{n} spots"),
    rows, more: Math.max(0, all.length - limit),
    empty: all.length ? "" : q ? t("No spot or creature matches “{query}”.", { query: String(ui.query).trim() }) : t("No spots fit. Try All vocations or Any level."),
    legend: badgeLegend(),
  };
}

const fmtMonth = (iso) => new Date(String(iso).slice(0, 10) + "T12:00:00Z").toLocaleDateString(locale(), { month: "short", year: "numeric", timeZone: "UTC" });
const levelRange = (e) => (e.levelMin ? (e.levelMax ? t("level {min}–{max}", { min: e.levelMin, max: e.levelMax }) : t("level {min}+", { min: e.levelMin }))
  : e.levelMax ? t("up to level {max}", { max: e.levelMax }) : t("any level"));

// The character that logged a hunt (by {pid, name}): its name now, else the name it had, else "a deleted character".
export function byName(state, by) {
  const p = by && by.pid && state.profiles && state.profiles[by.pid];
  return p ? displayName(p) : by && by.name ? by.name : t("a deleted character");
}
const joinNames = (names) => names.filter((n, i) => names.indexOf(n) === i).join(", ");
// The vocation and level a hunt was logged at: "EK level 615".
const huntAt = (x) => (x.vocation || x.level ? [VOC_SHORT[x.vocation] || x.vocation, x.level ? t("level {level}", { level: x.level }) : null].filter(Boolean).join(" ") : null);

// One spot's page. id: the spot; ui: {lens (the Spots list's), armed (a session id, or "spot", awaiting a second
// tap)}; now (ms); advanced: Advanced mode. Null when there's no such spot.
export function spotView(state, model, catalog, id, ui, now, advanced) {
  ui = ui || {};
  let opts = spotOptions(model, ui.lens || {});
  if (!opts.byId[id]) opts = spotOptions(model, { allVocations: true, anyLevel: true }, true);
  const idx = opts.idx, sp = idx.spots[id];
  if (!sp) return null;
  const p = state.profiles[state.pid] || {}, o = opts.byId[id] || null, nums = model.spotNums(sp), d = model.derived;
  const vocation = p.vocation || VOCATIONS[0], tags = creatureTags(model), taken = takenLeft(state, now);
  const name = (slug) => (catalog.bySlug[slug] ? catalog.bySlug[slug].name : slug);
  const parent = sp.parentId && idx.spots[sp.parentId], goal = goalMixView(readGoal(p)).chip.value, plSt = (state.planner || {}).state || {};

  const scoreLine = o && o.score != null ? t("Score {score} for {name} · {goal}", { score: o.score, name: displayName(p), goal })
    : o ? t("No score: this spot is missing a number your goal mix weighs ({goal}).", { goal })
    : teamOnly(sp) ? t("No score: only duo or team hunts are recorded here, and the plan counts solo hunts.") : model.noNumsWhy(sp);
  const creatures = byKph(nums && nums.kph, sp.creatures).map((s) => ({ slug: s, name: name(s), perHour: nums && nums.kph[s] ? "≈ " + Math.round(nums.kph[s]) + "/h" : "",
    tag: tagLabel(tags[s]), gold: !!tags[s] && tags[s].kind !== "weekly" }));

  // Where the numbers come from: hunts here, the reference hunt (used, or the one that would be), the rest skipped.
  const hrs = sp.sessions.reduce((a, x) => a + (Number(x.hours) || 0), 0);
  const hs = readHuntSources(p), minLevel = spotMinLevel(sp, vocation);
  const skipText = (k) => (k.why === "level" ? t("Doesn’t count: this spot is for level {level} and up.", { level: minLevel })
    : k.why === "window" ? t("Doesn’t count: logged at level {level}, more than {pct}% from this character’s.", { level: k.x.level, pct: hs.window })
    : t("Doesn’t count: logged as {voc}.", { voc: k.x.vocation || vocation }));
  const notCounted = sp.skipped.length ? t.n(sp.skipped.length, "{n} hunt here doesn’t count for this character.", "{n} hunts here don’t count for this character.") : "";
  const loggers = joinNames(sp.sessions.map((x) => byName(state, x.by)));
  const whose = sp.sessions.length ? " " + t("Logged as {who} by {names}.", { who: huntsWho(sp.sessions), names: loggers }) : "";
  const hunts = !sp.sessions.length ? notCounted || t("None yet.") : (nums && nums.src === "own" ? t.n(sp.sessions.length, "{n} hunt, {time}.", "{n} hunts, {time}.", { time: fmtHours(hrs) })
    : t.n(sp.sessions.length, "{n} hunt, {time}, all with breaks: no clean rate.", "{n} hunts, {time}, all with breaks: no clean rate.", { time: fmtHours(hrs) })) + whose + (notCounted ? " " + notCounted : "");
  const refNums = nums && nums.src === "own" ? model.spotNums(Object.assign({}, sp, { sessions: [] })) : nums;
  const e = (refNums && refNums.entry) || null;
  // A hunt's details, opened inline: amounts in total and per hour, then each creature's kills and kills/h (kills/h
  // only for a reference reading, which keeps rates). key is also the screen's id prefix; link adds the video (a
  // reading not used here, which has no Watch link of its own).
  const open = ui.open || {};
  const amount = (label, total, H) => ({ label, total: total != null ? fmtBig(total) : "–", perHour: total != null && H ? fmtBig(total / H) : "–" });
  const details = (key, caption, amounts, kills, extra) => Object.assign({ key, open: !!open[key], caption, amounts,
    kills: kills.slice().sort((a, b) => b.perHour - a.perHour).map((k) => ({ name: k.name, count: k.count != null ? k.count.toLocaleString(locale()) : null, perHour: Math.round(k.perHour) + "/h" })),
    counts: kills.some((k) => k.count != null), notes: null, url: null }, extra);
  const refDetails = (x, link) => {
    const H = Number(x.hours) || 0, src = x.source || {}, total = (v) => (v != null && H ? v * H : null);
    return details("ref-" + x.id, H ? t("Recorded over {time}.", { time: fmtHours(H) }) : "",
      [amount(t("Raw exp"), total(x.rawXph), H), amount(t("Exp with bonuses"), total(x.xph), H), amount(t("Profit"), total(x.profitph), H)],
      (x.creatures || []).filter((c) => c && c.slug && c.kph != null).map((c) => ({ name: name(c.slug), count: null, perHour: c.kph })),
      { notes: x.notes || null, url: link && src.url || null, who: src.who || null });
  };
  const mineVoc = (x) => x.vocation === vocation || x.vocation === "any";
  let reference = null;
  if (e) {
    const src = e.source || {}, recXp = p.xpMode === "xp" && e.xph > 0 ? e.xph : e.rawXph;
    const calib = e.vocation === vocation || e.vocation === "any" ? d.calib : (d.calibOther || {})[e.vocation];
    const n = calib && calib.spots ? calib.spots.length : 0;
    const from = src.who ? t("from {who}’s video", { who: src.who }) : t("from a published video");
    reference = {
      who: e.vocation + (e.team && e.team !== "solo" ? " " + e.team : "") + ", " + levelRange(e) + ", " + from +
        (src.date ? " (" + fmtMonth(src.date) + ")" : "") + (src.postRebalance === false ? ", " + t("before the rebalance") : ""),
      url: src.url || null,
      recorded: t("As recorded: {exp} exp/h · {profit} profit/h", { exp: fmtBig(recXp), profit: e.profitph != null ? fmtBig(e.profitph) : "–" }),
      adjusted: nums.src === "own" ? t("Not used: you have your own hunts here.")
        : refNums.src === "refAdj" || refNums.src === "otherAdj" ? t.n(n, "Adjusted to you: {exp} · {profit}, from how your {n} logged spot compares to its reference.",
          "Adjusted to you: {exp} · {profit}, from how your {n} logged spots compare to their references.", { exp: fmtBig(refNums.xph), profit: refNums.pph != null ? fmtBig(refNums.pph) : "–" })
        : t("Not adjusted to you yet."),
      details: refDetails(e),
    };
  }
  const skipped = sp.entries.filter((x) => x !== e).map((x) => {
    const why = mineVoc(x) ? (Number(p.level) && x.levelMin > Number(p.level) ? t("needs level {level}", { level: x.levelMin }) : t("another hunt here fits you better"))
      : e && mineVoc(e) ? t("{aVoc} hunt exists", { aVoc: aVoc(vocation), voc: vocation }) : t("another hunt here fits you better");
    return { text: x.vocation + ", " + levelRange(x) + (x.hours ? ", " + fmtHours(x.hours) : "") + ": " + why, details: refDetails(x, true) };
  });

  const varRow = (v) => {
    const vo = opts.byId[v.id] || null;
    return { id: v.id, name: v.name, score: vo && vo.score != null ? String(vo.score) : null, numbers: vo ? perHourPair(vo) : t("No numbers yet"),
      meta: [v.note, t.n(v.sessions.length, "Yours · {n} hunt", "Yours · {n} hunts"), v.sessions.length < 2 ? t("low sample") : null].filter(Boolean).join(" · ") };
  };
  const raidsOf = (x) => (x.raidsBy && typeof x.raidsBy === "object" ? x.raidsBy : {});
  const when = (x) => String(x.start || x.end || "");
  const notCounting = new Map(sp.skipped.map((k) => [k.x, skipText(k)]));
  const sessions = sp.sessions.concat(sp.skipped.map((k) => k.x)).filter((x) => x.id).sort((a, b) => when(b).localeCompare(when(a))).map((x) => {
    const H = Number(x.hours) || 0, xp = x.rawXp != null ? x.rawXp : x.xp, raids = raidsOf(x);
    const clock = (s) => (/T\d\d:\d\d/.test(s || "") ? String(s).slice(11, 16) : null), from = clock(x.start), to = clock(x.end);
    const caption = [from && to ? from + "–" + to : null, huntAt(x), t("by {name}", { name: byName(state, x.by) }), x.breaks ? t("with breaks") : null].filter(Boolean).join(" · ");
    const boostedTag = boostedBadge(x, name);
    return { id: x.id, date: when(x) ? fmtDay(when(x).slice(0, 10)) : t("Undated"), length: H ? fmtHours(H) : "–",
      exp: t("{amount} exp/h", { amount: H && xp != null ? fmtBig(xp / H) : "–" }), profit: t("{amount} profit/h", { amount: H && x.balance != null ? fmtBig(x.balance / H) : "–" }),
      breaks: !!x.breaks, boosted: boostedTag, skipped: notCounting.get(x) || null, armed: ui.armed === x.id, raidsBy: raids,
      details: details("hunt-" + x.id, caption,
        [amount(t("Raw exp"), x.rawXp, H), amount(t("Exp with bonuses"), x.xp, H), amount(t("Loot"), x.loot, H), amount(t("Supplies"), x.supplies, H), amount(t("Balance"), x.balance, H)],
        (x.kills || []).filter((k) => k && k.count > 0).map((k) => ({ name: k.name || name(k.slug), count: k.count, perHour: H ? k.count / H : 0 }))),
      raids: advanced ? (x.kills || []).map((k) => { const n = k.name || name(k.slug); return { name: n, value: raids[n] != null ? String(raids[n]) : "" }; }) : null };
  });
  const variations = idx.list.filter((v) => v.parentId === id);
  const ns = sp.sessions.length, nv = variations.length, nAll = ns + sp.skipped.length;
  return {
    id, name: sp.name, sub: parent ? t("Your variation of {spot}", { spot: parent.name }) : sp.userMade ? t("Your spot") : null, parentId: parent ? parent.id : null,
    scoreLine, exp: o ? fmtBig(o.m.xp) : nums ? fmtBig(nums.xph) : "–",
    profit: o ? (o.m.profit != null ? fmtBig(o.m.profit) : "–") : nums && nums.pph != null ? fmtBig(nums.pph) : "–",
    badges: o ? sourceBadges(o, ns, huntsWho(sp.sessions)) : nums ? sourceBadges(nums, ns, huntsWho(sp.sessions)) : [],
    taken: taken[id] ? takenText(taken[id]) : null,
    // For this character: whether it can go there (off keeps the spot out of its plan), and its own travel minutes.
    // and whether killing faster helps there (off: respawn is the limit, so damage bonuses add nothing).
    prey: preyAdviceText(model.preyAdvice(sp), name),
    access: { who: displayName(p), blocked: !!plSt.noAccess && !!plSt.noAccess[id], travel: plSt.travel && plSt.travel[id] ? String(plSt.travel[id]) : "",
      timed: model.plannerCtx().hours > 0, respawnLimit: !!plSt.respawnLimit && !!plSt.respawnLimit[id] },
    creatures, sources: { hunts, reference, skipped },
    variations: sp.parentId ? null : variations.map(varRow), canVary: !sp.parentId,
    sessions, emptySessions: t("No hunts logged here."),
    own: advanced && sp.userMade ? { name: sp.name, armed: ui.armed === "spot",
      deleteText: (nAll ? t.n(nAll, "Deletes this spot and its {n} hunt, whichever character logged it", "Deletes this spot and its {n} hunts, whichever character logged them") : t("Deletes this spot")) +
        (nv ? "; " + t.n(nv, "its {n} variation stays as a spot of its own", "its {n} variations stay as spots of their own") : "") + "." } : null,
  };
}

// ---------- Creatures and the creature page (F8) ----------
const TIER_IDS = ["S", "A", "B", "C", "D"];
const CLASS_NAME = { E: _("Easy"), M: _("Medium"), H: _("Hard"), C: _("Challenging") };
const DIFF_NAME = { all: _("All"), master: _("Master"), expert: _("Expert"), adept: _("Adept"), beginner: _("Beginner") };
export const CREATURE_DIFFS = ["master", "expert", "adept", "beginner", "all"];
const pct100 = (r) => String(Math.round(r * 100));
// "Hard bestiary · Expert and Master tasks".
const classLine = (c) => t("{class} bestiary · {pools} tasks", { class: t(CLASS_NAME[c.cls]), pools: t.and(poolsOf(c).map((x) => t(DIFF_NAME[x]))) });
// The wiki page for a creature (its TibiaWiki title when it differs from the name).
const wikiUrl = (c) => "https://tibia.fandom.com/wiki/" + encodeURIComponent((c.w || c.name).replace(/ /g, "_")).replace(/%27/g, "'");
// Where a creature's working numbers come from, as a badge.
function numbersBadge(e) {
  if (e.src === "own") return { kind: "yours", text: t("Yours") };
  if (e.src === "refAdj") return { kind: "refAdj", text: t("Reference, adjusted to you") };
  if (e.src === "ref") return { kind: "ref", text: t("Reference") };
  if (e.src === "other" || e.src === "otherAdj") return { kind: "other", text: t("Other vocation") };
  return null;
}

// The Creatures screen: tiers S–D and Avoid (or the table) for one difficulty and the goal mix. model: the active
// character's model for that difficulty (app.modelFor). ui: {difficulty, mode "tiers" | "table", query, lists (the
// Preferred / Unwanted editor open), add {preferred, unwanted} (what's typed in each list's field)}.
export function creaturesView(state, model, catalog, ui) {
  const p = state.profiles[state.pid] || {}, d = model.derived, diff = ui.difficulty, sl = model.slots(), tags = creatureTags(model), q = norm(ui.query || "");
  const pool = catalog.poolOf(diff).filter((c) => !q || c.key.indexOf(q) !== -1);
  const item = (c) => {
    const avoid = model.ratingOf(c) === "X", ml = model.lockedFor(c) ? model.minLevelFor(c) : null, e = model.eff(c), m = d.metrics[c.slug] || {};
    const pref = sl.preferred.indexOf(c.slug) !== -1, unw = sl.unwanted.indexOf(c.slug) !== -1, tag = tags[c.slug], bountyTag = tag && tag.kind !== "weekly" ? tag : null;
    const marks = [bountyTag ? tagText(bountyTag) : null, tag && tag.kind === "weekly" ? t("weekly task") : null, pref ? t("Preferred") : null, unw ? t("Unwanted") : null,
      ml ? t("needs level {level}", { level: ml }) : null].filter(Boolean);
    return { slug: c.slug, name: c.name, tier: d.tiers[c.slug] || null, score: d.scores[c.slug] != null ? pct100(d.scores[c.slug]) : null, avoid, preferred: pref, unwanted: unw,
      bounty: bountyTag ? (bountyTag.kind === "bounty" ? t("bounty") : t("offer {letter}", { letter: bountyTag.letter })) : null, locked: ml, marks,
      label: c.name + (marks.length ? ", " + marks.join(", ") : ""),
      spot: e.spot || "–", exp: m.xp != null ? fmtBig(m.xp) : "–", profit: m.profit != null ? fmtBig(m.profit) : "–", badge: numbersBadge(e), rel: d.scores[c.slug] };
  };
  const items = pool.map(item), byScore = (a, b) => (b.rel == null ? -1 : b.rel) - (a.rel == null ? -1 : a.rel) || a.name.localeCompare(b.name);
  const tiers = TIER_IDS.map((id) => ({ id, label: t("Tier {tier}", { tier: id }), items: items.filter((x) => !x.avoid && x.tier === id).sort(byScore) }));
  tiers.push({ id: "X", label: t("Avoid"), items: items.filter((x) => x.avoid).sort(byScore) });
  const unscored = items.filter((x) => !x.avoid && !x.tier).sort((a, b) => a.name.localeCompare(b.name));
  return {
    sub: (diff === "all" ? t("All tasks") : t("{difficulty} bounties", { difficulty: t(DIFF_NAME[diff]) })) + " · " + displayName(p),
    difficulty: diff, difficulties: CREATURE_DIFFS.map((value) => ({ value, label: t(DIFF_NAME[value]), disabled: !!difficultyLock(value, p.level) })),
    lockNote: CREATURE_DIFFS.map((x) => lockReason(x, p.level)).filter(Boolean).join(" · "), mode: ui.mode === "table" ? "table" : "tiers", query: ui.query || "",
    tiers, unscored, unscoredText: t.n(unscored.length, "{n} creature without numbers yet", "{n} creatures without numbers yet"),
    table: items.slice().sort(byScore),
    empty: items.length ? "" : q ? t("No creature matches “{query}”.", { query: String(ui.query).trim() }) : t("No creatures in this pool."),
    lists: ui.lists ? slotsView(state, model, catalog, diff === "all" ? "master" : diff, ui.add || {}) : null,
  };
}

// The Preferred and Unwanted lists (the in-game ones) with board odds and suggestions, for a task difficulty.
// add: {preferred, unwanted}, what's typed in each field.
export function slotsView(state, model, catalog, diff, add) {
  const sl = model.slots(), d = model.derived, pool = catalog.poolOf(diff);
  const st = {};
  Object.keys(d.tiers).forEach((k) => { st[k] = { tier: d.tiers[k], rel: d.scores[k] }; });
  const info = (c) => ({ avoided: model.ratingOf(c) === "X", locked: model.lockedFor(c), minLevel: model.minLevelFor(c), score: st[c.slug] });
  const taken = sl.preferred.concat(sl.unwanted);
  const list = (which) => {
    const rows = sl[which].map((slug) => {
      const c = catalog.bySlug[slug], x = info(c), bits = [];
      let warn = false;
      if (!creatureInPool(c, diff)) { bits.push(t("Not in the {difficulty} pool, so this slot does nothing there", { difficulty: t(DIFF_NAME[diff]) })); warn = true; }
      if (x.locked) { bits.push(t("Needs level {level}", { level: x.minLevel })); warn = true; }
      if (x.score) bits.push(t("Score {tier}", { tier: x.score.tier }));
      if (x.avoided) bits.push(t("Avoided"));
      if (!bits.length) bits.push(t("No hunt data yet"));
      return { slug, name: c.name, why: bits.join(", "), warn };
    });
    const full = rows.length >= SLOTS.max, q = norm((add || {})[which] || "");
    return {
      which, title: which === "preferred" ? t("Preferred") : t("Unwanted"), rows, empty: Math.max(0, SLOTS.max - rows.length), full,
      suggestions: full ? [] : slotSuggestions(which, pool, taken, info, 5, translator()).map((s) => ({ slug: s.it.slug, name: s.it.name, why: s.why })),
      none: full ? t("All five slots are filled.") : which === "preferred" ? t("Log hunts to get suggestions.") : t("Mark creatures Avoid or set minimum levels to get suggestions."),
      typed: (add || {})[which] || "",
      matches: q && !full ? pool.filter((c) => taken.indexOf(c.slug) === -1 && c.key.indexOf(q) !== -1).slice(0, 6).map((c) => ({ slug: c.slug, name: c.name })) : [],
    };
  };
  const so = slotOdds(pool, sl, (slug) => { const c = catalog.bySlug[slug], x = info(c); return !x.locked && !x.avoided && !!(x.score && (x.score.tier === "S" || x.score.tier === "A")); });
  const oneIn = (v) => (v > 0 ? " " + t("(1 in {n})", { n: Math.max(1, Math.round(1 / v)) }) : "");
  const odds = [so.unwanted ? t("{difficulty} pool: {size} creatures ({removed} removed by Unwanted).", { difficulty: t(DIFF_NAME[diff]), size: so.poolSize, removed: so.unwanted })
    : t("{difficulty} pool: {size} creatures.", { difficulty: t(DIFF_NAME[diff]), size: so.poolSize })];
  if (so.preferred) {
    odds.push(t("A Preferred creature on {pct} of boards", { pct: pct(so.pAny) }) + oneIn(so.pAny) + ".");
    odds.push(t("Each one: {pct} of boards ({base} without a slot).", { pct: pct(so.pEach), base: pct(so.pBase) }));
  }
  if (so.good) odds.push(t("An S or A creature on {pct} of boards", { pct: pct(so.pGood) }) + oneIn(so.pGood) + ".");
  return { difficulty: diff,
    preferred: list("preferred"), unwanted: list("unwanted"), odds, note: t("Community model, not official odds.") };
}

// One creature's page. model: the model for the Creatures screen's difficulty (diff); ui: {notes (a draft)};
// advanced: Advanced mode. Null for an unknown creature.
export function creatureView(state, model, catalog, slug, diff, ui, advanced) {
  const c = catalog.bySlug[slug];
  if (!c) return null;
  ui = ui || {};
  const p = state.profiles[state.pid] || {}, d = model.derived, entry = state.entries[slug] || {}, e = model.eff(c), sl = model.slots(), tags = creatureTags(model);
  // Its own task difficulty when the list shows all tasks, or when it isn't in that pool.
  const cdiff = diff !== "all" && creatureInPool(c, diff) ? diff : topPool(c), m = model.metricsFor(c, e, cdiff) || {};
  const idx = model.spotIndex(), dash = "–", tag = tags[c.slug];
  const b = bestiaryOf(c), bk = typeof entry.bestiaryKills === "number" ? entry.bestiaryKills : null, bkAt = Date.parse(entry.bestiaryKillsAt || "");
  const bkDays = bk != null && bkAt > 0 && model.now >= bkAt ? Math.floor((model.now - bkAt) / 864e5) : null;
  const bestiary = t("{kills} kills · {charm} charm points", { kills: b.kills.toLocaleString(locale()), charm: b.charmPoints }) +
    (c.r ? " · " + t("rare: no Echo Raids") : " · " + t("Echo Warden +{points}", { points: b.warden }));

  // Where the numbers come from.
  let source = t("No numbers yet.");
  if (e.src === "own") source = !e.fromSessions ? t("From numbers you typed (Advanced).") : manualNums(entry) ? t("From numbers you typed and your hunts at {spot}.", { spot: e.spot })
    : t("From your hunts at {spot}.", { spot: e.spot });
  else if (e.refEntry) {
    const ev = e.refEntry.vocation, who = (e.refEntry.source || {}).who, q = { spot: e.spot, aVoc: aVoc(ev), voc: ev };
    source = (e.src === "refAdj" ? t("A reference hunt at {spot}, adjusted to you", q) : e.src === "ref" ? t("A reference hunt at {spot}, as recorded", q)
      : e.src === "otherAdj" ? t("{aVoc}’s reference hunt at {spot}, adjusted to you", q) : t("{aVoc}’s reference hunt at {spot}, as recorded", q)) + (who ? " (" + who + ")" : "") + "." +
      (e.profitStale ? " " + staleProfitText(e.refEntry, translator()) + "." : "");
  }

  // Its spots: the ones its numbers can come from (the used one first), then reference spots not used and why.
  const dv = d.derived[slug], shadow = (d.refShadow || {})[slug] || [], best = dv ? dv.best : null;
  const UNUSED = { own: t("Not used: you have your own numbers."), voc: t("Not used: there’s a reference for your vocation."), off: t("Not used: other vocations’ hunts are switched off.") };
  const spots = (dv ? dv.spots : []).concat(shadow).slice().sort((x, y) => (y === best) - (x === best) || (!!x.ref - !!y.ref) || y.xph - x.xph).map((s) => {
    const sm = model.metricsFor(c, Object.assign({}, entry, { kph: s.kph, xph: s.xph, pph: s.pph, spot: s.spot }), cdiff) || {};
    const used = s === best, unused = shadow.indexOf(s) !== -1;
    return { name: s.spot, id: idx.idOf(s.spot), kph: s.kph != null ? Math.round(s.kph) + "/h" : dash, exp: sm.xp != null ? t("{amount} exp/h", { amount: fmtBig(sm.xp) }) : dash,
      profit: s.pph != null ? t("{amount} profit/h", { amount: fmtBig(s.pph) }) : dash, used, badge: s.ref ? numbersBadge(s) : { kind: "yours", text: t("Yours") },
      note: used ? (dv.pinned ? t("Used (pinned).") : t("Used.")) : unused ? UNUSED[s.unused] || UNUSED.own
        : s.ref ? "" : s.nBreak ? t("{time} logged + {n} with breaks.", { time: fmtHours(s.hours), n: s.nBreak }) : t("{time} logged.", { time: fmtHours(s.hours) }) };
  });

  const ml = model.minLevelFor(c), voc = p.vocation || VOCATIONS[0];
  return {
    slug, name: c.name, classLine: classLine(c), wiki: wikiUrl(c),
    scoreLine: d.tiers[slug] ? t("Tier {tier} · score {score} on {difficulty} tasks", { tier: d.tiers[slug], score: pct100(d.scores[slug]), difficulty: t(DIFF_NAME[diff]) })
      : e.kph == null && e.xph == null ? t("Not scored: no numbers yet.") : t("Not scored: missing a number your goal mix weighs."),
    marks: [tag && tag.kind !== "weekly" ? tagLabel(tag) : null, tag && tag.kind === "weekly" ? t("Weekly task") : null,
      model.lockedFor(c) ? t("Needs level {level} for {voc}s", { level: ml, voc }) : null].filter(Boolean),
    stats: [[_("Exp/h"), m.xp != null ? fmtBig(m.xp) : dash], [_("Profit/h"), m.profit != null ? fmtBig(m.profit) : dash], [_("Kills/h"), e.kph != null ? String(Math.round(e.kph)) : dash],
      [_("Task time"), m.hours ? fmtHours(m.hours) : dash], [_("Charm/h"), m.charm != null ? fmtSmall(m.charm) : dash], [_("Bounty pts/h"), m.bounty != null ? fmtSmall(m.bounty) : dash]]
      .map(([label, value]) => ({ label: t(label), value })),
    badge: numbersBadge(e), source, weekly: m.weeklyXph > 0 ? t("Exp/h includes {exp} from open weekly tasks at {spot}.", { exp: fmtBig(m.weeklyXph), spot: e.spot }) : "",
    spots, noSpots: t("No hunts or reference spots for it yet."),
    preferred: sl.preferred.indexOf(slug) !== -1, unwanted: sl.unwanted.indexOf(slug) !== -1, avoid: model.ratingOf(c) === "X",
    listsNote: t("Avoid keeps it out of your tiers and the plan."),
    bestiary, bestiaryDone: !!entry.bestiaryDone, wardenDone: !!entry.wardenDone, rare: !!c.r,
    // The typed bestiary kill count: each kill left is then worth charm points ÷ kills left.
    bestiaryKills: { value: bk != null ? String(bk) : "", hint: bk == null ? t("Optional: your kill count from the game’s Bestiary. Each kill left then counts for more as you near the end.")
      : bk >= b.kills ? t("All {total} kills done.", { total: b.kills.toLocaleString(locale()) })
      : t.n(b.kills - bk, "{left} kill left of {total}.", "{left} kills left of {total}.", { left: (b.kills - bk).toLocaleString(locale()), total: b.kills.toLocaleString(locale()) }) + (bkDays != null ? " " + (bkDays < 1 ? t("Updated today.")
        : t.n(bkDays, "Updated {n} day ago.", "Updated {n} days ago.")) : "") },
    notes: ui.notes != null ? ui.notes : entry.notes || "",
    advanced: advanced ? {
      nums: NUM_FIELDS.map((k) => ({ key: k, label: k === "kph" ? t("Kills/h") : k === "xph" ? t("Exp/h") : t("Profit/h"), value: fmtField(k, entry[k]) })),
      pin: dv ? { value: dv.pinned ? best.spot : "", options: [{ value: "", label: dv.pinned ? t("Best for my goal") : t("Best for my goal ({spot})", { spot: best.spot }) }]
        .concat(dv.spots.map((s) => ({ value: s.spot, label: s.spot }))) } : null,
      minLevel: ml ? String(ml) : "", minLevelLabel: t("Usable from level ({voc}s)", { voc }),
    } : null,
    updated: entry.updatedAt ? t("Last edited {date}", { date: fmtDay(entry.updatedAt.slice(0, 10)) }) : "",
  };
}
