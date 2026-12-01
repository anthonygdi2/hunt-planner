// Elite Bounty Tasks (Winter Update 2026): which hunts feed Elite and normal numbers, and the Elite numbers themselves
// (core/elite.js), the reward in the held task and the metrics, and through the app model.
import test from "node:test";
import assert from "node:assert/strict";
import { normalHunts, eliteHuntsAt, eliteNums, eliteRec } from "../../src/core/elite.js";
import { deriveRates } from "../../src/core/rates.js";
import { heldTask, spotValue } from "../../src/core/plan.js";
import { metrics } from "../../src/core/metrics.js";
import { makeCatalog } from "../../src/core/catalog.js";
import { makeModel } from "../../src/app/model.js";

const catalog = makeCatalog([{ n: "Cobra Assassin", c: "H", m: 12 }, { n: "Cobra Scout", c: "M", m: 6 }]);
const close = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), what + ": " + a + " vs " + b);

test("Elite hunts feed only Elite numbers: whole hunts at the spot level, their task creature per creature", () => {
  const n = { id: "n", task: "cobra-assassin" }, e = { id: "e", task: "cobra-assassin", elite: true }, o = { id: "o", task: "cobra-scout", elite: true };
  assert.deepEqual(normalHunts([n, e, o]).map((x) => x.id), ["n"]);
  assert.deepEqual(eliteHuntsAt([n, e, o], "cobra-assassin").map((x) => x.id), ["e"]);
  // Per creature: an Elite hunt on the assassin leaves the assassin's normal numbers alone, and still counts for the scout.
  const hunt = (id, elite, xp) => ({ id, spot: "Bastion", hours: 1, rawXp: xp, balance: 0, end: "2026-12-01T10:00:00", task: "cobra-assassin", elite,
    kills: [{ slug: "cobra-assassin", count: elite ? 150 : 200 }, { slug: "cobra-scout", count: 100 }] });
  const list = [hunt("a", false, 3e6), hunt("b", true, 2.5e6)];
  const all = deriveRates(list, { catalog }), normal = deriveRates(list, { catalog, elite: false }), el = deriveRates(list, { catalog, elite: true });
  assert.equal(normal["cobra-assassin"][0].kph, 200, "only the normal hunt for the assassin");
  assert.equal(normal["cobra-scout"][0].n, 2, "the scout counts both hunts");
  assert.equal(el["cobra-assassin"][0].kph, 150, "Elite: only the Elite hunt");
  assert.equal(el["cobra-scout"], undefined, "Elite numbers are only for an Elite hunt's task creature");
  assert.equal(all["cobra-assassin"][0].n, 2, "without the option, every hunt counts as before");
});

test("a spot's numbers on an Elite task: its Elite hunts, else the estimate with the profit untested", () => {
  const nums = { src: "ref", kph: { "cobra-assassin": 300, "cobra-scout": 100 }, xph: 4e6, pph: 2e5, lph: 5e5, entry: { id: "x" } };
  const expTable = { "cobra-assassin": 1000, "cobra-scout": 1000 };
  const est = eliteNums(nums, "cobra-assassin", { expTable });
  assert.equal(est.kph["cobra-assassin"], 225, "the task creature's kills × 0.75");
  assert.equal(est.kph["cobra-scout"], 100, "the others unchanged");
  close(est.xph, 4e6 * (1 - 0.75 * 0.25), "exp less its share (75%) × 25%");
  assert.deepEqual([est.pph, est.lph, est.normalPph, est.profitUntested, est.elite], [null, null, 2e5, true, "estimate"]);
  assert.equal(nums.kph["cobra-assassin"], 300, "the input isn't changed");
  assert.equal(eliteNums(nums, "rat", { expTable }), null, "the creature doesn't die there");
  const own = { kph: { "cobra-assassin": 260 }, xph: 3.5e6, pph: 1e5, lph: 4e5 };
  assert.deepEqual(eliteNums(nums, "cobra-assassin", { own, expTable }), { src: "own", entry: null, kph: own.kph, xph: 3.5e6, pph: 1e5, lph: 4e5, elite: "own" });
  // One creature's working numbers the same way.
  const rec = { kph: 300, xph: 4e6, pph: 2e5, spot: "Bastion", share: 0.75, bestiaryDone: true };
  const r = eliteRec(rec, "cobra-assassin", { spotKph: { Bastion: nums.kph }, expTable });
  assert.deepEqual([r.kph, r.pph, r.normalPph, r.elite, r.bestiaryDone], [225, null, 2e5, "estimate", true]);
  const ro = eliteRec(rec, "cobra-assassin", { own: { kph: 260, xph: 3.5e6, pph: 1e5, spot: "Bastion" } });
  assert.deepEqual([ro.kph, ro.pph, ro.elite, ro.bestiaryDone], [260, 1e5, "own", true], "own Elite numbers, the entry's flags kept");
});

test("an Elite task pays double exp and Elite Bounty Points in the plan and the metrics", () => {
  const ctx = { catalog, chalRates: {}, entries: {}, bestiaryBonus: 0, raidP: 0, expTable: {} };
  const normal = heldTask({ slug: "cobra-assassin", kills: 400, kind: "gold" }, "master", ctx), elite = heldTask({ slug: "cobra-assassin", kills: 400, kind: "gold", elite: true }, "master", ctx);
  assert.equal(elite.reward, normal.reward * 2);
  assert.equal(elite.points, normal.points, "bounty points unchanged");
  assert.deepEqual([elite.elite, elite.ebp, normal.elite, normal.ebp], [true, 240, undefined, undefined]);
  const sp = { id: "b", name: "Bastion", meta: {} }, nums = { src: "own", kph: { "cobra-assassin": 400 }, xph: 2e6, pph: 1e5 };
  const v = spotValue(sp, eliteNums(nums, "cobra-assassin", {}), { held: { slug: "cobra-assassin", kills: 400, kind: "gold", elite: true }, diff: "master" }, ctx);
  assert.deepEqual([v.elite, v.profitUntested, v.m.profit], ["estimate", true, null], "an offer: profit untested");
  close(v.held.kph, 300, "kills/h on Elite");
  close(v.parts.held, normal.reward * 2 * 300 / 400, "double reward over the slower kills");
  close(v.held.ebp, 240 * 300 / 400, "Elite Bounty Points per hour");
  const plain = spotValue(sp, nums, { held: { slug: "cobra-assassin", kills: 400, kind: "gold" }, diff: "master" }, ctx);
  assert.equal(plain.elite, undefined);
  assert.equal(plain.held.elite, undefined);
  // metrics(): the reward doubles, bounty points don't.
  const mctx = Object.assign({ diff: "master", kills: 400, mult: 4 }, ctx), rec = { kph: 300, xph: 2e6, pph: null };
  const m1 = metrics(catalog.bySlug["cobra-assassin"], rec, mctx), m2 = metrics(catalog.bySlug["cobra-assassin"], rec, Object.assign({ elite: true }, mctx));
  close(m2.rewardXph, m1.rewardXph * 2, "reward/h doubles");
  assert.equal(m2.bounty, m1.bounty);
});

test("the model: Elite offers use the character's Elite hunts there, else the estimate; the active Elite bounty keeps the spot's profit", () => {
  const hunt = (id, elite, kills, bal) => ({ id, spot: "Bastion", hours: 1, rawXp: 3e6, balance: bal, by: { pid: "a" }, task: "cobra-assassin", elite,
    end: "2026-12-01T10:00:00", kills: [{ slug: "cobra-assassin", count: kills }, { slug: "cobra-scout", count: 100 }] });
  const state = (sessions) => ({ catalog, reference: [], pid: "a", profile: { vocation: "Elite Knight", level: 500 }, sessions, entries: {}, advanced: false, difficulty: "master",
    expTable: { "cobra-assassin": 1000, "cobra-scout": 1000 }, planner: { state: {} } });
  const M = makeModel(state([hunt("n", false, 300, 2e5)]), null, 0), sp = M.spotIndex().spots.bastion;
  const offer = { slug: "cobra-assassin", kills: 400, elite: true }, active = Object.assign({ held: true }, offer);
  const vo = M.spotValue(sp, { held: offer, diff: "master" }), va = M.spotValue(sp, { held: active, diff: "master" });
  assert.deepEqual([vo.elite, vo.profitUntested, vo.m.profit], ["estimate", true, null]);
  assert.equal(vo.held.kph, 225, "300 kills/h × 0.75");
  assert.deepEqual([va.elite, va.profitUntested, va.m.profit], ["estimate", true, 2e5], "the active bounty: the normal profit, flagged");
  assert.equal(M.spotValue(sp, { held: { slug: "cobra-assassin", kills: 400 }, diff: "master" }).m.profit, 2e5, "not Elite: as before");
  // With an Elite hunt logged there: its own numbers, and it stays out of the normal ones.
  const E = makeModel(state([hunt("n", false, 300, 2e5), hunt("e", true, 240, 1e5)]), null, 0), spE = E.spotIndex().spots.bastion;
  const ve = E.spotValue(spE, { held: offer, diff: "master" });
  assert.deepEqual([ve.elite, ve.profitUntested, Math.round(ve.held.kph), Math.round(ve.m.profit)], ["own", undefined, 240, 1e5]);
  assert.equal(E.spotValue(spE, { held: { slug: "cobra-assassin", kills: 400 }, diff: "master" }).held.kph, 300, "normal numbers leave the Elite hunt out");
  assert.equal(E.derived.eliteDerived["cobra-assassin"].best.kph, 240, "the creature's Elite numbers");
  const mE = E.metricsFor(catalog.bySlug["cobra-assassin"], E.eff(catalog.bySlug["cobra-assassin"]), "master", 400, 1, null, true);
  close(mE.hours, 400 / 240, "Elite task hours from the Elite hunt");
  const mEst = M.metricsFor(catalog.bySlug["cobra-assassin"], M.eff(catalog.bySlug["cobra-assassin"]), "master", 400, 1, null, true);
  close(mEst.hours, 400 / 225, "estimated: 300 × 0.75");
  assert.equal(mEst.profit, null, "profit untested");
});

test("Elite points as a goal: 0 unless on an Elite task, and in the Why? text", async () => {
  const { goalValue, weightedValue } = await import("../../src/core/score.js");
  const { partsWhy, eliteWhy } = await import("../../src/core/explain.js");
  assert.equal(goalValue({ xp: 1 }, "elite"), 0, "no Elite points: 0, not missing");
  assert.equal(goalValue({ xp: 1 }, "profit"), null, "other goals stay missing");
  assert.equal(goalValue({ elite: 3 }, "elite"), 3);
  assert.equal(weightedValue({ xp: 1 }, { xp: 1, elite: 1 }, ["xp", "elite"], { xp: 1, elite: 10 }), 0.5);
  const ctx = { catalog, chalRates: {}, entries: {}, bestiaryBonus: 0, raidP: 0, expTable: {} };
  const rec = { kph: 300, xph: 2e6, pph: null };
  assert.equal("elite" in metrics(catalog.bySlug["cobra-assassin"], rec, Object.assign({ diff: "master", kills: 450, mult: 1 }, ctx)), false, "not Elite: no field");
  close(metrics(catalog.bySlug["cobra-assassin"], rec, Object.assign({ diff: "master", kills: 450, mult: 8, elite: true }, ctx)).elite, 480 / 1.5, "Platinum Master: 480 points over 1.5 hours");
  const sp = { id: "b", name: "Bastion", meta: {} }, nums = { src: "own", kph: { "cobra-assassin": 400 }, xph: 2e6, pph: 1e5 };
  const v = spotValue(sp, nums, { held: { slug: "cobra-assassin", kills: 400, elite: true }, diff: "master" }, ctx);
  close(v.m.elite, 60, "60 points over the hour the task takes");
  assert.equal("elite" in spotValue(sp, nums, { held: { slug: "cobra-assassin", kills: 400 }, diff: "master" }, ctx).m, false);
  const why = partsWhy(Object.assign(v, { v: 1 }), { sc: { keys: ["xp", "elite"] }, pct: () => 90 });
  assert.match(why, /60 Elite Bounty Points\/h/);
  // What Elite costs and pays, and which way to set the board.
  const off = { i: 1, name: "Cobra Assassin", elite: true };
  assert.match(eliteWhy({ offer: off, elite: "estimate", profitUntested: true }, {}), /about 25% fewer Cobra Assassin kills per hour.*double exp.*Its profit on Elite is untested here\.$/);
  assert.match(eliteWhy({ offer: Object.assign({ flipped: true }, off), elite: "own" }, {}), /as your Elite hunts here show.*Turn Elite on before you pick it\.$/);
  assert.match(eliteWhy({ offer: { i: 1, name: "x", elite: false, flipped: true } }, {}), /Without Elite it pays more here.*Turn Elite off/);
  assert.equal(eliteWhy({ offer: { i: 1, name: "x", elite: false } }, {}), "", "the board's setting stands: nothing to say");
});

test("Compare Elite: each offer valued with and without Elite, the better one named", async () => {
  const { planOffers } = await import("../../src/core/plan.js");
  const board = [{ slug: "cobra-assassin", kills: 400 }];
  assert.deepEqual(planOffers(board, null, "master", catalog).map((o) => o.key), ["o0"], "off: as typed");
  const both = planOffers(board, null, "master", catalog, { compareElite: true });
  assert.deepEqual(both.map((o) => [o.key, o.elite, !!o.flipped]), [["o0", false, false], ["o0e", true, true]]);
  assert.deepEqual(planOffers(board, { slug: "cobra-assassin", kills: 400, done: 10 }, "master", catalog, { compareElite: true }).map((o) => [o.key, o.held]),
    [["o0", true], ["o0e", false]], "the active bounty is the offer as typed");
  // Through the model: a spot where the bounty creature is all of it. Elite pays when the reward is a big part of the
  // exp (1,875 × 300 = 562.5k/h against 1kk hunting), not when it's small (against 3kk).
  const state = (xp, offerElite) => ({ catalog, reference: [], pid: "a", profile: { vocation: "Elite Knight", level: 500, compareElite: true }, entries: {}, advanced: false, difficulty: "master",
    sessions: [{ id: "n", spot: "Bastion", hours: 1, rawXp: xp, balance: 1e5, by: { pid: "a" }, end: "2026-12-01T10:00:00", kills: [{ slug: "cobra-assassin", count: 300 }] }],
    expTable: { "cobra-assassin": 1000 }, planner: { state: { bounty: { difficulty: "master", tokens: 0, mode: "offers", offers: [{ slug: "cobra-assassin", kills: 400, elite: offerElite }] } } } });
  const first = (st) => { const M = makeModel(st, null, 0); return M.planChain(M.plannerCtx({ marks: {} })).steps.filter((s) => s.kind === "go")[0]; };
  const cheap = first(state(1e6, false));
  assert.deepEqual([cheap.offer.key, cheap.offer.elite], ["o0e", true], "Elite pays more here");
  assert.match(cheap.why, /Turn Elite on before you pick it\./);
  const rich = first(state(3e6, true));
  assert.deepEqual([rich.offer.key, rich.offer.elite], ["o0e", false], "the board says Elite; without it pays more");
  assert.match(rich.why, /Turn Elite off before you pick it\./);
  const off = makeModel(Object.assign(state(1e6, false), { profile: { vocation: "Elite Knight", level: 500 } }), null, 0);
  assert.equal(off.planChain(off.plannerCtx({ marks: {} })).steps.filter((s) => s.kind === "go")[0].offer.key, "o0", "Compare Elite off: as typed");
});
