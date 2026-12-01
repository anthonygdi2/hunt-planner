import test from "node:test";
import assert from "node:assert/strict";
import { kindMult, defaultKills, isChallengingMaster, challengingRate, rewardPerKill, learnChallenging, taskReward, eliteBountyPoints, difficultyLock, bestAllowed } from "../../src/core/rewards.js";

const hard = { slug: "cobra-assassin", cls: "H" };
const gorerilla = { slug: "gorerilla", cls: "C" };
const demon = { slug: "infernal-demon", cls: "C" };

test("multipliers and default task size", () => {
  assert.equal(kindMult("normal"), 1);
  assert.equal(kindMult("silver"), 2);
  assert.equal(kindMult("gold"), 4);
  assert.equal(kindMult("platinum"), 8);
  assert.equal(kindMult(undefined), 1);
  assert.equal(kindMult("constructor"), 1);
  assert.equal(defaultKills("master"), 450);
  assert.equal(defaultKills("beginner"), 75);
});

test("reward per kill by difficulty (PROJECT_CONTEXT: Master 1,875, Expert 510, Adept 97.5, Beginner 15)", () => {
  assert.deepEqual(rewardPerKill("master", hard, {}), { perKill: 1875 });
  assert.deepEqual(rewardPerKill("expert", hard, {}), { perKill: 510 });
  assert.deepEqual(rewardPerKill("adept", hard), { perKill: 97.5 });
  assert.deepEqual(rewardPerKill("beginner", hard), { perKill: 15 });
  assert.deepEqual(rewardPerKill("all", hard), { perKill: 0 });
});

test("Challenging creatures on Master: own rate, else the average of those seen, else the rules' estimate", () => {
  assert.equal(isChallengingMaster("master", gorerilla), true);
  assert.equal(isChallengingMaster("expert", gorerilla), false);
  assert.equal(isChallengingMaster("master", hard), false);
  assert.equal(isChallengingMaster("master", null), false);
  assert.deepEqual(rewardPerKill("master", gorerilla, {}), { perKill: 2699, estimate: true });
  const rates = { gorerilla: [{ kills: 400, perKill: 2000 }, { kills: 600, perKill: 2100 }] };
  assert.equal(challengingRate(rates.gorerilla), (400 * 2000 + 600 * 2100) / 1000);
  assert.deepEqual(rewardPerKill("master", gorerilla, rates), { perKill: 2060, seen: true });
  assert.deepEqual(rewardPerKill("master", demon, rates), { perKill: 2060, estimate: true });
  assert.equal(challengingRate([]), null);
  assert.equal(challengingRate([{ kills: 0, perKill: 5 }]), null);
  assert.equal(challengingRate(undefined), null);
});

test("learning a Challenging rate from an offer", () => {
  const at = "2026-10-21T18:00:00.000Z";
  const one = learnChallenging({}, gorerilla, { kills: 400, exp: 1627800, kind: "gold", level: 615, at });
  assert.deepEqual(one, { gorerilla: [{ kills: 400, exp: 1627800, kind: "gold", perKill: 1017.38, level: 615, at }] });
  // The same offer again replaces the first; the input isn't changed.
  const two = learnChallenging(one, gorerilla, { kills: 400, exp: 1627800, kind: "gold", level: 616, at });
  assert.equal(two.gorerilla.length, 1);
  assert.equal(two.gorerilla[0].level, 616);
  assert.equal(one.gorerilla[0].level, 615);
  let many = {};
  for (let i = 1; i <= 10; i++) many = learnChallenging(many, gorerilla, { kills: 300 + i, exp: 600000, at });
  assert.equal(many.gorerilla.length, 8, "keeps the latest 8");
  assert.equal(many.gorerilla[0].kills, 303);
  assert.equal(many.gorerilla[7].kind, "normal");
  assert.equal(learnChallenging({}, null, { kills: 1, exp: 1 }), null);
  assert.equal(learnChallenging({}, gorerilla, { kills: 0, exp: 1 }), null);
});

test("a whole task's reward and points", () => {
  assert.deepEqual(taskReward({ diff: "master", creature: hard, kills: 400, kind: "silver" }), { kills: 400, reward: 1875 * 400 * 2, points: 54, ebp: 0, dust: 0 });
  assert.deepEqual(taskReward({ diff: "expert", creature: hard }), { kills: 300, reward: 510 * 300, points: 16, ebp: 0, dust: 0 });
  assert.deepEqual(taskReward({ diff: "master", creature: gorerilla, kills: "500", exp: 1500000 }), { kills: 500, reward: 1500000, points: 27, ebp: 0, dust: 0 });
  assert.equal(taskReward({ diff: "master", creature: gorerilla, kills: 500 }).reward, 2699 * 500);
});

test("Winter Update 2026: Platinum and Elite rewards", () => {
  // Platinum: × 8 exp and bounty points.
  assert.deepEqual(taskReward({ diff: "master", creature: hard, kills: 400, kind: "platinum" }), { kills: 400, reward: 1875 * 400 * 8, points: 216, ebp: 0, dust: 0 });
  // Elite: double exp reward, bounty points unchanged, Elite Bounty Points and dust per difficulty × the rarity.
  assert.deepEqual(taskReward({ diff: "master", creature: hard, kills: 400, elite: true }), { kills: 400, reward: 1875 * 400 * 2, points: 27, ebp: 60, dust: 60 });
  assert.deepEqual(taskReward({ diff: "master", creature: hard, kills: 400, kind: "platinum", elite: true }), { kills: 400, reward: 1875 * 400 * 8 * 2, points: 216, ebp: 480, dust: 480 },
    "Platinum Master Elite: 480 Elite Bounty Points and 480 dust");
  assert.deepEqual(["beginner", "adept", "expert", "master"].map((d) => eliteBountyPoints(d, "normal")), [1, 10, 30, 60]);
  assert.equal(eliteBountyPoints("expert", "gold"), 120);
  assert.equal(taskReward({ diff: "expert", creature: hard, kills: 300, elite: false }).reward, 510 * 300, "not Elite: as before");
  // A Challenging reward typed from the game is used as it is (it includes the rarity and Elite).
  assert.equal(taskReward({ diff: "master", creature: gorerilla, kills: 500, exp: 3000000, elite: true }).reward, 3000000);
  // Learning from an Elite offer takes Elite out of the rate, and says it was Elite.
  const at = "2026-12-01T18:00:00.000Z";
  const el = learnChallenging({}, gorerilla, { kills: 400, exp: 1627800 * 2, kind: "gold", elite: true, level: 700, at });
  assert.deepEqual(el.gorerilla, [{ kills: 400, exp: 1627800 * 2, kind: "gold", perKill: 1017.38, level: 700, at, elite: true }]);
});

test("level requirements: bounty difficulties need the weekly levels since the Winter Update 2026", () => {
  assert.deepEqual(["beginner", "adept", "expert", "master"].map((d) => difficultyLock(d, 300)), [0, 0, 0, 400]);
  assert.deepEqual(["beginner", "adept", "expert", "master"].map((d) => difficultyLock(d, 20)), [0, 30, 150, 400]);
  assert.equal(difficultyLock("master", 400), 0, "exactly the level is enough");
  assert.equal(difficultyLock("master", null), 0, "level unknown: nothing locked");
  assert.deepEqual([null, 10, 30, 149, 150, 399, 400, 700].map(bestAllowed), ["master", "beginner", "adept", "adept", "expert", "expert", "master", "master"]);
});
