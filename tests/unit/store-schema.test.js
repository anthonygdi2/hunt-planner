import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../../src/store/schema.js";

const docs = (o) => Object.keys(o).map((id) => ({ id, data: () => o[id] }));
const known = (slug) => slug === "cobra-assassin" || slug === "rat";

test("paths", () => {
  assert.equal(S.entryPath("a", "rat"), "profiles/a/entries/rat");
  assert.equal(S.sessionPath("a", "x"), "profiles/a/sessions/x");
  assert.equal(S.plStatePath("a"), "profiles/a/planner/state");
  assert.equal(S.marksPath("a"), "profiles/a/marks");
  assert.equal(S.occupancyPath("a"), "profiles/a/occupancy");
  assert.equal(S.creaturePath("rat"), "creatures/rat");
  assert.equal(S.validCharacterId("main"), true);
  assert.equal(S.validCharacterId("a/b"), false);
  assert.equal(S.validSpotId("cobra-bastion"), true);
  assert.equal(S.validSpotId("Cobra Bastion"), false);
});

test("entries", () => {
  assert.deepEqual(S.readRecord(null), {});
  assert.deepEqual(S.readRecord({ rating: "Q", kph: "12", xph: 5, pph: NaN, notes: "", bestiaryDone: "yes", wardenDone: true, pinSpot: "", name: "Rat" }), { xph: 5, wardenDone: true });
  assert.equal(S.readRecord({ notes: "x".repeat(3000) }).notes.length, 2000);
  assert.deepEqual(S.readRecords(docs({ rat: { rating: "X" }, empty: { name: "Nothing" } })), { rat: { rating: "X" } });
});

test("sessions and creature settings", () => {
  assert.deepEqual(S.readSessions(docs({ a: { hours: 1, kills: [] }, b: { hours: 0, kills: [] }, c: { hours: 1 }, d: null })), [{ id: "a", hours: 1, kills: [] }]);
  assert.deepEqual(S.readCreatureDocs(docs({ rat: { name: "Rat", minLevel: { "Elite Knight": 8 } }, bear: { name: "Bear" } })), { rat: { name: "Rat", minLevel: { "Elite Knight": 8 } } });
});

test("planner state: defaults and every field checked", () => {
  assert.deepEqual(S.readPlState(null, known), S.plDefaults());
  assert.deepEqual(S.readPlState("junk", known), S.plDefaults());
  const s = S.readPlState({
    fixedHours: 30, sessionHours: 2, diff: "expert",
    held: { slug: "cobra-assassin", kills: "400", done: -5, kind: "diamond", exp: 0, i: 1.7, since: 5 },
    today: { boosted: "unknown", boostedDay: "2026-10-21", prey: [{ slug: "rat", kind: "xp", pct: 99 }, { slug: null, kind: "loot", pct: 16 }, { slug: "bear", kind: "xp", pct: 20 }, { slug: "rat", kind: "constructor" }], event: 150 },
    world: "  Antica  ", travel: { "cobra-bastion": "12", "Bad Key": 5, "far": 900 }, lens: { anyLevel: true },
    active: { spot: "cobra-bastion", at: "2026-10-21T17:00:00Z", slug: "bear" },
  }, known);
  assert.equal(s.fixedHours, null, "outside 0.25-12 h");
  assert.equal(s.diff, "expert");
  assert.deepEqual(s.held, { slug: "cobra-assassin", kills: 400, done: 0, kind: "normal", exp: null, i: 1, since: null });
  assert.deepEqual(s.today, { boosted: null, boostedDay: "2026-10-21", prey: [{ slug: "rat", kind: "xp", pct: 13 }, { slug: null, kind: "loot", pct: 16 }], event: 0 }, "an empty slot is kept, an unknown creature isn't");
  assert.equal(s.world, "Antica");
  assert.deepEqual(s.travel, { "cobra-bastion": 12 });
  assert.deepEqual(s.lens, { anyLevel: true });
  assert.deepEqual(s.active, { spot: "cobra-bastion", name: "cobra-bastion", at: "2026-10-21T17:00:00Z", slug: null });
  assert.equal(S.readPlState({ fixedHours: 2, held: { slug: "bear" } }, known).fixedHours, 2);
  // Spots the character can't go to: valid spot ids set to true.
  assert.deepEqual(S.readPlState({ noAccess: { "cobra-bastion": true, "my-den": true, "asura-palace": false, "Bad Id!": true } }, known).noAccess, { "cobra-bastion": true, "my-den": true });
  assert.deepEqual(S.readPlState({ noAccess: "x" }, known).noAccess, {});
  assert.deepEqual(S.readPlState({ respawnLimit: { "cobra-bastion": true, "x y": true, den: 1 } }, known).respawnLimit, { "cobra-bastion": true });
  assert.equal(S.readPlState({ held: { slug: "bear" } }, known).held, null, "unknown creature");
  assert.equal(S.plNum("", 0, 1), null);
  assert.equal(S.plNum("0.5", 0, 1), 0.5);
});

test("marks and occupancy", () => {
  assert.deepEqual(S.readMark({ state: "taken", at: "t", world: 5 }), { state: "taken", at: "t", world: null });
  assert.equal(S.readMark({ state: "maybe", at: "t" }), null);
  assert.equal(S.readMark({ state: "free" }), null);
  assert.deepEqual(S.readMarks(docs({ a: { state: "free", at: "t", world: "Antica" }, b: {} })), { a: { state: "free", at: "t", world: "Antica" } });
  assert.deepEqual(S.readOcc({ counts: { "antica|7": [2, "3"], "antica|24": [1, 1], "bad": [1, 1], "secura|0": "x", "|5": [-1, 2] } }), { counts: { "antica|7": [2, 3], "|5": [0, 2] } });
  assert.deepEqual(S.readOcc(null), { counts: {} });
  assert.deepEqual(S.readOccs(docs({ a: null })), { a: { counts: {} } });
});

test("which shared hunts count: other vocations' hunts, and the level window", () => {
  assert.deepEqual(S.readHuntSources(undefined), { otherVocation: false, window: 20 });
  assert.deepEqual(S.readHuntSources({ untaggedVocation: "Elite Knight", otherVocationHunts: true, levelWindow: 0 }), { otherVocation: true, window: 0 });
  assert.deepEqual(S.readHuntSources({ otherVocationHunts: "yes", levelWindow: 15 }), { otherVocation: false, window: 20 }, "unknown values read as unset");
});

test("shared hunts: vocation, level and who logged it, read leniently", () => {
  assert.deepEqual(S.readHunt("h1", { hours: 1, kills: [], vocation: "Elite Knight", level: "615", by: { pid: "a", name: " Main " } }),
    { id: "h1", hours: 1, kills: [], vocation: "Elite Knight", level: 615, by: { pid: "a", name: "Main" } });
  assert.deepEqual(S.readHunt("h2", { hours: 1, kills: [], vocation: "Knight", level: -3 }), { id: "h2", hours: 1, kills: [], vocation: null, level: null, by: { pid: null, name: null } });
  assert.equal(S.readHunt("h3", { hours: 0, kills: [] }), null);
  assert.deepEqual(S.readHuntsMeta({ version: 1, at: "t", sessions: { "a:s1": "s1", "a:s2": null, "a:x": 3 }, spots: null }),
    { version: 1, at: "t", sessions: { "a:s1": "s1", "a:s2": null }, spots: {} });
  assert.deepEqual(S.readHuntsMeta(null), { version: 0, at: null, sessions: {}, spots: {} });
});

test("the loot bonuses on during a hunt", () => {
  assert.equal(S.readBoosts(null), null);
  assert.equal(S.readBoosts("x"), null);
  assert.deepEqual(S.readBoosts({}), { boosted: null, prey: [], talisman: 0 });
  // Prey percents clamped to 13–40, at most three, slots without a creature dropped; the Talisman 0–50.
  assert.deepEqual(S.readBoosts({ boosted: "rat", prey: [{ slug: "rat", pct: 99 }, { pct: 20 }, { slug: "a", pct: "x" }, { slug: "b", pct: 25 }, { slug: "c", pct: 25 }], talisman: 70 }),
    { boosted: "rat", prey: [{ slug: "rat", pct: 40 }, { slug: "a", pct: 13 }, { slug: "b", pct: 25 }], talisman: 0 });
  assert.equal(S.readBoosts({ talisman: "7.5" }).talisman, 7.5);
  // The Talisman's damage and life leech: kept when above 0 and in range.
  assert.deepEqual(S.readBoosts({ talisman: 5, damage: "12.5", leech: 3 }), { boosted: null, prey: [], talisman: 5, damage: 12.5, leech: 3 });
  assert.deepEqual(S.readBoosts({ damage: 60, leech: 0 }), { boosted: null, prey: [], talisman: 0 });
  // Damage Preys: 7–25%, kept only when there are any.
  assert.deepEqual(S.readBoosts({ preyDamage: [{ slug: "rat", pct: 40 }, { pct: 9 }, { slug: "bat", pct: 9 }] }).preyDamage, [{ slug: "rat", pct: 25 }, { slug: "bat", pct: 9 }]);
  assert.equal("preyDamage" in S.readBoosts({ preyDamage: [] }), false);
  // On a hunt: kept when there, left out when not (hunts logged before they were recorded).
  assert.deepEqual(S.readHunt("h", { hours: 1, kills: [], boosts: { boosted: "rat" } }).boosts, { boosted: "rat", prey: [], talisman: 0 });
  assert.equal("boosts" in S.readHunt("h", { hours: 1, kills: [], boosts: 3 }), false);
});

test("an entry's typed bestiary kill count", () => {
  assert.deepEqual(S.readRecord({ bestiaryKills: 1234.9, bestiaryKillsAt: "2026-11-15T10:00:00.000Z" }), { bestiaryKills: 1234, bestiaryKillsAt: "2026-11-15T10:00:00.000Z" });
  assert.deepEqual(S.readRecord({ bestiaryKills: 0 }), { bestiaryKills: 0 });
  assert.deepEqual(S.readRecord({ bestiaryKills: -1, bestiaryKillsAt: "x" }), {}, "a bad count, and no date without one");
  assert.deepEqual(S.readRecord({ bestiaryKills: "12" }), {});
});

test("the Bounty Talisman: loot and bestiary chances, the bestiary kept in step with bestiaryBonus", () => {
  const T = (o) => Object.assign({ loot: 0, bestiary: 0, damage: 0, leech: 0 }, o);
  assert.deepEqual(S.readTalisman({}), T());
  assert.deepEqual(S.readTalisman(undefined), T());
  assert.deepEqual(S.readTalisman({ bestiaryBonus: 12 }), T({ bestiary: 12 }), "older profiles: the bestiary bonus alone");
  assert.deepEqual(S.readTalisman({ talisman: { loot: "12.5", bestiary: 20 }, bestiaryBonus: 20 }), T({ loot: 12.5, bestiary: 20 }));
  assert.deepEqual(S.readTalisman({ talisman: { loot: 5, bestiary: 20 }, bestiaryBonus: 25 }), T({ loot: 5, bestiary: 25 }), "an older build changed bestiaryBonus: it wins");
  assert.deepEqual(S.readTalisman({ talisman: { loot: 5, bestiary: 20 } }), T({ loot: 5, bestiary: 20 }));
  assert.deepEqual(S.readTalisman({ talisman: { loot: 60, bestiary: -1, damage: 51, leech: "x" }, bestiaryBonus: "x" }), T(), "out of range");
  assert.deepEqual(S.readTalisman({ talisman: { loot: 5, bestiary: 20, damage: "10.25", leech: 7.5 } }), T({ loot: 5, bestiary: 20, damage: 10.25, leech: 7.5 }), "damage and life leech");
});

test("Silver and Gold: the character's odds and the logged offers", () => {
  assert.equal(S.readOfferOdds(undefined), null);
  assert.equal(S.readOfferOdds(null), null, "cleared: back to the guess");
  assert.deepEqual(S.readOfferOdds({ silver: 12.5, gold: "3" }), { silver: 12.5, gold: 3 });
  assert.deepEqual(S.readOfferOdds({ silver: 0, gold: 0 }), { silver: 0, gold: 0 });
  assert.equal(S.readOfferOdds({ silver: 10 }), null, "both or neither");
  assert.equal(S.readOfferOdds({ silver: 80, gold: 30 }), null, "more than 100 together");
  assert.equal(S.readOfferOdds({ silver: -1, gold: 2 }), null);
  assert.equal(S.readOfferOdds({ silver: "x", gold: 2 }), null);
  // The classic page's shape, kept; unknown kinds and difficulties left out.
  const row = { name: "Cobra Assassin", kills: 450, kind: "silver", level: 615, at: "2026-10-20T18:00:00.000Z" };
  assert.deepEqual(S.readOfferLog({ master: [row, { kind: "diamond" }, { kind: "platinum" }, null], hard: [row], expert: "x" }), { master: [row, { kind: "platinum" }] }, "Platinum is a kind since the Winter Update 2026");
  assert.deepEqual(S.readOfferLog(undefined), {});
});

test("Winter Update 2026: Elite on offers, the active task and hunts; the shop's upgrades and balance", () => {
  const ctx = { known: (s) => s === "gorerilla", slugOf: () => null };
  const b = S.readBounty({ bounty: { mode: "active", offers: [{ slug: "gorerilla", elite: true }, { slug: "gorerilla", elite: "yes" }], active: { slug: "gorerilla", kills: 300, elite: true } } }, {}, ctx);
  assert.deepEqual(b.offers.map((o) => o.elite), [true, false, false], "Elite only when stored true; a missing offer is not Elite");
  assert.equal(b.active.elite, true);
  assert.equal(S.readBounty({ bounty: { mode: "active", active: { slug: "gorerilla", kills: 300 } } }, {}, ctx).active.elite, false, "older bounties: not Elite");
  assert.equal(S.readBounty({ held: { slug: "gorerilla", kills: 300 } }, {}, ctx).active.elite, false, "the old held offer: not Elite");
  assert.equal(S.blankOffer().elite, false);
  // Hunts: elite only when stored true, absent otherwise, so older hunts read as before.
  assert.equal(S.readHunt("h", { hours: 1, kills: [], elite: true }).elite, true);
  assert.equal("elite" in S.readHunt("h", { hours: 1, kills: [], elite: "true" }), false);
  assert.equal("elite" in S.readHunt("h", { hours: 1, kills: [] }), false);
  // The shop's upgrades and the Elite Bounty Points balance.
  assert.deepEqual(S.readBountyUpgrades({}), { weeklyTalisman: false, doubleTokenCap: false });
  assert.deepEqual(S.readBountyUpgrades(undefined), { weeklyTalisman: false, doubleTokenCap: false });
  assert.deepEqual(S.readBountyUpgrades({ bountyUpgrades: { weeklyTalisman: true, doubleTokenCap: 1 } }), { weeklyTalisman: true, doubleTokenCap: false });
  assert.equal(S.readEbp({}), null);
  assert.equal(S.readEbp({ ebp: "2500" }), 2500);
  assert.equal(S.readEbp({ ebp: 12.7 }), 12);
  assert.equal(S.readEbp({ ebp: -1 }), null);
  assert.equal(S.readEbp({ ebp: 1e9 }), null);
});
