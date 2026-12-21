<div align="center">

<img src="assets/icons/decision-ledger.svg" width="88" height="88" alt="Decision Ledger logo" />

# Decision Ledger

**Your team decided it once. Decision Ledger makes sure the next ticket doesn't quietly undo it.**

[![CI](https://github.com/rohanmoholkar/decision-ledger/actions/workflows/ci.yml/badge.svg)](https://github.com/rohanmoholkar/decision-ledger/actions/workflows/ci.yml)
![Atlassian Forge](https://img.shields.io/badge/Atlassian-Forge-0052CC?logo=atlassian&logoColor=white)
![Rovo agent](https://img.shields.io/badge/Rovo-agent%20%2B%20skills-6554C0)
![Teamwork Graph](https://img.shields.io/badge/Teamwork%20Graph-read-00875A)
![Runs on Atlassian](https://img.shields.io/badge/Runs%20on%20Atlassian-eligible-36B37E)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Tests](https://img.shields.io/badge/tests-161%20passing-brightgreen)

A Jira app for **Codegeist 2026 · Apps for Software Teams**

[Demo video (3.5 min)](https://youtu.be/9k6ZWwArVk4) · [How it works](#how-it-works) · [Screenshots](#screenshots) · [Why you can trust it](#why-you-can-trust-it) · [Install](#install) · [Docs](#project-docs)

</div>

---

Every team has a few decisions it has already argued through: _"All card payments go through PayGate."_ _"We don't support IE11."_ Six months later, a new ticket quietly does the opposite, and nobody remembers why it was decided.

**Decision Ledger** keeps a register of your team's approved decisions. It flags new Jira work that contradicts one, shows **why** the decision was made and **who** made it, and records how each conflict was resolved. A **Rovo agent** answers _"why did we decide this?"_ and _"does this plan contradict anything?"_

<p align="center">
  <img src="docs/evidence/walkthrough/05-panel-possible-conflict.png" width="720" alt="Issue panel showing a possible conflict with an approved decision" />
</p>

## How it works

```mermaid
flowchart LR
    A["Jira comment<br/>Decision: …"] --> D["Draft (inert)"]
    B[Register form] --> D
    C["Rovo agent<br/>(pasted from Confluence)"] --> D
    D -->|"person with<br/>Approve decisions"| E[Approved decision]
    E --> F{Deterministic<br/>matcher}
    G[New or edited<br/>Jira issue] --> F
    F -->|phrase matched| H[Possible conflict]
    F -->|subject only / negated| I[Review suggested]
    H --> J["Acknowledge · Override with reason ·<br/>Not a conflict"]
    J -.->|override can propose| D
```

1. **Capture.** There are three ways to capture a decision, and each one becomes an **inert draft**:
   - write `Decision:` (plus optional `Why:` and `Avoid:`) in any Jira comment
   - use the form in **Apps → Decision Ledger**
   - paste a decision into the Rovo agent and confirm
2. **Approve.** Someone with the **Approve decisions** project permission (or project admin) reviews the draft, tunes its phrases with the built-in rule tester, and approves it. Approval re-checks existing work in scope.
3. **Detect.** When an issue is created or edited, the matcher checks it against approved decisions in scope. Every work item shows its status in the sidebar (**1 possible conflict** or **No conflicts**) with no setup; expand it, or open the issue panel, for **Possible conflict** or **Review suggested** with the exact phrase that matched. Nothing is ever blocked.
4. **Resolve.** Anyone who can edit the issue can acknowledge the conflict, override it with a reason (optionally proposing a superseding decision), or mark it "not a conflict". Each action is recorded with who, when and why.
5. **Explain.** Ask the _Decision Ledger_ agent in Rovo. Each decision also has an **impact view**: the work it has flagged, plus the teams and recent work in its projects, from **Teamwork Graph**.

## Screenshots

|                                                 **Conflict status on every work item (no setup)**                                                  |                                                                      **Teamwork Graph: team, epic and other work under it**                                                                       |
| :------------------------------------------------------------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: |
| <img src="docs/evidence/walkthrough/12-sidebar-status.png" width="420" alt="Work item sidebar showing Decision Ledger with 1 possible conflict" /> | <img src="docs/evidence/walkthrough/13-connected-work.png" width="420" alt="Conflict details with connected work from Teamwork Graph, including other work under the epic that also conflicts" /> |
|                                                             **Capture from a comment**                                                             |                                                                                **Test the rules before approving**                                                                                |
|                     <img src="docs/evidence/walkthrough/01-decision-comment.png" width="420" alt="Decision comment in Jira" />                     |                                       <img src="docs/evidence/walkthrough/03-rule-tester.png" width="420" alt="Rule tester showing a possible conflict" />                                        |
|                                                             **Override with a reason**                                                             |                                                                                 **Impact view (Teamwork Graph)**                                                                                  |
|                 <img src="docs/evidence/walkthrough/07-override-recorded.png" width="420" alt="Override recorded on the issue" />                  |          <img src="docs/evidence/walkthrough/14-impact-view-teams.png" width="420" alt="Decision impact view with flagged work, the linked team and recent work from Teamwork Graph" />           |
|                                                   **Rovo: does this plan contradict anything?**                                                    |                                                                                **Rovo: summarize open conflicts**                                                                                 |
|                      <img src="docs/evidence/walkthrough/10-rovo-plan-check.png" width="300" alt="Rovo plan check answer" />                       |                                                 <img src="docs/evidence/rovo-open-conflicts.png" width="300" alt="Rovo open conflicts answer" />                                                  |

The full step-by-step walkthrough is in [`docs/evidence/walkthrough/`](docs/evidence/walkthrough/).

## Why you can trust it

|                                      |                                                                                                                                                                                                 |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rovo proposes; it never decides**  | A TypeScript matcher with no AI decides what is flagged, and a person approves every decision.                                                                                                  |
| **Permission-aware everywhere**      | Every read checks access as the person asking, and any error means _deny_. Nobody sees decisions, conflicts or excerpts from projects or issues they cannot open, including through Rovo.       |
| **Restricted text stays restricted** | Decisions in role-restricted comments, or on issues with a security level, are never captured.                                                                                                  |
| **Minimal data**                     | The app stores ids, decision text and short excerpts, never issue or page bodies. Account ids are reported weekly to Atlassian and erased when an account closes ([PRIVACY.md](PRIVACY.md)).    |
| **No egress**                        | Everything runs on Atlassian. Every deploy reports _eligible for Runs on Atlassian_.                                                                                                            |
| **Tested**                           | 161 tests, about 97% line coverage of the domain and service code, CI on every push, and a security review with OpenGrep's Forge rules ([report](security-audit-artifacts/SECURITY-REVIEW.md)). |

## Limitations (stated up front)

- **Matching is literal.** Phrases match whole words, in order, case-insensitively, with aliases and a `*` wildcard. It **will miss paraphrases** and can flag false positives. Use "Not a conflict" and the rule tester to tune it. Negated mentions ("we must not call Stripe") become _Review suggested_, not conflicts.
- **The app is installed in Jira only.** Confluence decisions are captured by pasting them into the Rovo agent in Jira, which keeps a link to the page ([why](DECISIONS.md)).
- **Teamwork Graph is in Preview.** Some queries return little or nothing today, and the app labels what it shows honestly.

## Codegeist 2026 bonus checklist

| Bonus                      | Status                                    | Evidence                                                                                                                                             |
| -------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Best Agents (Rovo)         | Built and verified on a Rovo-enabled site | `rovo:agent`, 6 actions (5 read, 1 create), 2 reusable `rovo:skill`s                                                                                 |
| Teamwork Graph integration | Reads, using curated queries as the user  | `atlassianTeamsBySpace`, `jiraSpaceWorkItems`, `jiraWorkItemHierarchy` (impact view; the epic and other work under it, flagged if it also conflicts) |
| Marketplace                | Not entered                               | [Listing pack](docs/MARKETPLACE.md) prepared                                                                                                         |
| Atlassian MCP              | Not built                                 | —                                                                                                                                                    |

## Install

**Judges and testers:** use the installation link in the Devpost submission, then follow [docs/JUDGE-WALKTHROUGH.md](docs/JUDGE-WALKTHROUGH.md), which takes about 10 minutes.

**Developers:**

```bash
nvm use && npm ci && npm run check      # Node 24, typecheck + lint + format + tests
forge register                          # once: creates your own app id
forge deploy -e development
forge install -e development --site your-site.atlassian.net --product jira
```

**Demo data** (runs on your machine; your token never leaves it):

```bash
JIRA_SITE=https://your-site.atlassian.net JIRA_EMAIL=you@example.com JIRA_API_TOKEN=… \
  node scripts/seed-demo.mjs PROJ          # add --dry-run to preview
```

## Project map

```
manifest.yml               Forge modules, scopes, Rovo agent, actions and skills
src/
  domain/                  pure logic: matcher, scope, flag state machine, parsers (no I/O)
  services/                decisions, evaluation, resolution, impact, privacy
  handlers/                resolvers, event triggers, queues, Rovo actions
  jira/  twg/  storage/    Jira REST, Teamwork Graph and Forge SQL adapters
  frontend/                UI Kit: register page and issue panel
assets/agent/prompt.md     Rovo agent prompt
skills/                    reusable Rovo skills (decision-check, decision-capture)
test/                      161 Vitest tests, plus an in-memory store with SQL semantics
scripts/seed-demo.mjs      demo data for your own site
```

## Project docs

| Doc                                                               | What's inside                                                 |
| ----------------------------------------------------------------- | ------------------------------------------------------------- |
| [ARCHITECTURE.md](ARCHITECTURE.md)                                | Modules, data flow, storage, permission model, scopes, bounds |
| [DECISIONS.md](DECISIONS.md)                                      | Design decisions and what would change them                   |
| [TESTING.md](TESTING.md)                                          | Test inventory, coverage, live verification, known gaps       |
| [PRIVACY.md](PRIVACY.md)                                          | Data stored, who sees what, reporting and erasure             |
| [SECURITY-REVIEW.md](security-audit-artifacts/SECURITY-REVIEW.md) | White-box review and scanner triage                           |
| [JUDGE-WALKTHROUGH.md](docs/JUDGE-WALKTHROUGH.md)                 | 10-minute guided test                                         |
| [PROGRESS.md](PROGRESS.md)                                        | Build log                                                     |

<p align="center"><sub>Built with Atlassian Forge (UI Kit, Forge SQL, triggers, queues, Rovo, Teamwork Graph) · TypeScript (strict) · Zod · Vitest · ESLint · Prettier · GitHub Actions</sub></p>
