// Game facts: the only place a game number lives (docs/ARCHITECTURE.md). Each value says where it comes from and how
// sure we are; change one only with evidence and update its source. UI constants (labels, colors) and the app's own
// model parameters (calibration clamps, discount rates) don't belong here. Frozen, so nothing can change them at run time.

const deepFreeze = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === "object") deepFreeze(v); }); return Object.freeze(o); };

// The vocations (promoted names, as the Hunting Analyser and TibiaPal use them). The first is the default.
export const VOCATIONS = deepFreeze(["Elite Knight", "Royal Paladin", "Elder Druid", "Master Sorcerer", "Exalted Monk"]);

// Bounty task difficulties, easiest first.
export const DIFFICULTIES = deepFreeze(["beginner", "adept", "expert", "master"]);

// Task pools as the bitmask in creatures.json's `m` (TibiaWiki Task Board, verified by checksum, September 2026:
// Beginner 153, Adept 450, Expert 498, Master 280 creatures; since the Winter Update 2026, Beginner 153, Adept 450,
// Expert 507, Master 292: 9 new Hard and 3 new Challenging creatures, tibia.gg's counts, classes confirmed on English
// TibiaWiki December 1, 2026). Pools follow bestiary class: Easy → Beginner + Adept,
// Medium → Adept + Expert, Hard → Expert + Master, Challenging → Master.
export const POOL_BIT = deepFreeze({ beginner: 1, adept: 2, expert: 4, master: 8 });
export const ALL_POOLS = 15;

// Bounty points per finished task and the kill range of an offer (TibiaWiki Task Board). Discrepancy, not changed
// (docs/WINTER_2026_UPDATE.md, open question 5): since the Winter Update 2026, TibiaWiki BR lists approximate ranges of
// 50-110, 80-190, 150-310 and 300-600.
export const TASK = deepFreeze({
  beginner: { points: 3, minKills: 50, maxKills: 100 },
  adept: { points: 7, minKills: 100, maxKills: 200 },
  expert: { points: 16, minKills: 200, maxKills: 400 },
  master: { points: 27, minKills: 300, maxKills: 600 },
});

// Silver doubles and Gold quadruples both the exp reward and the bounty points; the reward shown in game already
// includes the bonus (TibiaWiki Task Board). Platinum (Winter Update 2026, tibia.com news November 30, 2026) multiplies
// them by 8, and an Elite task's Elite Bounty Points and dust by the same.
export const KIND_MULT = deepFreeze({ normal: 1, silver: 2, gold: 4, platinum: 8 });
// Progressive rarity (Winter Update 2026; test-server forum, Fluffey, November 2026): each time a creature is offered and
// not picked, its chance of coming back Silver, Gold or Platinum rises, up to these caps in percent; at the caps its next
// offer is at least Silver. Platinum needs at least one skip first. Picking a Silver, Gold or Platinum task resets the
// creature's chances. The starting chances and the rise per skip aren't published, so the model doesn't use these yet
// (docs/WINTER_2026_UPDATE.md, open question 4).
export const RARITY_CAPS = deepFreeze({ silver: 75, gold: 20, platinum: 5 });
// The day the Winter Update 2026 went live (tibia.com news, November 30, 2026): Platinum offers exist only on boards
// from then on.
export const WINTER_2026_RELEASE = "2026-11-30";
// The chance of a Silver or a Gold offer, in percent per offer. Not published anywhere: the maintainer's starting guess
// (November 13, 2026). With no odds typed the plan blends it with the character's logged boards: the guess counts as
// OFFER_ODDS_PRIOR logged offers, so a few boards barely move it and a few hundred mostly replace it (50 is a choice,
// November 15, 2026, that needs the maintainer's OK).
export const OFFER_ODDS = deepFreeze({ silver: 10, gold: 2 });
export const OFFER_ODDS_PRIOR = 50;

// Exp paid per required kill, before Silver or Gold. Master (Hard creatures) is exactly 1,875: ten logged offers at
// levels 612-613, no level effect seen. Expert 510, Adept 97.5 and Beginner 15 follow the open-source Canary server
// model and are unverified.
export const REWARD_PER_KILL = deepFreeze({ beginner: 15, adept: 97.5, expert: 510, master: 1875 });
// Challenging creatures on Master pay more per kill than Hard ones, and the rate differs by creature (Gorerilla 2,035,
// Infernal Demon 2,844, Knight's Apparition 3,088, logged at level 615). Creatures not seen yet use their average.
export const CHALLENGING_MASTER_REWARD = 2699;

// Bestiary per class: kills to finish, charm points for finishing, and charm points for the first Echo Warden kill
// (TibiaWiki Bestiary and Echo Raids).
export const BESTIARY = deepFreeze({
  E: { kills: 500, charmPoints: 15, warden: 5 },
  M: { kills: 1000, charmPoints: 25, warden: 10 },
  H: { kills: 2500, charmPoints: 50, warden: 15 },
  C: { kills: 5000, charmPoints: 100, warden: 30 },
});

// Echo Raids (TibiaWiki): a Warden leads 10% of raids, 20% once the creature's bestiary is finished; rare creatures
// can't start raids. The per-kill raid chance isn't published: assume 0.1%, blended with logged raids as if the
// prior were 5 raids in 5,000 kills.
export const RAID = deepFreeze({ wardenShare: 0.1, wardenShareDone: 0.2, priorPerKill: 0.001, priorKills: 5000 });

// Weekly kill task exp by character level (TibiaWiki): 25L² − 75L + 100 up to level 82, round(1994.008 × L) for
// 83-999, 2L² − 6L + 8 from 1000. Null for no level.
export function weeklyExpFormula(L) { if (!(L > 0)) return null; return L <= 82 ? 25 * L * L - 75 * L + 100 : L < 1000 ? Math.round(1994.008 * L) : 2 * L * L - 6 * L + 8; }
// Weekly reward caps by difficulty (Master has none), and the most kill tasks a week can have.
export const WEEKLY_CAP = deepFreeze({ beginner: 200000, adept: 800000, expert: 3000000, master: Infinity });
// The level each weekly difficulty needs, and the Hunting Task Points a finished kill task gives before the weekly
// multiplier (TibiaWiki BR Weekly Tasks, August 2026; TibiaWiki Task Board). The difficulty is picked for the next week
// when last week's rewards are collected and can't change until the next Monday.
// Since the Winter Update 2026 bounty task difficulties need the same levels (tibia.com news, November 30, 2026).
export const LEVEL_REQ = deepFreeze({ beginner: 0, adept: 30, expert: 150, master: 400 });
export const WEEKLY_MIN_LEVEL = LEVEL_REQ;
export const WEEKLY_KILL_POINTS = deepFreeze({ beginner: 25, adept: 50, expert: 100, master: 110 });
export const WEEKLY_MAX_TASKS = 9;

// Server save, when daily things (Boosted Creature) and the weekly tasks (Mondays) reset, treated as 08:00 UTC.
export const SERVER_SAVE_UTC_HOUR = 8;

// Reroll tokens: +1 per finished bounty task, +1 claimable per day on the Task Board, at most 10, or 20 with the Double
// Reroll Token Cap bought with Elite Bounty Points (Winter Update 2026, tibia.com news November 30, 2026; the test
// server's move of the daily token into the daily reward was reverted). Changing the bounty difficulty while a task is
// active is free (the next board uses it); while choosing offers, seeing another difficulty's board takes a reroll
// (TibiaWiki BR Bounty Tasks, June 2026).
export const TOKEN_CAP = deepFreeze({ base: 10, doubled: 20 });
export const tokenCap = (doubled) => (doubled ? TOKEN_CAP.doubled : TOKEN_CAP.base);

// Elite Bounty Tasks (Winter Update 2026: tibia.com news November 25 and 30, 2026; test-server forum, Fluffey). An Elite
// checkbox on the Task Board, settable any time before picking; fixed once the task starts. While it's active the task
// creature deals 75% more damage to the task holder (damageTaken) and takes 25% less from them (damageDealt); party
// members aren't affected, and with shared experience everyone gets kill credit. Finishing it pays 100% more exp reward
// (rewardMult), plus Elite Bounty Points (points, per difficulty) and, for Premium accounts, as much dust; points and dust
// are multiplied by the rarity (KIND_MULT). Regular bounty points are unchanged.
// Unverified: that rewardMult multiplies with the rarity (exp = base × rarity × 2; open question 1).
// killRateFactor isn't a game fact: the model's default for the task creature's kills/h on an Elite task, assuming kills
// are limited by your damage (−25% damage dealt), until Elite hunts are logged (open question 2). Unverified.
export const ELITE = deepFreeze({
  rewardMult: 2, killRateFactor: 0.75, damageTaken: 1.75, damageDealt: 0.75,
  points: { beginner: 1, adept: 10, expert: 30, master: 60 },
});

// The Elite Bounty Points shop (Hunting Task Shop; Winter Update 2026, tibia.com news; costs from tibia.gg's Task Board
// article). weeklyTalisman: the Bounty Talisman's damage, life leech, loot and double-bestiary effects also apply to
// Weekly Kill Task creatures, except the Any Creature task; permanent. doubleTokenCap: the token cap goes from 10 to 20.
// promotionPoints: up to 50 Promotion Points, apart from the 50 bought with Hunting Task Points, at the same costs.
export const EBP_SHOP = deepFreeze({ weeklyTalisman: 2500, doubleTokenCap: 1000, promotionPoints: 50 });
// The n-th Promotion Point's cost in Elite Bounty Points: 50n² − 50n + 100 (100, 200, 400, … 4,600 for the 10th, 122,600
// for the 50th; 2,087,500 for all 50). Derived from tibia.gg's table; it matches every value listed. Null outside 1-50.
export function promotionPointCost(n) { return Number.isInteger(n) && n >= 1 && n <= EBP_SHOP.promotionPoints ? 50 * n * n - 50 * n + 100 : null; }

// Preferred and Unwanted lists: up to 5 creatures each. Odds use the community model: a Preferred creature is drawn
// with weight 5, Unwanted ones are removed from the pool, and a board shows 3 offers. Unofficial.
export const SLOTS = deepFreeze({ max: 5, preferredWeight: 5, offers: 3 });

// Boosted Creature (TibiaWiki, October 2026): changes at each server save; double experience, double loot and twice the
// respawn (not counted). TibiaWiki (Boosted Creature, November 14, 2026): it carries “double the normal amount” of loot,
// and Prey and events apply on top, so its loot chances (Prey, the Talisman) multiply the doubled loot (maintainer,
// November 14, 2026).
export const BOOSTED_EXP_MULT = 2;
export const BOOSTED_LOOT_MULT = 2;

// Prey (TibiaWiki): three slots, each one creature for 2 hours of hunting.
export const PREY_SLOTS = 3;
// Prey bonuses in percent (TibiaWiki): bonus experience and improved loot 13-40% in steps of 3, damage boost 7-25% and
// damage reduction 12-30% in steps of 2. Improved loot is that chance of a second full set of loot from the kill (TibiaWiki
// Prey System, November 2026), so the creature's loot is worth 1 + percent/100. Bonus experience and improved loot are
// counted.
export const PREY = deepFreeze({
  xp: { lo: 13, hi: 40, step: 3 }, loot: { lo: 13, hi: 40, step: 3 },
  damage: { lo: 7, hi: 25, step: 2 }, defense: { lo: 12, hi: 30, step: 2 },
});

// Bounty Talisman: its bonuses apply to the active bounty's creature only (TibiaWiki BR Bounty Tasks). More loot is a
// chance of one more set of loot, like Prey's improved loot (maintainer, November 13, 2026), up to 50%; double bestiary
// a chance of a kill counting twice for the bestiary, up to 100% (community-reported, TibiaQA, December 2025). How more
// loot stacks with Prey isn't published: each bonus is taken as its own chance of one more set of loot, so the expected
// loot is 1 + the sum of the chances (an assumption, maintainer's OK November 14, 2026).
// Damage and life leech (each up to 50%, TibiaQA, community-reported; life leech replaced the Bounty Ring's damage
// reduction) are entered and recorded with each hunt on a bounty. Damage counts as faster kills (KILL_TIME below);
// nothing is computed from life leech yet.
export const TALISMAN = deepFreeze({ loot: { max: 50 }, bestiary: { max: 100 }, damage: { max: 50 }, leech: { max: 50 } });

// Damage bonuses (the Talisman's on the bounty creature, a damage Prey on its creature): more damage shortens only the
// time spent killing that creature, so the kill rate rises by 1 / (1 - KILL_TIME x its share of the spot x d / (1 + d)),
// its share being its share of the hit points killed there (TibiaWiki hit points, src/data/creature-hp.json).
// KILL_TIME, the share of a hunt spent killing rather than walking, luring or waiting for respawn, isn't published or
// measured yet: 0.5 is a guess (November 15, 2026, needs the maintainer's OK), 0 at a spot switched to respawn-limited.
// How the Talisman's damage stacks with a damage Prey isn't published either: their percents are added.
export const KILL_TIME = 0.5;

// Exp events in percent (TibiaWiki, Experience Point): Double Experience (+100%, about 6 a year) and world-quest
// bonuses (+10% to +50%, some limited to certain creatures).
export const EXP_EVENTS = deepFreeze({ double: 100, world: [50, 30, 25, 10] });
