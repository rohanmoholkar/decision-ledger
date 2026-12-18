# Decision Ledger

**Your team decided it once. Decision Ledger makes sure the next ticket doesn't quietly undo it.**

Decision Ledger is an Atlassian Forge app for Jira (Codegeist 2026, _Apps for Software Teams_). It keeps a register of your team's approved decisions. It flags new work that appears to contradict one, shows the reason and who decided, and records how each conflict was resolved. A Rovo agent answers "why did we decide this?" and "does this plan contradict anything?".

![Rovo summarizing open conflicts](docs/evidence/rovo-open-conflicts.png)

## How it works

1. **Capture.** There are three ways to capture a decision; each one becomes an **inert draft**:
   - write `Decision:` (and optionally `Why:` and `Avoid:`) in any Jira comment
   - fill in the form in **Apps → Decision Ledger**
   - paste a decision from a Confluence page into the Rovo agent and confirm
2. **Approve.** Someone with the **Approve decisions** project permission (or project admin) reviews the draft, tunes its phrases with the built-in rule tester, and approves it. Approval re-checks existing work in scope.
3. **Detect.** When an issue is created or edited, a **deterministic matcher** checks it against approved decisions in scope. The issue panel shows **Possible conflict** or **Review suggested**, with the exact phrase that matched. Nothing is ever blocked.
4. **Resolve.** Anyone who can edit the issue can acknowledge the conflict, override it with a reason (optionally proposing a new decision that supersedes the old one), or mark it "not a conflict". Each action is recorded with who and when.
5. **Explain and review.**
   - **Ask Rovo:** pick the _Decision Ledger_ agent, not the default Rovo.
   - **Impact view:** each decision shows its flagged work, plus the teams and recent work in its projects, from Teamwork Graph.

## Why you can trust it

- **Rovo proposes and explains; it never decides.** A TypeScript matcher, with no AI, decides what is flagged. A person approves every decision before it is enforced.
- **Permission-aware everywhere.**
  - Every read checks access as the person asking, and errors mean _deny_.
  - You never see decisions, conflicts or excerpts from projects or issues you cannot open, including through Rovo.
- **Minimal data.** The app stores ids, decision text and short excerpts, never issue or page bodies. Personal data is account ids only, reported weekly to Atlassian, and erased when an account is closed ([PRIVACY.md](PRIVACY.md)).
- **No egress.** Everything runs on Atlassian. Every deploy reports _eligible for Runs on Atlassian_.

## Limitations (by design, stated up front)

- **Matching is literal.** Phrases match whole words, in order, case-insensitively, with aliases and a `*` wildcard. It **will miss paraphrases** and can flag false positives. Use "Not a conflict" and the rule tester to tune it. Negated mentions ("we must not call Stripe") are shown as _Review suggested_, not as conflicts.
- **The app is installed in Jira only.** Confluence decisions are captured by pasting them into the Rovo agent in Jira; the agent keeps a link to the page. Forge keeps Jira and Confluence data in separate databases, and Atlassian's docs say an app that runs in both products can only be listed on the Marketplace as a paid app ([DECISIONS.md D-11](DECISIONS.md)).
- **Teamwork Graph is in Preview.** Related-work queries currently return nothing on our test sites, and recent work shows only recently active items. The app says so rather than guessing.

## Codegeist 2026 bonus checklist

| Bonus (2026 rules)                   | Status                                       | Evidence                                                                                                                                    |
| ------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Best Agents (Rovo)                   | ✅ Built and verified on a Rovo-enabled site | `rovo:agent` with 6 actions (5 read, 1 create) and 2 reusable `rovo:skill`s; [screenshot](docs/evidence/walkthrough/10-rovo-plan-check.png) |
| Teamwork Graph integration           | ✅ Reads, using curated queries as the user  | Impact view: teams by space, recent work by space; [screenshot](docs/evidence/decision-impact-twg.png)                                      |
| Marketplace (published or submitted) | ⏳ Not yet submitted                         | See [docs/MARKETPLACE.md](docs/MARKETPLACE.md)                                                                                              |
| Atlassian MCP                        | ❌ Not built                                 | —                                                                                                                                           |

Also: no egress, and every deploy reports _eligible for Runs on Atlassian_ (not a 2026 bonus category).

## Install

- **Judges and testers:** use the installation link in the Devpost submission. Then follow [docs/JUDGE-WALKTHROUGH.md](docs/JUDGE-WALKTHROUGH.md), which takes about 10 minutes.
- **Developers:**
  ```bash
  nvm use && npm ci && npm run check
  forge register            # once, creates your own app id
  forge deploy -e development
  forge install -e development --site your-site.atlassian.net --product jira
  ```
- **Demo data:**
  ```bash
  JIRA_SITE=https://your-site.atlassian.net JIRA_EMAIL=you@example.com JIRA_API_TOKEN=… \
    node scripts/seed-demo.mjs PROJ
  ```
  The token stays on your machine. Use `--dry-run` to preview.

## Project docs

- [ARCHITECTURE.md](ARCHITECTURE.md): modules, data flow, storage, permission model, scopes, bounds.
- [DECISIONS.md](DECISIONS.md): design decisions and what would change them.
- [TESTING.md](TESTING.md): 146 automated tests, coverage, live verification, known gaps.
- [PRIVACY.md](PRIVACY.md): data stored, who sees what, reporting and erasure.
- [PROGRESS.md](PROGRESS.md): build log.

Built with Forge (UI Kit, Forge SQL, triggers, queues, Rovo, Teamwork Graph), TypeScript in strict mode, Zod, Vitest, ESLint and Prettier, with CI on GitHub Actions.
