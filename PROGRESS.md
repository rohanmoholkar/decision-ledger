# decision-ledger: Progress

Codegeist 2026 entry. Category: Apps for Software Teams.
Bonus targets: Rovo agents, Teamwork Graph, Marketplace, MCP (optional).

## Deadline

**23 Dec 2026, 01:30 IST** (= 22 Dec 20:00 UTC). Aim to submit by the evening of 22 Dec IST.

## Plan by day (proposed)

- 18 Dec: Phase 0 + Phase 1 (research and design docs)
- 19–20 Dec: P0 core app on Jira, deploy, live check on the site
- 21 Dec: Confluence capture, Teamwork Graph (only if access is real), hardening, docs, seed data
- 22 Dec: install link, Marketplace pack, demo video, Devpost

## Current phase

P0, P1 (Rovo: 6 actions, 2 skills), TWG impact view and Confluence capture via Rovo **working on the demo site** (2026-12-18, v5.7.0). Phase 6 in progress: production deployed, submission pack written. Waiting on the user's gates (install link, clean-install site, Marketplace, repo visibility). The video is deferred.

## Done

- 2026-12-18: Checked tools. node v26.7.0 (Homebrew), npm 11.19.0, git 2.54.0. Forge CLI not installed. nvm not installed.
- 2026-12-18: Git repo already exists (branch `main`, no commits). Added .gitignore, .nvmrc (24), docs/, and this file. Nothing committed or pushed.

- 2026-12-18: Gate 0C (partial): developer console loads, logged in as "Rohan". 0 apps. The console shows a "Developer Space" selector, not set yet.
- 2026-12-18: Gate 0B: user pasted an API token into chat by mistake. Told them to revoke it. It was NOT used or stored.

- 2026-12-18: Gate 0A: site confirmed as https://rohanmoholkar.atlassian.net. Jira has projects KAN (My Software Team) and SAM1 ((Example) Billing System Dev). Looks like the Free plan ("See plans" button). No Rovo button visible.
- 2026-12-18: Gate 0C: user has a developer account (not a vendor). Console works; Developer Space not selected yet.

- 2026-12-18: Installed nvm v0.42.0 (adds lines to ~/.zshrc), Node v24.24.0 as the nvm default (npm 11.21.3), and Forge CLI 16.2.0. Homebrew Node 26 is still installed but is shadowed in new shells.

- 2026-12-18: Gate 0B done. `forge whoami` confirms the CLI is logged in.

- 2026-12-18: Phase 1 research done. Wrote ARCHITECTURE.md and DECISIONS.md (D-01 to D-10).

- 2026-12-18: Created private Developer Space "Decision Ledger" (33a92200-…). User authorized accepting Forge terms. `forge create` registered app 58fad6e7-9926-4d51-8fda-22d9038ce53b (preset jira-global-page-issue-panel).
- 2026-12-18: P0 implemented in TypeScript: matcher, idempotent evaluation, Forge SQL store, triggers, queues, UI Kit panel and register. 84 Vitest tests passing; tsc, ESLint and Prettier clean; forge lint clean.
- 2026-12-18: Deployed to development (v3.0.0; "eligible for Runs on Atlassian"). Installed in Jira on rohanmoholkar.atlassian.net. Migrations applied (5).
- Lesson: Forge SQL needs a `sql` module (`engine: mysql`) in the manifest, or calls fail with INVALID_CAPABILITY. Adding it forced a major version (approved for development only).
- Lesson: tsconfig must not set `noEmit`, because Forge's ts-loader uses it.
- Scope: `storage:app` removed (SQL docs don't require it; verified working without it). Only `read:jira-work` is requested.

- 2026-12-18: Live E2E verified (driven in the browser): comment on KAN-1 became a draft; approved; KAN-4 flagged on create; rule tuned to rev 2 and backfill escalated KAN-4 to POSSIBLE_CONFLICT; override with reason recorded (who/when) and a superseding "Revisit:" draft created.
- Bugs found live and fixed: Forge SQL `LIMIT ?` (bound as a string), so LIMIT is now inlined as a clamped int. Controlled UI Kit inputs dropped fast keystrokes, so inputs are now uncontrolled (defaultValue + key) with functional state updates. Dates shown in the viewer's local time. Duplicate page heading removed.
- Known UX notes for the demo: "Add IE11 support" needs the phrase "ie11 support" (word order matters, by design).

- 2026-12-18: Phase 4 spike. Gate 4A approved by the user. Added read-only scopes read:graph:issue:jira, read:graph:project:jira, read:graph:team:atlassian; install upgraded (v4.0.0, still "eligible for Runs on Atlassian").
  Findings on the Free site: `echo` OK. `jiraSpaceWorkItems(project ARI)` returns real data (KAN-1..4). ARI formats confirmed: `ari:cloud:jira:{cloudId}:issue/{id}` and `:project/{id}`. `atlassianTeamsBySpace` OK but empty (no teams linked). `jiraWorkItemHierarchy` with no `kinds` returns empty even after linking KAN-4 to KAN-1; any `kinds` argument fails with "In evaluation not implemented yet" (Preview limitation). Queries must be named `[company]_[operation]`.
- 2026-12-18 Rovo check (read-only browse of the site and admin): admin > AI and Rovo > Access says "Rovo features are available for all apps" and the overview shows a Rovo credits meter (0 used). But the site has **no Rovo Chat / agents entry** (not in the Jira app switcher, the Home sidebar, or the Jira top bar). Conclusion: platform AI features exist, but agents are not usable here, so P1 stays out unless the user upgrades or uses a demo site.
- 2026-12-18 **Confluence is NOT on rohanmoholkar.atlassian.net.** The app switcher and Home list only Jira, Analytics, Assets, Teams (JPD as a trial). Confluence capture (P0.5) needs Confluence added to the site, which is the user's decision.

- 2026-12-18: User chose the demo site. `forge site provision` gave **https://one-atlas-g0c6l.atlassian.net** (enterprise Jira, Confluence, JSM and Rovo; expires 2027-03-17). App installed there in Jira (development).
- 2026-12-18: P1 built: 4 read-only Rovo actions (search-decisions, explain-decision, check-text-against-decisions, decisions-affecting-issue), the `rovo:agent` "Decision Ledger", a reusable `rovo:skill` decision-check (Preview), and `app.rovo` metadata. New scope read:jira-user (decider names). v5.0.0 is still eligible for Runs on Atlassian.
- 2026-12-18: **P1 verified live on the demo site**: created and approved "All payments go through PayGate" (PLAT, MOB). In Rovo Chat the Decision Ledger agent answered a plan check with POSSIBLE_CONFLICT, the matched phrase "stripe sdk", what/why/who/when, next steps, and the matching caveat, without deciding anything.
- 2026-12-18: Added Rovo action `list-open-conflicts` (unresolved flags the user can see, re-checked asUser per issue), plain-language result labels, generic PROJ-123 examples. Deployed v5.1.0 (Runs on Atlassian eligible). **Verified on the demo site**: created PLAT-33510 "Call Stripe SDK from checkout service" (test data); the panel showed Possible conflict (stripe sdk, call stripe); the Decision Ledger agent answered "Can you summarize the contradictions found?" by listing PLAT-33510 under the PayGate decision with phrases, snippet, status and how to resolve. Evidence: docs/evidence/rovo-open-conflicts.png
- 2026-12-18: **Decision impact view** (v5.2.0, Runs on Atlassian eligible, no new scopes). On an approved decision: flagged work the viewer can see (each issue re-read asUser; restricted ones dropped, never counted), counts by status, then per scoped project (max 5) the teams (`atlassianTeamsBySpace`) and most recently updated work (`jiraSpaceWorkItems`, first 10, cap 25) from Teamwork Graph, each marked with this decision's flag. Verified on the demo site: PLAT-33510 shown as Open in both lists. Evidence: docs/evidence/decision-impact-twg.png. Finding: the graph returned only PLAT-33510 for PLAT (1000+ issues), so it seems to hold only recently active items; teams empty because no team is linked to PLAT/MOB. 4 new unit tests (88 total).
- 2026-12-18: **Confluence capture via Rovo** (user chose option "Rovo proposes drafts"; see DECISIONS D-11). New CREATE action `propose-decision` in new skill `decision-capture`; link parser keeps only the page id. v5.7.0. **Verified on the demo site**: created Confluence page "Mobile checkout: architecture decisions" (id 3473409, personal space; test data). In Jira's Rovo chat the agent extracted 2 decisions from pasted text and link, Rovo showed its own "Please review" card, and after Confirm 2 drafts appeared (MOB, 0 flags, "Transcribed by Rovo" note, working "Open the Confluence page" link). Found: Forge agents can't read the viewed page, and their actions don't run on Confluence pages when the app is Jira-only (no invocation logged). 108 tests.
- 2026-12-18: Fixes: the hourly `enqueueMigrations` no longer throws on a transient queue 400 (seen once at 06:00 UTC); permission checks now log the HTTP status when Jira refuses (denial still fails closed). Seen once: Approve was disabled on MOB right after a deploy although the user is a project admin; it was fine on reload.
- Note: the two MOB drafts from this test are still drafts on the demo site. Approve or revoke them as part of the demo.
- 2026-12-18 **Phase 5 hardening:**
  - Tests: 150 across 12 files. Coverage of domain and services: 97% lines, 90% branches.
  - New tests cover the Rovo action security properties, the Teamwork Graph client, lifecycle refusal paths, privacy reporting, link parsing, the seed-data promises, and restricted-comment detection.
  - **CI on GitHub Actions is green**: typecheck, lint, format, coverage-gated tests, `npm audit`.
  - Patched the `prosemirror-view` XSS advisory with an npm override; audit now reports 0 vulnerabilities.
  - Weekly privacy report (`privacy.reportPersonalData`) with erasure of closed accounts. **Its first scheduled run hasn't been seen in the logs yet; verify it.** Watch for a scope error: the docs mention `report:personal-data` for the REST call, and `forge lint` didn't require it.
  - `scripts/seed-demo.mjs`: the user runs it with their own token.
  - Docs: README, ARCHITECTURE (as built), TESTING, PRIVACY, docs/JUDGE-WALKTHROUGH.
  - Security review (manual; FSRT and OpenGrep not run because they need a download approval) in security-audit-artifacts/SECURITY-REVIEW.md: 1 Low finding (restricted comments), fixed in v5.11.0, plus the `*` scope concern, also fixed.
- 2026-12-18 **Phase 6 started** (the video is deferred by the user).
  - Deployed to **production** (prod v2.0.0, Runs on Atlassian eligible); not installed anywhere yet.
  - Read the official Codegeist 2026 rules (codegeist2026.devpost.com/rules):
    - Deadline: 22 Dec 2026, 12:00 PT. Judging: 5 Jan to 3 Feb 2027.
    - Required: install link plus instructions, a public YouTube video under 5 min, a text description, a tech-requirement explanation, category and bonus write-ups.
    - No repo or license requirement.
    - Bonuses: Rovo agents (we qualify), MCP (not built), Teamwork Graph (we qualify), Marketplace (published _or submitted_, with a link to the listing or the review ticket). Runs on Atlassian is **not** a 2026 bonus.
    - One submission can win at most one grand prize and one bonus prize.
  - Distribution docs confirm D-09: an app submitted to Marketplace can't be shared via install link, so Marketplace needs a second registration.
  - Wrote docs/SUBMISSION.md (all Devpost fields and bonus write-ups) and docs/MARKETPLACE.md (listing pack and steps). README bonus table updated to the 2026 rules.
  - **Waiting on the user:**
    - (6A) enable Sharing in the developer console, then send the install link
    - choose a site for the clean-install test
    - decide whether to go for Marketplace (needs a second registration, and publishing the Developer Space, which is irreversible)
    - decide whether to make the repo public (needed if a public privacy-policy URL is required)
- 2026-12-18 **Install link live and verified.**
  - Distribution set to _Sharing with anyone_ for Jira (support: GitHub issues; privacy: PRIVACY.md; stores personal data: Yes).
  - The development install was removed from rohanmoholkar. Production v2 was installed there **via the installation link**, as a judge would.
  - Fresh-install walkthrough passed: register loads; the KAN-1 `Decision:` comment became a draft; approve worked; the Teamwork Graph impact view listed KAN-1 to KAN-4; the new issue KAN-5 "Call Stripe SDK from checkout service" was flagged Possible conflict on `stripe sdk` and `call stripe`.
  - The repo is public. Co-author trailers were stripped from history at the user's request.
  - The install link is kept out of the repo; it goes only into Devpost.
- 2026-12-18: Main site rohanmoholkar upgraded to v5 with user OK (adds read:jira-user). Both installs Up-to-date. The Rovo agent will not appear there (no Rovo UI on that site); the demo site is the Rovo/demo site.

- 2026-12-19: Sidebar status on every work item (`jira:issueContext` with dynamic properties: "1 possible conflict" / "No conflicts"), so conflicts are visible without adding the panel. Connected work now shows the epic and the other work under it (`jiraWorkItemHierarchy`), marked "Also conflicts" when flagged. 156 tests. Deployed to development (5.13, demo site) and production (2.1.0, install link; existing installs upgraded automatically). Demo video re-recorded for scenes 4 to 7.
- 2026-12-21: Pre-submission check. Fixed the weekly personal data report: when Atlassian's report-accounts API answered with anything but 200 or 204, `@forge/api` rejected with the raw Response, and the function ended with "runtime exit error code 1" and no log line (seen once on development). It now reports in batches of 90, one at a time, so a failed batch never stops the others; stops at a 429; validates the answer before erasing anything; and logs the status and error type with account ids redacted. The hardened job then logged the real cause, HTTP 401: the manifest lacked the `report:personal-data` scope, which Atlassian's Forge user privacy guide says to add. Added it (a new scope, so a major version: development 6.0.0, install upgraded). With the scope, the job on development logged "privacy report: 1 accounts reported, 0 closed, 0 rows erased". Development is on 6.1.0 with the weekly schedule restored, still eligible for Runs on Atlassian. Security review re-run: OpenGrep 2 hits (both previously triaged, not vulnerabilities), FSRT 0 (not evidence); its coverage table now says so. 161 tests.
- 2026-12-22: Production 3.0.0 deployed with the user's OK (new scope, so a major version; still eligible for Runs on Atlassian). The install on rohanmoholkar.atlassian.net was upgraded with the user's OK, and KAN-5 still shows "1 possible conflict". The install screen lists "Personal data reporting API". In the developer console the app is now named "Decision Ledger" (was "decision-ledger"), with a new avatar.
- 2026-12-22: Submitted to Codegeist 2026 on Devpost (Apps for Software Teams; bonus prize Best Agents, since the form takes one). Demo video published on YouTube: https://youtu.be/9k6ZWwArVk4 (ElevenLabs narration on a paid plan). The installation link is in the Devpost form only.

## Next

1. Phase 4: Teamwork Graph access spike (echo query as the user), then read integration if it works.
2. P0.5: Confluence capture (byline item + page events).
3. Phase 5: hardening, docs, seed data, CI. Phase 6: distribution and submission pack.

## Open questions

- JSM or Bitbucket? (low priority)
- Does Jira Free let you edit permission schemes? (affects D-07; check on site)
- Is the Teamwork Graph API available on a Free site? (Phase 4 spike)
- Developer or vendor account? Which Developer Space should the app go in (needed for distribution and Marketplace; check docs)?
- Is Rovo enabled on the site? Is there a JSM or Bitbucket workspace?

## Decisions made

- 2026-12-18: GitHub repo https://github.com/rohanmoholkar/decision-ledger is **private** (user's choice). Make it public before Devpost only with the user's OK.

- 2026-12-18: Repo and package name `decision-ledger`. Product name "Decision Ledger". The local folder stays `atlassian`.
- 2026-12-18: ~~Rovo dropped~~ **Reversed**: the user chose to provision a demo site; P1 is back in scope and works there.
- 2026-12-18: Develop on rohanmoholkar.atlassian.net (Jira only; no Confluence there, see Done). Rovo, Confluence and the demo video use https://one-atlas-g0c6l.atlassian.net.
- Use Node 24.x LTS locally, pinned in .nvmrc. Docs (updated 2026-11-26): the CLI supports 22.x (22.23.4 or later) and 24.x (24.22.1 or later). Recommended install route on macOS is nvm.

## Verified facts (with doc date)

- Forge CLI install: `npm install -g @forge/cli`. On macOS, `unset NODE_ENV` first. Never use sudo. (getting-started, 2026-11-26)
- `forge login` uses an Atlassian **scoped** API token created with "Forge" selected as the app. (getting-started, 2026-11-26)
- The function runtime is set by manifest `runtime.name`. The docs example is `nodejs26.x`; the full list of allowed values is not verified yet. (runtime-reference, 2026-12-09)
- Rovo needs Standard, Premium or Enterprise; Free is not listed. (support: "Manage Rovo access") The Forge Rovo tutorial: "To add a new Agent to Rovo, you must have Rovo activated". (build-a-hello-world-rovo-agent, 2026-11-23)
- Forge demo site: `forge site provision` creates a site with enterprise Jira, Confluence, JSM and Rovo, plus seeded data. One per developer. Lasts 90 days by default. Install to it with `forge install --demo-site`. (provision-a-demo-development-site, 2026-08-14)
- Developer Space: every new Forge app must be created in one. To list on Marketplace, the space must be **published**. Publishing creates a public vendor profile, needs a billing account and acceptance of the Marketplace Partner Agreement, and **cannot be undone**. That is a human gate for P3. (developer-spaces-introduction 2025-12-10; publish-developer-space 2026-01-06)
