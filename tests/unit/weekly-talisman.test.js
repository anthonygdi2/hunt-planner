// The Bounty Talisman for Weekly Tasks (Winter Update 2026): the Talisman's loot, damage and double bestiary on open
// weekly creatures in the plan, recorded with hunts and taken out of their rates.
import test from "node:test";
import assert from "node:assert/strict";
import { spotValue } from "../../src/core/plan.js";
import { huntLootBonus, huntKillMult } from "../../src/core/rates.js";
import { readBoosts } from "../../src/store/schema.js";
import { makeCatalog } from "../../src/core/catalog.js";

const catalog = makeCatalog([{ n: "Cobra Assassin", c: "H", m: 12 }, { n: "Cobra Scout", c: "M", m: 6 }]);
const ctx = { catalog, chalRates: {}, entries: {}, bestiaryBonus: 50, talismanLoot: 10, talismanDamage: 10, raidP: 0, expTable: { "cobra-assassin": 1000, "cobra-scout": 1000 } };
const sp = { id: "b", name: "Bastion", meta: {} };
const nums = { src: "ref", kph: { "cobra-assassin": 300, "cobra-scout": 100 }, xph: 4e6, pph: 2e5, lph: 5e5 };
const weekly = [{ key: "cobra-scout", name: "Cobra Scout", rem: 1000, exp: 1e6 }, { key: "any", name: "Any Creature", rem: 5000, exp: 1e6 }];

test("the weekly Talisman: loot, damage and double bestiary on open weekly creatures, only with the upgrade", () => {
  const off = spotValue(sp, nums, { weekly, diff: "master" }, ctx), on = spotValue(sp, nums, { weekly, diff: "master", talismanWeekly: true }, ctx);
  assert.equal(off.talismanLoot, 0, "without the upgrade: nothing on weekly creatures");
  assert.equal(off.killBonus, undefined);
  assert.ok(Math.abs(on.talismanLoot - 5e5 * 0.25 * 0.1 * (on.kph["cobra-scout"] / 100)) < 1e-6 * 5e5, "loot/h × the scout's exp share × 10%");
  assert.ok(on.killBonus > 0, "the Talisman's damage on the scout");
  assert.ok(on.m.charm > off.m.charm, "double bestiary on the scout");
  // Any Creature isn't a creature: nothing.
  const anyOnly = spotValue(sp, nums, { weekly: [weekly[1]], diff: "master", talismanWeekly: true }, ctx);
  assert.equal(anyOnly.talismanLoot, 0);
  // Bounty and weekly on one creature: counted once.
  const held = { slug: "cobra-scout", kills: 1000 };
  const both = spotValue(sp, nums, { held, weekly, diff: "master", talismanWeekly: true }, ctx), bountyOnly = spotValue(sp, nums, { held, weekly, diff: "master" }, ctx);
  assert.equal(both.talismanLoot, bountyOnly.talismanLoot, "once, open question 6");
  assert.equal(both.killBonus, bountyOnly.killBonus);
  // A session that finishes the weekly task: only for the share of the hunting time its kills last.
  const short = spotValue(sp, nums, { hours: 2, weekly: [{ key: "cobra-scout", name: "Cobra Scout", rem: 50, exp: 1e6 }], diff: "master", talismanWeekly: true }, ctx);
  const long = spotValue(sp, nums, { hours: 2, weekly: [{ key: "cobra-scout", name: "Cobra Scout", rem: 5000, exp: 1e6 }], diff: "master", talismanWeekly: true }, ctx);
  assert.ok(short.talismanLoot < long.talismanLoot / 3);
});

test("hunts record the weekly creatures the Talisman applied to, and their rates take it out", () => {
  assert.deepEqual(readBoosts({ talisman: 10, talismanOn: ["cobra-scout", 5] }).talismanOn, ["cobra-scout"]);
  assert.equal("talismanOn" in readBoosts({ talisman: 10, talismanOn: [] }), false, "none: absent");
  const hunt = { hours: 1, loot: 1e6, kills: [{ slug: "cobra-assassin", count: 300 }, { slug: "cobra-scout", count: 100 }], boosts: { boosted: null, prey: [], talisman: 10, damage: 10 } };
  assert.equal(huntLootBonus(hunt, catalog, ctx.expTable), 0, "no bounty creature, no weekly creature: no Talisman");
  assert.equal(huntKillMult(hunt, catalog, ctx.expTable), 1);
  const weeklyHunt = Object.assign({}, hunt, { boosts: Object.assign({ talismanOn: ["cobra-scout"] }, hunt.boosts) });
  const bonus = huntLootBonus(weeklyHunt, catalog, ctx.expTable);
  assert.ok(Math.abs(bonus - 1e6 * (1 - 1 / (1 + 0.25 * 0.1))) < 1, "the scout's quarter of the loot had a 10% chance more");
  assert.ok(huntKillMult(weeklyHunt, catalog, ctx.expTable) > 1);
  // On the bounty creature too: each once.
  const both = Object.assign({}, weeklyHunt, { task: "cobra-scout" });
  assert.equal(huntLootBonus(both, catalog, ctx.expTable), bonus);
});

test("the model: which weekly creatures the Talisman applies to, only with the upgrade", async () => {
  const { makeModel } = await import("../../src/app/model.js");
  const { weekKey } = await import("../../src/core/weekly.js");
  const now = Date.parse("2026-12-02T12:00:00Z");
  const profile = (up) => ({ vocation: "Elite Knight", level: 700, bountyUpgrades: { weeklyTalisman: up },
    weeklyTasks: { weekStart: weekKey(new Date(now)), difficulty: "master", slots: 6, tasks: [{ slug: "cobra-scout", killsLeft: 500 }, { slug: "cobra-assassin", killsLeft: 0, done: true }], any: { killsLeft: 3000 } } });
  const model = (up) => makeModel({ catalog, reference: [], pid: "a", profile: profile(up), sessions: [], entries: {}, advanced: true, difficulty: "master", expTable: {}, planner: { state: {} } }, null, now);
  assert.deepEqual(model(true).talismanWeekly(), ["cobra-scout"], "open tasks only, not Any Creature");
  assert.deepEqual(model(true).talismanWeekly([{ slug: "cobra-assassin" }]), [], "the scout wasn't killed");
  assert.deepEqual(model(false).talismanWeekly(), [], "without the upgrade");
});

test("S8: typed Platinum odds, and the reroll's Why? on skipped creatures", async () => {
  const { readOfferOdds } = await import("../../src/store/schema.js");
  const { rerollWhy } = await import("../../src/core/explain.js");
  assert.deepEqual(readOfferOdds({ silver: 10, gold: 2 }), { silver: 10, gold: 2 }, "older odds: no Platinum");
  assert.deepEqual(readOfferOdds({ silver: 10, gold: 2, platinum: "1.5" }), { silver: 10, gold: 2, platinum: 1.5 });
  assert.equal(readOfferOdds({ silver: 60, gold: 30, platinum: 20 }), null, "more than 100 together");
  const base = { options: [{}], chosen: [], sc: null, pct: (x) => x };
  assert.doesNotMatch(rerollWhy(null, [], base), /skip/, "before the update: nothing");
  assert.match(rerollWhy(null, [], Object.assign({ rarityNote: true }, base)), /The creatures you skip come back likelier Silver, Gold or Platinum\.$/);
});
