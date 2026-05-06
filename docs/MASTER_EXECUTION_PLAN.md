# DePIN Hub Master Execution Plan

## CURRENT_STATUS (2026-05-05)
- **Health Fix Sprint Completed**: All high-risk architecture issues resolved.
- **Verification Matrix**: `91/91` tests passed.
- **Build Status**: `npm run build` green.
- **Latest Milestone**: long-retention killboard ranking is now part of the shared `admin_job_runs` summary itself, exposing explicit retention-priority keys and top-retention job metadata so the admin dashboard no longer has to privately recompute who to handle first.
- **Key Milestones**:
  - Unified TON Network & Payment Verification (Shared utils, Comment-based binding).
  - Withdrawal State Machine Closed (Processing -> Completed transition).
  - Schema Alignment (devices/users tables synchronized with runtime).
  - Admin Security Hardening (SessionStorage migration).
  - Settlement Consolidation (Canonical handler).
  - Operator-history repair job ledger (durable `admin_job_runs` storage + cache fallback + admin dashboard storage summary).
  - Generalized admin job ledger visibility (`admin_job_runs` summary + recent job history exposed through API/UI without breaking repair-specific contracts).
  - Repair job observability now includes failed-run persistence plus dashboard-visible success/error summaries and recent failure details.
  - Shared job observability now includes cross-job failure summaries, recent failing runs, and per-job success/error health cards.
  - Shared job observability now also marks attention-needed jobs via consecutive failure signals and alert-style health summaries.
  - Shared job observability now acts as a triage surface with attention job lists and per-job consecutive failure pressure.
  - Shared job observability now includes recent-window failure pressure, escalation queues, and `critical / warning / healthy` per-job alert states.
  - Shared job observability now also exposes backlog / retry / recovery signals, including recovered jobs, retry hotspots, backlog age, and per-job recovery status.
  - Operator-history repair now also has end-to-end smoke coverage across admin trigger, cron trigger, durable ledger persistence, and dashboard summary reads.
  - Generalized scheduler observability now also has mixed-job smoke coverage across `scheduler_probe` backlog, repair recovery, durable ledger persistence, and dashboard summary reads.
  - Generalized scheduler observability now also has tri-state smoke coverage across `scheduler_probe` critical backlog, `payout_policy_sync` warning backlog, and repair recovery queues in one dashboard summary.
  - Shared scheduler/orchestration observability now also compares recent vs previous error windows and surfaces slow-recovery duration signals across API/UI and regression coverage.
  - Shared scheduler/orchestration observability now also ranks jobs by unified escalation priority score, exposing urgent/high-priority queues and a sorted disposition order across API/UI and regression coverage.
  - Shared scheduler/orchestration observability now also tracks long-retention recurrence and recovery flapping, exposing long-window error rates and durable retention-state queues across API/UI and regression coverage.
  - Shared scheduler/orchestration observability now also keeps long-retention aggregation intact beyond the recent-window cap, with heavy mixed-job smoke coverage proving tri-state alerts, recurrence, recovery latency, and disposition order together.
  - Admin job observability UI now also exposes a long-retention killboard so operators can see the highest-retention pain jobs before scanning the full per-job card list.
  - Shared job observability now also exposes explicit long-retention killboard ordering (`top_retention_job_key` + `retention_priority_job_keys`), so API and UI consume the same conservative ranking source.
- Architecture state:
  - shared API foundation is in place
  - settlement helper layer is in place
  - device semantic layer is in place
  - reward service layer is now in place and adopted by the remaining upgrade inviter commission path
  - membership policy layer is now in place and exposed to API/frontend consumers
  - membership enforcement is now implemented across task quota, claim cadence, second-level referral rights, and leaderboard featured output
  - frontend membership UX now surfaces task quota, claim cooldown, and referral depth messaging
  - admin auth utility is now in place for internal backend surfaces
  - first admin task publishing/listing baseline is now implemented against the current schema
  - admin task approval state now runs through shared cache-backed helpers
  - admin task approval state now also keeps recent review history for operator-side traceability
  - admin task approval controls now support batch moderation actions from the admin dashboard
  - admin dashboard now includes a lightweight moderation workbench with task search, review filters, budget-alert filters, and selected-task views
  - admin tasks endpoint now returns workbench summary counts to avoid duplicating operator dashboard aggregation logic client-side
- admin tasks endpoint now supports server-driven workbench filtering, selected-task ID slices, and pagination metadata for the admin dashboard
- admin payout controls now support bulk actions: batch manual payout updates and batch budget-guard sync for selected tasks
- admin dashboard workbench now supports saved local filter views and a one-click budget-alert bulk guard sync flow for faster operator response
- admin dashboard workbench now also exposes built-in quick views and a recent bulk-action result panel so operators can inspect batch outcomes without relying on toast-only feedback
- admin dashboard task selection now behaves as a cross-page operator selection pool, so multi-page batching no longer drops checked tasks when the workbench slice changes
- admin dashboard now exposes a dedicated selection-pool panel with open/remove actions, so operators can manage accumulated cross-page selections directly from the side rail
- admin selection pool now also surfaces approval/payout/budget status badges plus risk-oriented sorting so operators can prioritize higher-risk tasks before batch actions
- admin selection pool now includes grouped risk counts and a pool-local budget-guard shortcut so operators can sync only low/depleted selected tasks without leaving the side panel
- admin bulk payout/budget-guard flows now return structured reason groups, the dashboard shows grouped recent batch outcomes, and the selection pool can purge healthy tasks in one click
- admin bulk approval flow now also returns structured reason groups and skips same-status same-reason no-op writes to reduce audit noise
- admin batch operator actions are now persisted into shared operator history, and the dashboard can inspect recent cross-action bulk history beyond single-page local state
- admin operator history is now actionable: operators can filter by action kind, re-import tasks from historical batch outcomes into the selection pool, and open tasks directly from grouped history results
- admin operator history now supports a more durable audit path via append-style `admin_operator_audit_log` storage with automatic cache fallback, so newer history can outlive the old rolling cache-only retention model
- admin operator history now also auto-backfills cache-only legacy entries into the durable audit table during reads, so older rolling history can be migrated forward incrementally without a one-shot cutover
- admin operator history now exposes migration/health telemetry for durable vs cache coverage, and the admin dashboard surfaces durable coverage, cache-only backlog, and migration state directly in the history panel
- admin operator history now also exposes an explicit durable repair/retry control so operators can actively re-run audit backfill and immediately refresh migration health without waiting for passive read-time repair
- operator audit repair now also has a dedicated cron-protected job entrypoint, so durable audit recovery can be scheduled independently of manual admin clicks
- operator audit repair latest/history telemetry is now persisted in shared state and surfaced in the admin dashboard, so recent cron/admin repair runs are observable instead of being fire-and-forget
  - first admin metrics overview is now implemented for Free vs PRO conversion and perk usage
  - admin growth and finance metrics slices are now implemented as separate read-only endpoints
  - admin task payout review/control is now implemented through shared cache-backed helpers
  - minimal admin frontend surface now exists under `src/app/admin/page.tsx` and consumes the current admin APIs without changing the main user page
  - task commercial modeling now has a shared helper layer and the schema/admin surface can express sponsor, lifecycle, verification, budget, and unit-price metadata
  - budget depletion guards now flow through shared task-commercial rules and actively gate user task visibility, claiming, and admin warning surfaces
  - admin payout control can now sync depleted budgets into real shared `paused` payout writes and blocks premature `live` restores before budgets are replenished
  - cron-protected payout policy sync now exists and can auto-pause depleted-budget tasks through the same shared payout state used by admin controls
  - admin-triggered and cron-triggered budget guard sync now run through the same shared payout helper, so pause semantics and skip behavior stay aligned
  - latest cron payout-policy sync summaries are now persisted in shared state and surfaced in the admin payout dashboard for operator visibility
  - shared payout-policy sync can now also auto-resume `live` only for tasks previously paused by budget guard after budgets recover to a healthy state
  - latest payout-policy sync now keeps a rolling shared history in addition to the latest snapshot, and the admin dashboard can inspect recent policy runs
  - cron payout-policy failures are now also persisted into shared latest/history telemetry so operators can inspect recent sync errors directly in the admin dashboard
  - payout-policy sync now records recent task-level audit runs with trigger source, summary metadata, and per-task outcomes for operator review
  - admin payout controls can now trigger a full budget-guard policy sync on demand through the same shared policy runner used by cron
- Product state:
  - current app can run as a Telegram reward/growth product
  - current app now exposes Free vs PRO policy semantics in API and frontend
  - Free vs PRO task quota and claim cadence are now enforced server-side
  - recommended business direction is membership + task wall + referral growth

## LAST_COMPLETED
- architecture hardening package: payment binding, withdrawal closure, schema sync, admin token security
- fixed MockDB foundation issues in api-security tests
- reached 82/82 test pass rate with new success path coverage
- completed operator-history repair durable job ledger rollout across schema, shared backend, admin API/UI, and regression coverage
- completed generalized admin job ledger visibility on top of `admin_job_runs`, including shared summaries, admin API exposure, dashboard rendering, and regression coverage
- completed repair job observability hardening so cron/admin repair failures are recorded and the admin history panel shows repair success/error totals plus recent failure detail
- completed cross-job admin job observability so `admin_job_runs` exposes global failure summaries, recent failed runs, and per-job health breakdowns in API/UI
- completed alert-style job observability so `admin_job_runs` surfaces attention job counts, consecutive failure signals, and priority job health states in API/UI
- completed triage-oriented scheduler observability so the admin dashboard can immediately identify attention-needed jobs and consecutive-failure pressure
- completed scheduler pressure observability so `admin_job_runs` now reports recent-window failure rate, escalation-ready job queues, and `critical / warning / healthy` alert levels across API/UI
- completed orchestration-ready backlog / retry / recovery observability so `admin_job_runs` now surfaces recovered-job queues, retry hotspots, backlog age, and per-job recovery state across API/UI
- completed operator-history repair smoke coverage so admin-triggered repair, cron-triggered repair, durable ledger persistence, and dashboard summary reads are verified together in one end-to-end regression
- completed generalized scheduler smoke coverage so mixed job states (`scheduler_probe` critical backlog + repair recovery) are verified together in one durable dashboard summary regression
- completed tri-state scheduler smoke coverage so `critical + warning + recovered` jobs now exercise escalation queues, backlog age, recovery queues, and summary counters in one durable dashboard regression
- completed trend-window and recovery-latency observability so `admin_job_runs` now exposes improving/worsening error direction, slow-recovery queues, and longest recovery duration across API/UI and regression coverage
- completed ultimate tri-state scheduler smoke coverage so layered recovery latency (60m/180m), worsening trends, and mixed-job alerts are verified in one durable dashboard summary
- completed escalation-priority observability so `admin_job_runs` now ranks jobs by urgency, exposes sorted disposition queues, and surfaces the top job to handle first across API/UI and regression coverage
- completed long-retention observability so `admin_job_runs` now exposes long-window failure rate, recurring incidents, recovery flapping, and retention-state queues across API/UI and regression coverage
- completed heavy mixed-job scheduler smoke so longer-retention histories no longer collapse back to the recent 12-entry cap and tri-state alerts, flapping recurrence, critical recovery latency, and disposition order are verified together in one durable summary
- completed long-retention killboard UI so the admin dashboard now surfaces a direct “先杀谁” ranking using retention-state severity, escalation score, and recovery duration across the current job summary
- completed long-retention killboard summary hardening so the shared `admin_job_runs` observability model now owns the retention ranking and watch queues instead of leaving the dashboard to sort it privately

## NEXT_ACTION

- keep `functions/api/utils/membership.ts` as the source of truth for future product rules
- keep `functions/api/utils/admin.ts` as the source of truth for current admin bearer-token checks
- keep `functions/api/utils/task-approval.ts` as the source of truth for task moderation state
- keep `functions/api/utils/task-payout.ts` as the source of truth for task payout control state
- begin product/commercial layers that consume the stabilized membership foundation:
  - extend admin task model beyond current internal/no-link publishing into sponsor/moderation/budget fields
  - admin/analytics surfaces should report Free vs PRO conversion, growth funnels, and payout exposure
- preferred next product step:
  - keep `functions/api/utils/task-commercial.ts` as the source of truth for future task lifecycle/commercial rules
  - extend the current moderation and budget sync paths into richer operator bulk actions, durable grouped audit trails, and deeper policy enforcement
- evolve the new `admin_job_runs` visibility layer into a broader unified admin job history model so future cron/admin operators share one durable execution trail
- extend the new orchestration observability layer into deeper scheduler/orchestration views so retries, backlog trends, recovery latency, escalation-priority scoring, long-retention recurrence, and disposition queues remain reviewable across larger mixed-job histories
- continue full-surface smoke passes for adjacent operator flows so durable audit repair, generalized job observability, admin dashboard drill-downs, and heavier longer-retention scheduler histories can be exercised with fewer fixture-only assumptions
- keep the new actionable operator history UI aligned with the durable audit backend so selection-pool rehydration and direct-open flows remain compatible

## FILES_TO_TOUCH_NEXT

- `d:\My Code\depin-hub\functions\api\admin\operator-history.ts`
- `d:\My Code\depin-hub\functions\api\cron-operator-history-repair.ts`
- `d:\My Code\depin-hub\functions\api\utils\admin-operator-history.ts`
- `d:\My Code\depin-hub\src\app\admin\page.tsx`
- `d:\My Code\depin-hub\schema.sql`
- `d:\My Code\depin-hub\functions\api\utils\cron.ts`
- `d:\My Code\depin-hub\tests\api-security.test.ts`

## CURRENT_RISK

- future reward or commission issuance may regress if new handlers bypass `utils/rewards.ts`
- future task/admin/product code may regress if it reintroduces handler-local membership constants
- admin endpoints currently rely on one shared bearer token and do not yet have role/session granularity
- admin task publishing can now model sponsor/budget/lifecycle fields, but only `active + server_verified` tasks can safely enter the current user task wall
- task moderation state currently lives in `cache_store`, which is safe for continuity but not yet a dedicated relational model
- task payout state currently lives in `cache_store`, which is safe for continuity but not yet a dedicated relational model
- approval history is now visible to operators, but it still depends on short rolling cache-backed retention rather than durable audit storage
- current sponsor/budget fields are modeled, and payout depletion can now auto-pause through both admin-triggered sync and a scheduled policy runner, but richer resume policy still depends on future automation design
- budget depletion is now enforced and can write back shared `paused` payout state, but scheduler orchestration and observability still need production rollout discipline
- payout sync semantics are now unified, conservative auto-resume exists, recent success/failure history plus recent task-level audit runs are visible, but truly durable long-term policy storage is still not first-class operational state
- the new admin frontend currently relies on manual bearer-token entry in-browser and does not yet have a dedicated admin session model
- payout-related product promises must remain conservative until sponsor/budget economics exist
- handler duplication may reappear if future changes bypass `utils/device.ts`, `utils/settlement.ts`, and `utils/rewards.ts`
- historical schema compatibility must remain intact until a deliberate migration is designed and executed

## DO_NOT_REPEAT

- do not restart from a full-project rescan unless explicitly required
- do not remove compatibility handling for `tg_id/id`, `hashrate/mining_power`, `online/active`
- do not revert author changes; reread files before editing
- do not replace shared utility layers with handler-local duplicated logic
- do not expand withdrawal promises before real monetization is implemented

## SUCCESS_CRITERIA

- reward-service step is considered complete when remaining meaningful reward issuance paths are centralized behind reusable functions
- membership foundation step is complete when membership capabilities are expressed in one shared policy layer and exposed consistently to consumers
- current membership enforcement step is complete when task / claim / ranking behavior consume the shared policy layer server-side
- current admin/commercial baseline is complete when at least one admin publishing module and one metrics module build on the shared membership/reward foundation
- current moderation baseline is complete when user task visibility and claimability respect shared approval state
- current payout-control baseline is complete when user task visibility and claimability respect shared payout live/paused state
- current analytics baseline is complete when overview, growth, and finance slices expose operational reads without breaking compatibility
- current admin UI baseline is complete when `/admin` can read current metrics, create a task, and update approval/payout state through existing APIs without touching `src/app/page.tsx`
- current task-commercial baseline is complete when sponsor/budget/lifecycle/verification fields are modeled in schema + admin APIs and user task visibility still stays compatibility-safe
- current budget-guard baseline is complete when depleted task budgets are blocked from user visibility/claiming and exposed in admin warnings without breaking compatibility
- current payout-policy sync baseline is complete when admin payout controls can persist budget-driven pause decisions into shared payout state and prevent invalid live restores
- current scheduled payout-policy baseline is complete when a cron-protected endpoint can scan tasks and auto-pause depleted budgets through the same shared payout state
- current compatibility behavior remains unchanged for `tg_id/id`, `hashrate/mining_power`, and `online/active`
- `npx tsc --noEmit`, `npm test`, and `npm run build` all stay green after the next milestone
- the top handoff blocks in this file are updated immediately after each meaningful milestone

## HANDOFF_RULE

- future agent must read this file first
- future agent should trust the `CURRENT_STATUS`, `LAST_COMPLETED`, and `NEXT_ACTION` blocks before doing new exploration
- after each meaningful milestone, update these top sections first, then update deeper sections if needed

Last updated: 2026-05-05
Project root: `d:\My Code\depin-hub`
Primary intent: turn the current Telegram + Cloudflare + TON project into a monetizable growth product with controlled payout risk, durable cashflow, and a clear implementation roadmap.
Audience: future GPT/agent sessions first, humans second.

## 0. Agent Read First

If you are a future agent picking up this repo in a fresh window, read this file first, then continue from Section 10.

Hard constraints already established in prior work:

1. Trust the current file authors.
2. Do not revert user changes unless explicitly told.
3. Always reread files before editing if they may have changed.
4. Prefer incremental refactor on top of the current file state.
5. Current codebase is already partially stabilized and refactored; do not restart from a naive full rewrite.

Current validated state at the moment this document was written:

- `npx tsc --noEmit` passes
- `npm test` passes with `63/63`
- `npm run build` passes

## 1. Executive Position

This project should not continue as a pure "mining income" narrative. The safer and more durable business direction is:

`Telegram growth platform = membership + task wall + referral growth + controlled rewards + optional later white-label`

Recommended monetization priority:

1. PRO membership revenue
2. advertiser / task distribution revenue
3. channel / referral partner revenue
4. white-label / SaaS deployment revenue
5. only then expand real cash withdrawals

Why:

- the code already has users, referrals, rewards, claiming, upgrading, ranking, and wallet binding
- tasks and referrals are natural growth engines
- real withdrawal liability should not lead the model before revenue sources are stable
- the architecture is already being reshaped around reusable API infrastructure, which is a good base for productization

## 2. Current Product Reality

The current system functionally behaves like this:

1. user enters through Telegram WebApp auth
2. user binds wallet
3. user activates one main device
4. user gains earnings / mining power from devices, tasks, upgrades, referrals
5. user can claim / withdraw
6. inviter receives referral reward under certain paths
7. leaderboard and stats expose growth and incentive loops

What it currently is in code:

- partially gamefied mining/reward app
- partial growth/referral engine
- partial membership upsell engine
- partial payout system

What it is not yet:

- not yet a fully closed business system
- not yet an advertiser-backed task platform
- not yet a full admin/ops platform
- not yet white-label/multi-tenant

## 3. Technical Architecture Snapshot

### 3.1 Runtime Stack

- frontend: Next.js 16 + React 19
- API/runtime: Cloudflare Functions / Pages style handlers under `functions/api`
- storage: Cloudflare D1 / SQLite-like SQL
- auth: Telegram WebApp initData verification
- chain: TON integration for upgrades and withdrawals

### 3.2 Project Layout

- frontend app: `src/app/page.tsx`
- frontend components:
  - `src/components/UpgradePro.tsx`
  - `src/components/WithdrawModal.tsx`
  - `src/components/CommissionPanel.tsx`
- API handlers: `functions/api/*.ts`
- API shared utilities:
  - `functions/api/utils/http.ts`
  - `functions/api/utils/telegram.ts`
  - `functions/api/utils/user.ts`
  - `functions/api/utils/cron.ts`
  - `functions/api/utils/ton.ts`
  - `functions/api/utils/device.ts`
  - `functions/api/utils/settlement.ts`
- regression tests: `tests/api-security.test.ts`

### 3.3 Data Model Reality

The schema in `schema.sql` is not the full truth. Real-world compatibility work has already been added because historical/live data patterns differ.

Known compatibility realities already handled in code:

- users may be identified by `users.tg_id` or string-cast `users.id`
- devices may use `hashrate` or `mining_power`
- devices may use `status = 'online'` or `status = 'active'`
- referral truth may come from `referrals`, while legacy code may still read `users.referred_by`

Agents must preserve these compat layers unless a coordinated migration is explicitly performed.

## 4. Core API Foundation Already Built

These utilities are the new backbone. Future work should prefer extending them rather than duplicating handler logic.

### 4.1 HTTP Layer

File: `functions/api/utils/http.ts`

Provides:

- `HttpError`
- `jsonResponse`
- `noStoreJsonResponse`
- `errorResponse`
- `textResponse`
- `unknownErrorToResponse`

Intent:

- normalize response format
- centralize error mapping
- reduce handler-level boilerplate

### 4.2 Telegram Auth Layer

File: `functions/api/utils/telegram.ts`

Provides:

- `requireTelegramUser(context)`

Intent:

- replace repeated auth parsing/verification in each handler

### 4.3 User Compatibility Layer

File: `functions/api/utils/user.ts`

Provides:

- `buildUserMatchClause`
- `getUserMatchBindings`
- `findUserByExternalId`
- `getLatestBoundWallet`
- `getDirectInviter`

Intent:

- solve `id/tg_id` duality
- solve wallet lookup duplication
- solve inviter lookup duplication

### 4.4 Device Semantic Layer

File: `functions/api/utils/device.ts`

Provides:

- `REFERRAL_REWARD_DEVICE_NAME`
- `TASK_REWARD_DEVICE_NAME`
- `CLAIM_RESTORE_DEVICE_NAME`
- `buildSpecialDeviceExclusionClause()`
- `getSpecialDeviceBindings()`

Intent:

- unify special reward device naming
- separate "main device" semantics from reward bucket devices

### 4.5 Settlement Layer

File: `functions/api/utils/settlement.ts`

Provides:

- `listYieldDevices`
- `incrementDeviceEarnings`
- `collectReferralBonuses`
- `applyReferralRewardDevices`
- `addEarningsToNamedDevice`
- `buildLeaderboard`
- `refreshLeaderboardCache`
- `getUserRank`

Intent:

- pull repeated settlement/reward/leaderboard code into shared logic
- stabilize settlement behavior before deeper product changes

## 5. Security and Stability Work Already Completed

This work has already been done. Do not lose it.

### 5.1 Fixed High-Risk Problems

- cron endpoints no longer rely on an unsafe default secret
- withdrawal no longer uses a naive "check then deduct" race-prone pattern
- claim locking was made meaningfully exclusive
- payment verification moved to exact transaction hash checks
- duplicate transaction reuse is blocked
- invalid task reward claims are blocked
- device activation abuse was reduced by requiring wallet binding and limiting main device count

### 5.2 Fixed Hidden/Consistency Bugs

- `users.id` vs `users.tg_id` mismatches
- `hashrate` vs `mining_power` mismatches
- `active` vs `online` status mismatches
- leaderboard corrupted cache fallback
- referral source inconsistency between `referrals` and `users.referred_by`

### 5.3 Regression Guardrails

Regression suite exists in `tests/api-security.test.ts`.

Current known green count at document time:

- `27/27` tests passing

The suite covers:

- Telegram auth expiry
- cron auth
- tasks anti-abuse
- withdraw validation/refund/failure behavior
- claim lock and earnings restoration
- verify-payment anti-reuse and ownership checks
- upgrade mismatch checks
- add-device guardrails
- stats / wallet / user-stats / leaderboard
- settlement helper behavior
- special device exclusion logic

## 6. Current Business Logic State

### 6.1 User Journey

1. Telegram user authenticates
2. wallet can be bound
3. one main device can be activated
4. tasks and upgrade can increase user value
5. referral graph can be bound
6. settlement updates earnings / balances depending on endpoint
7. user can claim / withdraw

### 6.2 Reward Types In Practice

There are effectively several reward buckets:

- main device production
- referral reward device
- task reward device
- claim restore device

This is important because the product can already be reinterpreted as:

`user value containers + growth incentives + monetizable progression system`

That means the next business step does not need a brand-new backend. It needs product-layer clarification.

### 6.3 PRO Upgrade Meaning

Current codebase already contains a PRO upgrade path. This should become the primary initial monetization path.

Recommended reinterpretation:

- Free = onboarding, limited tasks, basic rank visibility, basic claim cadence
- PRO = more tasks, faster growth, stronger referral rights, premium ranking/benefits, preferred withdrawal treatment

Do not oversell "mining income". Sell "access, acceleration, rights, and rewards".

## 7. Recommended Monetization Model

### 7.1 Primary Model

Use this order:

1. PRO membership
2. task wall / advertiser distribution
3. referral/partner growth
4. white-label / SaaS

### 7.2 Why This Order

Membership:

- easiest to implement from current code
- immediate cashflow
- aligns with existing upgrade and referral logic

Task wall:

- gives real external revenue source
- avoids relying purely on new-user money
- fits Telegram traffic well

Partner growth:

- scales acquisition once cashflow exists
- should augment, not replace, real value

White-label:

- highest long-term quality revenue
- can reuse the same growth/reward engine for B2B

### 7.3 Non-Recommended Immediate Model

Avoid making "real withdrawal yield" the main advertised value before external revenue is stable.

Reason:

- creates payout liability
- pushes product toward unsound economics
- increases legal/compliance and operational risk

## 8. Product Direction To Build Toward

Target product identity:

`Telegram growth incentive platform`

Core modules to build:

1. user growth module
2. task/reward module
3. membership module
4. payout/claim control module
5. admin/ops module
6. analytics module
7. advertiser or partner console

### 8.1 Phase 1 Product

Goal:

- stable cashflow
- low payout pressure
- clear conversion path

Features:

- free onboarding
- PRO purchase
- internal verified tasks only
- controlled reward accumulation
- limited withdrawals or staged redemption
- leaderboard / referral push

### 8.2 Phase 2 Product

Goal:

- growth scale
- external revenue

Features:

- advertiser tasks
- partner channels
- campaign tracking
- cohort/retention analytics
- reward budget controls

### 8.3 Phase 3 Product

Goal:

- B2B or white-label revenue

Features:

- tenant config
- brand config
- task source config
- payout policy config
- admin roles

## 9. Concrete Technical Roadmap

This is the recommended execution order from current state.

### Phase A: Lock the Reward Domain

Status: partially done

Already done:

- special device names unified
- settlement helper introduced
- claim/settle/task/add-device partially normalized

Still needed:

1. create a higher-level reward service for:
   - add hashrate to existing live device
   - create task reward device if needed
   - issue referral reward
   - issue restore reward
2. reduce remaining direct reward SQL in handlers
3. clearly separate:
   - main device
   - reward bucket device
   - analytics-only reward events

### Phase B: Membership Productization

Status: not implemented as product layer

Needed:

1. define membership tiers
2. define feature flags per tier
3. add membership policy utility
4. update UI to expose paid benefits clearly
5. add server-side gating for:
   - task volume
   - claim cadence
   - referral depth
   - ranking perks

Suggested files to introduce:

- `functions/api/utils/membership.ts`
- `functions/api/membership-status.ts`
- `functions/api/admin/membership-plans.ts`
- `src/components/MembershipPanel.tsx`

### Phase C: Task System Commercialization

Status: anti-abuse exists, business layer missing

Needed:

1. add task verification modes
2. add task source / sponsor model
3. add task budget and status management
4. add advertiser settlement model
5. add admin task moderation

Schema additions likely needed:

- `tasks.verification_type`
- `tasks.sponsor_id`
- `tasks.status`
- `tasks.cost_model`
- `tasks.budget`
- `tasks.unit_price`

New modules likely needed:

- `functions/api/admin/tasks.ts`
- `functions/api/admin/task-approvals.ts`
- `functions/api/admin/task-payouts.ts`

### Phase D: Analytics and Ops

Status: largely missing

Needed:

1. funnel metrics
2. daily active / retention
3. invite conversion
4. task completion metrics
5. membership conversion metrics
6. payout liability dashboard

Suggested additions:

- `functions/api/admin/metrics-overview.ts`
- `functions/api/admin/metrics-growth.ts`
- `functions/api/admin/metrics-finance.ts`

### Phase E: Admin Console

Status: missing

Needed:

1. login/auth strategy for admin
2. internal dashboard pages
3. task management
4. user/risk management
5. payout review controls

Suggested frontend area:

- `src/app/admin/...`

## 10. Exact Current Continuation Point

If you are a future agent, continue from here.

The repo is currently in the middle of a deliberate refactor campaign called informally "knives" / staged cuts.

What has already been achieved:

- API foundation utilities exist
- settlement utilities exist
- special device semantic utility exists
- tests and builds are green

Where to continue next:

### Immediate Next Step

The admin/commercial backend baseline now includes payout control in addition to approval state and metrics slices.

Reason:

- membership policy is already stable enough to drive admin-facing summaries and future monetization rules
- a headless admin layer now exists for task publishing/listing, approval state, payout state, and overview/growth/finance metrics
- user task visibility and claiming now respect both shared approval state and payout live/paused state

What was added:

- `functions/api/utils/admin.ts`
- `functions/api/utils/task-approval.ts`
- `functions/api/utils/task-payout.ts`
- `functions/api/admin/tasks.ts`
- `functions/api/admin/task-approvals.ts`
- `functions/api/admin/task-payouts.ts`
- `functions/api/admin/metrics-overview.ts`
- `functions/api/admin/metrics-growth.ts`
- `functions/api/admin/metrics-finance.ts`

Current responsibilities:

- protect admin surfaces with a shared bearer-token check
- publish current-schema internal tasks without duplicating membership policy constants
- keep new tasks pending until approval state explicitly allows them to reach the user task wall
- pause or resume task reward issuance through shared payout state without a schema migration
- report Free vs PRO conversion, growth funnels, payout exposure, and task-level issuance estimates from one place

What still needs to be added next:

- budget depletion guards and auto-pause policy once schema-backed economics are now available
- richer admin UI surfaces on top of the new `/admin` baseline
- deeper payout policy/reporting now that budget data exists

### After That

Start the next admin/product extension work in this order:

1. budget depletion guards and richer moderation/payout policy actions on top of the new schema
2. expand the new admin UI beyond the current baseline
3. advertiser/commercial task economics
4. deeper finance automation

## 11. Business Logic Plan For Real Monetization

This is the practical recommended rollout.

### Stage 1: Safe Revenue

Objective:

- collect money before expanding liabilities

Implementation:

1. formalize PRO tier
2. define exact rights:
   - more daily tasks
   - better reward multiplier
   - faster claim cadence
   - referral boosts
   - featured leaderboard profile
3. add purchase copy and conversion surfaces
4. keep withdrawals controlled

Success metric:

- membership conversion rate
- payback period per user acquisition source

### Stage 2: External Cashflow

Objective:

- make revenue come from outside user upgrades too

Implementation:

1. add sponsor/admin task publishing
2. support simple verification modes first
3. track payout budget and completion cost
4. expose sponsored tasks to users

Success metric:

- revenue per completed task
- sponsored task completion rate
- fraud rate

### Stage 3: Growth Flywheel

Objective:

- amplify acquisition without making referral the only value

Implementation:

1. create referral campaign model
2. create limited-time leaderboards
3. create channel-specific invite codes
4. create partner reporting views

Success metric:

- viral coefficient
- invite-to-activation conversion
- invite-to-paid conversion

### Stage 4: White-Label

Objective:

- sell the engine, not only the consumer app

Implementation:

1. isolate tenant config
2. isolate branding and plan config
3. isolate payout policy
4. isolate task provider config

Success metric:

- setup fee revenue
- monthly recurring B2B revenue

## 12. Constraints and Warnings

### 12.1 Economic Warning

Do not aggressively market real withdrawable yield until there is stable external revenue.

### 12.2 Product Warning

Do not let referral become the sole reason to join.

### 12.3 Technical Warning

Do not remove compatibility handling for:

- `tg_id` / `id`
- `hashrate` / `mining_power`
- `online` / `active`

unless a full migration is completed and verified.

### 12.4 Workflow Warning

Do not overwrite author changes blindly. Reread current files before each substantive edit.

## 13. Validation Commands

Run after substantive edits:

```bash
npx tsc --noEmit
npm test
npm run build
```

## 14. Suggested Agent Workflow

When resuming in a future session:

1. read this file
2. inspect current state of:
   - `functions/api/utils/rewards.ts` if it exists
   - `functions/api/utils/settlement.ts`
   - `functions/api/utils/device.ts`
   - `functions/api/tasks.ts`
   - `functions/api/claim.ts`
   - `functions/api/settle.ts`
3. verify test count and build state
4. continue from Section 10 immediate next step
5. keep this document updated after each major milestone

## 15. State Ledger

At the time of writing:

- full-scan bug fixing phase: completed
- security hardening phase: completed
- regression test scaffolding phase: completed
- API foundation refactor phase: completed enough for continuation
- settlement helper refactor phase: completed enough for continuation
- special device semantic refactor phase: completed enough for continuation
- reward service refactor phase: completed enough for continuation
- membership policy foundation phase: completed enough for continuation
- membership enforcement phase: completed enough for continuation
- business monetization phase: started, with admin task publishing, approval, payout-control, task-commercial schema, and a minimal admin UI baseline implemented
- admin/analytics phase: started, with overview, growth, finance metrics, and the first internal dashboard surface implemented

## 16. Update Protocol

Whenever a future agent completes a meaningful milestone, append or revise:

1. `Last updated`
2. `Current validated state`
3. `Exact Current Continuation Point`
4. `State Ledger`

If there is only time for one documentation update, update Section 10 first.
