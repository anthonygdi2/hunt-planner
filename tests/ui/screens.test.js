// Screens rendered from fixed view models in jsdom: what they show, and which action each control calls.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { firstRunView, charactersPageView } from "../../src/app/views.js";
import * as firstRun from "../../src/ui/screens/firstRun.js";
import * as characters from "../../src/ui/screens/characters.js";

const dom = new JSDOM("<!doctype html><body></body>");
globalThis.document = dom.window.document;
// Records calls: spy.fn("name") returns a function that logs [name, ...args].
function spy() { const calls = []; return { calls, fn: (name) => (...a) => { calls.push([name].concat(a.filter((x) => !(x instanceof dom.window.Event)))); } }; }
const mount = (el) => { document.body.replaceChildren(el); return (sel) => document.querySelector(sel); };

test("first run: vocations, level, and Show my plan only once a level is typed", () => {
  const s = spy();
  let $ = mount(firstRun.render(firstRunView({ vocation: null, level: "" }), { pickVocation: s.fn("voc"), setLevel: s.fn("level"), start: s.fn("start"), restore: s.fn("restore") }));
  assert.equal(document.querySelectorAll(".hp-choice").length, 5);
  assert.equal($("#fr-voc-0").getAttribute("aria-pressed"), "true", "Elite Knight by default");
  assert.equal($("#fr-go").disabled, true);
  assert.equal($("#fr-cancel"), null);
  $("#fr-voc-2").click();
  $("#fr-level").value = "61x5";
  $("#fr-level").dispatchEvent(new dom.window.Event("input"));
  $("#fr-restore").click();
  assert.deepEqual(s.calls, [["voc", "Elder Druid"], ["level", "61x5"], ["restore"]]);
  const v = firstRunView({ vocation: "Elder Druid", level: "61x5" });
  assert.equal(v.level, "615");
  $ = mount(firstRun.render(v, { pickVocation() {}, setLevel() {}, start: s.fn("start"), restore() {}, cancel: s.fn("cancel") }));
  assert.equal($("#fr-go").disabled, false);
  assert.match(document.body.textContent, /Elder Druid, level 615/);
  $("#fr-go").click();
  $("#fr-cancel").click();
  assert.deepEqual(s.calls.slice(-2), [["start"], ["cancel"]]);
});

const STATE = {
  status: "ready", canWrite: true, local: true, notice: "", pid: "a", order: ["a", "b"], advanced: false, theme: "system", planner: { state: {} },
  profiles: { a: { name: "Main EK", vocation: "Elite Knight", level: 615, talisman: { loot: 12.5, bestiary: 20, damage: 10.25 }, bestiaryBonus: 20, refOtherOff: true }, b: { vocation: "Royal Paladin", level: 420 } },
};

test("characters page: what it shows", () => {
  const v = charactersPageView(STATE, null);
  const $ = mount(characters.render(v, { armed: false, status: "" }, new Proxy({}, { get: () => () => {} })));
  assert.deepEqual([...document.querySelectorAll(".hp-pill")].map((b) => [b.textContent, b.getAttribute("aria-pressed")]), [["Main EK · 615", "true"], ["RP 420", "false"], ["+ Add", null]]);
  assert.equal($("#ch-name").value, "Main EK");
  assert.equal($("#ch-voc").value, "Elite Knight");
  assert.deepEqual([$("#ch-loot").value, $("#ch-bonus").value, $("#ch-damage").value, $("#ch-leech").value], ["12.5", "20", "10.25", "0"], "the Talisman's four bonuses");
  assert.match(document.body.textContent, /Damage counts as faster kills\. Life leech is kept with each hunt/);
  assert.match(document.body.textContent, /bonuses as the game shows them, 0 without one/);
  assert.equal($("#src-ref").getAttribute("aria-checked"), "true");
  assert.equal($("#src-other").getAttribute("aria-checked"), "false", "refOtherOff migrates to the switch");
  assert.equal($("#src-older").getAttribute("aria-checked"), "true");
  assert.equal([...document.querySelectorAll('[aria-label="Numbers from"] button')].map((b) => b.getAttribute("aria-pressed")).join(), "false,true,false", "+ Reference");
  assert.equal($("#set-taken").value, "45");
  assert.match(document.body.textContent, /TibiaWiki.*CC BY-SA.*Kusnier.*TibiaPal/);
  assert.match(document.body.textContent, /trademark of CipSoft GmbH/);
  assert.deepEqual([...document.querySelectorAll(".hp-credits a")].map((x) => x.getAttribute("href")).slice(-2),
    ["https://github.com/anthonygdi2/hunt-planner", "https://github.com/anthonygdi2/hunt-planner/issues"], "source code and issues");
  assert.match(document.body.textContent, /Not adjusted to you yet/);
  // The Elite Bounty Points shop (Winter Update 2026): both upgrades off, no balance, unless set.
  assert.equal($("#ebp-weekly").getAttribute("aria-checked"), "false");
  assert.equal($("#ebp-cap").getAttribute("aria-checked"), "false");
  assert.equal($("#ebp-balance").value, "");
  const p = Object.assign({}, STATE.profiles[STATE.pid], { bountyUpgrades: { weeklyTalisman: true, doubleTokenCap: "yes" }, ebp: 2600 });
  const $2 = mount(characters.render(charactersPageView(Object.assign({}, STATE, { profiles: Object.assign({}, STATE.profiles, { [STATE.pid]: p }) }), null), { armed: false, status: "" }, new Proxy({}, { get: () => () => {} })));
  assert.equal($2("#ebp-weekly").getAttribute("aria-checked"), "true");
  assert.equal($2("#ebp-cap").getAttribute("aria-checked"), "false", "only true turns an upgrade on");
  assert.equal($2("#ebp-balance").value, "2600");
  assert.match(document.body.textContent, /Up to 20 reroll tokens instead of 10\./);
});

test("characters page: each control calls its action", () => {
  const s = spy(), on = new Proxy({}, { get: (t, k) => s.fn(k) });
  let $ = mount(characters.render(charactersPageView(STATE, null), { armed: false, status: "" }, on));
  $("#ch-pill-b").click();
  $("#ch-add").click();
  $("#src-other").click();
  [...document.querySelectorAll('[aria-label="Numbers from"] button')][0].click();
  $("#set-adv").click();
  [...document.querySelectorAll('[aria-label="Theme"] button')][2].click();
  $("#ch-name").value = "  Knighty "; $("#ch-name").dispatchEvent(new dom.window.Event("change"));
  $("#ch-level").value = "abc"; $("#ch-level").dispatchEvent(new dom.window.Event("change"));
  $("#ch-level").value = "616"; $("#ch-level").dispatchEvent(new dom.window.Event("change"));
  $("#set-taken").value = "120"; $("#set-taken").dispatchEvent(new dom.window.Event("change"));
  $("#ch-loot").value = "15"; $("#ch-loot").dispatchEvent(new dom.window.Event("change"));
  $("#ch-bonus").value = "25"; $("#ch-bonus").dispatchEvent(new dom.window.Event("change"));
  $("#ch-damage").value = "11"; $("#ch-damage").dispatchEvent(new dom.window.Event("change"));
  $("#ch-leech").value = "3"; $("#ch-leech").dispatchEvent(new dom.window.Event("change"));
  $("#ebp-weekly").click();
  $("#ebp-cap").click();
  $("#ebp-balance").value = "1200"; $("#ebp-balance").dispatchEvent(new dom.window.Event("change"));
  $("#ch-delete").click();
  $("#bk-download").click();
  assert.deepEqual(s.calls, [
    ["switchCharacter", "b"], ["add"], ["setSources", { reference: true, otherVocation: true, older: true }],
    ["setSources", { reference: false, otherVocation: false, older: false }], ["setAdvanced", true], ["setTheme", "light"],
    ["update", { name: "Knighty" }], ["update", { level: 616 }], ["setTakenMinutes", 120], ["talisman", { loot: "15" }], ["talisman", { bestiary: "25" }], ["talisman", { damage: "11" }], ["talisman", { leech: "3" }],
    ["upgrade", "weeklyTalisman", true], ["upgrade", "doubleTokenCap", true], ["ebp", "1200"], ["arm", true], ["download"]]);
  // Armed: the same button deletes.
  $ = mount(characters.render(charactersPageView(STATE, null), { armed: true, status: "Backup saved." }, on));
  assert.equal($("#ch-delete").textContent, "Tap again to delete Main EK. Its logged hunts stay for your other characters.", "deleting keeps the hunts, and says so");
  $("#ch-delete").click();
  assert.deepEqual(s.calls.at(-1), ["deleteCharacter"]);
  assert.match(document.body.textContent, /Backup saved\./);
  // Read-only viewers can't change the character.
  mount(characters.render(charactersPageView(Object.assign({}, STATE, { canWrite: false }), null), { armed: false, status: "" }, on));
  assert.equal(document.querySelector("#ch-name").disabled, true);
  assert.equal(document.querySelector("#src-ref").disabled, true);
  assert.equal(document.querySelector("#ebp-cap").disabled, true);
});

test("characters page: your hunts as other vocations, and the level window", () => {
  const s = spy(), on = new Proxy({}, { get: (t, k) => s.fn(k) });
  let $ = mount(characters.render(charactersPageView(STATE, null), { armed: false, status: "" }, on));
  assert.equal($("#src-own-other").getAttribute("aria-checked"), "false", "off unless set");
  assert.equal($("#src-logged-as"), null, "the older “logged as” question is gone");
  assert.match(document.body.textContent, /Hunts any of your characters logged as this vocation near this level/);
  assert.equal($("#src-window").value, "20", "±20% unless set");
  assert.deepEqual([...$("#src-window").options].map((o) => o.textContent),
    ["Any level", "Within 10% of level 615 (554–676)", "Within 20% of level 615 (492–738)", "Within 35% of level 615 (400–830)"]);
  const state = Object.assign({}, STATE, { profiles: Object.assign({}, STATE.profiles, { a: Object.assign({}, STATE.profiles.a, { otherVocationHunts: true, levelWindow: 0 }) }) });
  $ = mount(characters.render(charactersPageView(state, null), { armed: false, status: "" }, on));
  assert.equal($("#src-own-other").getAttribute("aria-checked"), "true");
  assert.equal($("#src-window").value, "0");
  $("#src-own-other").click();
  $("#src-window").value = "35"; $("#src-window").dispatchEvent(new dom.window.Event("change"));
  assert.deepEqual(s.calls, [["setOtherVocationHunts", false], ["setLevelWindow", 35]]);
  mount(characters.render(charactersPageView(Object.assign({}, state, { canWrite: false }), null), { armed: false, status: "" }, on));
  assert.equal(document.querySelector("#src-own-other").disabled, true);
  assert.equal(document.querySelector("#src-window").disabled, true);
});

test("plan: the Goal chip opens the goal mixer; presets and weights call their actions", async () => {
  const { goalMixView, planView } = await import("../../src/app/views.js");
  const plan = await import("../../src/ui/screens/plan.js");
  const s = spy(), on = { toggle: s.fn("toggle"), preset: s.fn("preset"), weight: s.fn("weight") };
  const view = planView({ pid: "a", profiles: { a: { goal: { xp: 4, profit: 2, charm: 0, bounty: 0 } } } });
  let $ = mount(plan.render(view, { open: null }, on));
  assert.equal($("#chip-goal").textContent, "Goal Mostly exp, some profit");
  assert.equal($("#chip-goal").getAttribute("aria-expanded"), "false");
  assert.equal($("#plan-editor"), null);
  $("#chip-goal").click();
  $ = mount(plan.render(view, { open: "goal" }, on));
  assert.equal($("#chip-goal").getAttribute("aria-expanded"), "true");
  assert.equal($("#goal-share").textContent, "Exp 67% · Profit 33%");
  assert.equal($("#goal-preset-mostly").getAttribute("aria-pressed"), "true");
  $("#goal-preset-balanced").click();
  [...document.querySelectorAll('[aria-label="Charm points weight"] button')][2].click();
  $("#goal-done").click();
  assert.deepEqual(s.calls, [["toggle", "goal"], ["preset", "balanced"], ["weight", "charm", 2], ["toggle", null]]);
  // Custom mixes and nothing weighted.
  assert.equal(goalMixView({ xp: 3, profit: 2, charm: 0, bounty: 1 }).chip.value, "Custom mix");
  assert.equal(goalMixView({ xp: 0, profit: 0, charm: 0, bounty: 0 }).shareText, "Nothing weighted yet, so the plan uses Exp.");
  assert.equal(planView({ pid: "x", profiles: { x: { weights: { xp: 10 } } } }).goal.chip.value, "Exp", "old 0-10 weights migrate");
});

test("plan: Silver and Gold odds and Log this board (Advanced mode)", async () => {
  const { bountyView, oddsView } = await import("../../src/app/views.js");
  const { makeCatalog } = await import("../../src/core/catalog.js");
  const plan = await import("../../src/ui/screens/plan.js");
  const catalog = makeCatalog([{ n: "Cobra Assassin", c: "H", m: 12 }, { n: "Gorerilla", c: "C", m: 8 }]);
  const blank = { slug: null, kills: null, kind: "normal", exp: null }, full = { slug: "cobra-assassin", kills: 450, kind: "normal", exp: null };
  const board = (offers) => ({ difficulty: "master", tokens: 4, mode: "offers", active: null, offers });
  const goal = { chip: { label: "Goal", value: "Exp", set: true } };
  const s = spy(), bounty = {};
  ["logBoard", "odds", "followLog"].forEach((k) => { bounty[k] = s.fn(k); });
  const guess = { odds: { silver: 10, gold: 2 }, typed: false, n: 0 };
  // Basic mode: none of it.
  let $ = mount(plan.render({ goal, bounty: bountyView(board([full, blank, blank]), catalog) }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($("#bounty-odds"), null);
  assert.equal($("#bounty-log"), null);
  // The guess, nothing logged, a board not filled in.
  let o = oddsView(guess, {}, false, board([full, blank, blank]));
  assert.deepEqual([o.silver, o.gold, o.typed], ["10", "2", false]);
  assert.equal(o.logged, "No boards logged yet.");
  $ = mount(plan.render({ goal, bounty: bountyView(board([full, blank, blank]), catalog, null, null, o) }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($("#odds-line").textContent, "The plan uses a guess: Silver 10%, Gold 2% per offer. The real odds aren’t published.");
  assert.equal($("#odds-silver").value, "10");
  assert.equal($("#bounty-log").disabled, true);
  assert.equal($("#odds-follow"), null, "nothing typed: already following the log");
  $("#odds-silver").value = "12.5"; $("#odds-silver").dispatchEvent(new dom.window.Event("change"));
  $("#odds-gold").value = "3"; $("#odds-gold").dispatchEvent(new dom.window.Event("change"));
  assert.deepEqual(s.calls.splice(0), [["odds", { silver: "12.5" }], ["odds", { gold: "3" }]]);
  // Typed odds, twelve offers logged, a full board not logged yet.
  const log = { master: Array.from({ length: 12 }, (_, i) => ({ kind: i < 3 ? "silver" : i < 4 ? "gold" : "normal" })) };
  const filled = board([full, Object.assign({}, full, { slug: "gorerilla" }), full]);
  o = oddsView({ odds: { silver: 12.5, gold: 3 }, typed: true, n: 0 }, log, false, filled);
  assert.equal(o.line, "The plan uses your odds: Silver 12.5%, Gold 3% per offer.");
  assert.equal(o.logged, "12 offers logged: Silver 25%, Gold 8.3%. Typed odds win over your log.");
  $ = mount(plan.render({ goal, bounty: bountyView(filled, catalog, null, null, o) }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($("#bounty-log").disabled, false);
  assert.equal($("#bounty-log-note").textContent, "Picking an offer or rerolling here logs the board by itself. Use this if you won’t.");
  $("#bounty-log").click(); $("#odds-follow").click();
  assert.deepEqual(s.calls.splice(0), [["logBoard"], ["followLog"]]);
  // Nothing typed and boards logged: the plan follows the log (the blend the model hands over), and says so.
  // Boards logged with their lists: the ×5 Preferred weight against them.
  const tagged = { master: Array.from({ length: 10 }, (_, i) => ({ kind: "normal", pref: i < 3, unw: i === 9, nPool: 100, nPref: 5, nUnw: 5 })) };
  assert.equal(oddsView(guess, log, true, filled).slots, null, "no offer logged with its lists");
  o = oddsView(guess, tagged, true, filled);
  assert.equal(o.slots, "Preferred creatures came up in 3 of 10 offers (30%). The ×5 model expects 21.7%; with no extra weight it would be 5.3%. Too few offers to tell them apart yet. " +
    "An Unwanted creature was offered 1 time, so Unwanted doesn’t take a creature out of the pool.");
  $ = mount(plan.render({ goal, bounty: bountyView(filled, catalog, null, null, o) }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($("#odds-slots").textContent, o.slots);
  o = oddsView({ odds: { silver: 12.9, gold: 3.16 }, typed: false, n: 12 }, log, true, filled);
  assert.equal(o.line, "The plan follows your log: Silver 12.9%, Gold 3.2% per offer. It starts from a guess and moves toward your logged boards as they add up.");
  assert.deepEqual([o.logged, o.board.canLog, o.board.text], ["12 offers logged: Silver 25%, Gold 8.3%.", false, "This board is logged."]);
  $ = mount(plan.render({ goal, bounty: bountyView(filled, catalog, null, null, o) }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.deepEqual([$("#odds-silver").value, $("#odds-gold").value, $("#odds-follow"), $("#odds-slots")], ["12.9", "3.2", null, null]);
  // An active bounty: odds, but no board to log.
  const active = { difficulty: "master", tokens: 4, mode: "active", offers: [blank, blank, blank], active: { slug: "cobra-assassin", kills: 450, killsLeft: 400, kind: "normal", exp: null } };
  o = oddsView(guess, {}, false, active);
  assert.equal(o.board, null);
  $ = mount(plan.render({ goal, bounty: bountyView(active, catalog, null, null, o) }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.ok($("#bounty-odds"));
  assert.equal($("#bounty-log"), null);
});

test("plan: Platinum odds in the Advanced odds section (Winter Update 2026)", async () => {
  const { bountyView, oddsView } = await import("../../src/app/views.js");
  const { makeCatalog } = await import("../../src/core/catalog.js");
  const plan = await import("../../src/ui/screens/plan.js");
  const catalog = makeCatalog([{ n: "Cobra Assassin", c: "H", m: 12 }]);
  const blank = { slug: null, kills: null, kind: "normal", exp: null }, board = { difficulty: "master", tokens: 4, mode: "offers", active: null, offers: [blank, blank, blank] };
  const AT = "2026-12-01T10:00:00.000Z", log = { master: [{ kind: "platinum", at: AT }, { kind: "normal", at: AT }, { kind: "silver", at: "2026-11-01T10:00:00.000Z" }] };
  let o = oddsView({ odds: { silver: 10, gold: 2 }, typed: false, n: 3 }, log, false, board);
  assert.equal(o.platinum, "0");
  assert.match(o.line, /^The plan follows your log: Silver 10%, Gold 2% per offer\./, "no Platinum odds yet: as before");
  assert.match(o.logged, /Since the winter update: 2 offers, Platinum 50%\./);
  assert.match(o.rarityNote, /Each creature you skip comes back likelier/);
  o = oddsView({ odds: { silver: 10, gold: 2, platinum: 1.9 }, typed: false, n: 3 }, log, false, board);
  assert.equal(o.line, "The plan follows your log: Silver 10%, Gold 2%, Platinum 1.9% per offer.");
  const s = spy(), bounty = { odds: s.fn("odds") };
  const $ = mount(plan.render({ goal: { chip: { label: "Goal", value: "Exp", set: true } }, bounty: bountyView(board, catalog, null, null, o) }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($("#odds-platinum").value, "1.9");
  $("#odds-platinum").value = "3"; $("#odds-platinum").dispatchEvent(new dom.window.Event("change"));
  assert.deepEqual(s.calls, [["odds", { platinum: "3" }]]);
  assert.match($("#odds-rarity").textContent, /aren’t published/);
});

test("plan: the Bounty editor while choosing offers and once one is picked", async () => {
  const { bountyView } = await import("../../src/app/views.js");
  const { makeCatalog } = await import("../../src/core/catalog.js");
  const plan = await import("../../src/ui/screens/plan.js");
  const catalog = makeCatalog([{ n: "Cobra Assassin", c: "H", m: 12 }, { n: "Gorerilla", c: "C", m: 8 }]);
  const blank = { slug: null, kills: null, kind: "normal", exp: null };
  const choosing = { difficulty: "master", tokens: 4, mode: "offers", active: null,
    offers: [{ slug: "cobra-assassin", kills: 450, kind: "normal", exp: null }, { slug: "gorerilla", kills: 400, kind: "silver", exp: 1627800 }, blank] };
  const s = spy(), bounty = {};
  ["difficulty", "tokens", "offer", "pick", "active", "finished", "rerolled", "lists"].forEach((k) => { bounty[k] = s.fn(k); });
  const goal = { chip: { label: "Goal", value: "Exp", set: true } };
  // The Preferred / Unwanted lists: a line with Edit lists, and the offers' marks.
  let v = bountyView(choosing, catalog, { preferred: ["cobra-assassin"], unwanted: ["gorerilla", "rat"] });
  assert.equal(v.lists, "★ Preferred 1 of 5 · ⊘ Unwanted 2 of 5");
  assert.deepEqual(v.offers.map((o) => o.mark && o.mark.text), ["★ Preferred", "⊘ Unwanted", null]);
  let $ = mount(plan.render({ goal, bounty: v }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($("#offer-0-mark").textContent, "★ Preferred");
  assert.equal($("#offer-1-mark").textContent, "⊘ Unwanted");
  assert.equal($("#offer-2-mark"), null);
  $("#bounty-lists").click();
  assert.deepEqual(s.calls.splice(0), [["lists"]]);
  assert.equal(bountyView(choosing, catalog).lists, "Preferred and Unwanted lists: not set");
  v = bountyView(choosing, catalog);
  assert.equal(v.chip.value, "2 offers · 4 tokens");
  $ = mount(plan.render({ goal, bounty: v }, { open: "bounty" }, { toggle: s.fn("toggle"), bounty }));
  assert.equal($("#chip-bounty").getAttribute("aria-expanded"), "true");
  assert.equal($("#offer-0-name").value, "Cobra Assassin");
  assert.ok($("#offer-1-exp"), "Challenging on Master: reward exp field");
  assert.equal($("#offer-0-exp"), null);
  assert.equal($("#offer-2-pick").disabled, true, "no creature, nothing to pick");
  assert.equal($("#bounty-tokens").textContent, "4");
  $("#offer-2-name").value = "Gorerilla"; $("#offer-2-name").dispatchEvent(new dom.window.Event("change"));
  [...document.querySelectorAll('[aria-label="Offer C kind"] button')][2].click();
  $("#offer-0-pick").click();
  $("#bounty-tokens-dec").click();
  $("#bounty-rerolled").click();
  $("#bounty-diff").value = "expert"; $("#bounty-diff").dispatchEvent(new dom.window.Event("change"));
  assert.deepEqual(s.calls, [["offer", 2, { name: "Gorerilla" }], ["offer", 2, { kind: "gold" }], ["pick", 0], ["tokens", 3], ["rerolled"], ["difficulty", "expert"]]);
  // Active.
  v = bountyView({ difficulty: "master", tokens: 3, mode: "active", offers: [blank, blank, blank], active: { slug: "cobra-assassin", kills: 450, killsLeft: 420, kind: "normal", exp: null } }, catalog);
  assert.equal(v.chip.value, "Cobra Assassin · 3 tokens");
  $ = mount(plan.render({ goal, bounty: v }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($("#offer-0-name"), null, "no offers once a bounty is picked");
  assert.equal($("#active-left").value, "420");
  $("#active-left").value = "100"; $("#active-left").dispatchEvent(new dom.window.Event("change"));
  $("#bounty-finished").click();
  assert.deepEqual(s.calls.slice(-2), [["active", { killsLeft: "100" }], ["finished"]]);
  assert.equal(bountyView({ difficulty: "master", tokens: null, mode: "offers", offers: [blank, blank, blank], active: null }, catalog).chip.set, false, "nothing set: dashed chip");
  // Tokens never set: the model's assumed count, said as such.
  v = bountyView({ difficulty: "master", tokens: 5, assumed: true, mode: "offers", offers: [blank, blank, blank], active: null }, catalog);
  assert.deepEqual([v.chip.value, v.chip.warn, v.tokensNote], ["No offers · 5 tokens (assumed)", false, "Assumed. Set what you have in game."]);
  $ = mount(plan.render({ goal, bounty: v }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($("#bounty-tokens-note").textContent, "Assumed. Set what you have in game.");
  // None left: the chip warns.
  v = bountyView({ difficulty: "master", tokens: 0, assumed: false, mode: "offers", offers: [blank, blank, blank], active: null }, catalog);
  assert.deepEqual([v.chip.value, v.chip.warn], ["No offers · 0 tokens", true]);
  $ = mount(plan.render({ goal, bounty: v }, { open: null }, { toggle() {}, bounty }));
  assert.match($("#chip-bounty").className, /\bwarn\b/);
});

test("plan: Platinum and Elite in the Bounty editor (Winter Update 2026)", async () => {
  const { bountyView } = await import("../../src/app/views.js");
  const { makeCatalog } = await import("../../src/core/catalog.js");
  const plan = await import("../../src/ui/screens/plan.js");
  const catalog = makeCatalog([{ n: "Cobra Assassin", c: "H", m: 12 }, { n: "Gorerilla", c: "C", m: 8 }]);
  const blank = { slug: null, kills: null, kind: "normal", exp: null };
  const choosing = { difficulty: "master", tokens: 4, mode: "offers", active: null,
    offers: [{ slug: "cobra-assassin", kills: 450, kind: "platinum", exp: null, elite: true }, { slug: "gorerilla", kills: 400, kind: "silver", exp: null }, blank] };
  const s = spy(), bounty = {};
  ["offer", "active"].forEach((k) => { bounty[k] = s.fn(k); });
  const goal = { chip: { label: "Goal", value: "Exp", set: true } };
  const v = bountyView(choosing, catalog);
  assert.deepEqual(v.kinds.map((k) => k.label), ["Normal", "Silver", "Gold", "Platinum"]);
  assert.deepEqual(v.offers.map((o) => o.elite), [true, false, false]);
  assert.equal(v.tokenCap, 10, "no cap given: 10");
  let $ = mount(plan.render({ goal, bounty: v }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($('[aria-label="Offer A kind"] button[aria-pressed="true"]').textContent, "Platinum");
  assert.equal($("#offer-0-elite").getAttribute("aria-checked"), "true");
  assert.equal($("#offer-1-elite").getAttribute("aria-checked"), "false");
  assert.equal($("#offer-1-elite").getAttribute("aria-label"), "Offer B Elite");
  assert.match($("#bounty-elite-note").textContent, /75% more damage.*25% less.*double task exp plus Elite Bounty Points/);
  $("#offer-1-elite").click();
  $("#offer-0-elite").click();
  [...document.querySelectorAll('[aria-label="Offer B kind"] button')][3].click();
  assert.deepEqual(s.calls.splice(0), [["offer", 1, { elite: true }], ["offer", 0, { elite: false }], ["offer", 1, { kind: "platinum" }]]);
  // The active bounty: its Elite setting can be corrected.
  const active = bountyView({ difficulty: "master", tokens: 3, cap: 20, mode: "active", offers: [blank, blank, blank], active: { slug: "cobra-assassin", kills: 450, killsLeft: 420, kind: "gold", exp: null, elite: true } }, catalog);
  assert.equal(active.tokenCap, 20);
  $ = mount(plan.render({ goal, bounty: active }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($("#bounty-elite-note"), null, "the note is for choosing offers");
  assert.equal($("#active-elite").getAttribute("aria-checked"), "true");
  $("#active-elite").click();
  assert.deepEqual(s.calls.splice(0), [["active", { elite: false }]]);
});

test("level requirements: locked difficulties shown with the reason in the Bounty editor, Weekly and Creatures", async () => {
  const { bountyView, weeklyView } = await import("../../src/app/views.js");
  const { makeCatalog } = await import("../../src/core/catalog.js");
  const plan = await import("../../src/ui/screens/plan.js");
  const weekly = await import("../../src/ui/screens/weekly.js");
  const catalog = makeCatalog([{ n: "Cobra Assassin", c: "H", m: 12 }, { n: "Rat", c: "E", m: 3 }]);
  const blank = { slug: null, kills: null, kind: "normal", exp: null };
  const goal = { chip: { label: "Goal", value: "Exp", set: true } };
  // A level 120 character whose bounty is still on Master (stored before the update): kept, and the reason shown.
  const v = bountyView({ difficulty: "master", tokens: 2, level: 120, mode: "offers", offers: [blank, blank, blank], active: null }, catalog);
  assert.deepEqual(v.difficulties.map((d) => [d.value, d.disabled, d.label]),
    [["master", true, "Master (needs level 400)"], ["expert", true, "Expert (needs level 150)"], ["adept", false, "Adept"], ["beginner", false, "Beginner"]]);
  assert.equal(v.diffNote, "Master needs level 400");
  const $ = mount(plan.render({ goal, bounty: v }, { open: "bounty" }, { toggle() {}, bounty: new Proxy({}, { get: () => () => {} }) }));
  assert.deepEqual([...document.querySelectorAll("#bounty-diff option")].map((o) => o.disabled), [true, true, false, false]);
  assert.equal($("#bounty-diff-note").textContent, "Master needs level 400");
  assert.equal(bountyView({ difficulty: "adept", tokens: 2, level: 120, mode: "offers", offers: [blank, blank, blank], active: null }, catalog).diffNote, "", "an allowed difficulty: no note");
  assert.ok(bountyView({ difficulty: "master", tokens: 2, mode: "offers", offers: [blank, blank, blank], active: null }, catalog).difficulties.every((d) => !d.disabled), "level unknown: all allowed");
  // Weekly: the same levels.
  const w = { weekStart: "2026-11-30", current: true, difficulty: "master", slots: 6, tasks: [], any: { killsLeft: null, done: false }, exp: null };
  const wv = weeklyView(w, [], catalog, Date.parse("2026-12-01T12:00:00Z"), 120);
  assert.deepEqual(wv.difficulties.map((d) => d.disabled), [true, true, false, false]);
  assert.equal(wv.diffNote, "Master needs level 400");
  mount(weekly.render(wv, { armed: false }, new Proxy({}, { get: () => () => {} })));
  assert.deepEqual([...document.querySelectorAll("#wk-diff option")].map((o) => o.disabled), [true, true, false, false]);
  assert.equal(document.querySelector("#wk-diff-note").textContent, "Master needs level 400");
});

test("plan: Elite points in the goal mixer, and Compare Elite in the Bounty editor (Winter Update 2026)", async () => {
  const { goalMixView, bountyView } = await import("../../src/app/views.js");
  const { makeCatalog } = await import("../../src/core/catalog.js");
  const plan = await import("../../src/ui/screens/plan.js");
  const goal = { xp: 5, profit: 0, charm: 0, bounty: 0, elite: 0 };
  assert.deepEqual(goalMixView(goal, false).rows.map((r) => r.key), ["xp", "profit", "charm", "bounty"], "not relevant yet: hidden");
  assert.deepEqual(goalMixView(goal, true).rows.map((r) => r.key), ["xp", "profit", "charm", "bounty", "elite"]);
  assert.equal(goalMixView(Object.assign({}, goal, { elite: 2 }), false).rows.length, 5, "weighed: always shown");
  assert.equal(goalMixView(Object.assign({}, goal, { elite: 2 }), false).shareText, "Exp 71% · Elite points 29%");
  assert.equal(goalMixView({ xp: 5, profit: 0, charm: 0, bounty: 0 }, false).chip.value, "Exp", "a goal saved before Elite points");
  const catalog = makeCatalog([{ n: "Cobra Assassin", c: "H", m: 12 }]);
  const blank = { slug: null, kills: null, kind: "normal", exp: null };
  const s = spy(), bounty = { compareElite: s.fn("compareElite") };
  const v = bountyView({ difficulty: "master", tokens: 2, mode: "offers", offers: [blank, blank, blank], active: null }, catalog);
  assert.equal(v.compareElite, false);
  const $ = mount(plan.render({ goal: { chip: { label: "Goal", value: "Exp", set: true } }, bounty: v }, { open: "bounty" }, { toggle() {}, bounty }));
  assert.equal($("#bounty-compare-elite").getAttribute("aria-checked"), "false");
  $("#bounty-compare-elite").click();
  assert.deepEqual(s.calls, [["compareElite", true]]);
  assert.equal(bountyView({ difficulty: "master", tokens: 2, compareElite: true, mode: "offers", offers: [blank, blank, blank], active: null }, catalog).compareElite, true);
});

test("plan: the bounty difficulties compared in the Bounty editor", async () => {
  const { bountyView, difficultyAdvice } = await import("../../src/app/views.js");
  const { makeCatalog } = await import("../../src/core/catalog.js");
  const plan = await import("../../src/ui/screens/plan.js");
  const catalog = makeCatalog([{ n: "Cobra Assassin", c: "H", m: 12 }]);
  const row = (diff, rate, extra) => Object.assign({ diff, size: 300, known: 150, coverage: 0.5, enough: rate != null, cost: 0, needsToken: false, rate, gain: null }, extra);
  const cmp = { current: "master", free: true, best: "expert", rows: [row("beginner", null, { known: 20, size: 153 }), row("adept", 0.3, { gain: -0.4 }), row("expert", 0.6, { gain: 0.2 }), row("master", 0.5, { gain: 0 })] };
  const a = difficultyAdvice(cmp);
  assert.equal(a.line, "Expert looks about 20% better for your goal. Switch in game now: it’s free while your bounty is active, and your next board uses it.");
  assert.deepEqual(a.rows.map((r) => [r.name, r.value, r.coverage]), [["Master", "Current", "150 of 300"], ["Expert", "+20%", "150 of 300"], ["Adept", "−40%", "150 of 300"], ["Beginner", "Too few numbers", "20 of 153"]]);
  assert.match(difficultyAdvice(Object.assign({}, cmp, { free: false })).line, /counts the reroll token/);
  assert.equal(difficultyAdvice(Object.assign({}, cmp, { best: null, rows: cmp.rows.map((r) => (r.diff === "expert" ? row("expert", 0.52) : r)) })).line, "Master is close to the best for your goal.");
  assert.equal(difficultyAdvice({ current: "master", free: true, best: null, rows: cmp.rows.map((r) => row(r.diff, null)) }).line, "Not enough numbers yet to compare difficulties.");
  assert.equal(difficultyAdvice(null), null);
  const blank = { slug: null, kills: null, kind: "normal", exp: null };
  const v = bountyView({ difficulty: "master", tokens: 3, mode: "offers", offers: [blank, blank, blank], active: null }, catalog, null, cmp);
  const goal = { chip: { label: "Goal", value: "Exp", set: true } };
  const $ = (sel) => document.querySelector(sel);
  document.body.replaceChildren(plan.render({ goal, bounty: v }, { open: "bounty" }, { toggle() {}, bounty: {} }));
  assert.match($("#bounty-advice").className, /suggest/);
  assert.match($("#bounty-advice").textContent, /Expert looks about 20% better/);
  assert.equal($("#advice-expert").textContent, "★ Expert+20%150 of 300");
  assert.equal(bountyView({ difficulty: "master", tokens: 3, mode: "offers", offers: [blank, blank, blank], active: null }, catalog).advice, null, "not asked for: none");
});

test("plan: steps, Hunting now and Taken spots call their actions", async () => {
  const plan = await import("../../src/ui/screens/plan.js");
  const goal = { chip: { label: "Goal", value: "Exp", set: true } };
  const badge = [{ kind: "refAdj", text: "Reference, adjusted to you" }];
  const view = { goal, bounty: null, weekly: { chip: { set: false }, rows: [] }, today: null, time: { chip: { set: false }, value: null, options: [{ value: null, label: "No limit" }, { value: 2, label: "2 h" }] },
    data: { chip: { set: true, value: "Everything" }, preset: "everything", presets: [] }, taken: [{ id: "lair", name: "Lair", meta: "Marked 5 min ago · clears in 40 min" }], hunting: null,
    steps: { notices: [], refNote: null, notes: [],
      first: { id: "bastion", title: "Go to Cobra Bastion", name: "Cobra Bastion", bounty: "For offer B: Cobra Assassin. Pick it once the spot is free.", exp: "7.8kk", profit: "300k", badges: badge, why: "Because." },
      fallbacks: [{ id: "nuur", title: "Taken? → Ruins of Nuur", name: "Ruins of Nuur", exp: "6.9kk", profit: "450k", badges: [{ kind: "yours", text: "Yours · 9 hunts" }], why: "Also good." }],
      end: { kind: "reroll", title: "Reroll and re-plan", line: "4 tokens left. Or see Spots for more.", why: "" } } };
  const s = spy(), on = {};
  ["toggle", "why", "free", "taken", "freeAgain", "pick", "stopHunting", "reroll", "spots", "hours", "setTokens", "confirmNoTokens", "weeklyDone", "weeklyAnyDone"].forEach((k) => { on[k] = s.fn(k); });
  let $ = mount(plan.render(view, { open: null, why: {} }, on));
  assert.equal($("#step1-title").textContent, "Go to Cobra Bastion");
  assert.equal($("#token-check"), null);
  assert.match(document.body.textContent, /For offer B: Cobra Assassin/);
  assert.match(document.body.textContent, /Reference, adjusted to you/);
  assert.match(document.body.textContent, /Taken spots \(1\)/);
  $("#step1-free").click(); $("#step1-taken").click(); $("#taken-nuur").click(); $("#why-first").click(); $("#step-end").click(); $("#free-lair").click(); $("#chip-time").click();
  assert.deepEqual(s.calls, [["free", "bastion"], ["taken", "bastion"], ["taken", "nuur"], ["why", "first"], ["reroll"], ["freeAgain", "lair"], ["toggle", "time"]]);
  $ = mount(plan.render(view, { open: "time", why: { first: true } }, on));
  assert.equal($("#why-first").getAttribute("aria-expanded"), "true");
  assert.match(document.body.textContent, /Because\./);
  $("#time-1").click();
  assert.deepEqual(s.calls.at(-1), ["hours", 2]);
  // Out of tokens: the check, with Set tokens and I have none.
  $ = mount(plan.render(Object.assign({}, view, { steps: Object.assign({}, view.steps, { tokenCheck: { title: "Out of reroll tokens?", text: "Check." } }) }), { open: null, why: {} }, on));
  assert.equal($("#token-check-title").textContent, "Out of reroll tokens?");
  $("#token-check-set").click(); $("#token-check-none").click();
  assert.deepEqual(s.calls.slice(-2), [["setTokens"], ["confirmNoTokens"]]);
  // The Weekly editor: the Any Creature task first.
  $ = mount(plan.render(Object.assign({}, view, { weekly: { chip: { set: true, value: "0 of 6 done" }, rows: [{ i: 0, name: "Silencer", left: 300, done: false }], any: { left: 2000, done: false } } }), { open: "weekly", why: {} }, on));
  assert.match($("#plan-editor").textContent, /Any Creature 2000 left/);
  $("#wkchip-any-done").click(); $("#wkchip-0-done").click();
  assert.deepEqual(s.calls.slice(-2), [["weeklyAnyDone", true], ["weeklyDone", 0, true]]);
  // Hunting now, with the offer to pick.
  $ = mount(plan.render(Object.assign({}, view, { hunting: { spotId: "bastion", name: "Cobra Bastion", pick: { i: 1, letter: "B", name: "Cobra Assassin" } } }), { open: null, why: {} }, on));
  assert.equal($("#step1-free"), null);
  assert.match(document.body.textContent, /pick offer B now/);
  $("#hunt-picked").click(); $("#hunt-back").click();
  assert.deepEqual(s.calls.slice(-2), [["pick", 1], ["stopHunting"]]);
});

test("weekly: rows, Done, slots and a new week call their actions", async () => {
  const { weeklyView } = await import("../../src/app/views.js");
  const { makeCatalog } = await import("../../src/core/catalog.js");
  const weekly = await import("../../src/ui/screens/weekly.js");
  const catalog = makeCatalog([{ n: "Silencer", c: "H", m: 12 }]);
  const NOW = Date.parse("2026-10-21T18:00:00Z");
  const w = { weekStart: "2026-10-19", difficulty: "master", slots: 6, exp: 1226315, override: null, formula: 1226315, current: true, tasks: [], any: { killsLeft: 2500, done: false } };
  const v = weeklyView(w, [{ i: 0, name: "Silencer", killsLeft: 390, done: false }, { i: 1, name: "Choking Fear", killsLeft: 0, done: true }], catalog, NOW, 615);
  assert.equal(v.diffHint.summary, "Best for exp at level 615: Expert");
  assert.deepEqual(v.diffHint.rows.map((r) => [r.name, r.exp, r.points, r.best, r.current]),
    [["Beginner", "200k (capped)", "25", false, false], ["Adept", "800k (capped)", "50", false, false], ["Expert", "1.23kk", "100", true, false], ["Master", "1.23kk", "110", false, true]]);
  assert.equal(weeklyView(w, [], catalog, NOW, 300).diffHint.rows[3].exp, "Level 400+");
  assert.equal(weeklyView(w, [], catalog, NOW).diffHint, null, "no level: no table");
  assert.match(v.intro, /^Week of Oct 19 · new tasks Oct 26$/);
  assert.equal(v.rows.length, 6);
  assert.equal(v.doneCount, 1);
  const s = spy(), on = {};
  ["difficulty", "slots", "task", "done", "any", "newWeek", "arm"].forEach((k) => { on[k] = s.fn(k); });
  let $ = mount(weekly.render(v, { armed: false }, on));
  assert.equal($("#wk-any-left").value, "2500");
  assert.equal($("#wk-diff-hint summary").textContent, "Best for exp at level 615: Expert");
  assert.equal($("#wk-hint-master th").textContent, "Master (current)");
  assert.equal($("#wk-hint-expert th").textContent, "★ Expert");
  $("#wk-any-left").value = "2400"; $("#wk-any-left").dispatchEvent(new dom.window.Event("change"));
  $("#wk-any-done").click();
  assert.deepEqual(s.calls.splice(0), [["any", { killsLeft: "2400" }], ["any", { done: true }]]);
  assert.equal($("#wk-0-name").value, "Silencer");
  assert.equal($("#wk-1-done").getAttribute("aria-pressed"), "true");
  assert.equal($("#wk-new-now"), null, "this week: no prompt");
  $("#wk-0-left").value = "380"; $("#wk-0-left").dispatchEvent(new dom.window.Event("change"));
  $("#wk-0-done").click();
  $("#wk-slots").value = "9"; $("#wk-slots").dispatchEvent(new dom.window.Event("change"));
  $("#wk-new").click();
  assert.deepEqual(s.calls, [["task", 0, { killsLeft: "380" }], ["done", 0, true], ["slots", 9], ["arm", true]]);
  // Last week: the new-week prompt.
  $ = mount(weekly.render(weeklyView(Object.assign({}, w, { current: false, weekStart: "2026-10-12" }), [], catalog, NOW), { armed: false }, on));
  $("#wk-new-now").click();
  assert.deepEqual(s.calls.at(-1), ["newWeek"]);
});

test("log: paste, where, and save call their actions", async () => {
  const log = await import("../../src/ui/screens/log.js");
  const view = { text: "x", problem: "", read: "Read it: 1 h 2 min, 2 creature types.", preview: { hours: 1 }, where: "new", spotId: "a",
    spots: [{ value: "a", label: "A" }], parents: [{ value: "", label: "None, it’s a new spot" }, { value: "a", label: "A" }], name: "", parentId: "", note: "",
    nameHint: "", creaturesLine: "Creatures come from your paste: Rat.", exp: "5kk", profit: "300k", kph: [{ name: "Rat", perHour: "400/h" }],
    saveText: "Adds the spot.", raids: [{ name: "Rat", value: "" }], canSave: false, duplicate: null,
    saved: { filters: { vocation: "all", vocations: [{ value: "all", label: "All vocations" }], level: "any", levels: [{ value: "any", label: "Any level" }] }, count: "", empty: "No hunts saved yet.", more: 0, rows: [] } };
  const s = spy(), on = {};
  ["text", "where", "spot", "name", "parent", "note", "raid", "save", "discard", "back", "keep"].forEach((k) => { on[k] = s.fn(k); });
  let $ = mount(log.render(view, { leaving: false }, on));
  assert.equal($("#log-save").disabled, true, "a new spot needs a name");
  $("#log-name").value = "Rat Cave"; $("#log-name").dispatchEvent(new dom.window.Event("change"));
  $("#log-parent").value = "a"; $("#log-parent").dispatchEvent(new dom.window.Event("change"));
  $("#log-raid-0").value = "2"; $("#log-raid-0").dispatchEvent(new dom.window.Event("change"));
  $("#log-text").value = "y"; $("#log-text").dispatchEvent(new dom.window.Event("input"));
  [...document.querySelectorAll('[aria-label="Where did you hunt"] button')][0].click();
  $("#log-skip").click();
  document.querySelector(".hp-back").click();
  assert.deepEqual(s.calls, [["name", "Rat Cave"], ["parent", "a"], ["raid", "Rat", "2"], ["text", "y"], ["where", "known"], ["discard"], ["back"]]);
  $ = mount(log.render(Object.assign({}, view, { where: "known", canSave: true, raids: null }), { leaving: true }, on));
  assert.match(document.body.textContent, /Discard this hunt\?/);
  $("#log-save").click(); $("#log-keep").click();
  assert.deepEqual(s.calls.slice(-2), [["save"], ["keep"]]);
});

test("log: a hunt saved before asks first: Save anyway or Open the existing one", async () => {
  const log = await import("../../src/ui/screens/log.js");
  const s = spy(), on = new Proxy({}, { get: (t, k) => s.fn(k) });
  const saved = { filters: { vocation: "all", vocations: [], level: "any", levels: [] }, count: "", empty: "", more: 0, rows: [] };
  const view = { text: "x", problem: "", read: "", preview: { hours: 1 }, where: "known", spotId: "a", spots: [{ value: "a", label: "A" }], parents: [], name: "", parentId: "", note: "",
    nameHint: "", exp: "5kk", profit: "300k", kph: [], raids: null, canSave: true, saved,
    duplicate: { id: "h1", asked: false, text: "You saved this hunt already: Oct 31 at Flimsies Venore -1 & -2, by Main." } };
  let $ = mount(log.render(view, { leaving: false }, on));
  assert.equal($("#log-dupe"), null, "nothing until Save is pressed");
  $("#log-save").click();
  view.duplicate.asked = true;
  $ = mount(log.render(view, { leaving: false }, on));
  assert.equal($("#log-dupe").getAttribute("role"), "alert");
  assert.match($("#log-dupe").textContent, /You saved this hunt already: Oct 31 at Flimsies Venore -1 & -2, by Main\./);
  assert.equal($("#log-save").disabled, true, "the warning's buttons decide");
  $("#log-save-anyway").click();
  $("#log-open-existing").click();
  assert.deepEqual(s.calls, [["save"], ["saveAnyway"], ["openExisting"]]);
});

test("log: the saved hunts, their vocation and level filters, and the editor", async () => {
  const log = await import("../../src/ui/screens/log.js");
  const s = spy(), on = new Proxy({}, { get: (t, k) => s.fn(k) });
  const VOCS = ["Elite Knight", "Royal Paladin"].map((v) => ({ value: v, label: v }));
  const row = (id, open) => ({ id, title: "Oct 31 · Flimsies Venore -1 & -2", sub: "EK level 615 · by Main · 4.3kk exp/h", label: "Edit the hunt of Oct 31 at Flimsies Venore -1 & -2", open,
    editor: open ? { vocation: "Elite Knight", vocations: VOCS, level: "615", levelOk: true, spotId: "b", spots: [{ value: "a", label: "Flimsies Venore -1 & -2" }, { value: "b", label: "Flimsies Port Hope -1 & -2" }],
      armed: false, canSave: true, boosts: BOOSTS() } : null });
  const view = { text: "", problem: "", read: "", preview: null, duplicate: null,
    saved: { filters: { vocation: "Elite Knight", vocations: [{ value: "all", label: "All vocations" }].concat(VOCS), level: "20",
      levels: [{ value: "any", label: "Any level" }, { value: "20", label: "492–738 (±20%)" }] },
      count: "2 of 3 saved hunts", empty: "", more: 1, rows: [row("h1", false), row("h2", false)] } };
  let $ = mount(log.render(view, { leaving: false }, on));
  assert.equal($("#saved-f-voc").value, "Elite Knight", "the character's lens by default");
  assert.equal($("#saved-f-level").value, "20");
  assert.equal($("#saved-count").textContent, "2 of 3 saved hunts");
  assert.match($("#saved-h1").textContent, /Oct 31 · Flimsies Venore -1 & -2EK level 615 · by Main · 4\.3kk exp\/h/);
  assert.equal($("#saved-h1-edit").getAttribute("aria-expanded"), "false");
  assert.equal($("#saved-h1-edit").getAttribute("aria-label"), "Edit the hunt of Oct 31 at Flimsies Venore -1 & -2");
  $("#saved-f-voc").value = "all"; $("#saved-f-voc").dispatchEvent(new dom.window.Event("change"));
  $("#saved-f-level").value = "any"; $("#saved-f-level").dispatchEvent(new dom.window.Event("change"));
  $("#saved-h2-edit").click();
  $("#saved-more").click();
  assert.deepEqual(s.calls, [["filterVoc", "all"], ["filterLevel", "any"], ["edit", "h2"], ["more"]]);
  // The editor: vocation, level and spot, saved together; Delete asks again.
  view.saved.rows[1] = row("h2", true);
  s.calls.length = 0;
  $ = mount(log.render(view, { leaving: false }, on));
  assert.equal($("#saved-h2-edit").getAttribute("aria-expanded"), "true");
  assert.equal($("#saved-h2-spot").value, "b");
  $("#saved-h2-voc").value = "Royal Paladin"; $("#saved-h2-voc").dispatchEvent(new dom.window.Event("change"));
  $("#saved-h2-level").value = " 45 "; $("#saved-h2-level").dispatchEvent(new dom.window.Event("change"));
  $("#saved-h2-spot").value = "a"; $("#saved-h2-spot").dispatchEvent(new dom.window.Event("change"));
  $("#saved-h2-save").click();
  $("#saved-h2-cancel").click();
  $("#saved-h2-delete").click();
  assert.deepEqual(s.calls.slice(0, 3), [["editField", "vocation", "Royal Paladin"], ["editField", "level", "45"], ["editField", "spotId", "a"]]);
  assert.deepEqual(s.calls.slice(3).map((c) => c[0]), ["editSave", "editCancel", "arm"]);
  assert.equal(s.calls[3][1].id, "h2");
  view.saved.rows[1].editor.armed = true;
  view.saved.rows[1].editor.levelOk = false; view.saved.rows[1].editor.canSave = false;
  $ = mount(log.render(view, { leaving: false }, on));
  assert.equal($("#saved-h2-delete").textContent, "Tap again to delete this hunt for every character");
  assert.equal($("#saved-h2-save").disabled, true);
  assert.equal($("#saved-h2-level").getAttribute("aria-invalid"), "true");
  $("#saved-h2-delete").click();
  assert.deepEqual(s.calls.at(-1), ["deleteHunt", "h2"]);
});

// The loot bonuses editor's view (app/views.js boostsView) for a hunt that killed Rats and Cave Rats.
const BOOSTS = (o) => Object.assign({ boosted: "", boostedOptions: [{ value: "", label: "None" }, { value: "rat", label: "Rat" }, { value: "cave-rat", label: "Cave Rat" }],
  prey: [], kinds: [{ value: "loot", label: "Loot" }, { value: "damage", label: "Damage" }], canAddPrey: true, nextPrey: "rat",
  talisman: null, talismanOk: true, damage: null, damageOk: true, leech: null, leechOk: true, draft: {}, value: {} }, o || {});

test("log: the loot bonuses on during a hunt, in the preview and the saved hunt's editor", async () => {
  const log = await import("../../src/ui/screens/log.js");
  const s = spy(), on = new Proxy({}, { get: (t, k) => s.fn(k) });
  const saved = { filters: { vocation: "all", vocations: [], level: "any", levels: [] }, count: "", empty: "", more: 0, rows: [] };
  const creatures = [{ value: "", label: "None" }, { value: "rat", label: "Rat" }, { value: "cave-rat", label: "Cave Rat" }];
  const view = { text: "x", problem: "", read: "", preview: { hours: 1 }, where: "known", spotId: "a", spots: [{ value: "a", label: "A" }], parents: [], name: "", parentId: "", note: "",
    nameHint: "", exp: "5kk", profit: "300k", kph: [], raids: null, canSave: true, saved, duplicate: null,
    boosts: BOOSTS({ boosted: "rat", prey: [{ i: 0, slug: "cave-rat", pct: 25, kind: "loot", creatures, pcts: [13, 16, 19, 22, 25, 28, 31, 34, 37, 40].map((x) => ({ value: x, label: "+" + x + "%" })) }], talisman: "7.5", damage: "10", leech: "" }) };
  let $ = mount(log.render(view, { leaving: false }, on));
  assert.equal($("#log-boosts").getAttribute("role"), "group");
  assert.match($("#log-boosts").textContent, /On during this hunt/);
  assert.equal($("#log-boosted").value, "rat", "filled from today's boosts");
  assert.equal($("#log-prey-0").value, "cave-rat");
  assert.equal($("#log-prey-0-pct").value, "25");
  assert.equal($("#log-prey-0-kind").value, "loot");
  assert.equal($("#log-talisman").value, "7.5");
  assert.deepEqual([$("#log-damage").value, $("#log-leech").value], ["10", ""], "the Talisman's damage and life leech");
  assert.match($("#log-boosts").textContent, /Life leech is only kept with the hunt/);
  $("#log-boosted").value = ""; $("#log-boosted").dispatchEvent(new dom.window.Event("change"));
  $("#log-prey-0-pct").value = "40"; $("#log-prey-0-pct").dispatchEvent(new dom.window.Event("change"));
  $("#log-prey-0").value = "rat"; $("#log-prey-0").dispatchEvent(new dom.window.Event("change"));
  $("#log-prey-0-kind").value = "damage"; $("#log-prey-0-kind").dispatchEvent(new dom.window.Event("change"));
  $("#log-prey-0-remove").click();
  $("#log-prey-add").click();
  $("#log-talisman").value = "10"; $("#log-talisman").dispatchEvent(new dom.window.Event("change"));
  $("#log-leech").value = "4"; $("#log-leech").dispatchEvent(new dom.window.Event("change"));
  assert.deepEqual(s.calls, [["boost", { boosted: "" }], ["boost", { prey: 0, pct: 40 }], ["boost", { prey: 0, slug: "rat" }], ["boost", { prey: 0, kind: "damage" }], ["boost", { removePrey: 0 }],
    ["boost", { addPrey: "rat" }], ["boost", { talisman: "10" }], ["boost", { leech: "4" }]]);
  // Off the bounty there's no Talisman field; a percent that doesn't read says so, and Save waits.
  $ = mount(log.render(Object.assign({}, view, { boosts: BOOSTS({ canAddPrey: false }) }), { leaving: false }, on));
  assert.equal($("#log-talisman"), null);
  assert.equal($("#log-damage"), null);
  assert.equal($("#log-prey-add"), null);
  $ = mount(log.render(Object.assign({}, view, { canSave: false, boosts: BOOSTS({ talisman: "80", talismanOk: false }) }), { leaving: false }, on));
  assert.equal($("#log-talisman").getAttribute("aria-invalid"), "true");
  assert.match(document.body.textContent, /Type a percent from 0 to 50, or leave it empty./);
  assert.equal($("#log-save").disabled, true);
  // The saved hunt's editor has the same controls, calling editBoost.
  s.calls.length = 0;
  const editor = { vocation: "Elite Knight", vocations: [], level: "615", levelOk: true, spotId: "a", spots: [{ value: "a", label: "A" }], armed: false, canSave: true, boosts: BOOSTS() };
  $ = mount(log.render({ text: "", problem: "", read: "", preview: null, duplicate: null,
    saved: Object.assign({}, saved, { rows: [{ id: "h1", title: "t", sub: "s · Rat boosted", label: "l", open: true, editor }] }) }, { leaving: false }, on));
  $("#saved-h1-boosted").value = "cave-rat"; $("#saved-h1-boosted").dispatchEvent(new dom.window.Event("change"));
  $("#saved-h1-prey-add").click();
  assert.deepEqual(s.calls, [["editBoost", { boosted: "cave-rat" }], ["editBoost", { addPrey: "rat" }]]);
  assert.match($("#saved-h1").textContent, /Rat boosted/);
});

test("log and plan: the Elite task switch on a hunt on the bounty, and the Elite badges (Winter Update 2026)", async () => {
  const log = await import("../../src/ui/screens/log.js");
  const { eliteBadges } = await import("../../src/app/views.js");
  const s = spy(), on = new Proxy({}, { get: (t, k) => s.fn(k) });
  const saved = { filters: { vocation: "all", vocations: [], level: "any", levels: [] }, count: "", empty: "", more: 0, rows: [] };
  const view = { text: "x", problem: "", read: "", preview: { hours: 1 }, where: "known", spotId: "a", spots: [{ value: "a", label: "A" }], parents: [], name: "", parentId: "", note: "",
    nameHint: "", exp: "5kk", profit: "300k", kph: [], raids: null, canSave: true, saved, duplicate: null, boosts: Object.assign(BOOSTS({ talisman: "0", damage: "", leech: "" }), { elite: true }) };
  let $ = mount(log.render(view, { leaving: false }, on));
  assert.equal($("#log-elite").getAttribute("aria-checked"), "true", "the active bounty is Elite");
  assert.match($("#log-boosts").textContent, /Elite task.*count only toward its Elite numbers/);
  $("#log-elite").click();
  assert.deepEqual(s.calls.splice(0), [["elite", false]]);
  // Off the bounty: no switch.
  $ = mount(log.render(Object.assign({}, view, { boosts: Object.assign(BOOSTS(), { elite: null }) }), { leaving: false }, on));
  assert.equal($("#log-elite"), null);
  // The saved hunt's editor.
  const editor = { vocation: "Elite Knight", vocations: [], level: "615", levelOk: true, spotId: "a", spots: [{ value: "a", label: "A" }], armed: false, canSave: true, boosts: BOOSTS(), elite: false };
  $ = mount(log.render({ text: "", problem: "", read: "", preview: null, duplicate: null, saved: Object.assign({}, saved, { rows: [{ id: "h1", title: "t", sub: "s", label: "l", open: true, editor }] }) }, { leaving: false }, on));
  $("#saved-h1-elite").click();
  assert.deepEqual(s.calls.splice(0), [["editField", "elite", true]]);
  // Plan steps on an Elite task are badged.
  assert.deepEqual(eliteBadges({ elite: "estimate", profitUntested: true }).map((b) => [b.kind, b.text]), [["low", "Elite: estimated kills"], ["older", "Profit untested for Elite"]]);
  assert.deepEqual(eliteBadges({ elite: "own" }).map((b) => b.text), ["Elite: your hunts"]);
  assert.deepEqual(eliteBadges({}), []);
});

test("log view: the loot bonuses default from today's boosts and the Talisman, and change through boostsPatch", async () => {
  const { logView, boostsPatch } = await import("../../src/app/views.js");
  const { makeCatalog } = await import("../../src/core/catalog.js");
  const catalog = makeCatalog([{ n: "Rat", c: "E", m: 3 }, { n: "Cave Rat", c: "E", m: 3 }, { n: "Cobra Scout", c: "M", m: 6 }]);
  const text = ["Session data: From 2026-11-14, 10:00:00 to 2026-11-14, 11:00:00", "Session: 01:00h", "Raw XP Gain: 3,000", "Loot: 50,000", "Balance: 10,000",
    "Killed Monsters:", "  100x rat", "  50x cave rat"].join("\n");
  const end = Date.parse("2026-11-14T11:00:00");
  const model = (o) => Object.assign({ now: end + 60000, spotIndex: () => ({ list: [], spots: {}, idOf: () => null }),
    bounty: () => ({ mode: "active", active: { slug: "rat" } }),
    today: () => ({ boosted: "rat", prey: [{ slug: "cave-rat", kind: "loot", pct: 25 }, { slug: "rat", kind: "xp", pct: 40 }, { slug: "cobra-scout", kind: "loot", pct: 40 }], event: 0 }) }, o || {});
  const dmgToday = () => ({ boosted: null, prey: [{ slug: "rat", kind: "damage", pct: 15 }, { slug: "cave-rat", kind: "loot", pct: 25 }], event: 0 });
  const state = { pid: "a", profiles: { a: { vocation: "Elite Knight", level: 100, talisman: { loot: 7.5, bestiary: 0, damage: 10.25, leech: 0 } } }, hunts: [] };
  const draft = { text, where: "new", name: "Rat Cave" };
  // Ended this server day: today's boosted creature and loot Preys on creatures killed in it; on the bounty, the Talisman.
  let v = logView(draft, model(), catalog, false, state);
  assert.equal(v.boosts.boosted, "rat");
  assert.deepEqual(v.boosts.prey.map((q) => [q.slug, q.pct]), [["cave-rat", 25]], "the exp Prey and a creature not killed are left out");
  assert.equal(v.boosts.talisman, "7.5");
  assert.deepEqual([v.boosts.damage, v.boosts.leech], ["10.25", ""], "the Talisman's damage and life leech, from the character");
  assert.deepEqual(v.boosts.value, { boosted: "rat", prey: [{ slug: "cave-rat", pct: 25 }], talisman: 7.5, damage: 10.25 });
  assert.deepEqual(v.boosts.boostedOptions.map((o) => o.value), ["", "rat", "cave-rat"]);
  assert.equal(v.boosts.nextPrey, "rat");
  assert.equal(v.canSave, true);
  // A damage Prey on a creature killed is filled in too, and stored apart from the loot Preys; changing a Prey's bonus
  // keeps its size within that bonus's range.
  v = logView(draft, model({ today: dmgToday }), catalog, false, state);
  assert.deepEqual(v.boosts.prey.map((q) => [q.slug, q.kind, q.pct, q.pcts.length]), [["rat", "damage", 15, 10], ["cave-rat", "loot", 25, 10]]);
  assert.deepEqual(v.boosts.prey[0].pcts.map((o) => o.value), [7, 9, 11, 13, 15, 17, 19, 21, 23, 25]);
  assert.deepEqual([v.boosts.value.prey, v.boosts.value.preyDamage], [[{ slug: "cave-rat", pct: 25 }], [{ slug: "rat", pct: 15 }]]);
  const swapped = boostsPatch(boostsPatch(v.boosts.draft, { prey: 1, kind: "damage" }), { prey: 0, kind: "loot" });
  assert.deepEqual(swapped.prey.map((q) => [q.kind, q.pct]), [["loot", 15], ["damage", 25]]);
  assert.deepEqual(boostsPatch(boostsPatch(v.boosts.draft, { prey: 1, pct: 40 }), { prey: 1, kind: "damage" }).prey[1], { slug: "cave-rat", pct: 25, kind: "damage" });
  // An older hunt: nothing from today's boosts; off the bounty: no Talisman.
  v = logView(draft, model({ now: end + 3 * 864e5, bounty: () => ({ mode: "offers", active: null }) }), catalog, false, state);
  assert.deepEqual(v.boosts.value, { boosted: null, prey: [], talisman: 0 });
  assert.deepEqual([v.boosts.talisman, v.boosts.damage, v.boosts.leech], [null, null, null]);
  // Changes go through boostsPatch; a Talisman percent that doesn't read holds Save.
  let d = boostsPatch(logView(draft, model(), catalog, false, state).boosts.draft, { boosted: "" });
  d = boostsPatch(d, { prey: 0, pct: 40 });
  d = boostsPatch(d, { addPrey: "rat" });
  d = boostsPatch(d, { talisman: "60" });
  v = logView(Object.assign({}, draft, { boosts: d }), model(), catalog, false, state);
  assert.deepEqual(v.boosts.prey.map((q) => [q.slug, q.pct]), [["cave-rat", 40], ["rat", 13]]);
  assert.equal(v.boosts.canAddPrey, false, "every creature killed has a Prey");
  assert.equal(v.boosts.talismanOk, false);
  assert.equal(v.boosts.value, null);
  assert.equal(v.canSave, false);
  v = logView(Object.assign({}, draft, { boosts: boostsPatch(boostsPatch(d, { talisman: "2,5" }), { removePrey: 0 }) }), model(), catalog, false, state);
  assert.deepEqual(v.boosts.value, { boosted: null, prey: [{ slug: "rat", pct: 13 }], talisman: 2.5, damage: 10.25 });
  v = logView(Object.assign({}, draft, { boosts: boostsPatch(boostsPatch(d, { talisman: "" }), { leech: "x" }) }), model(), catalog, false, state);
  assert.deepEqual([v.boosts.leechOk, v.boosts.value, v.canSave], [false, null, false], "a life leech that doesn't read holds Save");
  v = logView(Object.assign({}, draft, { boosts: boostsPatch(boostsPatch(boostsPatch(d, { talisman: "" }), { leech: "3" }), { damage: "" }) }), model(), catalog, false, state);
  assert.deepEqual([v.boosts.value.talisman, v.boosts.value.leech, "damage" in v.boosts.value], [0, 3, false]);
  // A saved hunt: the boosted creature is badged; the editor of one logged on its bounty before bonuses were recorded shows
  // the Talisman of the character that logged it, and isn't changed until edited.
  const hunt = { id: "h1", spot: "Rat Cave", hours: 1, end: "2026-11-01T11:00:00", task: "rat", loot: 5e4, kills: [{ slug: "rat", name: "Rat", count: 100 }], by: { pid: "a" } };
  const boostedHunt = Object.assign({}, hunt, { id: "h2", task: null, boosts: { boosted: "rat", prey: [], talisman: 0 } });
  v = logView({ text: "", edit: "h1", editDraft: {}, filterVoc: "all", filterLevel: "any" }, model(), catalog, false, Object.assign({}, state, { hunts: [hunt, boostedHunt] }));
  const [r1, r2] = ["h1", "h2"].map((id) => v.saved.rows.filter((r) => r.id === id)[0]);
  assert.match(r2.sub, /Rat boosted/);
  assert.doesNotMatch(r1.sub, /boosted/);
  assert.equal(r1.editor.boosts.talisman, "7.5");
  assert.equal(r1.editor.boosts.damage, "10.25");
  assert.equal(r1.editor.boostsChanged, false);
  assert.equal(r1.editor.canSave, true);
});

test("spots: search, sort, toggles, rows, more, and the badges legend", async () => {
  const spots = await import("../../src/ui/screens/spots.js");
  const { badgeLegend } = await import("../../src/app/views.js"); const BADGE_LEGEND = badgeLegend();
  const view = { query: "co", sort: "score", sorts: [{ value: "score", label: "Score" }, { value: "exp", label: "Exp/h" }, { value: "profit", label: "Profit/h" }],
    toggles: [{ key: "allVocations", label: "All vocations", on: false }, { key: "anyLevel", label: "Any level", on: true }, { key: "hideTaken", label: "Hide taken", on: false }],
    count: "2 spots", more: 3, empty: "", legend: BADGE_LEGEND,
    rows: [{ id: "cobra-bastion", name: "Cobra Bastion", sub: null, score: "96", numbers: "7.8kk exp/h · 300k profit/h", none: null, creatures: "Cobra Assassin (your bounty)", badges: [{ kind: "refAdj", text: "Reference, adjusted to you" }], taken: "Taken · clears in 25 min" },
      { id: "my-lure", name: "Lure", sub: "Your variation of Cobra Bastion", score: null, numbers: null, none: "Not enough data for your vocation", creatures: "", badges: [], taken: null, blocked: "Can’t go there" }] };
  const s = spy(), on = {};
  ["query", "sort", "toggle", "open", "logNew", "more"].forEach((k) => { on[k] = s.fn(k); });
  const $ = mount(spots.render(view, on));
  assert.equal(document.querySelectorAll(".hp-spot").length, 2);
  assert.match(document.querySelector(".hp-spot.taken").textContent, /Cobra Bastion96.*Taken · clears in 25 min/);
  assert.match(document.body.textContent, /Your variation of Cobra BastionNo score/);
  assert.match(document.querySelectorAll(".hp-spot")[1].textContent, /Can’t go there/, "a spot the character can't go to is badged");
  assert.equal($("#spots-anyLevel").getAttribute("aria-pressed"), "true");
  assert.equal(document.querySelectorAll(".hp-legend li").length, 6);
  $("#spots-q").value = "cob"; $("#spots-q").dispatchEvent(new dom.window.Event("input"));
  [...document.querySelectorAll('[aria-label="Sort by"] button')][2].click();
  $("#spots-hideTaken").click();
  $("#spots-log").click();
  document.querySelectorAll(".hp-spot")[1].click();
  $("#spots-more").click();
  assert.deepEqual(s.calls, [["query", "cob"], ["sort", "profit"], ["toggle", "hideTaken", true], ["logNew"], ["open", "my-lure"], ["more"]]);
});

test("spot page: sections, Mark taken, logs, variations, delete a hunt inline, advanced controls", async () => {
  const spot = await import("../../src/ui/screens/spot.js");
  const view = { id: "cobra-bastion", name: "Cobra Bastion", sub: null, parentId: null, scoreLine: "Score 96 for Main EK · Mostly exp, some profit", exp: "7.8kk", profit: "300k",
    badges: [{ kind: "refAdj", text: "Reference, adjusted to you" }], taken: null, access: { who: "Main EK", blocked: false, travel: "12", timed: false, respawnLimit: false },
    prey: "Cobra Assassin, about 75% of the exp here. Biggest Prey: +1.2kk exp/h (40% exp).",
    creatures: [{ slug: "cobra-assassin", name: "Cobra Assassin", perHour: "≈ 400/h", tag: "Your bounty", gold: true }, { slug: "cobra-scout", name: "Cobra Scout", perHour: "≈ 90/h", tag: "Weekly task", gold: false }],
    sources: { hunts: "None yet.", reference: { who: "Elite Knight, level 500+, from Kusnier’s video (Sep 2026)", url: "https://example.org/v", recorded: "As recorded: 9.1kk", adjusted: "Adjusted to you: 7.8kk",
      details: { key: "ref-cb", open: false, caption: "Recorded over 15 min.", amounts: [{ label: "Raw exp", total: "2.28kk", perHour: "9.1kk" }],
        kills: [{ name: "Cobra Assassin", count: null, perHour: "400/h" }], counts: false, notes: "His slide.", url: null, who: null } },
      skipped: [{ text: "Royal Paladin reference, level 300+ (skipped: an Elite Knight hunt exists)",
        details: { key: "ref-rp", open: false, caption: "", amounts: [], kills: [], counts: false, notes: null, url: "https://example.org/rp", who: "Kusnier" } }] },
    variations: [{ id: "my-lure", name: "2-box lure", score: "93", numbers: "8.1kk exp/h · 240k profit/h", meta: "Lure two boxes · Yours · 1 hunt · low sample" }], canVary: true,
    sessions: [{ id: "s1", date: "Oct 21", length: "1 h", exp: "4.3kk exp/h", profit: "850k profit/h", breaks: false, armed: false, raidsBy: {}, raids: [{ name: "Cobra Assassin", value: "1" }],
      details: { key: "hunt-s1", open: false, caption: "18:00–19:00 · level 615", amounts: [{ label: "Raw exp", total: "4.3kk", perHour: "4.3kk" }, { label: "Balance", total: "850k", perHour: "850k" }],
        kills: [{ name: "Cobra Assassin", count: "520", perHour: "520/h" }], counts: true, notes: null, url: null } }],
    emptySessions: "No sessions.", own: { name: "Cobra Bastion", armed: false, deleteText: "Deletes this spot." } };
  const s = spy(), on = {};
  ["back", "taken", "free", "log", "vary", "open", "arm", "deleteSession", "details", "raid", "rename", "deleteSpot", "access", "travel", "respawnLimit"].forEach((k) => { on[k] = s.fn(k); });
  let $ = mount(spot.render(view, on));
  // For this character: whether it can go there, and its travel minutes.
  assert.match(document.body.textContent, /For Main EK/);
  assert.deepEqual([$("#spot-access").getAttribute("role"), $("#spot-access").getAttribute("aria-checked"), $("#spot-travel").value], ["switch", "true", "12"]);
  assert.equal($("#spot-blocked"), null);
  assert.match(document.body.textContent, /Counts once you set a session length/);
  assert.equal($("#spot-damage").getAttribute("aria-checked"), "true", "more damage means more kills, unless switched off");
  $("#spot-access").click();
  $("#spot-travel").value = "20"; $("#spot-travel").dispatchEvent(new dom.window.Event("change"));
  $("#spot-damage").click();
  assert.deepEqual(s.calls, [["access", false], ["travel", "20"], ["respawnLimit", true]]);
  s.calls.length = 0;
  $ = mount(spot.render(Object.assign({}, view, { access: { who: "Main EK", blocked: true, travel: "", timed: true, respawnLimit: true } }), on));
  assert.equal($("#spot-access").getAttribute("aria-checked"), "false");
  assert.equal($("#spot-damage").getAttribute("aria-checked"), "false");
  assert.match(document.body.textContent, /Off: the Talisman’s damage and a damage Prey add nothing here/);
  assert.equal($("#spot-blocked").textContent, "Can’t go there");
  assert.match(document.body.textContent, /Off: this spot stays out of the plan.*Comes out of your session’s hunting time/);
  $("#spot-access").click();
  assert.deepEqual(s.calls, [["access", true]]);
  s.calls.length = 0;
  $ = mount(spot.render(view, on));
  assert.match(document.body.textContent, /Creatures here.*Cobra AssassinYour bounty≈ 400\/h/);
  assert.equal($("#spot-prey").textContent, "Best for a Prey: Cobra Assassin, about 75% of the exp here. Biggest Prey: +1.2kk exp/h (40% exp).");
  assert.match(document.body.textContent, /Other sources not used here.*skipped: an Elite Knight hunt exists/);
  assert.doesNotMatch(document.body.textContent, /Doesn’t count/);
  mount(spot.render(Object.assign({}, view, { sessions: [Object.assign({}, view.sessions[0], { skipped: "Doesn’t count: logged as Elite Knight." })] }), on));
  assert.match(document.querySelector(".hp-session").textContent, /850k profit\/hDoesn’t count: logged as Elite Knight\./,"a hunt that doesn’t count says why");
  $ = mount(spot.render(view, on));
  assert.equal(document.querySelector('a[target="_blank"]').getAttribute("rel"), "noopener noreferrer");
  $("#spot-taken").click(); $("#spot-log").click(); $("#spot-vary").click(); document.querySelector('a[href="#/spot/my-lure"]').click();
  assert.equal($("#hunt-s1-toggle").getAttribute("aria-expanded"), "false");
  assert.equal($("#hunt-s1-details"), null, "details start closed");
  $("#hunt-s1-toggle").click(); $("#ref-cb-toggle").click(); $("#ref-rp-toggle").click();
  $("#ses-del-s1").click();
  $("#ses-raid-s1-0").value = "3"; $("#ses-raid-s1-0").dispatchEvent(new dom.window.Event("change"));
  $("#spot-name").value = "Bastion"; $("#spot-name").dispatchEvent(new dom.window.Event("change"));
  $("#spot-delete").click();
  document.querySelector(".hp-back").click();
  assert.deepEqual(s.calls, [["taken"], ["log"], ["vary"], ["open", "my-lure"], ["details", "hunt-s1"], ["details", "ref-cb"], ["details", "ref-rp"], ["arm", "s1"], ["raid", "s1", "Cobra Assassin", "3"], ["rename", "Bastion"], ["arm", "spot"], ["back"]]);
  $ = mount(spot.render(Object.assign({}, view, { taken: "Taken · clears in 5 min", sessions: [Object.assign({}, view.sessions[0], { armed: true })], own: Object.assign({}, view.own, { armed: true }) }), on));
  assert.match(document.body.textContent, /Delete this hunt\?/);
  $("#spot-free").click(); $("#ses-yes-s1").click(); $("#spot-delete").click();
  assert.deepEqual(s.calls.slice(-3), [["free"], ["deleteSession", "s1"], ["deleteSpot"]]);
  // Opened details: amounts in total and per hour, kills and kills/h (no kill count for a reference), notes, the video.
  const opened = (d) => Object.assign({}, d, { open: true });
  $ = mount(spot.render(Object.assign({}, view, { sessions: [Object.assign({}, view.sessions[0], { details: opened(view.sessions[0].details) })],
    sources: Object.assign({}, view.sources, { reference: Object.assign({}, view.sources.reference, { details: opened(view.sources.reference.details) }),
      skipped: [Object.assign({}, view.sources.skipped[0], { details: opened(view.sources.skipped[0].details) })] }) }), on));
  assert.equal($("#hunt-s1-toggle").getAttribute("aria-expanded"), "true");
  assert.equal($("#hunt-s1-toggle").textContent, "Hide details");
  const rows = (id) => [...$(id).querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent));
  assert.deepEqual(rows("#hunt-s1-details"), [["Amount", "Total", "Per hour"], ["Raw exp", "4.3kk", "4.3kk"], ["Balance", "850k", "850k"], ["Creature", "Kills", "Kills/h"], ["Cobra Assassin", "520", "520/h"]]);
  assert.match($("#hunt-s1-details").textContent, /^18:00–19:00 · level 615/);
  assert.deepEqual(rows("#ref-cb-details").slice(-2), [["Creature", "Kills/h"], ["Cobra Assassin", "400/h"]]);
  assert.match($("#ref-cb-details").textContent, /His slide\.$/);
  assert.match($("#ref-rp-details").textContent, /No kills recorded\.Kusnier · Watch$/);
  assert.equal($("#ref-rp-details a").getAttribute("href"), "https://example.org/rp");
  mount(spot.render(null, on));
  assert.match(document.body.textContent, /isn’t in the list any more/);
});

test("creatures: difficulty, tiers and table, search, chips, and the lists editor", async () => {
  const creatures = await import("../../src/ui/screens/creatures.js");
  const c = (slug, name, extra) => Object.assign({ slug, name, tier: "S", score: "100", avoid: false, preferred: false, unwanted: false, bounty: null, locked: null, marks: [], label: name,
    spot: "Cobra Bastion", exp: "7kk", profit: "300k", badge: { kind: "yours", text: "Yours" }, rel: 1 }, extra);
  const view = { sub: "Master bounties · Main EK", intro: "How good …", difficulty: "master",
    difficulties: ["master", "expert", "adept", "beginner", "all"].map((value) => ({ value, label: value })), mode: "tiers", query: "",
    tiers: [{ id: "S", label: "Tier S", items: [c("cobra-assassin", "Cobra Assassin", { bounty: "bounty", preferred: true, label: "Cobra Assassin, your bounty, Preferred" })] },
      { id: "A", label: "Tier A", items: [] }, { id: "X", label: "Avoid", items: [c("rat", "Rat", { avoid: true, tier: null, locked: 700 })] }],
    unscored: [c("bat", "Bat", { tier: null, score: null })], unscoredText: "1 creature without numbers yet", table: [c("cobra-assassin", "Cobra Assassin")], empty: "",
    lists: { intro: "Mirror …", odds: ["Main EK on Master tasks: 280 creatures in the pool."], note: "Odds follow …",
      preferred: { which: "preferred", title: "Preferred", rows: [{ slug: "cobra-assassin", name: "Cobra Assassin", why: "Score S", warn: false }], empty: 4, full: false,
        suggestions: [{ slug: "dragolisk", name: "Dragolisk", why: "Score S" }], none: "", typed: "war", matches: [{ slug: "wardragon", name: "Wardragon" }] },
      unwanted: { which: "unwanted", title: "Unwanted", rows: [], empty: 5, full: false, suggestions: [], none: "Mark creatures Avoid …", typed: "", matches: [] } } };
  const s = spy(), on = {};
  ["difficulty", "mode", "query", "open", "lists", "slot", "type"].forEach((k) => { on[k] = s.fn(k); });
  let $ = mount(creatures.render(view, on));
  assert.deepEqual([...document.querySelectorAll(".hp-tier-row")].map((r) => r.getAttribute("aria-label")), ["Tier S", "Tier A", "Avoid"]);
  assert.equal(document.querySelector(".hp-cchip").getAttribute("aria-label"), "Cobra Assassin, your bounty, Preferred");
  assert.match(document.querySelector(".hp-cchip").textContent, /★Cobra Assassin · bounty/);
  assert.match(document.body.textContent, /Rat · 700\+/);
  assert.equal(document.querySelectorAll(".hp-slot-empty").length, 9);
  assert.equal($("#cr-lists").getAttribute("aria-expanded"), "true");
  assert.ok($("#cr-lists").compareDocumentPosition($(".hp-tiers")) & 4, "the lists come before the tiers");
  [...document.querySelectorAll('[aria-label="Task difficulty"] button')][4].click();
  [...document.querySelectorAll('[aria-label="View"] button')][1].click();
  $("#cr-q").value = "cob"; $("#cr-q").dispatchEvent(new dom.window.Event("input"));
  document.querySelector(".hp-cchip").click();
  $("#list-preferred-rm-cobra-assassin").click();
  $("#list-preferred-sug-dragolisk").click();
  [...document.querySelectorAll('[aria-label="Matching creatures"] button')][0].click();
  $("#list-unwanted-add").value = "ra"; $("#list-unwanted-add").dispatchEvent(new dom.window.Event("input"));
  $("#cr-lists").click();
  assert.deepEqual(s.calls, [["difficulty", "all"], ["mode", "table"], ["query", "cob"], ["open", "cobra-assassin"], ["slot", "preferred", "cobra-assassin", false],
    ["slot", "preferred", "dragolisk", true], ["slot", "preferred", "wardragon", true], ["type", "unwanted", "ra"], ["lists", false]]);
  $ = mount(creatures.render(Object.assign({}, view, { mode: "table", lists: null }), on));
  assert.deepEqual([...document.querySelectorAll(".hp-table thead th")].map((x) => x.textContent), ["Creature", "Tier", "Best spot", "Exp/h", "Profit/h", "Source"]);
  assert.match(document.querySelector(".hp-table tbody tr").textContent, /Cobra AssassinS 100Cobra Bastion7kk300kYours/);
  assert.equal($("#lists-editor"), null);
});

test("creature page: numbers and sources, lists and Avoid, bestiary, notes, advanced fields", async () => {
  const creature = await import("../../src/ui/screens/creature.js");
  const view = { slug: "cobra-assassin", name: "Cobra Assassin", classLine: "Hard bestiary · Expert and Master tasks", wiki: "https://tibia.fandom.com/wiki/Cobra_Assassin",
    scoreLine: "Tier S · score 100 on Master tasks", marks: ["Your bounty"], stats: [{ label: "Exp/h", value: "7kk" }], badge: { kind: "yours", text: "Yours" },
    source: "From your hunts at Cobra Bastion.", weekly: "", spots: [{ name: "Cobra Bastion", id: "cobra-bastion", kph: "400/h", exp: "7kk exp/h", profit: "300k profit/h", used: true,
      badge: { kind: "yours", text: "Yours" }, note: "Used." }], noSpots: "", preferred: false, unwanted: true, avoid: false, listsNote: "…",
    bestiary: "2,500 kills for 50 charm points.", bestiaryDone: false, wardenDone: true, rare: false, notes: "lure",
    bestiaryKills: { value: "1500", hint: "1,000 kills left of 2,500. Updated 3 days ago." },
    advanced: { nums: [{ key: "kph", label: "Kills/h", value: "" }, { key: "xph", label: "Exp/h", value: "" }, { key: "pph", label: "Profit/h", value: "" }],
      pin: { value: "", options: [{ value: "", label: "Best for my goal (Cobra Bastion)" }, { value: "Cobra Bastion", label: "Cobra Bastion" }] }, minLevel: "", minLevelLabel: "Usable from level (Elite Knights)" },
    updated: "Last edited Oct 21" };
  const s = spy(), on = {};
  ["back", "spot", "preferred", "unwanted", "avoid", "bestiary", "bestiaryKills", "warden", "notesDraft", "notes", "nums", "pin", "minLevel"].forEach((k) => { on[k] = s.fn(k); });
  let $ = mount(creature.render(view, on));
  assert.equal($("#cr-unw").getAttribute("aria-pressed"), "true");
  assert.equal($("#cr-warden").getAttribute("aria-checked"), "true");
  assert.equal($("#cr-notes").value, "lure");
  assert.deepEqual([$("#cr-bkills").value, $("#cr-bkills-hint").textContent, $("#cr-bkills").getAttribute("aria-describedby")], ["1500", "1,000 kills left of 2,500. Updated 3 days ago.", "cr-bkills-hint"]);
  $("#cr-pref").click(); $("#cr-unw").click(); $("#cr-avoid").click(); $("#cr-bestiary").click(); $("#cr-warden").click();
  $("#cr-bkills").value = "1600"; $("#cr-bkills").dispatchEvent(new dom.window.Event("change"));
  $("#cr-notes").value = "lure two"; $("#cr-notes").dispatchEvent(new dom.window.Event("input")); $("#cr-notes").dispatchEvent(new dom.window.Event("change"));
  $("#cr-num-kph").value = "450"; $("#cr-num-kph").dispatchEvent(new dom.window.Event("change"));
  $("#cr-pin").value = "Cobra Bastion"; $("#cr-pin").dispatchEvent(new dom.window.Event("change"));
  $("#cr-minlevel").value = "700"; $("#cr-minlevel").dispatchEvent(new dom.window.Event("change"));
  document.querySelector('a[href="#/spot/cobra-bastion"]').click();
  document.querySelector(".hp-back").click();
  assert.deepEqual(s.calls, [["preferred", true], ["unwanted", false], ["avoid", true], ["bestiary", true], ["warden", false], ["bestiaryKills", "1600"], ["notesDraft", "lure two"], ["notes", "lure two"],
    ["nums", "kph", "450"], ["pin", "Cobra Bastion"], ["minLevel", "700"], ["spot", "cobra-bastion"], ["back"]]);
  mount(creature.render(Object.assign({}, view, { advanced: null, rare: true }), on));
  assert.equal(document.querySelector("#cr-warden"), null, "rare creatures have no Echo Warden");
  assert.equal(document.querySelector("#cr-num-kph"), null);
  mount(creature.render(null, on));
  assert.match(document.body.textContent, /no creature by that name/);
});

test("plan: Today's boosts says which creature to put Prey on at the first spot", async () => {
  const plan = await import("../../src/ui/screens/plan.js");
  const { preyAdviceText } = await import("../../src/app/views.js");
  const name = (s) => ({ "cobra-assassin": "Cobra Assassin" })[s] || s;
  assert.equal(preyAdviceText(null, name), null);
  const text = preyAdviceText({ slug: "cobra-assassin", share: 0.754, xp: { pct: 40, xph: 1.2e6 }, loot: { pct: 40, pph: 1.2e5 }, damage: { pct: 25, kills: 0.0452, xph: 9e4, pph: 4e3 } }, name);
  assert.equal(text, "Cobra Assassin, about 75% of the exp here. Biggest Prey: +1.2kk exp/h (40% exp) · +120k profit/h (40% loot) · +4.5% kills (25% damage).");
  assert.equal(preyAdviceText({ slug: "cobra-assassin", share: 1, xp: { pct: 40, xph: 4e5 }, loot: null, damage: null }, name), "Cobra Assassin, about 100% of the exp here. Biggest Prey: +400k exp/h (40% exp).");
  const today = { chip: { set: false, value: "" }, boosted: "", prey: [], canAddPrey: true, event: 0, events: [{ value: 0, label: "No exp event" }], names: [], advice: { spot: "Cobra Bastion", text } };
  const view = { goal: { chip: { label: "Goal", value: "Exp", set: true } }, today };
  let $ = mount(plan.render(view, { open: "today" }, { toggle() {}, today: {} }));
  assert.equal($("#prey-advice").textContent, "Prey at Cobra Bastion: " + text + " The game’s Prey list is random unless you use a wildcard.");
  $ = mount(plan.render(Object.assign({}, view, { today: Object.assign({}, today, { advice: null }) }), { open: "today" }, { toggle() {}, today: {} }));
  assert.equal($("#prey-advice"), null);
});
