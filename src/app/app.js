// The running app: one state object fed by db subscriptions, the actions that change it (writing through the store and
// updating the state at once), and the model of the active character derived from it. The UI subscribes, renders
// view models from it and calls its actions; it keeps no game state of its own.
import { bestiaryOf } from "../core/metrics.js";
import { VOCATIONS, TASK, PREY, PREY_SLOTS, SLOTS, TALISMAN } from "../data/rules.js";
import { occKey, markAge } from "../core/occupancy.js";
import { serverDay, weekKey } from "../core/weekly.js";
import { norm, slugify, parseNum } from "../core/text.js";
import { NUM_FIELDS } from "../core/numbers.js";
import { isChallengingMaster, learnChallenging, difficultyLock, bestAllowed } from "../core/rewards.js";
import { makeCatalog } from "../core/catalog.js";
import { PRESETS, readWeights } from "../core/score.js";
import { boardSlotTags } from "../core/slots.js";
import { makeRepo } from "../store/repo.js";
import { PREF } from "../store/prefs.js";
import { plDefaults, readSettings, sourcesPatch, SOURCE_PRESETS, readTheme, TAKEN_MINUTES, goalPatch, OFFER_KINDS, blankOffer, readOfferOdds, readTalisman, readBountyUpgrades, readEbp, EBP_MAX, readCompareElite, WEEKLY_SLOTS, readHunting, readHunt, readBoosts, LEVEL_WINDOWS } from "../store/schema.js";
import { makeActions } from "./actions.js";
import { makeWatchers, mergeProfiles } from "./state.js";
import { makeModel, makePlanCache } from "./model.js";
import { pickLang } from "../core/i18n.js";
import { setLang, translator, t } from "./lang.js";

// data: {creatures, reference, expTable, hpTable}; prefs: store/prefs.js; now() → ms.
// browserLang: the browser's language (navigator.language), for the first choice of language.
export function createApp({ data, prefs, now, browserLang }) {
  const catalog = makeCatalog(data.creatures), known = (slug) => !!catalog.bySlug[slug];
  const state = {
    status: "loading", // "loading" until the profiles arrive, then "ready"
    local: false, canWrite: true, notice: "",
    profiles: {}, order: [], pid: prefs.get(PREF.profile) || null,
    // hunts and userSpots are shared by every character (hunts/, spots/); the rest is the active character's.
    creatures: {}, hunts: [], userSpots: {}, entries: {}, planner: { state: plDefaults(), marks: {}, occupancy: {} },
    advanced: prefs.get(PREF.advanced) === "1", theme: readTheme(prefs.get(PREF.theme)), lang: pickLang(prefs.get(PREF.lang), browserLang),
  };
  setLang(state.lang);
  const listeners = new Set(), pending = {}, pendingNew = {}, planCache = makePlanCache();
  let repo = null, act = null, watch = null, charUnsub = [], plPending = 0, cachedModel = null, diffModels = {};
  // The shared hunts and spots as stored, and the migration's copies until they're stored (or for good, when this
  // viewer can't write them).
  const stored = { hunts: [], spots: {} };
  let copies = { hunts: {}, spots: {} }, profilesIn = false, migrated = false;
  const showShared = () => {
    const have = new Set(stored.hunts.map((x) => x.id)), extra = [];
    Object.keys(copies.hunts).forEach((id) => { if (!have.has(id)) { const x = readHunt(id, copies.hunts[id]); if (x) extra.push(x); } });
    state.hunts = stored.hunts.concat(extra);
    state.userSpots = Object.assign({}, copies.spots, stored.spots);
  };
  const changed = () => { cachedModel = null; diffModels = {}; listeners.forEach((fn) => fn()); };
  const iso = () => new Date(now()).toISOString();
  const profile = () => state.profiles[state.pid] || null;
  // Logged offers kept per difficulty (the newest), so the profile document stays small.
  const OFFER_LOG_MAX = 1500;

  function watchCharacter(pid) {
    charUnsub.forEach((u) => u());
    charUnsub = [];
    state.entries = {}; state.planner = { state: plDefaults(), marks: {}, occupancy: {} };
    if (!pid || !watch) return;
    const mine = (fn) => (v) => { if (state.pid === pid) { fn(v); changed(); } };
    charUnsub.push(watch.entries(pid, mine((v) => { state.entries = v; })));
    // While our own planner writes are in flight, a snapshot can be older than the state.
    charUnsub.push(watch.plannerState(pid, (v) => { if (state.pid === pid && !plPending) { state.planner = Object.assign({}, state.planner, { state: v }); changed(); } }));
    charUnsub.push(watch.marks(pid, mine((v) => { state.planner = Object.assign({}, state.planner, { marks: v }); })));
    charUnsub.push(watch.occupancy(pid, mine((v) => { state.planner = Object.assign({}, state.planner, { occupancy: v }); })));
  }

  // Starts reading and writing through a db (store/db.js).
  function connect(db) {
    repo = makeRepo(db, { onDenied: () => { state.canWrite = false; changed(); } });
    act = makeActions(repo);
    watch = makeWatchers(repo, { known });
    state.local = !!db.local;
    const lost = () => { state.notice = t("Saved data stopped updating. Reload the page to reconnect."); changed(); };
    watch.creatures((c) => { state.creatures = c; changed(); });
    watch.hunts((v) => { stored.hunts = v; showShared(); changed(); }, lost);
    watch.spots((v) => { stored.spots = v; showShared(); changed(); }, lost);
    // Hunts saved under each character before they were shared are copied into the shared ones first (once each;
    // store/migrate.js). The app is ready once that's read and the profiles are in.
    const ready = () => { if (profilesIn && migrated) state.status = "ready"; };
    act.migrate(iso()).then((m) => {
      copies = { hunts: m.hunts, spots: m.spots };
      showShared();
      m.written.then((ok) => { if (ok) { copies = { hunts: {}, spots: {} }; showShared(); changed(); } });
    }).catch(() => {}).then(() => { migrated = true; ready(); changed(); });
    let watching = null;
    watch.profiles((docs) => {
      const m = mergeProfiles(docs, { pending, pendingNew, current: state.profiles });
      state.profiles = m.profiles; state.order = m.order; profilesIn = true; ready();
      if (!state.profiles[state.pid]) state.pid = m.order[0] || null;
      if (watching !== state.pid) { watching = state.pid; watchCharacter(state.pid); }
      changed();
    }, lost);
  }

  // A patch to the active character's profile: shown at once, written in the background; on failure the unsaved
  // keys are dropped and a notice says so.
  function updateCharacter(patch) {
    const pid = state.pid, cur = state.profiles[pid];
    if (!act || !pid || !cur) return;
    state.profiles = Object.assign({}, state.profiles, { [pid]: Object.assign({}, state.profiles[pid], patch) });
    pending[pid] = Object.assign({}, pending[pid] || {}, patch);
    act.updateProfile(pid, patch, () => {
      const p = pending[pid];
      if (p) Object.keys(patch).forEach((k) => { if (p[k] === patch[k]) delete p[k]; });
    }, () => {
      if (pending[pid]) Object.keys(patch).forEach((k) => { delete pending[pid][k]; });
      state.notice = t("Couldn’t save that change. Try again in a moment.");
      changed();
    });
    changed();
  }

  // The whole bounty, written with a patch on top of what the model reads now (migrated or stored).
  function saveBounty(patch) {
    const b = model().bounty();
    actions.savePlanner({ bounty: Object.assign({ difficulty: b.difficulty, tokens: b.assumed ? null : b.tokens, mode: b.mode, offers: b.offers, active: b.active,
      zeroChecked: b.zeroChecked }, patch) });
  }
  // tokens: the new count, or null while they're still assumed (an assumed count never becomes a real one by itself).
  function endBounty(tokens) {
    saveBounty({ tokens, mode: "offers", active: null, offers: [blankOffer(), blankOffer(), blankOffer()] });
    updateCharacter({ reroll: Object.assign({}, (profile() || {}).reroll, { left: tokens }) });
  }
  // Logs the board being chosen from: its three offers (creature, kills, kind, elite when Elite, the character's level, and whether each
  // was Preferred or Unwanted with the pool and list sizes then, to test the slot model later), under its difficulty in
  // the profile's rewardObs (the classic page's shape), once per board; the newest OFFER_LOG_MAX per difficulty are
  // kept. picked: the index of the offer taken (it gets picked: true, also on a board logged before), or -1. Nothing
  // happens unless all three creatures are typed.
  function logOffers(picked) {
    const M = model(), b = M.bounty(), p = profile();
    if (!p || b.mode !== "offers" || b.offers.some((o) => !o.slug)) return;
    const log = Object.assign({}, p.rewardObs), list = Array.isArray(log[b.difficulty]) ? log[b.difficulty] : [];
    if (M.boardLogged()) {
      const row = list[list.length - 3 + picked];
      if (picked < 0 || !row || row.picked) return;
      log[b.difficulty] = list.slice(0, list.length - 3 + picked).concat([Object.assign({}, row, { picked: true }, b.offers[picked].elite ? { elite: true } : {})], list.slice(list.length - 2 + picked));
    } else {
      const at = iso(), level = Number(p.level) || null;
      const tags = boardSlotTags(b.offers.map((o) => o.slug), catalog.poolOf(b.difficulty), M.slots());
      const add = b.offers.map((o, i) => Object.assign({ name: catalog.bySlug[o.slug].name, kills: o.kills, kind: o.kind, level, at }, o.elite ? { elite: true } : {}, tags[i], i === picked ? { picked: true } : {}));
      log[b.difficulty] = list.concat(add).slice(-OFFER_LOG_MAX);
    }
    updateCharacter({ rewardObs: log });
  }
  // A new spot's id: "my-" and its name as a slug, made unique.
  // The loot bonuses stored on a hunt (store/schema.js readBoosts): creatures the catalog knows, the Talisman only when
  // the hunt was on its bounty (task), with its damage and life leech when it has them. None given stores none on, so
  // the hunt reads as base rates.
  // on: the open weekly tasks' creatures killed in it while the Bounty Talisman for Weekly Tasks was bought: the Talisman
  // applies to them too (stored as talismanOn).
  function huntBoosts(b, task, on) {
    const v = readBoosts(b || {}), weekly = (on || []).filter((s) => known(s) && s !== task), tal = !!task || weekly.length > 0;
    const out = { boosted: known(v.boosted) ? v.boosted : null, prey: v.prey.filter((q) => known(q.slug)), talisman: tal ? v.talisman : 0 };
    if (tal) ["damage", "leech"].forEach((k) => { if (v[k] > 0) out[k] = v[k]; });
    if (weekly.length) out.talismanOn = weekly;
    const pd = (v.preyDamage || []).filter((q) => known(q.slug));
    if (pd.length) out.preyDamage = pd;
    return out;
  }
  function newSpotId(name) {
    const base = "my-" + (slugify(name) || "spot"), taken = model().spotIndex().spots;
    let id = base, n = 2;
    while (taken[id] || state.userSpots[id]) id = base + "-" + n++;
    return id;
  }
  // The weekly tasks as the model reads them now, and a write of the whole thing with a patch on top.
  const weeklyNow = () => model().weekly();
  function saveWeekly(patch) {
    const w = weeklyNow();
    const next = Object.assign({ weekStart: w.weekStart || weekKey(new Date(now())), difficulty: w.difficulty, slots: w.slots, exp: w.override, tasks: w.tasks, any: w.any }, patch);
    next.tasks = next.tasks.slice(0, next.slots);
    updateCharacter({ weeklyTasks: next });
  }
  // A Free or Taken mark for a spot, and its count toward the spot's odds of being free (the same mark again within 15
  // minutes is the same observation).
  function mark(spotId, kind) {
    const pid = state.pid, pl = state.planner, world = readSettings(profile(), pl.state).world, prev = pl.marks[spotId];
    if (!act || !pid) return;
    const m = { state: kind, at: iso(), world }, repeat = prev && prev.state === kind && (prev.world || null) === world && markAge(prev, now()) < 15;
    const marks = Object.assign({}, pl.marks, { [spotId]: m });
    let occ = null, occupancy = pl.occupancy;
    if (!repeat) {
      const cur = pl.occupancy[spotId] || { counts: {} }, key = occKey(world, new Date(m.at).getUTCHours()), counts = Object.assign({}, cur.counts), c = (counts[key] || [0, 0]).slice();
      c[kind === "free" ? 0 : 1]++;
      counts[key] = c;
      occ = { counts };
      occupancy = Object.assign({}, pl.occupancy, { [spotId]: occ });
    }
    state.planner = Object.assign({}, pl, { marks, occupancy });
    act.setMark(pid, spotId, m, occ);
    changed();
  }
  // A creature's entry: a patch on top of what's stored, with empty fields dropped; numsAt moves when typed numbers
  // change, and an entry left empty is deleted. Shown at once; on failure the old entry comes back with a notice.
  function saveEntry(slug, patch) {
    const pid = state.pid, c = catalog.bySlug[slug];
    if (!act || !pid || !c) return;
    const prev = state.entries[slug] || null, next = Object.assign({}, prev || {}, patch);
    delete next.updatedAt;
    Object.keys(next).forEach((k) => { if (next[k] == null || next[k] === "" || next[k] === false) delete next[k]; });
    const bare = (r) => { const o = Object.assign({}, r); delete o.updatedAt; return JSON.stringify(o); };
    if (bare(next) === bare(prev || {})) return;
    const t = iso();
    if (NUM_FIELDS.some((k) => k in patch && patch[k] !== (prev || {})[k])) next.numsAt = t;
    if (next.kph == null && next.xph == null && next.pph == null) delete next.numsAt;
    const empty = !Object.keys(next).length;
    if (!empty) next.updatedAt = t;
    const entries = Object.assign({}, state.entries);
    if (empty) delete entries[slug]; else entries[slug] = next;
    state.entries = entries;
    act.setEntry(pid, slug, empty ? null : Object.assign({ name: c.name }, next), () => {
      const back = Object.assign({}, state.entries);
      if (prev) back[slug] = prev; else delete back[slug];
      state.entries = back;
      state.notice = t("Couldn’t save that change. Try again in a moment.");
      changed();
    });
    changed();
  }
  // Adds a creature to the Preferred or Unwanted list (taking it off the other one) or takes it off.
  function setSlot(slug, which, on) {
    if (!profile() || !catalog.bySlug[slug]) return;
    const sl = model().slots(), other = which === "preferred" ? "unwanted" : "preferred", next = { preferred: sl.preferred.slice(), unwanted: sl.unwanted.slice() };
    if (!on) next[which] = next[which].filter((x) => x !== slug);
    else {
      if (next[which].indexOf(slug) !== -1) return;
      if (next[which].length >= SLOTS.max) { state.notice = which === "preferred" ? t("Your Preferred list is full. Remove one first.") : t("Your Unwanted list is full. Remove one first."); changed(); return; }
      next[other] = next[other].filter((x) => x !== slug);
      next[which].push(slug);
    }
    updateCharacter({ slots: next });
  }
  // Today's boosts, with a stale boosted creature (from an earlier server day) dropped on write.
  const todayPrey = () => ((state.planner.state.today || {}).prey || []).map((q) => Object.assign({}, q));
  function saveToday(patch) {
    const t = Object.assign({ boosted: null, boostedDay: null, prey: [], event: 0 }, state.planner.state.today);
    if (t.boostedDay !== serverDay(now())) { t.boosted = null; t.boostedDay = null; }
    actions.savePlanner({ today: Object.assign(t, patch) });
  }
  // A Challenging creature's reward on Master, as the game shows it, teaches that creature's rate per kill.
  function learnReward(diff, o) {
    const c = o && o.slug && catalog.bySlug[o.slug], p = profile();
    if (!c || !p || !isChallengingMaster(diff, c) || !(o.exp > 0) || !(o.kills > 0)) return;
    const next = learnChallenging(p.chalRates && typeof p.chalRates === "object" ? p.chalRates : {}, c, { kills: o.kills, exp: o.exp, kind: o.kind, elite: !!o.elite, level: Number(p.level) || null, at: iso() });
    if (next) updateCharacter({ chalRates: next });
  }

  const actions = {
    // Characters. A new character starts with the Exp goal and every source on; its name is optional.
    addCharacter({ vocation, level, name }) {
      if (!act) return null;
      const body = { vocation: VOCATIONS.indexOf(vocation) !== -1 ? vocation : VOCATIONS[0], level: Number(level) > 0 ? Math.floor(Number(level)) : null,
        bestiaryBonus: 0, createdAt: iso() };
      Object.assign(body, goalPatch(PRESETS.exp), sourcesPatch(SOURCE_PRESETS.everything));
      if (name && String(name).trim()) body.name = String(name).trim().slice(0, 40);
      let id = null;
      id = act.createProfile(body, () => { delete pendingNew[id]; }, () => { delete pendingNew[id]; state.notice = t("Couldn’t add the character. Try again in a moment."); changed(); });
      pendingNew[id] = true;
      state.profiles = Object.assign({}, state.profiles, { [id]: body });
      state.order = state.order.concat([id]);
      actions.switchCharacter(id);
      // First run asks no difficulty: a character below Master's level starts at the hardest one its level allows.
      const best = bestAllowed(body.level);
      if (best !== "master") { saveBounty({ difficulty: best }); saveWeekly({ difficulty: best }); }
      return id;
    },
    switchCharacter(id) {
      if (!state.profiles[id] || id === state.pid) return;
      state.pid = id;
      prefs.set(PREF.profile, id);
      watchCharacter(id);
      changed();
    },
    updateCharacter,
    // Deletes the active character and what's only its own; the hunts it logged stay, shared with the others.
    deleteCharacter() {
      const gone = state.pid;
      if (!act || !gone) return;
      act.deleteCharacter(gone, Object.keys(state.entries));
      const profiles = Object.assign({}, state.profiles);
      delete profiles[gone];
      state.profiles = profiles;
      state.order = state.order.filter((x) => x !== gone);
      state.pid = null;
      if (state.order[0]) actions.switchCharacter(state.order[0]); else { watchCharacter(null); changed(); }
    },
    setSources(s) { updateCharacter(sourcesPatch(s)); },
    // Which of the shared hunts count for the character: those logged as another vocation too, and how near its level
    // (percent; 0 is any level).
    setOtherVocationHunts(on) { updateCharacter({ otherVocationHunts: !!on }); },
    setLevelWindow(w) { w = Number(w); if (LEVEL_WINDOWS.indexOf(w) !== -1) updateCharacter({ levelWindow: w }); },
    // Goal mix: weights 0-5 each, or a preset by id.
    setWeights(w) { updateCharacter(goalPatch(readWeights(w))); },
    applyPreset(id) { if (PRESETS[id]) updateCharacter(goalPatch(PRESETS[id])); },
    setWorld(world) { const s = readSettings(profile(), state.planner.state); updateCharacter({ settings: { world: String(world || "").trim().slice(0, 30) || null, takenMinutes: s.takenMinutes } }); },
    setTakenMinutes(m) {
      if (TAKEN_MINUTES.indexOf(m) === -1) return;
      const s = readSettings(profile(), state.planner.state);
      updateCharacter({ settings: { world: s.world, takenMinutes: m } });
    },
    // Per-device preferences.
    setAdvanced(on) { state.advanced = !!on; prefs.set(PREF.advanced, on ? "1" : "0"); changed(); },
    setTheme(t) { state.theme = readTheme(t); prefs.set(PREF.theme, state.theme); changed(); },
    setLang(l) { state.lang = pickLang(l, "en"); prefs.set(PREF.lang, state.lang); setLang(state.lang); changed(); },
    clearNotice() { state.notice = ""; changed(); },
    // Backup: the file's contents, and restoring one from its text (resolves with the number of characters; rejects
    // with Error("bad") or Error("empty") for a file it can't use).
    exportBackup() { return act ? act.exportBackup({ ids: state.order.slice(), profiles: state.profiles, creatures: state.creatures, exportedAt: iso() }) : Promise.reject(new Error("not ready")); },
    restoreBackup(text) {
      let bk;
      try { bk = JSON.parse(text); } catch (e) { return Promise.reject(new Error("bad")); }
      try { return act.restoreBackup(bk, iso()).then(() => Object.keys(bk.characters).length); } catch (e) { return Promise.reject(e); }
    },
    // Creatures: Avoid (the entry's rating X), the in-game lists, bestiary and Echo Warden done, notes, and in Advanced
    // typed numbers, a pinned spot and the level the creature is usable from (shared, per vocation).
    setAvoid(slug, on) { const r = (state.entries[slug] || {}).rating; saveEntry(slug, { rating: on ? "X" : r === "X" ? null : r }); },
    setPreferred(slug, on) { setSlot(slug, "preferred", on); },
    setUnwanted(slug, on) { setSlot(slug, "unwanted", on); },
    // Switching it back off drops a typed kill count that had reached the total.
    setBestiaryDone(slug, on) {
      const c = catalog.bySlug[slug], k = (state.entries[slug] || {}).bestiaryKills, full = !on && c && k >= bestiaryOf(c).kills;
      saveEntry(slug, Object.assign({ bestiaryDone: !!on }, full ? { bestiaryKills: null, bestiaryKillsAt: null } : {}));
    },
    // The creature's bestiary kill count as the game shows it (typed; empty clears it). Reaching the class's total marks
    // the bestiary finished; a lower count marks it unfinished. Nothing changes when it isn't a whole number.
    setBestiaryKills(slug, text) {
      const c = catalog.bySlug[slug], raw = String(text == null ? "" : text).trim().replace(/[.,\s]/g, "");
      if (!c) return;
      if (raw === "") { saveEntry(slug, { bestiaryKills: null, bestiaryKillsAt: null }); return; }
      if (!/^\d{1,6}$/.test(raw)) return;
      const total = bestiaryOf(c).kills, n = Math.min(total, Number(raw));
      if (n === (state.entries[slug] || {}).bestiaryKills) return;
      saveEntry(slug, { bestiaryKills: n, bestiaryKillsAt: iso(), bestiaryDone: n >= total });
    },
    setWardenDone(slug, on) { saveEntry(slug, { wardenDone: !!on }); },
    setNotes(slug, text) { saveEntry(slug, { notes: String(text || "").trim().slice(0, 2000) }); },
    // nums: {kph?, xph?, pph?} as typed ("1.2kk", "" to clear). Returns false (and writes nothing) if one isn't a number.
    setCreatureNumbers(slug, nums) {
      const patch = {};
      for (const k of NUM_FIELDS) {
        if (!(k in nums)) continue;
        const v = parseNum(nums[k] == null ? "" : nums[k]);
        if (Number.isNaN(v) || (k !== "pph" && v != null && v < 0)) return false;
        patch[k] = v;
      }
      saveEntry(slug, patch);
      return true;
    },
    pinSpot(slug, spot) { saveEntry(slug, { pinSpot: spot || null }); },
    setMinLevel(slug, level) {
      const c = catalog.bySlug[slug], p = profile();
      if (!act || !c || !p) return;
      const voc = p.vocation || VOCATIONS[0], n = parseInt(level, 10), ml = Object.assign({}, (state.creatures[slug] || {}).minLevel);
      if (n > 0 && n < 5000) ml[voc] = n; else delete ml[voc];
      const empty = !Object.keys(ml).length, creatures = Object.assign({}, state.creatures);
      if (empty) delete creatures[slug]; else creatures[slug] = { name: c.name, minLevel: ml };
      state.creatures = creatures;
      act.setCreatureSettings(slug, empty ? null : { name: c.name, minLevel: ml }, () => { state.notice = t("Couldn’t save the level. Try again in a moment."); changed(); });
      changed();
    },
    // The bounty (planner state `bounty`; reroll tokens also kept in step in the profile's reroll.left for older builds).
    // A difficulty the character's level doesn't allow (LEVEL_REQ) isn't saved.
    setDifficulty(d) { if (TASK[d] && !difficultyLock(d, (profile() || {}).level)) saveBounty({ difficulty: d }); },
    setTokens(n) {
      n = Math.max(0, Math.min(model().tokenCap(), Math.floor(Number(n)) || 0));
      saveBounty({ tokens: n });
      updateCharacter({ reroll: Object.assign({}, (profile() || {}).reroll, { left: n }) });
    },
    // Offer i ({creature name or slug, kills, kind, exp}); a creature name is matched to the catalog.
    setOffer(i, patch) {
      const b = model().bounty(), offers = b.offers.map((o) => Object.assign({}, o)), o = offers[i];
      if (!o) return;
      if ("name" in patch) { const c = catalog.byName[norm(patch.name || "")]; o.slug = c ? c.slug : null; }
      if ("slug" in patch) o.slug = catalog.bySlug[patch.slug] ? patch.slug : null;
      if ("kills" in patch) o.kills = Number(patch.kills) > 0 ? Math.min(100000, Math.floor(Number(patch.kills))) : null;
      if ("kind" in patch && OFFER_KINDS.indexOf(patch.kind) !== -1) o.kind = patch.kind;
      if ("exp" in patch) o.exp = Number(patch.exp) > 0 ? Number(patch.exp) : null;
      if ("elite" in patch) o.elite = patch.elite === true;
      saveBounty({ offers });
      learnReward(b.difficulty, o);
    },
    // Offer i was picked in game: the board is logged (in every mode, with the pick) when all three offers are typed,
    // and the offer becomes the active bounty with all its kills left; the other two are gone.
    pickOffer(i) {
      const b = model().bounty(), o = b.offers[i];
      if (!o || !o.slug) return;
      logOffers(i);
      saveBounty({ mode: "active", active: { slug: o.slug, kills: o.kills, killsLeft: o.kills, kind: o.kind, exp: o.exp, elite: !!o.elite, since: iso() }, offers: [blankOffer(), blankOffer(), blankOffer()] });
    },
    // The active bounty's fields, kills left included (never more than its kills).
    setActive(patch) {
      const b = model().bounty();
      if (!b.active) return;
      const a = Object.assign({}, b.active);
      if ("name" in patch) { const c = catalog.byName[norm(patch.name || "")]; if (c) a.slug = c.slug; }
      if ("kills" in patch) a.kills = Number(patch.kills) > 0 ? Math.min(100000, Math.floor(Number(patch.kills))) : null;
      if ("killsLeft" in patch) a.killsLeft = Number(patch.killsLeft) >= 0 && patch.killsLeft !== "" ? Math.floor(Number(patch.killsLeft)) : a.kills;
      if (a.kills != null && a.killsLeft != null) a.killsLeft = Math.min(a.killsLeft, a.kills);
      if ("kind" in patch && OFFER_KINDS.indexOf(patch.kind) !== -1) a.kind = patch.kind;
      if ("exp" in patch) a.exp = Number(patch.exp) > 0 ? Number(patch.exp) : null;
      // Fixed in game once the task starts; editable here to correct a mistyped one.
      if ("elite" in patch) a.elite = patch.elite === true;
      saveBounty({ active: a });
      learnReward(b.difficulty, a);
    },
    // Finished it: +1 token (at most the character's cap), the bounty clears, back to choosing offers.
    finishedBounty() { const b = model().bounty(); endBounty(b.assumed ? null : Math.min(model().tokenCap(), b.tokens + 1)); },
    // Rerolled: a fully typed board is logged first (in every mode), then −1 token, and offers and any active bounty clear.
    rerolled() { logOffers(-1); const b = model().bounty(); endBounty(b.assumed ? null : Math.max(0, b.tokens - 1)); },
    // At 0 tokens the player says they really have none (the daily one claimed too): the Plan's check stays away until
    // the next server save.
    confirmNoTokens() { saveBounty({ zeroChecked: serverDay(now()) }); },
    // Silver and Gold (Advanced mode). Log this board, for a board not picked or rerolled here (those log themselves).
    logBoard() { logOffers(-1); },
    // The character's own odds in percent ({silver, gold}, either one typed; the other stays as the plan has it, to one
    // decimal). They then win over the log until Follow my log.
    // Nothing changes when a value isn't a number or the two add up to more than 100.
    setOfferOdds(patch) {
      const now0 = model().offerOdds(), next = { silver: Math.round(now0.odds.silver * 10) / 10, gold: Math.round(now0.odds.gold * 10) / 10 };
      if (now0.odds.platinum != null || "platinum" in patch) next.platinum = Math.round((now0.odds.platinum || 0) * 10) / 10;
      ["silver", "gold", "platinum"].forEach((k) => {
        if (!(k in patch)) return;
        const raw = String(patch[k]).trim().replace("%", "").replace(",", "."), n = Number(raw);
        if (raw !== "" && n >= 0) next[k] = Math.round(n * 10) / 10;
      });
      if (readOfferOdds(next) && (!now0.typed || next.silver !== now0.odds.silver || next.gold !== now0.odds.gold || (next.platinum || 0) !== (now0.odds.platinum || 0))) updateCharacter({ offerOdds: next });
    },
    // Typed odds cleared: the plan follows the log again (the guess blended with the logged offers).
    followLoggedOdds() { updateCharacter({ offerOdds: null }); },
    // The Bounty Talisman's bonuses as the game shows them, in percent ({loot}, {bestiary}, {damage} or {leech}, typed;
    // empty is 0, no Talisman). Written as talisman {loot, bestiary, damage, leech} with bestiaryBonus kept in step,
    // so older builds still read the bestiary bonus. Nothing changes when a value isn't a number in range.
    setTalisman(patch) {
      const cur = readTalisman(profile() || {}), next = Object.assign({}, cur);
      let ok = false;
      Object.keys(TALISMAN).forEach((k) => {
        if (!(k in patch)) return;
        const raw = String(patch[k] == null ? "" : patch[k]).trim().replace("%", "").replace(",", "."), n = raw === "" ? 0 : Number(raw);
        if (n >= 0 && n <= TALISMAN[k].max) { next[k] = Math.round(n * 100) / 100; ok = true; }
      });
      if (ok && Object.keys(TALISMAN).some((k) => next[k] !== cur[k])) updateCharacter({ talisman: next, bestiaryBonus: next.bestiary });
    },
    // The Elite Bounty Points shop's upgrades the character bought (weeklyTalisman, doubleTokenCap), stored as
    // bountyUpgrades. Turning the token cap off leaves the stored tokens; the model reads them as at most 10.
    setBountyUpgrade(key, on) {
      const cur = readBountyUpgrades(profile() || {});
      if (!(key in cur) || cur[key] === !!on) return;
      updateCharacter({ bountyUpgrades: Object.assign({}, cur, { [key]: !!on }) });
    },
    // Compare Elite: the plan values each board offer with and without Elite and says which to pick.
    setCompareElite(on) { if (readCompareElite(profile() || {}) !== !!on) updateCharacter({ compareElite: !!on }); },
    // The Elite Bounty Points balance as the game shows it; empty clears it. Nothing changes for a value out of range.
    setEbp(v) {
      const raw = String(v == null ? "" : v).trim().replace(/[.,\s]/g, ""), n = raw === "" ? null : Number(raw);
      if (n != null && !(Number.isInteger(n) && n >= 0 && n <= EBP_MAX)) return;
      if (n !== readEbp(profile() || {})) updateCharacter({ ebp: n });
    },
    // Plan: Free and Taken marks (each counted once per 15 minutes toward how often the spot is free), Hunting now.
    markTaken(spotId) { mark(spotId, "taken"); },
    markFree(spotId) { mark(spotId, "free"); },
    startHunting(spotId) { mark(spotId, "free"); actions.savePlanner({ hunting: { spotId, at: iso() } }); },
    stopHunting() { actions.savePlanner({ hunting: null }); },
    // A spot the character can't go to (no access quest, say): out of its plan and its creatures' numbers until allowed again.
    setSpotAccess(spotId, canGo) {
      const next = Object.assign({}, state.planner.state.noAccess);
      if (canGo) delete next[spotId]; else next[spotId] = true;
      actions.savePlanner({ noAccess: next });
    },
    // A spot where killing faster adds nothing for the character (respawn is the limit): damage bonuses count for nothing there.
    setRespawnLimit(spotId, limited) {
      const next = Object.assign({}, state.planner.state.respawnLimit);
      if (limited) next[spotId] = true; else delete next[spotId];
      actions.savePlanner({ respawnLimit: next });
    },
    // The character's own travel time to a spot in minutes (1 to 600; anything else clears it). It comes out of the
    // hunting time when a session length is set.
    setTravel(spotId, minutes) {
      const next = Object.assign({}, state.planner.state.travel), m = Math.round(Number(String(minutes == null ? "" : minutes).trim()));
      if (m >= 1 && m <= 600) next[spotId] = m; else delete next[spotId];
      actions.savePlanner({ travel: next });
    },
    // Time: a session length in hours, or null for no limit.
    setFixedHours(h) { actions.savePlanner({ fixedHours: Number(h) > 0 ? Number(h) : null }); },
    // Today's boosts: they count only on the server day they were set.
    setBoosted(name) {
      const c = catalog.byName[norm(name || "")];
      saveToday({ boosted: c ? c.slug : null, boostedDay: serverDay(now()) });
    },
    setPrey(i, patch) {
      const prey = todayPrey(), q = Object.assign({ slug: null, kind: "xp", pct: PREY.xp.lo }, prey[i] || {});
      if ("name" in patch) { const c = catalog.byName[norm(patch.name || "")]; q.slug = c ? c.slug : null; }
      if ("kind" in patch && PREY[patch.kind]) { q.kind = patch.kind; q.pct = Math.min(PREY[q.kind].hi, Math.max(PREY[q.kind].lo, q.pct)); }
      if ("pct" in patch) q.pct = Math.min(PREY[q.kind].hi, Math.max(PREY[q.kind].lo, Number(patch.pct) || PREY[q.kind].lo));
      prey[i] = q;
      saveToday({ prey: prey.slice(0, PREY_SLOTS) });
    },
    addPrey() { const prey = todayPrey(); if (prey.length < PREY_SLOTS) saveToday({ prey: prey.concat([{ slug: null, kind: "xp", pct: PREY.xp.lo }]) }); },
    removePrey(i) { const prey = todayPrey(); prey.splice(i, 1); saveToday({ prey }); },
    setEvent(pct) { saveToday({ event: Math.max(0, Math.min(100, Number(pct) || 0)) }); },
    // Weekly kill tasks (profile weeklyTasks; the old weekly is left as it was).
    setWeeklyDifficulty(d) { if (TASK[d] && !difficultyLock(d, (profile() || {}).level)) saveWeekly({ difficulty: d }); },
    setWeeklySlots(n) { if (WEEKLY_SLOTS.indexOf(n) !== -1) saveWeekly({ slots: n }); },
    setWeeklyTask(i, patch) {
      const tasks = weeklyNow().tasks.map((t) => Object.assign({}, t));
      while (tasks.length <= i) tasks.push({ slug: null, name: null, killsLeft: null, done: false });
      const t = tasks[i];
      if ("name" in patch) { const c = catalog.byName[norm(patch.name || "")]; t.slug = c ? c.slug : null; t.name = c ? null : String(patch.name || "").trim().slice(0, 60) || null; }
      if ("killsLeft" in patch) t.killsLeft = patch.killsLeft === "" || patch.killsLeft == null ? null : Math.max(0, Math.min(100000, Math.floor(Number(patch.killsLeft)) || 0));
      saveWeekly({ tasks });
    },
    setWeeklyDone(i, on) {
      const tasks = weeklyNow().tasks.map((t) => Object.assign({}, t));
      if (!tasks[i]) return;
      tasks[i].done = !!on;
      saveWeekly({ tasks });
    },
    // The Any Creature task: {killsLeft} as typed ("" clears it) and/or {done}.
    setWeeklyAny(patch) {
      const any = Object.assign({}, weeklyNow().any);
      if ("killsLeft" in patch) any.killsLeft = patch.killsLeft === "" || patch.killsLeft == null ? null : Math.max(0, Math.min(100000, Math.floor(Number(patch.killsLeft)) || 0));
      if ("done" in patch) any.done = !!patch.done;
      saveWeekly({ any });
    },
    // A new week: the rows clear (difficulty and slots stay).
    startNewWeek() { saveWeekly({ weekStart: weekKey(new Date(now())), exp: null, tasks: [], any: { killsLeft: null, done: false } }); },
    // Logging a clean hunt. preview: parseSession's result. spot: {id} (a known spot) or {name, parentId, note} (a new
    // spot, or a variation of parentId). raidsBy: Echo Raids per creature (advanced). Saves the hunt to the shared
    // hunts at that spot (and the new spot first), with the character's vocation and level and who logged it; Hunting
    // now ends. boosts: the loot bonuses on during it (logView's boosts.value), stored on every new hunt (none on are
    // recorded as none), the Talisman only on a hunt on the bounty. elite: the hunt's bounty task was Elite (stored only on a
    // hunt on the bounty; the active bounty's setting when not given). Returns the hunt's id, or null when there's nothing to save.
    saveHunt({ preview, spot, raidsBy, boosts, elite }) {
      const pid = state.pid, p = profile();
      if (!act || !pid || !p || !preview || !preview.hours || !preview.kills || !preview.kills.length) return null;
      let spotId = spot && spot.id, name;
      if (!spotId) {
        name = String((spot && spot.name) || "").trim().slice(0, 60);
        if (!name) return null;
        spotId = newSpotId(name);
        const doc = { name, parentId: spot.parentId || null, note: String(spot.note || "").trim().slice(0, 200) || null, createdAt: iso() };
        state.userSpots = Object.assign({}, state.userSpots, { [spotId]: doc });
        act.saveSpot(spotId, doc);
      } else {
        const sp = model().spotIndex().spots[spotId];
        name = sp ? sp.name : spotId;
      }
      const b = model().bounty(), task = b.mode === "active" && b.active && preview.kills.some((k) => k.slug === b.active.slug) ? b.active.slug : null;
      const body = { spot: name, spotId, task, start: preview.start || null, end: preview.end || iso().slice(0, 19), hours: Math.round(preview.hours * 10000) / 10000,
        rawXp: preview.rawXp != null ? preview.rawXp : null, xp: preview.xp != null ? preview.xp : null, loot: preview.loot != null ? preview.loot : null,
        supplies: preview.supplies != null ? preview.supplies : null, balance: preview.balance != null ? preview.balance : null,
        damage: preview.damage != null ? preview.damage : null, healing: preview.healing != null ? preview.healing : null,
        kills: preview.kills.map((k) => (k.slug ? { slug: k.slug, name: k.name, count: k.count } : { name: k.name, count: k.count })), level: Number(p.level) || null, vocation: p.vocation || VOCATIONS[0],
        by: { pid, name: p.name ? String(p.name).trim().slice(0, 40) : null }, boosts: huntBoosts(boosts, task, model().talismanWeekly(preview.kills)), createdAt: iso() };
      if (task && (elite == null ? b.active.elite : elite === true)) body.elite = true;
      const raids = {};
      Object.keys(raidsBy || {}).forEach((k) => { const n = parseInt(raidsBy[k], 10); if (n >= 0 && n < 1000) raids[k] = n; });
      if (Object.keys(raids).length) body.raidsBy = raids;
      const id = act.newHuntId();
      state.hunts = state.hunts.concat([readHunt(id, body)]);
      act.saveHunt(id, body, () => { state.hunts = state.hunts.filter((x) => x.id !== id); state.notice = t("Couldn’t save the hunt. Try again in a moment."); changed(); });
      if (readHunting(state.planner.state)) actions.savePlanner({ hunting: null }); else changed();
      return id;
    },
    deleteSession(id) {
      if (!act) return;
      state.hunts = state.hunts.filter((x) => x.id !== id);
      act.deleteHunt(id, () => { state.notice = t("Couldn’t delete that hunt."); changed(); });
      changed();
    },
    // A saved hunt's vocation, level (a number, or "" for none), spot (a spot id) and loot bonuses (boosts, only when
    // changed: a hunt logged before they were recorded keeps reading as including the Talisman until then) and whether its
    // bounty task was Elite (elite, only on a hunt on a bounty), as corrected on the Log screen.
    editHunt(id, patch) {
      const x = state.hunts.filter((y) => y.id === id)[0];
      if (!act || !x) return;
      const body = Object.assign({}, x);
      delete body.id;
      if ("vocation" in patch && VOCATIONS.indexOf(patch.vocation) !== -1) body.vocation = patch.vocation;
      if ("level" in patch) { const n = parseInt(patch.level, 10); body.level = n > 0 && n < 10000 ? n : null; }
      if ("spotId" in patch && patch.spotId) {
        const sp = model().spotIndex().spots[patch.spotId];
        if (sp) { body.spotId = sp.id; body.spot = sp.name; }
      }
      if ("boosts" in patch && patch.boosts) body.boosts = huntBoosts(patch.boosts, body.task, (x.boosts && x.boosts.talismanOn) || []);
      if ("elite" in patch) { if (patch.elite === true && body.task) body.elite = true; else delete body.elite; }
      const prev = state.hunts;
      state.hunts = state.hunts.map((y) => (y.id === id ? readHunt(id, body) : y));
      act.saveHunt(id, body, () => { state.hunts = prev; state.notice = t("Couldn’t save that change. Try again in a moment."); changed(); });
      changed();
    },
    // Echo Raid counts per creature on a logged hunt (advanced).
    setSessionRaids(id, raidsBy) {
      const x = state.hunts.filter((y) => y.id === id)[0];
      if (!act || !x) return;
      const raids = {};
      Object.keys(raidsBy || {}).forEach((k) => { const n = parseInt(raidsBy[k], 10); if (n >= 0 && n < 1000) raids[k] = n; });
      const body = Object.assign({}, x, { raidsBy: raids });
      delete body.id; delete body.raids;
      state.hunts = state.hunts.map((y) => (y.id === id ? Object.assign({ id }, body) : y));
      act.saveHunt(id, body);
      changed();
    },
    // The spots made for logged hunts (shared): rename, or delete with the hunts logged there, by any character.
    renameSpot(id, name) {
      const sp = state.userSpots[id];
      name = String(name || "").trim().slice(0, 60);
      if (!act || !sp || !name) return;
      const doc = Object.assign({}, sp, { name });
      state.userSpots = Object.assign({}, state.userSpots, { [id]: doc });
      act.saveSpot(id, doc);
      changed();
    },
    deleteSpot(id) {
      if (!act || !state.userSpots[id]) return;
      state.hunts.filter((x) => x.spotId === id).forEach((x) => act.deleteHunt(x.id));
      // Its variations stay, as spots of their own.
      state.hunts = state.hunts.filter((x) => x.spotId !== id);
      const spots = Object.assign({}, state.userSpots);
      delete spots[id];
      Object.keys(spots).forEach((k) => { if (spots[k].parentId === id) { spots[k] = Object.assign({}, spots[k], { parentId: null }); act.saveSpot(k, spots[k]); } });
      state.userSpots = spots;
      act.deleteSpot(id);
      changed();
    },
    // Planner documents.
    savePlanner(patch) {
      const pid = state.pid;
      if (!act || !pid) return;
      state.planner = Object.assign({}, state.planner, { state: Object.assign({}, state.planner.state, patch) });
      plPending++;
      act.savePlannerState(pid, JSON.parse(JSON.stringify(state.planner.state)), () => { state.notice = t("Couldn’t save that change. Try again in a moment."); changed(); })
        .then(() => { plPending--; });
      changed();
    },
  };

  // The active character's model (app/model.js), rebuilt after each change; its tiers are for Master tasks. modelFor
  // gives one whose tiers are for another difficulty (or "all"), for the Creatures screen.
  const modelState = (difficulty) => ({ t: translator(), catalog, reference: data.reference, profile: profile() || {}, pid: state.pid, sessions: state.hunts, entries: state.entries, advanced: state.advanced,
    difficulty, creatures: state.creatures, planner: state.planner, spotMeta: {}, expTable: data.expTable, hpTable: data.hpTable, userSpots: state.userSpots });
  function model() {
    if (!cachedModel) cachedModel = makeModel(modelState("master"), null, now(), { planCache });
    return cachedModel;
  }
  function modelFor(diff) {
    if (diff === "master") return model();
    if (!diffModels[diff]) diffModels[diff] = makeModel(modelState(diff), null, now(), { planCache });
    return diffModels[diff];
  }

  // Whether this viewer may edit (the Claude host says; browser storage always may).
  function setCanWrite(v) { state.canWrite = !!v; changed(); }

  return { state, catalog, actions, model, modelFor, connect, setCanWrite, profile, subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); } };
}
