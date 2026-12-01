// Elite Bounty Tasks (Winter Update 2026, docs/WINTER_2026_UPDATE.md): which hunts feed Elite and normal numbers, and a
// spot's or a creature's numbers on an Elite task. While an Elite task is active its creature takes 25% less damage
// from the task holder (and deals 75% more), so it dies slower; other creatures at the spot are unaffected.
import { ELITE } from "../data/rules.js";
import { expShares } from "./metrics.js";

// The hunts that feed normal spot numbers: every hunt not logged on an Elite task.
export const normalHunts = (list) => (list || []).filter((x) => !x.elite);
// A spot's hunts logged on an Elite task on this creature.
export const eliteHuntsAt = (list, slug) => (list || []).filter((x) => x.elite && x.task === slug);

// A spot's numbers (spotNumbers' {src, kph, xph, pph, lph, ...}) on an Elite task on slug. own: spotRates over the spot's
// Elite hunts on that creature (or null): then they are those hunts' numbers (elite "own"). Otherwise an estimate (elite
// "estimate"): the creature's kills/h × factor (ELITE.killRateFactor, a model default: kills limited by your damage),
// the spot's exp/h less the creature's exp share × (1 − factor), the other creatures unchanged, and profit untested
// (pph and lph null, profitUntested, normalPph the spot's normal profit/h): an Elite hunt's supplies aren't known until
// one is logged (open question 3). Null without numbers or when the creature doesn't die there.
export function eliteNums(nums, slug, { own, expTable, factor } = {}) {
  if (own) return Object.assign({ src: "own", entry: null }, own, { elite: "own" });
  if (!nums || !(nums.kph && nums.kph[slug] > 0)) return null;
  const f = factor != null ? factor : ELITE.killRateFactor, s = expShares(nums.kph, expTable)[slug] || 0;
  const kph = Object.assign({}, nums.kph, { [slug]: nums.kph[slug] * f });
  return Object.assign({}, nums, { kph, xph: nums.xph != null ? nums.xph * (1 - s * (1 - f)) : nums.xph, pph: null, lph: null,
    normalPph: nums.pph, profitUntested: true, elite: "estimate" });
}

// One creature's (slug's) working numbers (metrics' rec: {kph, xph, pph, spot, ...}) on an Elite task. own: its numbers from
// Elite hunts (effective(), or null): used as they are (elite "own"). Otherwise the estimate as eliteNums makes it, with
// the creature's exp share at its spot from spotKph (its kill share when that spot's kills aren't known).
export function eliteRec(rec, slug, { own, spotKph, expTable, factor } = {}) {
  // Its entry flags (bestiary, Warden) stay; the numbers are the Elite hunts'.
  if (own && own.kph > 0) return Object.assign({}, rec, { src: "own", kph: own.kph, xph: own.xph, pph: own.pph, spot: own.spot, share: own.share, taskBonus: own.taskBonus, elite: "own" });
  if (!rec || !(rec.kph > 0)) return rec ? Object.assign({}, rec, { elite: "estimate", profitUntested: true, pph: null }) : rec;
  const f = factor != null ? factor : ELITE.killRateFactor, at = rec.spot && spotKph && spotKph[rec.spot];
  const s = at && at[slug] > 0 ? expShares(at, expTable)[slug] : (rec.share || 0);
  return Object.assign({}, rec, { kph: rec.kph * f, xph: rec.xph != null ? rec.xph * (1 - s * (1 - f)) : rec.xph, pph: null, normalPph: rec.pph,
    profitUntested: true, elite: "estimate" });
}
