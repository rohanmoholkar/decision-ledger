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

Phase 1: design docs written (2026-12-18). Waiting for user "go" to start Phase 2 (P0 build).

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

## Next

1. Phase 2 (after "go"): `forge create` (UI Kit template), set up TS, Zod, Vitest, ESLint and Prettier. Write matcher and idempotency tests first. Implement P0.
2. HUMAN GATE 2A before register, deploy and install.

## Open questions

- JSM or Bitbucket? (low priority)
- Does Jira Free let you edit permission schemes? (affects D-07; check on site)
- Is the Teamwork Graph API available on a Free site? (Phase 4 spike)
- Developer or vendor account? Which Developer Space should the app go in (needed for distribution and Marketplace; check docs)?
- Is Rovo enabled on the site? Is there a JSM or Bitbucket workspace?

## Decisions made

- 2026-12-18: Repo and package name `decision-ledger`. Product name "Decision Ledger". The local folder stays `atlassian`.
- 2026-12-18: **Rovo dropped (user decision).** The site has no Rovo, and we won't provision a demo site. P1 is out of scope. Do not claim the Rovo bonus.
- 2026-12-18: Develop on rohanmoholkar.atlassian.net, which has Jira and Confluence.
- Use Node 24.x LTS locally, pinned in .nvmrc. Docs (updated 2026-11-26): the CLI supports 22.x (22.23.4 or later) and 24.x (24.22.1 or later). Recommended install route on macOS is nvm.

## Verified facts (with doc date)

- Forge CLI install: `npm install -g @forge/cli`. On macOS, `unset NODE_ENV` first. Never use sudo. (getting-started, 2026-11-26)
- `forge login` uses an Atlassian **scoped** API token created with "Forge" selected as the app. (getting-started, 2026-11-26)
- The function runtime is set by manifest `runtime.name`. The docs example is `nodejs26.x`; the full list of allowed values is not verified yet. (runtime-reference, 2026-12-09)
- Rovo needs Standard, Premium or Enterprise; Free is not listed. (support: "Manage Rovo access") The Forge Rovo tutorial: "To add a new Agent to Rovo, you must have Rovo activated". (build-a-hello-world-rovo-agent, 2026-11-23)
- Forge demo site: `forge site provision` creates a site with enterprise Jira, Confluence, JSM and Rovo, plus seeded data. One per developer. Lasts 90 days by default. Install to it with `forge install --demo-site`. (provision-a-demo-development-site, 2026-08-14)
- Developer Space: every new Forge app must be created in one. To list on Marketplace, the space must be **published**. Publishing creates a public vendor profile, needs a billing account and acceptance of the Marketplace Partner Agreement, and **cannot be undone**. That is a human gate for P3. (developer-spaces-introduction 2025-12-10; publish-developer-space 2026-01-06)
