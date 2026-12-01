# Winter Update 2026: what changed for Bounty Tasks

The Winter Update 2026 went live on November 30, 2026. This file records what it changed for Bounty Tasks, how sure each fact is, where it comes from, and what the planner still doesn't know. Written December 1, 2026, from the maintainer's research (sources at the end). It replaces the test-server summary that was in `PROJECT_CONTEXT.md` (Game facts) and the “Waiting on the winter update” list in `IMPROVEMENTS.md`, which were written before release and are partly outdated (Elite was +100% / −50% on the test server; the daily reroll token's move to the daily reward was reverted).

Rule for the code: facts under “Confirmed” go in `src/data/rules.js` with their source. Anything under “Seen by players” or “Open questions” is not a fact: the code uses the stated default, marks it “unverified” in `rules.js`, and the question stays listed here until there is evidence.

## Confirmed by CipSoft

Sources: tibia.com news (November 25 and 30, 2026); the test-server forum thread “Elite & Platinum Bounty Tasks” (Product Manager Fluffey).

### Elite Bounty Tasks

- The Task Board has an Elite checkbox. It can be turned on or off after rolling, any time before picking an offer. Once a task is started, its Elite setting is fixed.
- While an Elite task is active, the task creature deals +75% damage to the task holder and takes −25% damage from them. (The test server started at +100% / −50%; the release values are 75 / 25.) The modifiers apply only to the task holder, not to party members. With shared experience on, everyone in the party gets kill credit.
- Completing an Elite task pays +100% experience reward, plus Elite Bounty Points (EBP), plus dust for Premium accounts. Regular bounty points are unchanged.
- EBP per Elite task: Beginner 1, Adept 10, Expert 30, Master 60. Dust (Premium) is the same number as EBP. Both are multiplied by the task's rarity (Silver ×2, Gold ×4, Platinum ×8): Platinum Master Elite gives 480 EBP and 480 dust.

### Platinum tasks and progressive rarity

- New rarity Platinum: ×8 experience reward and bounty points (×8 EBP and dust when Elite). Silver ×2 and Gold ×4 are unchanged.
- Each time a creature is offered and not picked (the two left over when you pick, and all three when you reroll), its chance to come back as Silver, Gold or Platinum goes up.
- The accumulated chances are capped: Silver 75%, Gold 20%, Platinum 5%. Once a creature reaches the caps, its next offer is at least Silver.
- A creature must have been skipped at least once before it can roll Platinum.
- Picking a Silver, Gold or Platinum task resets that creature's chances to the starting values.
- The per-skip increase was doubled during the test. The real increment and the starting chances are not published.
- When the accumulated bonus produces a rare task, the task's rarity shield icon shows it.

### Elite Bounty Points shop (Hunting Task Shop)

- **Bounty Talisman for Weekly Tasks**: 2,500 EBP, permanent. The Talisman's damage, life leech, loot and double-bestiary effects then also apply to Weekly Kill Task creatures, except the Any Creature weekly task.
- **Double Reroll Token Cap**: 1,000 EBP. Raises the reroll token cap from 10 to 20.
- **Promotion Points**: up to 50, separate from the 50 bought with Hunting Task Points, at the same cost table. The n-th point costs 50·n² − 50·n + 100: 100, 200, 400, … 4,600 for the 10th, 122,600 for the 50th, 2,087,500 for all 50. The formula is derived from tibia.gg's table and matches every value listed there.

### Other bounty changes

- Level requirements, the same as Weekly Tasks: Beginner none, Adept 30, Expert 150, Master 400.
- Bounty and weekly task entries show an icon when the creature's bestiary is complete.
- Reroll tokens: still +1 per finished task and +1 a day, claimed on the Task Board (the test server's move of the daily token into the daily reward was reverted).
- A confirmation prompt appears when you reroll after picking (rerolling drops the active task and its progress).

### New creatures

Source: TibiaWiki BR, Winter Update 2026 page.

- 12 new bestiary creatures, all common (not rare). Their charm points (50 means Hard, 100 means Challenging) put them in these pools:
  - Hard (Expert + Master): Giant Rat 2,700 exp, Greater Greed 6,250, Greed Elemental 3,750, Greedcarrier Rat 3,300, Greedweaver 4,500, Hoarder Rat 4,400, Omega Bastion 8,400, Omega Battler 9,000, Omega Bulwark 8,600.
  - Challenging (Master): Omega Cinderflayer 45,500, Omega Moonbreaker 48,500, Omega Rampart 50,500.
- Pool sizes on tibia.gg after the update: Beginner 153, Adept 450, Expert 507, Master 292. That is the old 498 + 9 and 280 + 12, which matches exactly.
- New hunting grounds: Rattica Outskirts, Rattica Underbelly, Rattica Warrens and Greed Dimension (level 150, under Thais); Onyx Massif, Darkfire Gorge and Red Gullet (level 700, east of Marapur). Omega Cinderflayer, Moonbreaker and Rampart drop Blood Cinder only inside Red Gullet.

## Seen by players, not confirmed

- One test-server report: a level 703 Knight's Elite Expert task paid 379,459 exp and 16 bounty points. That fits doubled exp and unchanged bounty points. Kill count unknown.
- Test-server reports agree that Elite lowers hunting exp/h noticeably (slower kills of the task creature). One Elder Druid went from about 12kk to 7.7kk raw exp/h at Quara Raiders, under the old −50% value.

## Open questions, and the default the planner uses until there's evidence

1. **Elite reward combined with rarity.** Default: exp reward = base × rarity × 2. Unverified. Confirm from the first logged Elite Silver or Gold reward.
2. **Elite kill rate.** Default: the task creature's kills/h × 0.75 (assumes kills are limited by your damage). A model default, not a game fact. Replace it with logged Elite hunts as soon as there are any. Other creatures at the spot are unaffected.
3. **Elite supplies and profit.** No default. Until an Elite hunt is logged at the spot, the planner shows profit as untested for Elite, not as the normal number.
4. **Starting rarity chances and per-skip increment.** Unknown. The planner keeps learning Silver, Gold and Platinum frequency from logged boards, and doesn't model per-creature skip counts until there's data.
5. **Kill ranges.** TibiaWiki BR now lists Beginner 50–110, Adept 80–190, Expert 150–310, Master 300–600 and calls them approximate. That conflicts with `TASK` in `rules.js` (50–100, 100–200, 200–400, 300–600). `TASK` stays as it is; this is logged as a discrepancy. Optional: let logged offers show the observed minimum and maximum per difficulty.
6. **Same creature as both bounty and weekly task, with the weekly Talisman unlocked.** Whether the bonus applies once or twice is unknown. Default: once.
7. **New creatures' bestiary class.** Answered December 1, 2026: English TibiaWiki's infoboxes give all 12 as common, not bosses, with the exp above; Giant Rat, Greater Greed, Greed Elemental, Greedcarrier Rat, Greedweaver, Hoarder Rat and Omega Bastion, Battler and Bulwark Hard, Omega Cinderflayer, Moonbreaker and Rampart Challenging. They're in `creatures.json` (S9), with their exp and hit points in `tools/reference/wiki-exp.json` and `wiki-hp.json`.
8. **Whether the board's reward exp includes Elite.** The planner takes a Challenging creature's reward, typed from the board, to include Elite as it includes the rarity (S3: used as is, and divided by 2 when learning the creature's rate). Unverified. Confirm by comparing one Challenging offer's reward with Elite on and off.

## What the planner does with it

Built in slices on the `winter-2026` branch, each with its contract in `ARCHITECTURE.md` first. Every new setting defaults to the old behavior (no Elite, no upgrades, token cap 10, no Platinum offers), so the golden output doesn't move for a character that uses none of it.

| Slice | What |
|---|---|
| S1 | Rules: Platinum ×8, `ELITE`, `LEVEL_REQ`, the token cap with the upgrade, `EBP_SHOP` and `promotionPointCost(n)`, `RARITY_CAPS` |
| S2 | Per character: `bountyUpgrades {weeklyTalisman, doubleTokenCap}` and an EBP balance; `elite` on offers, the active task and hunts; Platinum as a kind |
| S3 | Offers and rewards: Platinum in the kind picker, an Elite switch per offer, `taskReward` with Elite, Platinum and Elite in the board log |
| S4 | Level requirements wherever a bounty difficulty is chosen |
| S5 | Elite in the numbers: Elite kill rate (logged or estimated), task hours and rewards, profit untested until an Elite hunt is logged, Elite hunts kept apart |
| S6 | Elite in the plan and Why? (each offer valued normal and Elite); how EBP and dust count toward the goal is the maintainer's decision |
| S7 | The weekly Talisman: double bestiary and the Talisman's effects on open weekly creatures, except Any Creature |
| S8 | Reroll model: the per-character token cap, Platinum odds with a small prior, Elite in each offer's value |
| S9 | The 12 new creatures, once open question 7 is confirmed |
| S10 | Docs and release |

Out of scope (no code needed or not ours): the Anniversary Calendar (December 1 to January 7: +1% exp per claimed gift, up to 30%, until January 15; players can type it as Today's event percent), the Rapid Respawn weekend (December 4 to 7), and reference hunts for the new spots (the reference-batch queue, once Kusnier publishes videos).

## Sources

- tibia.com news, “Winter Update 2026” (November 30, 2026) and “Winter Update Changes during Test Server” (November 25, 2026): https://www.tibia.com/news/?subtopic=latestnews
- tibia.com news, “The Challenger – Quality is Life” (November 3, 2026): the original Elite and Platinum announcement, partly outdated.
- Test-server forum, “Elite & Platinum Bounty Tasks” (Fluffey's posts of November 9, 12 and 17, 2026): https://www.test.tibia.com/forum/?action=thread&threadid=560
- TibiaWiki BR, Bounty Tasks: https://www.tibiawiki.com.br/wiki/Bounty_Tasks
- TibiaWiki BR, Winter Update 2026: https://www.tibiawiki.com.br/wiki/Updates/15.40.bc14e9
- tibia.gg, Task Board article (pool sizes, shop costs, promotion point costs): https://tibia.gg/en/articles/task-board
