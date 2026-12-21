# Devpost submission: Decision Ledger (Codegeist 2026)

Copy each section into the matching Devpost field. Items in **[brackets]** are filled in at submission time.

- **Deadline:** Tuesday 22 Dec 2026, 12:00 pm Pacific (01:30 IST on 23 Dec).
- **Judging:** 5 Jan to 3 Feb 2027. The install link and the production app must keep working through 3 Feb.
- **Prizes:** one submission can win at most one grand prize and one bonus prize.

---

## Project name

Decision Ledger

## Elevator pitch (≤ 200 characters)

Your team decided it once. Decision Ledger flags new Jira work that quietly undoes an approved decision, shows why it was made, and lets a Rovo agent explain it.

## Category

Apps for Software Teams

## Bonus prizes

The Devpost form takes one bonus prize. Submitted to:

- **Best Agents (Rovo / assignable agents).** The app includes a `rovo:agent`, six `action`s, and two reusable `rovo:skill`s.

It also qualifies for **Best apps with Teamwork Graph integration** (it reads from the Teamwork Graph API); that write-up is kept below.

## About the project

### What makes it different

- **People decide, not a model.** Every captured decision starts as an inert draft. Nothing is enforced until someone with the custom "Approve decisions" permission (or a project admin) approves it.
- **Explainable, deterministic matching.** A pure TypeScript matcher shows the exact phrase that matched and understands negation ("we must _not_ call Stripe" is only _Review suggested_). Approvers tune the phrases in a live rule tester first. No LLM decides what counts as a conflict.
- **On every work item, with no setup.** The sidebar shows **1 possible conflict** or **No conflicts** on every issue. Nothing is ever blocked, and every override is recorded with who, when and why.
- **Context from Teamwork Graph.** The owning team, the epic a work item belongs to, other work under it that also conflicts, and each decision's impact across its projects.
- **A Rovo agent other agents can build on.** Six actions and two reusable skills; the read-only `decision-check` skill is safe for any agent to call.
- **Trustworthy by construction.** Permission-checked as the person asking everywhere, including Rovo; zero egress (Runs on Atlassian); 161 tests and a security review.

### Inspiration

Every software team has a few decisions it has already argued through:

- "All card payments go through PayGate."
- "We don't support IE11."
- "Mobile never calls Stripe directly."

They live in an old comment or a meeting note. Six months later, a new ticket quietly does the opposite. Nobody objects, because nobody remembers. The cost shows up late: a PCI audit finding, a revert, or a week of rework. We wanted the decision to be in the room when the new work is written.

### What it does

Decision Ledger is a Forge app for Jira that keeps a register of approved team decisions and checks new work against them.

1. **Capture.** There are three ways in, and each one creates an **inert draft**:
   - Write `Decision:` (plus optional `Why:` and `Avoid:`) in any Jira comment.
   - Use the form in **Apps → Decision Ledger**.
   - Paste a decision from a Confluence page into the Decision Ledger Rovo agent and confirm.
2. **Approve.** A person with the custom **"Approve decisions"** project permission (or project admin) reviews the draft. They tune its phrases with a live rule tester and approve it. Approval re-checks existing work in scope.
3. **Detect.** When an issue is created or edited, a **deterministic matcher** checks it against approved decisions in scope. Every work item shows its status in the sidebar (**1 possible conflict** or **No conflicts**) with no setup. Nothing is ever blocked. Expanded, or in the issue panel, it shows **Possible conflict** or **Review suggested**, with:
   - the exact phrase that matched
   - why the decision was made
   - who decided it, who approved it, and when
   - a link to where it was decided
4. **Resolve.** Anyone who can edit the issue can choose one of three actions; each is recorded with who, when and why:
   - Acknowledge it and revise the work.
   - Override it with a reason. This can also propose a new decision that supersedes the old one.
   - Mark it "not a conflict".
5. **Explain.** The **Decision Ledger Rovo agent** answers questions like these, using the same matcher and the same permission checks:
   - "Why did we decide X?"
   - "What decisions affect this epic?"
   - "Does this plan contradict anything?"
   - "Summarize the open conflicts"
6. **Impact.** Each approved decision shows:
   - the work it has flagged
   - the teams linked to its projects, from **Teamwork Graph**
   - the recent work in those projects, from **Teamwork Graph**

### How we built it

- **Forge, UI Kit, Forge SQL.** A Jira global page holds the register. A `jira:issueContext` puts the conflict status in every work item's sidebar, and an issue panel shows the full detail. A custom `jira:projectPermission` controls who can approve.
- **Event-driven and idempotent.**
  - Triggers on issue created, updated and commented, with `ignoreSelf`, re-fetch the issue and evaluate it.
  - Every evaluation is keyed by (issue content hash, decision, revision), so duplicate events are no-ops.
  - Flag updates are conditional writes, so concurrent events cannot overwrite each other.
  - Re-checking after approval runs on a Forge queue, in bounded pages.
- **A matcher we can explain.** It is a pure TypeScript module:
  - text normalization (Unicode, zero-width characters, `IE11` → `ie 11`)
  - aliases and a `*` wildcard for exactly one word
  - sentence-aware negation, so "we must **not** call Stripe" becomes _Review suggested_, not a conflict
  - hard bounds on input size, and no user-supplied regular expressions
- **Permission-aware everywhere.**
  - Every read checks access as the person asking, and any error means deny.
  - People never see decisions, conflicts or excerpts from projects or issues they cannot open, including through Rovo.
  - Decisions written in restricted comments, or on issues with a security level, are never captured.
- **Rovo.**
  - One agent with six actions: five read-only and one create.
  - Two reusable skills: `decision-check` (read-only, safe for any agent to reuse) and `decision-capture`.
  - Every input the agent passes in is validated and never used for authorization.
  - The create action only makes an inert draft, and Rovo shows its own confirmation card before it runs.
- **Teamwork Graph.** Curated queries `atlassianTeamsBySpace`, `jiraSpaceWorkItems` and `jiraWorkItemHierarchy` run as the viewer, so results are permission-filtered by the graph itself.
- **Privacy.**
  - The app stores ids and short excerpts only.
  - A weekly job reports stored account ids to Atlassian's personal data reporting API and erases closed accounts everywhere.
  - No egress: every deploy is eligible for _Runs on Atlassian_.
- **Engineering.**
  - Strict TypeScript, Zod on every input.
  - 161 Vitest tests, with 97% line coverage of the domain and service code.
  - ESLint and Prettier.
  - GitHub Actions CI: typecheck, lint, format, coverage-gated tests, `npm audit`.
  - A white-box security review, plus OpenGrep with 46 Forge rules. One low-severity finding (restricted comments), fixed.

### Challenges we ran into

- **Keeping AI out of the decision path.** It would be easy to let an LLM decide what "contradicts" a decision. We chose not to. Rovo proposes and explains; a deterministic matcher decides, and a human approves. The trade-off is stated plainly: the matcher misses paraphrases. So we built a rule tester and a "not a conflict" path instead of pretending otherwise.
- **Confluence.**
  - Forge keeps Jira and Confluence data in separate databases.
  - Atlassian's docs say an app that runs in both products can only be listed on the Marketplace as a paid app.
  - A Forge agent cannot read the page you are viewing.
  - So Confluence capture works through Rovo in Jira: paste the decision and the page link, confirm, and get a draft linked back to the page.
- **Teamwork Graph is in Preview.**
  - Some hierarchy queries are "not implemented yet".
  - "Recent work" only covers recently active items.
  - The UI labels what it shows honestly rather than implying completeness.

### Accomplishments that we're proud of

- The full loop works end to end on a real site: comment → draft → approve → flag → override with a reason → superseding draft → Rovo explains. ([screenshots](https://github.com/rohanmoholkar/decision-ledger/tree/main/docs/evidence/walkthrough))
- Zero egress, zero Forge LLM usage, and every read permission-checked as the user, with tests proving that hidden data does not leak through Rovo.

### What we learned

- Rovo agents only use tools that are attached through their skills.
- Rovo shows its own confirmation card before a CREATE action runs.
- An agent's actions only run in the product where the app is installed.
- Forge SQL partitions data per product.
- Forge SQL can't bind `LIMIT` parameters, so we pass a clamped integer instead.

### What's next

- An MCP server (`rovo:mcp`), so the same decision check works in IDE agents.
- Bitbucket pull request checks against approved decisions.
- Semantic suggestions from Rovo for new contradiction phrases, still approved by a person.

## Built with

atlassian-forge, forge-ui-kit, forge-sql, rovo, teamwork-graph, jira, typescript, react, zod, vitest, github-actions

## Installation and testing instructions (for judges)

1. Open the installation link: **[installation link]**. Choose your site and **Jira**, then accept. The app is read-only on Jira; it never edits issues.
2. Wait about a minute (the app creates its tables), then go to **Apps → Decision Ledger**.
3. Follow the 10-minute walkthrough in the repository: `docs/JUDGE-WALKTHROUGH.md`. A summary:
   1. On any issue, comment:
      ```
      Decision: All card payments go through PayGate. No product team calls Stripe directly.
      Why: Keeps PCI scope to one certified service.
      Avoid: stripe sdk, call stripe
      ```
   2. Open **Apps → Decision Ledger → Drafts**, open the draft, and click **Approve and enforce**. Approving needs project admin, or the "Approve decisions" permission.
   3. Create an issue called **Call Stripe SDK from checkout service** in the same project, and open it. In the right sidebar, under **Apps**, Decision Ledger shows **1 possible conflict**; expand it (or add the full panel with the issue's **Apps** button).
   4. **Rovo** (sites with Rovo): **Ask Rovo → agent menu → Decision Ledger**. The default Rovo agent cannot use the app's actions. Then ask _"What conflicts with our decisions are open right now?"_
4. **Requirements:**
   - Steps 1–3 work on any Jira Cloud site, including Free.
   - The Rovo steps need a site with Rovo.
   - No configuration, API keys or external services are needed.

**App ID:** `58fad6e7-9926-4d51-8fda-22d9038ce53b`

## How the project meets the main technology requirement

Decision Ledger is a Forge app (`manifest.yml`, runtime `nodejs26.x`) that integrates with **Jira**, **Rovo** and **Teamwork Graph**:

- **Jira:**
  - `jira:globalPage` (register)
  - `jira:issueContext` (conflict status in every work item's sidebar, with no setup)
  - `jira:issuePanel` (conflicts)
  - `jira:projectPermission` (approval rights)
  - `trigger` (issue created, updated and commented)
  - Jira REST, called as the user for every read the user sees
- **Rovo:** `rovo:agent` with six `action` modules and two reusable `rovo:skill` modules.
- **Teamwork Graph:** curated query reads (`atlassianTeamsBySpace`, `jiraSpaceWorkItems`, `jiraWorkItemHierarchy`), called with `api.asUser().requestTeamworkGraph`.
- **Platform:**
  - Forge SQL (`sql` module) with migrations
  - Forge queues (`consumer`)
  - scheduled triggers (migrations, weekly personal data reporting)

## Bonus write-up: Best Agents (Rovo)

The **Decision Ledger agent** (`rovo:agent`) uses six Forge `action`s:

| Action                         | Verb   | What it does                                                                                                                            |
| ------------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `search-decisions`             | GET    | Finds approved decisions the user can see                                                                                               |
| `explain-decision`             | GET    | What, why, who decided, who approved, when, plus a link to the source comment                                                           |
| `check-text-against-decisions` | GET    | Runs the deterministic matcher on a plan or a draft ticket; stores nothing                                                              |
| `decisions-affecting-issue`    | GET    | Flags on an issue and its child issues                                                                                                  |
| `list-open-conflicts`          | GET    | Unresolved conflicts on issues the user can open, grouped by decision                                                                   |
| `propose-decision`             | CREATE | Saves a user-confirmed decision (for example, pasted from Confluence) as an inert draft. Rovo shows its own "Please review" card first. |

Two **reusable skills** can be invoked as tools by other agents:

- `decision-check`: read-only, so it is safe for any agent to reuse.
- `decision-capture`: the create action.

**Safety model:**

- Rovo explains and proposes; it never decides. Flags come from a deterministic matcher, and approval needs a human with permission.
- Every action checks access as the asking user.
- The caller's identity comes from the invocation context, never from inputs.
- Links are rebuilt from ids, so no URL supplied by the model is ever stored.
- 20 automated tests cover these properties (`test/rovoActions.test.ts`).

## Bonus write-up: Best apps with Teamwork Graph integration

Decision Ledger **consumes** the Teamwork Graph API with curated queries, as the viewing user, so results are permission-filtered by the graph:

- **Decision impact view** (decision page). For each Jira space in the decision's scope:
  - **teams** linked to the space (`atlassianTeamsBySpace`)
  - the **most recently updated work** in the space (`jiraSpaceWorkItems`), each item marked with this decision's flag status
- **Issue panel and sidebar:** the teams linked to the issue's project, the epic it belongs to, and the other work under that epic (`jiraWorkItemHierarchy`), each item marked **Also conflicts** when it is flagged too. The epic itself comes from Jira as the viewer; its children come from the graph.
- **Failure handling:** graph failures degrade to a short notice; they never break the app.
- **Scopes:** least privilege, read-only: `read:graph:issue:jira`, `read:graph:project:jira`, `read:graph:team:atlassian`.

Honest limits (Preview):

- `jiraWorkItemHierarchy` works without the `kinds` filter (it returns both the parent and the children, so the app separates them); with `kinds` it returns "In evaluation not implemented yet". New hierarchy links can take a minute to appear.
- Recent work covers only recently active items. The UI says "most recently updated", not "all".

## Links

- Installation link: **[installation link]**
- Demo video (YouTube, public, under 5 minutes): https://youtu.be/9k6ZWwArVk4
- Repository: https://github.com/rohanmoholkar/decision-ledger
