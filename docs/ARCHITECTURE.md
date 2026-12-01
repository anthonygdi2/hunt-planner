# Architecture

Status: target design, agreed October 26, 2026. `docs/RESTRUCTURE_PLAN.md` says how we get here from the current code; `docs/design/` is the UI spec. When this file and the code disagree after the restructure is done, fix one of them in the same commit.

## Why it's shaped like this

The app grew as one 14,000-line HTML file where every function could read and write every variable. That made it fast to build and hard to change: a fix in one place could quietly move numbers somewhere else. The structure below splits it into primitives, each with one job, a small explicit interface, and no hidden inputs, arranged in layers that only depend downward. The aim is that a person can understand, test and change one piece without holding the whole app in their head.

## Layers

```
src/
  data/     facts: creatures.json, reference.json, creature-exp.json, rules.js, index.js
  core/     pure logic: numbers in, numbers out
  store/    saving and loading: db adapters, document shapes, migrations, backups
  app/      one state object, the compute pipeline, actions, view models
  ui/       tokens.css, components, screens
  main.js   boot: picks a db adapter, starts the app, mounts the UI
  index.html  shell: markup root, fonts, the bundled script
tools/      build, assemble, reference data pipeline
tests/      unit (core, store, app), golden, ui
```

**The dependency rule.** Imports only point down this list: `ui → app → core → data`, and `app → store`. In particular:

- `core` imports only `core` and `data`. It never touches `document`, `window`, `localStorage`, timers, the db, or the current date. "Now" is a parameter.
- `store` imports only `store` and `data`. It knows document shapes, not game math.
- `app` is the only layer that knows both `store` and `core`.
- `ui` never imports `store` or `core` directly: it reads view models and calls actions from `app`. Small pure formatting helpers (`core/text.js`) are the one exception.

A test (`tests/layers.test.js`) checks imports and forbidden globals per folder, so the rule can't erode.

**What "pure" means here.** Same inputs, same outputs, nothing else changed. A core function takes everything it needs as arguments (character, sessions, reference hunts, settings, now) and returns a new value. It doesn't read module-level state that changes at runtime and doesn't mutate its inputs. Constants from `data/` are fine.

## Data flow

```
 db (Claude artifact db or localStorage)
   │  store: read + normalize + migrate
   ▼
 app/state ──► app/compute (core pipeline) ──► derived ──► app/views ──► ui renders
   ▲                                                                          │
   └──────────── app/actions (validate, write through store) ◄──────── user ──┘
```

1. `store` subscribes to documents and hands `app/state` normalized, migrated values.
2. Any state change marks `derived` stale. `app/compute` runs the core pipeline once and caches the result.
3. `app/views` turns `state + derived` into one plain object per screen (a view model).
4. `ui` renders a view model and wires user input to actions. It holds no game state of its own, only UI state (which editor is open, scroll, focus).
5. An action validates its input, writes through `store`, and updates `state` optimistically.

## Data (`src/data/`)

| File | What | Source, license | Written by |
|---|---|---|---|
| `creatures.json` | 730 creatures: name, bestiary class, task-pool bitmask, wiki title, rare flag | TibiaWiki, CC BY-SA | by hand, rarely |
| `reference.json` | reference hunts per spot and vocation | Kusnier's videos via TibiaPal (with his permission) | `tools/reference/generate.js` |
| `creature-exp.json` | base exp per creature | TibiaWiki, CC BY-SA | `generate.js --exp` |
| `rules.js` | game facts: pools, task sizes, bounty points, reward per kill, Silver/Gold multipliers, bestiary thresholds and charm points, Echo Warden points and raid rates, weekly exp formula and caps, token cap, Prey and event bonuses | each value commented with its source | by hand |
| `index.js` | `DATA`, `REFERENCE`, `PL_EXP` for the bundle: each is a `__BTL_DATA__("<file>")` call that `tools/assemble.js` replaces with the file's contents (or a test's fixture). Only works in the bundle; Node code and tests read the JSON or take data as parameters | | |

`rules.js` is the only place a game number lives, frozen, with names in the vocabulary of this document (`TASK[d].minKills`, `BESTIARY[c].charmPoints`, `RAID.wardenShare`, `weeklyExpFormula(level)`, ...). UI constants (tier colors, labels) and the app's own model parameters (calibration clamps, the reroll discount rate, default session lengths) do not belong here.

## Core primitives (`src/core/`)

Each module lists its job, its main functions, and what it replaces in the old code. Signatures are the contract; internal helpers are free to change.

| Module | Job | Main functions (inputs → output) | Old code |
|---|---|---|---|
| `text.js` | names, slugs, number parsing and formatting | `norm`, `slugify`, `parseNum`, `toInt`, `fmtBig`, `fmtSmall`, `fmtField`, `fmtHours`, `pct`, `joinAnd`, `plural` | helpers |
| `catalog.js` | creature lookup and pools | `makeCatalog(creatures) → {list, bySlug, byName, inPool(slug, diff), poolOf(diff), killKey(kill), nameKey(name)}`; `poolBits(diff)`, `creatureInPool(c, diff)`, `poolsOf(c)`, `topPool(c)` | `itemBySlug`, `itemByKey`, `poolList`, `diffButtons[].classes` |
| `session.js` | read Hunt Analyser text | `parseSession(text, catalog) → Session` (never throws); `sessionProblems(session) → string` ("" when it can be saved) | hunt sessions section |
| `rates.js` | per creature and spot rates from sessions | `deriveRates(sessions, {catalog, xpMode}) → {slug: spot numbers[]}` (choosing among them is `numbers.js`); `spotRates(sessions, catalog, keyOf, mode) → {spot: {kph, xph, pph, hours, kills}}`; `raidRate(sessions, catalog) → {p, info}`; `sessHours`, `sessionSpot`, `xpField` | `derive`, `spotRates`, `buildSpotRates`, `computeRaidRate` |
| `reference.js` | choosing and scaling reference hunts | `pickReference(reference, {vocation, level, enabled, older, team}) → {by, list, other}` (solo entries only unless team is "any"); `calibrate(sessions, picks, catalog) → {calib, calibOther, xpBoost}`; `refNums(entry, calib, other, {xpMode, xpBoost, catalog})`; `referenceSpots({picks, calib, calibOther, sessions, loggedSpots, vocation, otherOn, ...}) → [{e, n, tier, active}]`; `referenceUse(refSpots, own, entries) → {use, shadow}` | `pickRefHunts`, `refRank`, `calibrate`, `addRefSpots`, `mergeRefHunts`, `refNums` |
| `numbers.js` | one creature's working numbers and their source | `pickSpot(spots, pin, {metricFor, weights}) → {spots, best, pinned}`; `effective(entry, pick) → Numbers` with `src` own / refAdj / ref / otherAdj / other; `manualNums(entry)` | `eff`, `pickSpot`, `manualNums` |
| `rewards.js` | bounty task reward and points | `rewardPerKill(diff, creature, chalRates)`, `learnChallenging(...)`, `taskReward({diff, creature, kills, kind, exp})` | `rewardPerKill`, `chalRate`, `basePerKill`, `heldTask` (reward part) |
| `weekly.js` | weekly kill tasks | `weekStart(now)`, `weekKey(now)`, `weeklyReward(level, diff)`, `readWeekly(stored, level, now)`, `weeklyRows(weekly, sessions, catalog, now)`, `openWeeklies(weekly, rows) → [{key, rem, exp}]`, `weeklyBonus(open, spotKph, hours, selfSlug, selfKills) → exp/h`, `weeklyDifficulties(level) → {rows [{diff, exp, capped, locked, points}], best}` | weekly section, `weeklyFormula`, `computeWeekly`, `weeklyBonus` |
| `metrics.js` | per creature metrics for a goal | `metrics(creature, numbers, ctx) → {xp, profit, charm, bounty, taskHours, ...}` | `metrics`, `bestiaryOf` |
| `score.js` | goal-weighted score and tiers | `scoreList(list, metricFor, weights) → {scores, tiers}`; `presetOf(weights) → name \| "custom"`; `shares(weights)` | `scoreList`, `recompute` (tiering) |
| `reroll.js` | token model and reroll advice | `readReroll(stored)`, `kindOdds(odds)`, `loggedOdds(log)`, `poolModel(diff, {weights, pool, preferred, unwanted, metricsFor, unknown, odds, scale?})`, `commonMax(models)`, `solvePlan(model, hpd)`, `taskShape`, `rateThreshold`, `beatChance` (the plan chain's reroll cutoff is `rateThreshold`; the old board's `rerollAdvice` was removed in F9) | reroll advice section |
| `difficulty.js` | which bounty difficulty suits the goal | `compareDifficulties(models, solve, {tokens, current, active}) → {rows [{diff, known, size, enough, cost, needsToken, rate, gain}], best, free}` (pool models on one scale; a switch costs a token only while choosing) | new |
| `slots.js` | Preferred / Unwanted odds | `slotOdds(pool, slots, isGood) → {N, W, pAny, pEach, pBase, pGood, ...}`; `slotSuggestions(which, pool, taken, info, n)` | slots section (pure parts) |
| `spots.js` | the list of spots, and which shared hunts count | `spotIndex({reference, sessions, catalog, spotMeta, userSpots, skip}) → {spots, list, idOf}`; `spotNumbers(spot, ctx)`; `lensCheck(spot, lens, {level, vocation, otherOn})`; `huntCheck(hunt, spot, {vocation, level, otherVocation, window}, lens?) → "" \| "voc" \| "level" \| "window"`; `splitHunts(index, ctx, lens?) → {use, why}` | `spotIndex`, `spotNums`, `lensCheck` |
| `plan.js` | where to hunt | `todayFactor`, `heldTask`, `spotValue(spot, numbers, opts, ctx)`, `scaleSpots`, `planOffers`, `planOptions({index, offers, hours, team, inLens, valueAt, scale})`, `planChain(options, ctx) → {steps, ...}` | `spotValue`, `spotScores`, `planOffers`, `planOptions`, `planChain` |
| `occupancy.js` | Taken marks and learned odds | `markAge`, `markActive(mark, now, takenMinutes)`, `occOdds(counts, spotId, world, now)`, `orderValue`, `orderByOdds` | `markAge`, `occKey`, `occOdds`, `orderByOdds` |
| `explain.js` | the "Why?" text | `holdWhy`, `goWhy`, `partsWhy`, `rerollWhy`, `srcWhy`, `noNumsWhy`, `oddsText`, `offerLabel`, `aVoc` (F3 rewrites them for the pick mechanic) | `holdWhy`, `goWhy`, `partsWhy`, `rerollWhy`, `srcWhy` |

**Key types** (JSDoc typedefs in `core/types.js`):

- `Session` {id, spot, spotId?, start, end, hours, rawXp, xp, loot, supplies, balance, kills [{slug, count}], breaks, raidsBy, level, vocation, by {pid, name}, boosts? {boosted, prey [{slug, pct}], talisman}} (a shared hunt; `vocation`, `level` and `by` as the store reads them, null when unknown; `boosts`: the loot bonuses on during it, on hunts logged since November 14, 2026, `readBoosts`)
- `Numbers` {kph, xph, pph, cph, spot, spotId, src, samples, lowSample}
- `Spot` {id, name, parentId?, userMade, creatures [slug], entries (reference), sessions, meta {travelMin, access, team, notes}}
- `Step` {kind: "go" | "reroll" | "seeSpots", spotId, offer?, value, numbers, badges, why}
- `Weights` {xp, profit, charm, bounty}, integers 0–5

## The compute pipeline (`app/compute.js`)

Replaces `computeDerived()`, which ran steps that each wrote globals. Each stage is a core call whose output is the next stage's input:

```
catalog      = makeCatalog(DATA)                         (once)
raid         = raidRate(sessions)
picks        = pickReference(REFERENCE, character)
calibration  = calibrate(sessions, picks, catalog)
spotRates    = spotRates(sessions, catalog)
refSpots     = referenceSpots(picks, calibration)
rates        = deriveRates(sessions, {catalog, xpMode})
weekly       = weeklyShare(state.weekly, level)
numbers      = effective(slug, ...) for each creature
metrics      = metrics(creature, numbers, ...) for the chosen difficulty
scores/tiers = scoreList(pool, metrics, weights)
spots        = spotIndex(...) with spotNumbers
plan         = planChain({spots, bounty, weekly, today, time, marks, occupancy, tokens, now})
```

`compute(state, now) → derived` is a pure function of the state, so it's golden-tested as a whole (`tests/golden/expected/compute.json`, the `compute` run of the golden test) and each stage is unit-tested alone. As built (Phase E) its state is `{catalog, reference, profile, sessions, entries, advanced, difficulty}`, and it returns the globals `computeDerived` used to set plus `metrics`, `scores` and `tiers` for the difficulty's pool and `ctx(diff)`, the metrics context, for callers that need more metrics on the same state. `app/state.js` has `makeWatchers(repo)` (one normalized subscription per document type) and `mergeProfiles` (stored profiles plus this device's unsaved changes).

## Store (`src/store/`)

| Module | Job |
|---|---|
| `db.js` | the db interface (`doc`, `collection`, `limit`, `onSnapshot`, `get`, `set`, `update`, `delete`) and two adapters: `claudeDb(host)` over `host.use("db")`, `localDb(storage)` over key `btl.data.v1`. `main.js` passes `window.claude` and `window.localStorage`; tests pass fakes |
| `schema.js` | document paths, and one reader per document type (`readRecord(s)`, `readSession(s)`, `readCreatureDoc(s)`, `readPlState(v, known)`, `readMark(s)`, `readOcc(s)`, `readOfferOdds`, `readOfferLog`): takes whatever is stored, returns a valid current-shape object with defaults. Never throws on bad data |
| `migrate.js` | old shape → new shape where a shape moved between documents (see State model): `migrateHunts` copies each character's hunts and spots into the shared `hunts/` and `spots/` once, recorded in `meta/hunts`; `mergeHunts` merges a backup's hunts by id; `huntKey` / `sameHunt` say when two hunts are the same one. Pure, unit-tested (`tests/unit/migrate.test.js`). Readers in `schema.js` migrate the rest in place |
| `repo.js` | `makeRepo(db, {onDenied})`: `write(path, op, onFail)` (one queue per path, one retry when unavailable), `set`, `update`, `remove`, `newId`, `watch(col, limit, fn)`, `get`, `setDirect` (restore) |
| `backup.js` | `buildBackup`, `backupWrites` (checks, throws "bad" / "empty"), `backupHuntsMeta`, `restoreWrites`, the planner parts. Writes `version: 3` (top-level `hunts`, `spots` and `huntsMeta` next to `characters`) and restores 1, 2 and 3; restoring merges hunts by id (`mergeHunts`), then runs the migration, so version 1 and 2 files land in the shared hunts too |
| `prefs.js` | per-device preferences (`btl.*` in the storage `main.js` passes, localStorage in the page): active character, advanced mode, theme |

**Compatibility rule.** Readers accept every shape ever saved. Writers write the current shape and leave old fields they don't own in place (never delete a field on the way through), so a rollback to an older build still finds its data. Old fields are cleaned up only in a later, separate release, if ever.

## State model

Shared by every character in the same storage (the Claude artifact db, or one browser's localStorage), since November 2026:

| Area | Shape | Notes and migration from the current data |
|---|---|---|
| Hunts | `hunts/{id}`: the session shape (below), plus `vocation` and `level` (required: what it was logged at) and `by {pid, name}` (the character that logged it, for display only; it never decides whether a hunt counts), and since November 14, 2026 `boosts {boosted, prey [{slug, pct}], talisman}` (the loot bonuses on during it: the boosted creature, loot Preys, and on its bounty the logging character's Talisman loot %; stored on every new hunt, none on as none; older builds ignore it; since November 15, 2026 also `damage` and `leech`, that Talisman's damage and life leech percents when above 0, `preyDamage [{slug, pct}]` when there were damage Preys, and on the hunt itself `damage` and `healing`, the Analyser's totals) | copied once from every `profiles/{pid}/sessions/{id}` by `store/migrate.js` on connect and after a restore: vocation = the session's, else the profile's `untaggedVocation`, else its vocation; level = the session's, else the profile's. An id already taken by a different hunt becomes `{pid}-{id}`; the same hunt (same start, end and exp) is copied once. Readers use only `hunts/`, and new hunts are written only there |
| Spots | `spots/{id}` {name, parentId?, note?, createdAt} | copied the same way from `profiles/{pid}/spots/{id}`; a different spot under a taken id becomes `{pid as a slug}-{id}`, with the hunts' `spotId` and variations' `parentId` rewritten; a spot with the same name is the same spot |
| Migration record | `meta/hunts` {version: 1, at, sessions {"pid:id": hunt id or null}, spots {"pid:id": spot id}} | which old documents were copied and where to, so running the migration again (or restoring an old backup) never copies one twice and a hunt deleted later doesn't come back. Written after the copies |

The old per-character sessions and spots stay where they were (Compatibility rule): an older build still shows the hunts as they were at the migration, but not hunts logged, corrected or deleted after it. Deleting a character leaves the shared hunts, and its old copies, in place.

Per character (stored under `profiles/{pid}`; locations stay where they are today unless noted):

| Area | Shape | Notes and migration from the current data |
|---|---|---|
| Character | {name?, vocation, level, bestiaryBonus, bountyUpgrades? {weeklyTalisman, doubleTokenCap}, ebp?, compareElite?} | name optional (shown as "EK 615" until named). Since December 1, 2026 (Winter Update 2026): the Elite Bounty Points shop's upgrades, the points balance and Compare Elite, each off or empty unless stored |
| Goal | weights {xp, profit, charm, bounty, elite}, integers 0–5 (elite since December 1, 2026; missing reads as 0) | old 0–10 weights: `w > 0 ? max(1, round(w / 2)) : 0`. The preset name is derived, never stored |
| Sources | {reference, otherVocation, older}, booleans, stored as `sources` in `profiles/{pid}` with `refOff` / `refOtherOff` kept in step | from `refOff` / `refOtherOff`: reference = !refOff, otherVocation = !refOtherOff, older = true. Presets: Mine only (all off), + Reference (reference and older on), Everything (all on). New characters: Everything |
| Bounty | {difficulty, tokens (0–20, null while never set; the model caps them at the character's 10 or 20), mode: "offers" \| "active", offers [3] {slug, kills, kind (normal, silver, gold, platinum), exp?, elite}, active {slug, kills, killsLeft, kind, exp?, elite, since} \| null, zeroChecked (the server day the player confirmed having no tokens) \| null} | stored in `profiles/{pid}/planner/state` as `bounty`. From old data: tokens = `reroll.left`; offers from `board.offers` (name → slug); difficulty from planner `diff`; active from planner `held` with killsLeft = kills − done; mode = active if held, else offers |
| Weekly | {weekStart, difficulty, slots: 6 \| 9, exp?, tasks [{slug or name, killsLeft, done}]} | from `weekly`: killsLeft = kills − kills counted from sessions since reset − `extra`, computed once with the old rule at migration; slots = 9 if more than 6 tasks, else 6 |
| Today | {boosted, prey [{slug, kind, pct}], event, day} | unchanged; resets at server save |
| Time | fixedHours or null | unchanged |
| Hunting now | {spotId, at} or null | replaces the planner's `active` session (timer). An old active session migrates to Hunting now at its spot |
| Marks | `profiles/{pid}/marks/{spotId}` {state, at, world} | unchanged; expiry uses the Taken length setting |
| Occupancy | unchanged | unchanged |
| User spots | moved to the shared `spots/{id}` (above); `profiles/{pid}/spots/{id}` is the old copy | hunts have an optional `spotId`; hunts without one match spots by name and alias as today |
| Settings | {world, takenMinutes (30, 45, 60, 120; default 45)} | stored as `settings` in `profiles/{pid}`; world is read from the planner state until the profile has one (the planner state keeps its copy) |
| Advanced | xpMode, reroll {hpd, unknown}, rewardObs, offerOdds, chalRates, slots {preferred, unwanted}, ref (compare-against) | unchanged |
| Entries | `profiles/{pid}/entries/{slug}` as today | unchanged |
| Sessions | moved to the shared `hunts/{id}` (above); `profiles/{pid}/sessions/{id}` is the old copy | logging new breaks-allowed sessions is no longer offered, but existing sessions with breaks still count as they do now |
| Which hunts count | {otherVocation (`otherVocationHunts`: hunts logged as another vocation count too; off unless set), window (`levelWindow`: 0 for any level, 10, 20 or 35 percent; 20 unless set)}, in `profiles/{pid}` | a shared hunt counts for the character (core `huntCheck`) when it was logged as its vocation (or otherVocation is on), its level reaches the spot's recommended level (the lowest `levelMin` of the spot's reference entries for its vocation or "any", else of all of them; no cut-off at spots without one), and the hunt was logged within the window around the character's level. A hunt or character without a level passes the level rules. The Spots list's All vocations and Any level widen these for that list as they widen the reference spots. `untaggedVocation` (the vocation a character's hunts saved without one were logged as) is only read by the migration now, and stays in the profile |

Shared: `creatures/{slug}` {minLevel {vocation: level}}, unchanged.

Per device (localStorage): `btl.profile`, `btl.adv`, `btl.theme` ("system" default). `btl.ui` is retired.

## Actions (`app/actions.js`)

Everything the UI can change, one function each. Each validates input, writes through `store`, and returns nothing the UI must interpret. As built, `app/app.js` holds these (they update the state at once and write in the background, with a notice on failure) and `app/actions.js` holds the write paths they use.

- Character: `addCharacter({vocation, level, name?})`, `switchCharacter(id)`, `updateCharacter(patch)`, `deleteCharacter(id)`
- Goal: `setWeights(weights)`, `applyPreset(name)`
- Bounty: `setDifficulty(d)`, `setTokens(n)`, `setOffer(i, {slug, kills, kind, exp?, elite?})`, `setCompareElite(on)`, `pickOffer(i)` (offer i becomes active, killsLeft = kills, the other offers are cleared), `setActive(patch)` (including killsLeft), `finishedBounty()` (tokens +1 up to the character's cap, clear active, mode offers), `rerolled()` (tokens −1, clear offers and active, mode offers), `confirmNoTokens()` (zeroChecked = today's server day). While tokens were never set the model assumes 5 (`ASSUMED_TOKENS`, `assumed: true`); writes keep them null, and finished / rerolled leave them unset
- Today and time: `setBoosted(slug)`, `setPrey(i, prey)`, `addPrey()`, `removePrey(i)`, `setEvent(pct)`, `setFixedHours(h)`
- Sources: `setSources(presetOrSwitches)`, `setOtherVocationHunts(on)`, `setLevelWindow(0 | 10 | 20 | 35)`
- Plan: `markTaken(spotId)`, `markFree(spotId)`, `startHunting(spotId)`, `stopHunting()`
- Logging: `readHunt(text) → preview` (pure, no write), `saveHunt({preview, spot: {id} | {name, parentId?, note?}, boosts?, elite?})` (to the shared hunts, with the character's vocation, level, `by`, the loot bonuses on during it and whether its bounty was Elite), `editHunt(id, {vocation?, level?, spotId?, boosts?, elite?})`, `deleteSession(id)`, `setSessionRaids(id, raidsBy)`
- Spots: `renameSpot(id, name)`, `deleteSpot(id)` (user spots only; deletes the hunts logged there by any character)
- Creatures: `setAvoid(slug, on)`, `setPreferred(slug, on)`, `setUnwanted(slug, on)`, `setBestiaryDone(slug, on)`, `setWardenDone(slug, on)`, `setNotes(slug, text)`, `setCreatureNumbers(slug, nums)`, `pinSpot(slug, spotId)`, `setMinLevel(slug, level)`
- Weekly: `setWeeklyDifficulty(d)`, `setWeeklySlots(6 | 9)`, `setWeeklyTask(i, {slug, killsLeft})`, `setWeeklyDone(i, on)`, `startNewWeek()`
- Elite Bounty Points shop: `setBountyUpgrade(key, on)`, `setEbp(n)`
- Settings: `setWorld(name)`, `setTakenMinutes(m)`, `setTheme(t)`, `setAdvanced(on)`, `setXpMode(m)`, `setHoursPerDay(h)`, `logBoard()` (Silver/Gold/Platinum observation, Elite marked, with each offer's Preferred/Unwanted tags and the list sizes), `setOfferOdds({silver?, gold?, platinum?})`
- Backup: `exportBackup() → json`, `restoreBackup(json)`

## View models (`app/views.js`)

One function per screen, as built: `headerView`, `firstRunView`, `charactersPageView`, `planScreenView` (with `goalMixView` and `bountyView` for its editors), `spotsView(state, model, catalog, ui, now)`, `spotView(state, model, catalog, id, ui, now, advanced)`, `creaturesView(state, model, catalog, ui)` (with `slotsView` for the Preferred / Unwanted lists), `creatureView(state, model, catalog, slug, diff, ui, advanced)`, `weeklyView`, `logView(draft, model, catalog, advanced, state)` (with the saved hunts, their filters and editor, and the same-hunt warning). `ui` is the screen's own state (search, sort, toggles, drafts). Each returns plain data shaped like the screen inventory in `docs/design/INVENTORY.md` (labels, numbers already formatted, badges, flags), so the UI makes no decisions about game logic. The numbers behind them are golden-tested through `app/model.js`; the screens are tested from fixed view models (`tests/ui/screens.test.js`).

## UI (`src/ui/`)

- `tokens.css` from `docs/design/TOKENS.md`; `base.css` for elements and layout.
- `components.js`: segmented, switch, setting row, field, select, inline confirm, stepper, source badges. `dom.js`: the element builder, a re-render that keeps focus, icons. `shell.js`: header, tab bar and desktop links, hash routes (`#/spot/<id>`, `#/creature/<slug>` for the two detail pages), theme, and each screen's own UI state.
- `screens/`: plan, spots, spot, creatures, creature, weekly, log, characters, firstRun. Each exports `render(view, ui, on)` returning its element; the shell re-renders the whole screen on every state change.
- Rules from the design: no modal pop-ups; one gold primary action per screen; 44px tap targets; 16px inputs; never color alone; `aria-*` as listed in the components spec; typographic quotes and apostrophes in visible text.

## Winter Update 2026 contracts

The facts and open questions are in `docs/WINTER_2026_UPDATE.md`. Each slice writes its contract here before its code. Rule for every slice: each new setting defaults to the old behavior (no Elite, no upgrades, token cap 10, no Platinum offers), so the golden output doesn't move for a character that uses none of it.

**S1 Rules** (`src/data/rules.js`, no state, no action, no view-model fields)

- `KIND_MULT.platinum = 8`. `OFFER_KINDS` (`store/schema.js`) and the readers accept `"platinum"`; a stored Platinum offer reads as Platinum (an older build reads it as Normal).
- `ELITE {rewardMult: 2, killRateFactor: 0.75, damageTaken: 1.75, damageDealt: 0.75, points {beginner 1, adept 10, expert 30, master 60}}`; dust equals points; both × `KIND_MULT`. `rewardMult` combined with rarity and `killRateFactor` (a model default, not a game fact) are marked unverified.
- `LEVEL_REQ {beginner 0, adept 30, expert 150, master 400}` for bounty and weekly alike; `WEEKLY_MIN_LEVEL` is the same object, kept for its callers.
- `TOKEN_CAP {base: 10, doubled: 20}` and `tokenCap(doubled) → 10 | 20`. Callers that clamped to 10 take a cap: `readReroll(r, cap = 10)`, `solvePlan(model, hpd, cap = 10)` (`h` has cap + 1 entries; `contValue` reads the cap from `h.length`), `planChain` ctx `tokenCap` (default 10), the app's `setTokens` / `finishedBounty` through `model.tokenCap()` (10 until S2). `readBounty` clamps stored tokens to 20 (any cap a character can have); the model clamps to the character's cap.
- `EBP_SHOP {weeklyTalisman: 2500, doubleTokenCap: 1000, promotionPoints: 50}` and `promotionPointCost(n) → 50n² − 50n + 100` for n 1–50, else null.
- `RARITY_CAPS {silver: 75, gold: 20, platinum: 5}`: documented, not used by the model yet.
- `kindOdds(odds) → [normal, silver, gold, platinum?]`: Platinum is listed only when `odds.platinum` is above 0, so without it the model is exactly what it was. `loggedOdds` and `blendedOdds` count Platinum (`platinum` in percent; the guess has none). `model.offerOdds()` still passes Silver and Gold only (Platinum odds come in S8).

**S2 Character settings and state**

- State, per character in `profiles/{pid}`: `bountyUpgrades {weeklyTalisman, doubleTokenCap}` (booleans, false unless stored `true`) and `ebp` (the Elite Bounty Points balance as the game shows it, a whole number 0–10,000,000, or null when not typed). Readers `readBountyUpgrades(p)` and `readEbp(p)` in `store/schema.js`.
- State, the bounty (`profiles/{pid}/planner/state` `bounty`): each offer and the active task get `elite` (boolean, false unless stored `true`); `blankOffer()` has `elite: false`. `pickOffer` carries the offer's `elite` into the active task. Older builds drop `elite` on their next bounty save (they rebuild offers field by field); that only loses the flag, never a task.
- State, hunts (`hunts/{id}`): `elite: true` when the hunt's bounty creature was on an Elite task; absent otherwise (`readHunt` sets it only when stored `true`, so hunts without it read exactly as before).
- Backups carry all three as stored (the profile, planner state and hunts are copied whole), and older files restore with every field defaulted.
- Actions: `setBountyUpgrade(key, on)` (key `weeklyTalisman` or `doubleTokenCap`), `setEbp(n)` (empty clears it); `setOffer(i, {elite})` and `setActive({elite})` accept the flag; `saveHunt({..., elite})` and `editHunt(id, {elite})`.
- Model: `model.tokenCap()` is `tokenCap(bountyUpgrades.doubleTokenCap)`; `model.upgrades()` returns the upgrades and `ebp`. With the cap back at 10, tokens above it read as 10.
- View models: `charactersPageView().character.upgrades {weeklyTalisman, doubleTokenCap}` and `.ebp`; `bountyView().tokenCap` (the stepper's maximum). The switches sit with the Talisman on the character card (every mode, since they change the plan).

**S3 Offers and rewards**

- Core (`core/rewards.js`): `taskReward({diff, creature, kills, kind, exp, chalRates, elite}) → {kills, reward, points, ebp, dust}`. With `elite` the exp reward is × `ELITE.rewardMult` (after the rarity), and `ebp` = `dust` = `eliteBountyPoints(diff, kind)` = `ELITE.points[diff]` × the rarity; without it both are 0 and `reward` and `points` are what they were. Bounty points never change with Elite. A Challenging creature's reward typed from the game is used as it is (assumed to include rarity and Elite, as it includes rarity). `learnChallenging(chalRates, c, {kills, exp, kind, elite, level, at})` divides an Elite reward by `ELITE.rewardMult` too, and keeps `elite: true` on that observation.
- State: the board log (`rewardObs`) entries gain `elite: true` for an Elite offer (absent otherwise); Platinum is logged as its kind. `loggedOdds` counts every logged offer whatever its Elite flag (Elite doesn't change rarity).
- Actions: `setOffer(i, {kind: "platinum"})`, `setOffer(i, {elite})`, `setActive({kind: "platinum" | elite})` (S2's write paths).
- View models: `bountyView().kinds` lists Normal, Silver, Gold and Platinum; each offer and the active bounty get `elite`. The plan's Finish step names the Elite Bounty Points when the active task is Elite.
- Not yet: the plan's values ignore `elite` until S5 and S6 (the Elite kill rate and the choice between normal and Elite come together, so an Elite offer is never valued at double exp without its slower kills).

**S4 Level requirements**

- Core (`core/rewards.js`): `difficultyLock(diff, level) → 0 | minLevel` (the level `LEVEL_REQ` asks for when the character is below it; 0 when allowed or the level is unknown) and `bestAllowed(level) → diff` (the hardest difficulty the level allows; Master when unknown).
- State: none new. A stored difficulty above the character's level is kept and shown with its reason (a level-300 character whose bounty never had a difficulty still reads Master, so older data and the golden output don't move); nothing silently changes it.
- Actions: `setDifficulty(d)` and `setWeeklyDifficulty(d)` refuse a difficulty the character's level doesn't allow. `addCharacter` saves the new character's bounty difficulty as `bestAllowed(level)` when that isn't Master (first run asks no difficulty, so this is where it's chosen).
- View models: difficulty options (`bountyView().difficulties`, `weeklyView().difficulties`, `creaturesView().difficulties`) get `disabled` and `reason` ("Master needs level 400"), and the label says it; `bountyView().diffNote` / `weeklyView().diffNote` name the reason when the current difficulty is locked; Creatures shows one caption with the reasons. The weekly table's `locked` (core/weekly.js) uses the same `LEVEL_REQ`.

**S5 Elite in the numbers**

- Which hunts feed what. A hunt with `elite: true` is logged on an Elite task on its `task` creature. Normal numbers leave it out: `spotRates` callers (compute's spot rates, `spotNumbers`) pass `normalHunts(list)` (every hunt without `elite`), and `deriveRates(…, {elite: false})` skips an Elite hunt's task creature (its other creatures still count, as the task holder's modifiers touch only the task creature). Elite numbers use only Elite hunts: `deriveRates(…, {elite: true})` keeps only each Elite hunt's task creature, and `eliteHuntsAt(list, slug)` picks a spot's Elite hunts on that creature. Without `elite` in the options `deriveRates` counts every hunt as before.
- Core (`core/elite.js`): `eliteNums(nums, slug, {own, expTable, factor = ELITE.killRateFactor}) → nums'` turns a spot's numbers into its numbers on an Elite task on `slug`. With `own` (spotRates over the spot's Elite hunts on that creature) they're those hunts' (`elite: "own"`). Otherwise an estimate (`elite: "estimate"`): the creature's kills/h × factor, the spot's exp/h less the creature's exp share × (1 − factor) (`expShares`), other creatures unchanged, and profit untested: `pph` and `lph` null, `profitUntested: true`, `normalPph` kept. `eliteRec(rec, {own, spotKph, expTable, factor})` does the same for one creature's working numbers (`metrics()` input).
- Core (`core/plan.js`): `heldTask` passes `elite` to `taskReward` (reward × 2, `ebp`). `spotValue` takes the Elite numbers from the caller (the model swaps them in when `opts.held.elite`); its value gets `elite` ("own" | "estimate") and `profitUntested`. For an offer being chosen, untested profit is null, so with a profit weight an Elite offer isn't rated there until an Elite hunt is logged (open question 3: no default). For the active bounty (Elite is fixed, there's nothing to choose) the spot's normal profit is used and flagged untested, so the plan still works.
- Core (`core/metrics.js`): `metrics(c, rec, ctx)` with `ctx.elite`: `rec` is already Elite (`eliteRec`), and the reward is × `ELITE.rewardMult`; points unchanged.
- State: hunts' `elite` (S2). Action: `saveHunt({elite})`, `editHunt(id, {elite})` (S2). The Log screen's On during this hunt gets an Elite task switch when the hunt has the bounty creature, defaulting to the active bounty's setting; the saved hunt's editor has it too.
- Model / compute: `compute()` returns `eliteDerived` (slug → pickSpot over Elite rates); `model.metricsFor(c, e, diff, kills, mult, rewardExp, elite)`; `model.spotValue(sp, {held})` with an Elite held swaps in `eliteNums`.
- View models: a plan step on an Elite task gets a badge, “Elite: estimated kills” or “Elite: your hunts”, and “Profit untested for Elite” when it is; `logView().boosts.elite {shown, on}`.

**S6 Elite in the plan and Why?**

- Goal: `GOAL_KEYS` gains `elite` (Elite Bounty Points per hour; dust is the same number, so it isn't counted twice). Presets carry `elite: 0`; `readGoal` / `goalPatch` read and write it (an older build ignores it). A metric without `elite` scores it as 0 (`goalValue(m, k)` in `core/score.js`, used by `weightedValue`, `scoreList`, `poolModel` and `scaleSpots`), so `metrics()` and `spotValue` add `elite` only on an Elite task and every other shape stays as it was.
- Core: `metrics()` on an Elite task sets `m.elite` = `eliteBountyPoints(diff, kind)` ÷ task hours; `spotValue` sets `m.elite` from the held Elite task's points for the share of it the session does. `partsWhy` names Elite Bounty Points/h; `eliteWhy(o, ctx)` says what Elite costs and pays (slower kills of the creature, estimated or from your Elite hunts; double task exp, Elite Bounty Points and dust; profit untested).
- Choosing normal or Elite: `planOffers(board, held, diff, catalog, {compareElite})`: with it, each board offer is valued twice, as typed and with Elite flipped (keys `o1` and `o1e`), and the spot's option is the better one (`planOptions` already takes each spot's best offer). Without it (the default) offers are valued as their Elite switch says (S5). The active bounty is never flipped.
- State: `profiles/{pid}.compareElite` (boolean, false unless stored true). Action: `setCompareElite(on)`. Model: `planOptions` passes it; `goalMixView(goal, showElite)` shows the Elite points row when the weight is above 0, the character has an Elite offer or task or an Elite hunt, or a shop upgrade isn't bought yet (decision of 2026-12-01).
- View models: `bountyView().compareElite`; a step whose offer's Elite setting differs from the board says so (“Pick B with Elite on”, `bounty` line), and its Why? ends with `eliteWhy`.

**S7 The weekly Talisman** (with `bountyUpgrades.weeklyTalisman`; nothing changes without it)

- Core (`core/plan.js`): `spotValue(..., opts.talismanWeekly)`: the Talisman's more loot, damage and double bestiary also count on each open weekly task's creature at the spot (not Any Creature, which isn't a creature), each for the share of the session its kills left last, like the held creature. A creature that is both the held bounty and a weekly task gets it once (open question 6). Damage: each weekly creature adds its own `killMult` gain to the held one's.
- Core (`core/metrics.js`): `ctx.talismanOn` (the open weekly creatures): the double-bestiary chance also counts on those among the others killed at a creature's spot. The creature's own metrics already take the Talisman as its bounty.
- State, hunts: `boosts.talismanOn [slug]`: the open weekly creatures killed in a hunt logged with the upgrade; the hunt's `boosts.talisman`, `damage` and `leech` then also apply to them (stored when the hunt has the bounty creature or any of these). Older hunts have none. `readBoosts` keeps it; `huntLootBonus` and `huntKillMult` (`core/rates.js`) take the Talisman out of each of them, as of the bounty creature, so their numbers stay base rates.
- Model: `model.talismanWeekly(kills?)` (the open weekly creatures, or those among a hunt's kills; none without the upgrade); `saveHunt` stores them as `talismanOn`. The Log screen's Talisman fields show when the hunt has the bounty creature or one of them.
- Weekly tasks count in the plan only in Advanced mode (`compute`'s `weeklyNow`) and wherever the model passes `openWeeklies()`; the Talisman follows them.

**S8 Reroll model**

- Token cap: `solvePlan`, `planKey`, `readReroll` and the plan chain take the character's cap (S1, S2); `compareDifficulties` solves through the model's cached `solve`, which passes it.
- Platinum odds (decision of 2026-12-01): `loggedOdds(log)` also returns `nNew` (offers logged since `WINTER_2026_RELEASE`, `rules.js`) and `newPlatinum` (Platinum's share of them); `blendedOdds` blends Platinum from 0% over those offers only (`OFFER_ODDS_PRIOR` as for Silver and Gold). `model.offerOdds()` passes Platinum to the model only once it's above 0, so `kindOdds` stays three kinds until a Platinum is logged. Typed odds may carry `platinum` (`readOfferOdds`: optional, the three at most 100; `setOfferOdds({platinum})`); the Advanced odds section has a Platinum (%) field and names Platinum once it has odds, and the logged line counts the offers since the update.
- Elite: `poolModel(..., {elite})` (the character's Compare Elite) takes each future offer the better way, `metricsFor(it, e, kills, mult, true)` against the normal one, with that way's task hours. Without Compare Elite every future offer is normal, as before.
- Why?: `rerollWhy` says the creatures you skip come back likelier Silver, Gold or Platinum when `ctx.rarityNote` (the character logged a board since the update), without a number (open question 4); the odds section says the same and that the plan doesn't count it.

## Decisions

Dated so later sessions know what's settled.

- **2026-12-01 Elite points in the goal** (maintainer). Elite Bounty Points and dust count through a fifth goal weight, “Elite points”, 0 by default, so nothing changes until a player turns it up. The goal mixer shows it only once the character has picked an Elite offer or has a shop upgrade not yet bought.
- **2026-12-01 Platinum odds** (maintainer). Platinum starts at 0% per offer and comes only from the character's logged boards, blended as Silver and Gold are; there's no guessed prior (none is published, and any chance above 0 would move every character's reroll values).
- **2026-12-01 Elite profit** (S5). An Elite offer's profit at a spot is untested (null, so it isn't rated there with a profit weight) until an Elite hunt is logged there; the active Elite bounty uses the spot's normal profit, flagged untested, since its Elite setting can't change. Whole Elite hunts stay out of a spot's normal rates (their exp and supplies differ too), and their task creature's per-creature numbers.

- **2026-10-26 Pick mechanic.** Picking an offer in game removes the other two (maintainer). So the plan never says "hold": while choosing, it names the offer to pick once the spot is free; once picked, only the active bounty counts, and rerolling drops it. This supersedes "holding an offer costs nothing" in `PLANNER_PLAN.md`.
- **2026-10-26 Kills left.** The active bounty and weekly tasks have a "kills left" field the player can type over; it defaults to all kills left. The reward uses the total kills on the offer; each remaining kill is worth reward ÷ kills left. The app doesn't count kills from logged hunts.
- **2026-10-26 Variations** (user spots with a parent) compete in the plan as their own spots.
- **2026-10-26 Goal shares.** Scoring is a weighted average of normalized factors, so the goal mixer's percentage split is accurate. Weights are integers 0–5.
- **2026-10-26 Solo by default everywhere.** Duo and team reference hunts are used only when the lens asks for them. The classic tier list used them for solo characters; that was a bug.
- **2026-10-26 Features the design didn't place** keep working: the Challenging reward field (shown for Challenging creatures on Master), bestiary and Warden done, notes, and Avoid in the creature panel; Raw/boosted exp, hours per day, board logging for Silver/Gold odds, own numbers, pinned spots, "usable from level" and raid counts in Advanced mode. Compare-against-another-character is kept in Advanced for now; candidate for removal.
- **2026-10-26 Code style.** ES modules in `src/`, modern JavaScript allowed (`const`, `let`, arrow functions), bundled by esbuild (pinned dev dependency) into one inline script targeting ES2017. Still no runtime dependencies and one self-contained built file.
- **2026-10-26 Legacy is one module** (Phase C). The Phase B script sections share top-level variables, which separate ES modules can't, so they were joined back into `src/legacy/app.js`; its section comments mark the old files. Phases D and E empty it module by module. The legacy CSS sits in `src/legacy/css/`, included by `src/index.html` until the new `ui/` CSS replaces it in F1. As a module the legacy code runs in strict mode; a parse of it found no sloppy-only constructs.
- **2026-10-26 Data in the bundle** (Phase C). `src/data/index.js` exports `__BTL_DATA__("<file>")` calls that the assembler replaces after bundling, instead of JSON imports, so `assemble()` stays synchronous (esbuild's `buildSync` takes no plugins), tests can still swap in fixtures, and `reference.json` stays one record per line in the page.
- **2026-10-26 Host objects are parameters** (Phase C). `store/` may not touch `window` or `localStorage` (layer test), so its adapters take them as arguments from `main.js`. `core/` additionally may not use timers, `fetch` or `Math.random`.
- **2026-10-26 Actions are thin until Phase F** (Phase E). `app/actions.js` holds every current write path, but the legacy screens still keep their own optimistic copies and failure messages; the actions in this document (validation, optimistic state) arrive with the new screens. Restoring a backup writes outside the queue (`repo.setDirect`) so a failure stops it, as before.
- **2026-10-26 The golden test computes, it doesn't scrape** (F1). With the old UI gone, the fixture and real runs record the same numbers through `app/model.js` (`tests/golden/capture.mjs`); before the switch it matched every number the page capture had recorded. The UI-text sections of the expected files were dropped; Why? text from `core/explain.js` stays.
- **2026-10-26 Settings live in the profile** (F1). The old rule "never add planner fields to the profile" protected planner data from classic code that replaced whole profiles; the app now updates profiles field by field, so `settings` sits there as this document's State model says.
- **2026-10-26 Shell details** (F1). The character switcher in the header opens Characters and settings (no pop-up list); "+ Add" there shows First run with a way back. The page title is "Hunt planner"; the installed app's manifest name was "Bounty Task tier list" until the rename to Hunt Planner (see Name, below). Tabs whose slice hasn't landed show a "being rebuilt" note on the `redesign` branch.
- **2026-10-26 Bounty migration details** (F3). Kills left starts from the kills typed as done only; kills counted from logged hunts are not carried over (the app no longer counts them). Reroll tokens are kept in step in the profile's `reroll.left`; the old board and held offer are left as they were, not mirrored. Step kinds are go, reroll and seeSpots, plus finish (no kills left) and claim (no tokens) before them.
- **2026-10-26 Assumed tokens and the zero check.** Tokens never set count as 5 ("assumed" on the chip and in the editor) so the plan suggests rerolls from the start; a forgotten 0 used to leave players on bad offers. At 0 the Plan shows Out of reroll tokens? (Set tokens / I have none) in place of the claim step, until confirmed for that server day.
- **2026-10-27 Difficulty hints.** Bounty: the Bounty editor compares the four difficulties with the reroll model on one scale (each goal key scored against the best over all pools), as the long-run value per hunting hour of rerolling the way the plan does. A switch costs a token while choosing offers and nothing while a bounty is active, and the comparison counts that. Difficulties with numbers for under 25% of their pool aren't rated; a switch is suggested from 10% better. It's worked out only while the editor is open (about half a second uncached). Weekly: the Weekly tab shows exp and Hunting Task Points per kill task for each difficulty at the character's level, and the easiest one paying the full exp. Creatures and kill counts per weekly difficulty aren't published, so nothing else is compared.
- **2026-10-27 The lists on the Plan.** The Preferred / Unwanted lists were only at the bottom of Creatures, so they looked gone. The Bounty editor now has a line for them (Edit lists opens them on Creatures, where the card is at the top), offers on a list are marked, and the reroll Why says how many list creatures are in the pool (`poolModel(...).lists`).
- **2026-10-26 Any Creature weekly task.** Every week has an Any Creature kill task (since the winter update 2025); every kill counts toward it. Its kill count isn't published, so the player types it (`weeklyTasks.any {killsLeft, done}`, cleared by a new week). In the plan it's worth the weekly reward over all of a spot's kills per hour (core/weekly.js `ANY_CREATURE`, `allKph`).
- **2026-10-26 Text on green** (F9). The pressed Done button and a switch's knob use `--bg` on `--yours`, not `--on-gold` as `TOKENS.md` says: `--on-gold` on the light theme's green is 2.7:1; `--bg` is 8.5:1 dark and about 6:1 light.
- **2026-10-26 No typed numbers for a spot** (maintainer, after F10). A spot's own numbers come only from the character's logged hunts ("Yours"); there's no field to type them, so `setSpotNumbers` isn't built. Logged hunts stay in the character's own storage and aren't shared with other players. (Since 2026-11-08 "the character's own" means the player's storage: see Shared hunts.)
- **2026-11-08 Shared hunts** (maintainer). Hunts are stored once per storage in `hunts/{id}` with the vocation and level they were logged at, and spots in `spots/{id}`, instead of under each character; a character is a lens (vocation, level, goal, bounty, weekly) over them, so a new Knight at once uses the hunts the player's other Knights logged, calibration included. A hunt counts for a character of its vocation (or any, with hunts as other vocations on) within a level window (Any, ±10%, ±20% default, ±35%) and above the spot's recommended level; who logged it is shown ("Yours · 6 hunts · EK 615–631", "Logged as … by …") but never decides. Entries, bounty, weekly, marks, occupancy and settings stay per character (the bestiary is per character in game). Hunts are still never shared with other players. The migration copies each character's hunts once (`meta/hunts` records it) and leaves the old documents, so an older build won't see hunts logged after it. Backups are version 3; restoring merges hunts by id and skips one already stored under another id (same start, end and exp), so two stores can be combined by backing up one and restoring into the other. Saving a hunt that's already saved asks first (Save anyway / Open the existing one). The per-character "older hunts were logged as" setting is gone; `untaggedVocation` stays stored for the migration.
- **2026-10-26 Name.** The app is Hunt Planner (maintainer). The repository, the backup's `app` id (`bounty-task-tier-list`) and the GitHub Pages address keep the old name, so existing backups and links still work.
- **2026-10-26 One font.** Atkinson Hyperlegible for titles and numbers as well as text; Pixelify Sans is gone (hard to read, and it looked gimmicky). `--font-title` stays as a token so headings can change in one place.
- **2026-10-26 Languages.** English, Spanish, Brazilian Portuguese and Polish. English text is the key (gettext style): `t("…")`, `t.n(n, one, other)` with Intl plural rules, `_()` for tables; catalogs in `src/data/i18n/`. The UI and view models read the current language from `app/lang.js`; core functions that write text take a translator (`ctx.t`, English by default), so core stays pure and the golden test (English) is unchanged. Creature, spot and in-game feature names stay English, as the client shows them. `tests/unit/i18n.test.js` fails on a missing translation, a placeholder mismatch or a missing plural form. Dates use the language's locale; numbers keep Tibia's kk shorthand.
- **2026-10-26 Module type.** `src/package.json` and `tests/unit/package.json` set `"type": "module"`; the repo root stays CommonJS for the tools and the jsdom tests.

## Conventions

- Tests: core and store modules get unit tests with `node:test` (no jsdom); the golden test guards whole-pipeline outputs; UI tests run screens in jsdom against fixed view models. `npm test` runs all of them.
- Game numbers live in `data/rules.js` with a source comment; change them only with evidence.
- A new feature starts with its contract: the core function signature, the state it reads, the action that changes it, and the view-model fields it adds. Write those down here before coding.
- Keep `CLAUDE.md` short and pointing here.
