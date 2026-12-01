// Document paths and shapes. Each reader takes whatever is stored and returns a valid current-shape value with
// defaults; none throws on bad data. Writers elsewhere write these shapes.
import { TASK, KIND_MULT, PREY, PREY_SLOTS, VOCATIONS, TALISMAN, TOKEN_CAP } from "../data/rules.js";

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// ---------- paths ----------
export const PROFILES = "profiles";
export const CREATURES = "creatures";
export const profilePath = (pid) => "profiles/" + pid;
export const entriesPath = (pid) => profilePath(pid) + "/entries";
export const entryPath = (pid, slug) => entriesPath(pid) + "/" + slug;
export const sessionsPath = (pid) => profilePath(pid) + "/sessions";
export const sessionPath = (pid, id) => sessionsPath(pid) + "/" + id;
export const plannerPath = (pid) => profilePath(pid) + "/planner";
export const plStatePath = (pid) => plannerPath(pid) + "/state";
export const marksPath = (pid) => profilePath(pid) + "/marks";
export const occupancyPath = (pid) => profilePath(pid) + "/occupancy";
export const creaturePath = (slug) => CREATURES + "/" + slug;
export const spotsPath = (pid) => profilePath(pid) + "/spots";
export const spotPath = (pid, id) => spotsPath(pid) + "/" + id;
// Shared by every character in the storage (since November 2026): logged hunts, the spots made for them, and the
// record of the migration that copied them out of each character (store/migrate.js).
export const HUNTS = "hunts";
export const SPOTS = "spots";
export const huntPath = (id) => HUNTS + "/" + id;
export const sharedSpotPath = (id) => SPOTS + "/" + id;
export const META = "meta";
export const HUNTS_META_ID = "hunts";
export const huntsMetaPath = META + "/" + HUNTS_META_ID;
// Document ids a backup may restore: character and hunt ids, and spot ids for spots, marks and occupancy.
export const validCharacterId = (id) => /^[A-Za-z0-9_.~:@+-]+$/.test(id);
export const validHuntId = validCharacterId;
export const validSpotId = (id) => /^[a-z0-9-]+$/.test(id);

// ---------- profiles/{pid}: sources and settings ----------
// Where numbers come from: {reference, otherVocation, older}. Stored as `sources` since the redesign; older profiles
// have refOff / refOtherOff (and always used older hunts). A profile with neither uses everything.
export function readSources(p) {
  const s = p && p.sources;
  if (s && typeof s === "object") return { reference: s.reference !== false, otherVocation: s.otherVocation !== false, older: s.older !== false };
  return { reference: !(p && p.refOff), otherVocation: !(p && p.refOtherOff), older: true };
}
// The three presets of the sources switches; anything else is "custom".
export const SOURCE_PRESETS = {
  mine: { reference: false, otherVocation: false, older: false },
  reference: { reference: true, otherVocation: false, older: true },
  everything: { reference: true, otherVocation: true, older: true },
};
export function sourcesPreset(s) {
  const hit = Object.keys(SOURCE_PRESETS).find((k) => ["reference", "otherVocation", "older"].every((f) => SOURCE_PRESETS[k][f] === s[f]));
  return hit || "custom";
}
// The profile fields that store sources: the current shape, plus the old flags kept in step so an older build still
// reads them.
export const sourcesPatch = (s) => ({ sources: { reference: !!s.reference, otherVocation: !!s.otherVocation, older: !!s.older }, refOff: !s.reference, refOtherOff: !s.otherVocation });
// Which of the shared hunts count for a character (core huntCheck): {otherVocation (`otherVocationHunts`: hunts logged
// as another vocation count too; off unless set), window (`levelWindow`: hunts count only within this many percent of
// the character's level; 0 is any level; 20 unless set)}. The older `untaggedVocation` (the vocation a character's
// hunts saved without one were logged as) is read only by the migration to shared hunts, and stays in the profile.
export const LEVEL_WINDOWS = [0, 10, 20, 35];
export const DEFAULT_LEVEL_WINDOW = 20;
export const readHuntSources = (p) => ({ otherVocation: !!(p && p.otherVocationHunts === true),
  window: p && LEVEL_WINDOWS.indexOf(p.levelWindow) !== -1 ? p.levelWindow : DEFAULT_LEVEL_WINDOW });

// The goal weights, whole numbers 0-5: stored as `goal` since the redesign. Older profiles have `weights` on a 0-10
// scale, read as w > 0 ? max(1, round(w / 2)) : 0 (ARCHITECTURE.md, State model). Neither: Exp.
// elite (Elite points) since the Winter Update 2026; older builds ignore it.
const GOAL_FIELDS = ["xp", "profit", "charm", "bounty", "elite"];
export function readGoal(p) {
  const out = {}, g = p && p.goal, old = p && p.weights;
  if (g && typeof g === "object") GOAL_FIELDS.forEach((k) => { const v = Math.round(Number(g[k])); out[k] = isFinite(v) && v > 0 ? Math.min(5, v) : 0; });
  else if (old && typeof old === "object") GOAL_FIELDS.forEach((k) => { const v = Number(old[k]); out[k] = isFinite(v) && v > 0 ? Math.max(1, Math.round(Math.min(10, v) / 2)) : 0; });
  else return { xp: 5, profit: 0, charm: 0, bounty: 0, elite: 0 };
  return out;
}
// The profile fields that store goal weights: `goal`, and the old 0-10 `weights` kept in step (twice each weight, the
// same shares) so an older build still scores the same way.
export function goalPatch(w) {
  const goal = {}, weights = {};
  GOAL_FIELDS.forEach((k) => { goal[k] = w[k] || 0; weights[k] = (w[k] || 0) * 2; });
  return { goal, weights };
}

// How long a Taken mark lasts, in minutes: the choices and the default.
export const TAKEN_MINUTES = [30, 45, 60, 120];
export const DEFAULT_TAKEN_MINUTES = 45;
// A character's settings {world, takenMinutes}: stored in the profile as `settings` since the redesign; the world used
// to live in the planner state, which is still read when the profile has none.
export function readSettings(p, plState) {
  const s = (p && p.settings && typeof p.settings === "object") ? p.settings : {};
  const w = typeof s.world === "string" && s.world.trim() ? s.world.trim().slice(0, 30) : (plState && plState.world) || null;
  return { world: w, takenMinutes: TAKEN_MINUTES.indexOf(s.takenMinutes) !== -1 ? s.takenMinutes : DEFAULT_TAKEN_MINUTES };
}

// Per-device theme: "system" (follow the device), "dark" or "light".
export const THEMES = ["system", "dark", "light"];
export const readTheme = (v) => (THEMES.indexOf(v) !== -1 ? v : "system");

// ---------- entries: profiles/{pid}/entries/{slug} ----------
export const RATINGS = ["S", "A", "B", "C", "D", "X"];
const NUM_FIELDS = ["kph", "xph", "pph"];
// {rating?, kph?, xph?, pph?, notes? (≤ 2000), bestiaryDone?, bestiaryKills? (the kill count the game's Bestiary shows,
// typed; since November 15, 2026), bestiaryKillsAt? (when it was typed), wardenDone?, updatedAt?, numsAt?, pinSpot?}
export function readRecord(v) {
  const r = {};
  if (!v) return r;
  if (RATINGS.indexOf(v.rating) !== -1) r.rating = v.rating;
  NUM_FIELDS.forEach((k) => { if (typeof v[k] === "number" && isFinite(v[k])) r[k] = v[k]; });
  if (typeof v.notes === "string" && v.notes) r.notes = v.notes.slice(0, 2000);
  if (v.bestiaryDone === true) r.bestiaryDone = true;
  if (typeof v.bestiaryKills === "number" && v.bestiaryKills >= 0 && v.bestiaryKills <= 100000) r.bestiaryKills = Math.floor(v.bestiaryKills);
  if (r.bestiaryKills != null && typeof v.bestiaryKillsAt === "string") r.bestiaryKillsAt = v.bestiaryKillsAt;
  if (v.wardenDone === true) r.wardenDone = true;
  if (typeof v.updatedAt === "string") r.updatedAt = v.updatedAt;
  if (typeof v.numsAt === "string") r.numsAt = v.numsAt;
  if (typeof v.pinSpot === "string" && v.pinSpot) r.pinSpot = v.pinSpot;
  return r;
}
// A snapshot's entries: slug → record, leaving out empty ones.
export function readRecords(docs) {
  const out = {};
  docs.forEach((d) => { const r = readRecord(d.data()); if (Object.keys(r).length) out[d.id] = r; });
  return out;
}

// ---------- the character's own spots: profiles/{pid}/spots/{id} ----------
// {name, parentId (a variation's spot) or null, note or null, createdAt}; null for anything without a name.
export function readUserSpot(v) {
  if (!v || typeof v.name !== "string" || !v.name.trim()) return null;
  return { name: v.name.trim().slice(0, 60), parentId: typeof v.parentId === "string" && v.parentId ? v.parentId : null,
    note: typeof v.note === "string" && v.note.trim() ? v.note.trim().slice(0, 200) : null, createdAt: typeof v.createdAt === "string" ? v.createdAt : null };
}
export function readUserSpots(docs) {
  const out = {};
  docs.forEach((d) => { if (validSpotId(d.id)) { const s = readUserSpot(d.data()); if (s) out[d.id] = s; } });
  return out;
}

// ---------- sessions: profiles/{pid}/sessions/{id} ----------
// A session with a length and a kill list, with its id; null for anything else.
export const readSession = (id, v) => (v && v.hours > 0 && Array.isArray(v.kills) ? Object.assign({ id }, v) : null);
export function readSessions(docs) {
  const out = [];
  docs.forEach((d) => { const x = readSession(d.id, d.data()); if (x) out.push(x); });
  return out;
}

// ---------- shared hunts: hunts/{id} ----------
// A session (readSession) with the vocation and level it was logged at (null when unknown) and by {pid, name} (the
// character that logged it, for display only); null for anything that isn't a session.
export function readHunt(id, v) {
  const x = readSession(id, v);
  if (!x) return null;
  const lvl = Math.floor(Number(x.level)), by = v.by && typeof v.by === "object" ? v.by : {};
  x.vocation = VOCATIONS.indexOf(x.vocation) !== -1 ? x.vocation : null;
  x.level = lvl > 0 && lvl < 10000 ? lvl : null;
  x.by = { pid: typeof by.pid === "string" && by.pid ? by.pid : null, name: typeof by.name === "string" && by.name.trim() ? by.name.trim().slice(0, 40) : null };
  const b = readBoosts(v.boosts);
  if (b) x.boosts = b; else delete x.boosts;
  // Logged on an Elite task (Winter Update 2026): its bounty creature's kills count for Elite numbers only. Set only
  // when stored true, so other hunts read as before.
  if (v.elite === true) x.elite = true; else delete x.elite;
  return x;
}
// The loot bonuses on during a hunt (since November 14, 2026; hunts logged before have none): {boosted (slug or null),
// prey [{slug, pct}] (loot Preys, up to PREY_SLOTS), talisman (the logging character's Talisman loot %, 0 when off the
// bounty or none)}, or null when the hunt has none recorded. Since November 15, 2026 also damage and leech: that
// Talisman's damage and life leech percents on a hunt on the bounty, present only when above 0, and preyDamage
// [{slug, pct}] (damage Preys), present only when there are any.
export function readBoosts(v) {
  if (!v || typeof v !== "object") return null;
  const slug = (s) => (typeof s === "string" && s ? s.slice(0, 80) : null), lp = PREY.loot;
  const out = { boosted: slug(v.boosted),
    prey: (Array.isArray(v.prey) ? v.prey : []).filter((q) => q && slug(q.slug)).slice(0, PREY_SLOTS)
      .map((q) => ({ slug: slug(q.slug), pct: Math.min(lp.hi, Math.max(lp.lo, Math.round(Number(q.pct)) || lp.lo)) })),
    talisman: plNum(v.talisman, 0, TALISMAN.loot.max) || 0 };
  ["damage", "leech"].forEach((k) => { const n = plNum(v[k], 0, TALISMAN[k].max); if (n > 0) out[k] = n; });
  const dp = PREY.damage, pd = (Array.isArray(v.preyDamage) ? v.preyDamage : []).filter((q) => q && slug(q.slug)).slice(0, PREY_SLOTS)
    .map((q) => ({ slug: slug(q.slug), pct: Math.min(dp.hi, Math.max(dp.lo, Math.round(Number(q.pct)) || dp.lo)) }));
  if (pd.length) out.preyDamage = pd;
  // The open weekly tasks' creatures killed in it while the Bounty Talisman for Weekly Tasks was bought (Winter Update
  // 2026): the Talisman's percents above applied to them too. Present only when there are any.
  const on = (Array.isArray(v.talismanOn) ? v.talismanOn : []).map(slug).filter(Boolean).slice(0, 9);
  if (on.length) out.talismanOn = on;
  return out;
}
export function readHunts(docs) {
  const out = [];
  docs.forEach((d) => { const x = readHunt(d.id, d.data()); if (x) out.push(x); });
  return out;
}
// The migration's record (meta/hunts): {version, at, sessions {"pid:id": hunt id or null}, spots {"pid:id": spot id}}.
export function readHuntsMeta(v) {
  const map = (o) => { const out = {}; Object.keys(o && typeof o === "object" ? o : {}).forEach((k) => { const x = o[k]; if (x === null || typeof x === "string") out[k] = x; }); return out; };
  return { version: Number(v && v.version) || 0, at: v && typeof v.at === "string" ? v.at : null, sessions: map(v && v.sessions), spots: map(v && v.spots) };
}

// ---------- shared creature settings: creatures/{slug} ----------
// {name, minLevel {vocation: level}} or null.
export const readCreatureDoc = (v) => (v && v.minLevel && typeof v.minLevel === "object" ? { name: v.name, minLevel: v.minLevel } : null);
export function readCreatureDocs(docs) {
  const out = {};
  docs.forEach((d) => { const c = readCreatureDoc(d.data()); if (c) out[d.id] = c; });
  return out;
}

// ---------- planner: profiles/{pid}/planner/state ----------
export function plDefaults() {
  return { fixedHours: null, diff: "master", held: null, today: { boosted: null, boostedDay: null, prey: [], event: 0 }, lens: {}, active: null, travel: {}, noAccess: {}, respawnLimit: {}, world: null };
}
// A number within lo..hi, else null.
export function plNum(v, lo, hi) { const n = Number(v); return v != null && v !== "" && isFinite(n) && n >= lo && n <= hi ? n : null; }
// The planner state {fixedHours, diff, held, today, world, travel, noAccess, respawnLimit, lens, active}; known(slug) says whether a creature
// exists. fixedHours: a session length the player picked; none means hourly rates. (An older sessionHours field held a
// default that was saved whether or not it was chosen, so it's ignored.)
export function readPlState(v, known) {
  const s = plDefaults();
  if (!v || typeof v !== "object") return s;
  const h = plNum(v.fixedHours, 0.25, 12), x = v.held, a = v.active;
  if (h) s.fixedHours = h;
  if (TASK[v.diff]) s.diff = v.diff;
  if (x && typeof x === "object" && known(x.slug)) {
    s.held = { slug: x.slug, kills: plNum(x.kills, 1, 100000), done: plNum(x.done, 0, 100000) || 0, kind: has(KIND_MULT, x.kind) ? x.kind : "normal",
      exp: plNum(x.exp, 1, 1e13), i: plNum(x.i, 0, 2) != null ? Math.floor(x.i) : -1, since: typeof x.since === "string" ? x.since : null };
  }
  const t = v.today && typeof v.today === "object" ? v.today : {};
  s.today = { boosted: known(t.boosted) ? t.boosted : null, boostedDay: typeof t.boostedDay === "string" ? t.boostedDay : null,
    // A slot with no creature yet (slug null) is kept: "Add a prey" saves one before the name is typed.
    prey: (Array.isArray(t.prey) ? t.prey : []).slice(0, PREY_SLOTS).filter((q) => q && (q.slug == null || known(q.slug)) && has(PREY, q.kind)).map((q) => {
      const r = PREY[q.kind];
      return { slug: q.slug == null ? null : q.slug, kind: q.kind, pct: plNum(q.pct, r.lo, r.hi) || r.lo };
    }), event: plNum(t.event, 0, 100) || 0 };
  if (typeof v.world === "string" && v.world.trim()) s.world = v.world.trim().slice(0, 30);
  if (v.travel && typeof v.travel === "object") Object.keys(v.travel).forEach((k) => { const m = plNum(v.travel[k], 1, 600); if (validSpotId(k) && m) s.travel[k] = m; });
  // Spots the character can't go to (spot id → true, since November 15, 2026): kept out of its plan and its creatures' numbers.
  if (v.noAccess && typeof v.noAccess === "object") Object.keys(v.noAccess).forEach((k) => { if (validSpotId(k) && v.noAccess[k] === true) s.noAccess[k] = true; });
  // Spots where killing faster adds nothing for the character (respawn is the limit, or creatures die in one hit): damage
  // bonuses count for nothing there.
  if (v.respawnLimit && typeof v.respawnLimit === "object") Object.keys(v.respawnLimit).forEach((k) => { if (validSpotId(k) && v.respawnLimit[k] === true) s.respawnLimit[k] = true; });
  if (v.lens && typeof v.lens === "object") s.lens = v.lens;
  // The bounty is checked by readBounty, which also migrates the fields above; keep it as stored.
  if (v.bounty && typeof v.bounty === "object") s.bounty = v.bounty;
  if (v.hunting === null || (v.hunting && typeof v.hunting === "object")) s.hunting = v.hunting;
  if (a && typeof a === "object" && typeof a.spot === "string" && typeof a.at === "string") {
    s.active = { spot: a.spot, name: String(a.name || a.spot).slice(0, 60), at: a.at, slug: known(a.slug) ? a.slug : null };
  }
  return s;
}

// ---------- weekly kill tasks: profiles/{pid}, field weeklyTasks ----------
// {weekStart, difficulty, slots 6 | 9, exp (an override, or null), tasks [{slug or name, killsLeft, done}]}. Older
// profiles have `weekly` {week, diff, exp, tasks [{name, kills, extra}]}, read by weeklyTasksFromOld; it stays as it was.
export const WEEKLY_SLOTS = [6, 9];
// {weekStart, difficulty, slots, exp, tasks [{slug, name, killsLeft, done}], any {killsLeft, done}}.
export function readWeeklyTasks(v, known) {
  const w = v && typeof v === "object" ? v : {}, slots = w.slots === 9 ? 9 : 6;
  const tasks = (Array.isArray(w.tasks) ? w.tasks : []).slice(0, slots).map((t) => {
    t = t && typeof t === "object" ? t : {};
    const slug = t.slug && known(t.slug) ? t.slug : null;
    return { slug, name: slug ? null : (typeof t.name === "string" ? t.name.trim().slice(0, 60) : "") || null, killsLeft: plNum(t.killsLeft, 0, 100000), done: t.done === true };
  });
  return { weekStart: typeof w.weekStart === "string" ? w.weekStart : null, difficulty: TASK[w.difficulty] ? w.difficulty : "master", slots, exp: plNum(w.exp, 1, 1e12), tasks,
    any: readAnyTask(w.any) };
}
// The week's Any Creature kill task {killsLeft, done}; weeks saved before it existed have none set.
export function readAnyTask(v) {
  v = v && typeof v === "object" ? v : {};
  return { killsLeft: plNum(v.killsLeft, 0, 100000), done: v.done === true };
}
// The old weekly as the new shape. rows: the old rows as the old app computed them (core/weekly.js weeklyRows: name,
// creature, K, rem), so kills left = kills − kills logged since the reset − kills added by hand, computed once here.
export function weeklyTasksFromOld(old, rows) {
  const w = old && typeof old === "object" ? old : {}, n = Array.isArray(w.tasks) ? w.tasks.filter((t) => t && (t.name || t.kills)).length : 0;
  const tasks = rows.filter((r) => r.name).map((r) => ({ slug: r.creature ? r.creature.slug : null, name: r.creature ? null : r.name, killsLeft: r.K ? r.rem : null, done: !!(r.K && r.rem === 0) }));
  return { weekStart: typeof w.week === "string" ? w.week : null, difficulty: TASK[w.diff] ? w.diff : "master", slots: n > 6 ? 9 : 6, exp: plNum(w.exp, 1, 1e12), tasks, any: readAnyTask(null) };
}

// Hunting now: {spotId, at} or null. Older planner states had a timer session `active` {spot, at}, which becomes
// Hunting now at its spot until something else is saved.
export function readHunting(st) {
  const h = st && st.hunting;
  if (h === null) return null;
  if (h && typeof h.spotId === "string" && typeof h.at === "string") return { spotId: h.spotId, at: h.at };
  const a = st && st.active;
  return a && typeof a.spot === "string" && typeof a.at === "string" ? { spotId: a.spot, at: a.at } : null;
}

// ---------- the bounty: profiles/{pid}/planner/state, field bounty ----------
// {difficulty, tokens (0-20, the most any character can hold, or null when never set; the model clamps to the
// character's cap), mode "offers" | "active", offers [3] {slug, kills, kind, exp, elite},
// active {slug, kills, killsLeft, kind, exp, elite, since} or null}. elite (Winter Update 2026): the task is Elite,
// false unless stored true; an older build drops it on its next save of the bounty. Older data: tokens from the profile's reroll.left, offers
// from its board (names matched by slugOf), difficulty from the planner's diff, and the held offer becomes the active
// bounty with killsLeft = kills − the kills typed as done (kills counted from logged hunts are left out).
// ctx: {known(slug), slugOf(name) → slug or null}.
// Platinum since the Winter Update 2026; an older build reads a Platinum offer as Normal.
export const OFFER_KINDS = ["normal", "silver", "gold", "platinum"];
export const blankOffer = () => ({ slug: null, kills: null, kind: "normal", exp: null, elite: false });
function readOffer(o, ctx) {
  if (!o || typeof o !== "object") return blankOffer();
  const slug = o.slug && ctx.known(o.slug) ? o.slug : (o.name ? ctx.slugOf(o.name) : null);
  return { slug: slug || null, kills: plNum(o.kills, 1, 100000), kind: OFFER_KINDS.indexOf(o.kind) !== -1 ? o.kind : "normal", exp: plNum(o.exp, 1, 1e13), elite: o.elite === true };
}
function readActive(a, ctx) {
  if (!a || typeof a !== "object" || !ctx.known(a.slug)) return null;
  const kills = plNum(a.kills, 1, 100000), left = plNum(a.killsLeft, 0, 100000);
  return { slug: a.slug, kills, killsLeft: left != null ? (kills ? Math.min(left, kills) : left) : kills, kind: OFFER_KINDS.indexOf(a.kind) !== -1 ? a.kind : "normal",
    exp: plNum(a.exp, 1, 1e13), elite: a.elite === true, since: typeof a.since === "string" ? a.since : null };
}
export function readBounty(plState, profile, ctx) {
  const st = plState && typeof plState === "object" ? plState : {}, b = st.bounty;
  const offers = (list) => [0, 1, 2].map((i) => readOffer((list || [])[i], ctx));
  if (b && typeof b === "object") {
    const active = readActive(b.active, ctx);
    return { difficulty: TASK[b.difficulty] ? b.difficulty : "master", tokens: b.tokens == null ? null : Math.max(0, Math.min(TOKEN_CAP.doubled, Math.floor(Number(b.tokens)) || 0)),
      mode: b.mode === "active" && active ? "active" : "offers", offers: offers(Array.isArray(b.offers) ? b.offers : []), active,
      zeroChecked: typeof b.zeroChecked === "string" ? b.zeroChecked : null };
  }
  const p = profile || {}, reroll = p.reroll || {}, board = p.board || {}, h = st.held;
  const left = reroll.left == null ? null : Math.max(0, Math.min(TOKEN_CAP.doubled, parseInt(reroll.left, 10) || 0));
  let active = null;
  if (h && typeof h === "object" && ctx.known(h.slug)) {
    const kills = plNum(h.kills, 1, 100000), done = plNum(h.done, 0, 100000) || 0;
    active = { slug: h.slug, kills, killsLeft: kills != null ? Math.max(0, kills - done) : null, kind: OFFER_KINDS.indexOf(h.kind) !== -1 ? h.kind : "normal",
      exp: plNum(h.exp, 1, 1e13), elite: false, since: typeof h.since === "string" ? h.since : null };
  }
  return { difficulty: TASK[st.diff] ? st.diff : "master", tokens: left, mode: active ? "active" : "offers", offers: offers(Array.isArray(board.offers) ? board.offers : []), active,
    zeroChecked: null };
}

// ---------- Silver and Gold: the profile's offerOdds and rewardObs ----------
// The character's own odds {silver, gold} (percent per offer), or null when not set (the plan then uses OFFER_ODDS).
// Each from 0 to 100, together at most 100.
// Platinum (since the Winter Update 2026) is optional: kept only when stored, and the three add up to at most 100.
export function readOfferOdds(v) {
  if (!v || typeof v !== "object" || v.silver == null || v.gold == null) return null;
  const s = Number(v.silver), g = Number(v.gold), hasP = v.platinum != null && v.platinum !== "", p = hasP ? Number(v.platinum) : 0;
  if (!(s >= 0 && g >= 0 && p >= 0 && s + g + p <= 100)) return null;
  return hasP ? { silver: s, gold: g, platinum: p } : { silver: s, gold: g };
}
// The logged offers per difficulty {diff: [{name, kills, kind, level, at}]} (the classic page wrote the same shape),
// keeping the entries with a known difficulty and kind.
export function readOfferLog(v) {
  const out = {};
  if (!v || typeof v !== "object") return out;
  Object.keys(TASK).forEach((d) => {
    if (!Array.isArray(v[d])) return;
    const list = v[d].filter((o) => o && typeof o === "object" && OFFER_KINDS.indexOf(o.kind) !== -1);
    if (list.length) out[d] = list;
  });
  return out;
}

// ---------- the Elite Bounty Points shop: the profile's bountyUpgrades and ebp (Winter Update 2026) ----------
// {weeklyTalisman, doubleTokenCap}: bought in the Hunting Task Shop; each false unless stored true.
export function readBountyUpgrades(p) {
  const u = p && p.bountyUpgrades && typeof p.bountyUpgrades === "object" ? p.bountyUpgrades : {};
  return { weeklyTalisman: u.weeklyTalisman === true, doubleTokenCap: u.doubleTokenCap === true };
}
// Compare Elite: the plan values each board offer with and without Elite and names the better (false unless stored true).
export const readCompareElite = (p) => !!(p && p.compareElite === true);
// The Elite Bounty Points balance as the game shows it (a whole number up to 10,000,000), or null when not typed.
export const EBP_MAX = 10000000;
export function readEbp(p) { const n = plNum(p && p.ebp, 0, EBP_MAX); return n == null ? null : Math.floor(n); }

// ---------- the Bounty Talisman: the profile's talisman and bestiaryBonus ----------
// {loot, bestiary, damage, leech}: the Talisman's more-loot and double-bestiary chances and its damage and life leech
// bonuses in percent (0 for none or bad values; damage and leech since November 15, 2026).
// bestiary is the older bestiaryBonus field, kept in step with talisman.bestiary, so an older build's edit of it wins.
export function readTalisman(p) {
  const tl = p && p.talisman && typeof p.talisman === "object" ? p.talisman : {};
  const pct = (v, max) => { const n = Number(v); return v != null && v !== "" && n >= 0 && n <= max ? n : null; };
  const bOld = pct(p && p.bestiaryBonus, TALISMAN.bestiary.max), b = bOld != null ? bOld : pct(tl.bestiary, TALISMAN.bestiary.max);
  return { loot: pct(tl.loot, TALISMAN.loot.max) || 0, bestiary: b || 0, damage: pct(tl.damage, TALISMAN.damage.max) || 0, leech: pct(tl.leech, TALISMAN.leech.max) || 0 };
}

// ---------- marks and occupancy: profiles/{pid}/marks/{spotId}, profiles/{pid}/occupancy/{spotId} ----------
// {state "taken" | "free", at, world} or null.
export function readMark(v) {
  return v && (v.state === "taken" || v.state === "free") && typeof v.at === "string" ? { state: v.state, at: v.at, world: typeof v.world === "string" ? v.world : null } : null;
}
export function readMarks(docs) {
  const out = {};
  docs.forEach((d) => { const m = readMark(d.data()); if (m) out[d.id] = m; });
  return out;
}
// {counts {"world|hour": [free, taken]}}, keeping only well-formed keys and non-negative counts.
export function readOcc(v) {
  const out = { counts: {} };
  Object.keys(v && v.counts && typeof v.counts === "object" ? v.counts : {}).forEach((k) => {
    const c = v.counts[k];
    if (/^[^|]*\|([0-9]|1[0-9]|2[0-3])$/.test(k) && Array.isArray(c)) out.counts[k] = [Math.max(0, Number(c[0]) || 0), Math.max(0, Number(c[1]) || 0)];
  });
  return out;
}
export function readOccs(docs) {
  const out = {};
  docs.forEach((d) => { out[d.id] = readOcc(d.data()); });
  return out;
}
