# Decision Ledger: Architecture

Status: **as built**, version 5.10 (2026-12-18). Platform facts were checked against developer.atlassian.com on 2026-12-18 and verified on a live site where marked "(verified)". Design history is in [DECISIONS.md](DECISIONS.md).

## 1. What the app does

Decision Ledger keeps a register of the decisions a software team has made. It flags new Jira work that appears to contradict an approved decision.

- **Capture.** There are three ways to capture a decision:
  - a `Decision:` line in any Jira comment
  - a manual form
  - Rovo: paste the decision text, for example from a Confluence page, and confirm
    Every capture becomes an **inert draft**.
- **Approve.** A person with the "Approve decisions" project permission (or project admin) on every project in the decision's scope approves it. Only approved decisions are enforced.
- **Detect.** When an issue is created or edited, or a decision is approved or revised, a **deterministic matcher** checks in-scope work. It yields one of three results: `Possible conflict`, `Review suggested`, or no conflict.
- **Resolve.** On the issue, anyone who can edit it can do one of three things, each recorded with who, when and why:
  - Acknowledge it.
  - Override it with a reason. This can also propose a superseding decision.
  - Mark it "not a conflict".
- **Explain.** A Rovo agent answers "why did we decide X", "what affects this issue", "does this plan contradict anything" and "what conflicts are open". It uses the same deterministic matcher and the same permission checks.

**Trust model:** Rovo may propose and explain. It never decides. TypeScript code decides what is flagged, and a human approves every decision. Nothing ever blocks saving.

## 2. Platform

| Item    | Choice                                                                  |
| ------- | ----------------------------------------------------------------------- |
| Product | Jira (the app is installed in Jira only; see D-11)                      |
| Runtime | `nodejs26.x`, arm64, 256 MB                                             |
| UI      | UI Kit (`render: native`), Atlassian Design System tokens, light/dark   |
| Storage | Forge SQL (one database per installation)                               |
| AI      | Rovo only (agent, actions, skills). No Forge LLM APIs                   |
| Egress  | None. Every deploy reports "eligible for the Runs on Atlassian program" |

## 3. Modules

| Module                   | Key                                                       | Purpose                                                                |
| ------------------------ | --------------------------------------------------------- | ---------------------------------------------------------------------- |
| `sql`                    | `main`                                                    | Forge SQL database                                                     |
| `jira:globalPage`        | `decision-register`                                       | Register: drafts, approved, history; editor; rule tester; impact view  |
| `jira:issuePanel`        | `decision-panel`                                          | Conflicts on this issue, resolve actions, drafts, connected work       |
| `jira:projectPermission` | `approve-decisions`                                       | Custom "Approve decisions" permission                                  |
| `trigger`                | `issue-changed`                                           | `avi:jira:created:issue`, `avi:jira:updated:issue`, `ignoreSelf: true` |
| `trigger`                | `issue-commented`                                         | `avi:jira:commented:issue`, `ignoreSelf: true` (capture drafts)        |
| `trigger`                | `app-lifecycle`                                           | `avi:forge:installed:app`, `avi:forge:upgraded:app` → migrations       |
| `scheduledTrigger`       | `hourly-migrations`, `weekly-privacy-report`              | Migration safety net; personal data reporting                          |
| `consumer`               | `migration-consumer`, `backfill-consumer`                 | Schema migrations; bounded re-check after approve or revise            |
| `rovo:agent`             | `decision-ledger-agent`                                   | "Decision Ledger" agent                                                |
| `rovo:skill`             | `decision-check` (read-only), `decision-capture` (create) | Reusable playbooks; the agent only sees tools that come through skills |
| `action`                 | 5 × GET, 1 × CREATE                                       | See §7                                                                 |

## 4. Data flow

```
Jira issue created / updated                      Jira comment with "Decision:" lines
        │ trigger (asApp, ignoreSelf)                     │ trigger
        ▼                                                 ▼
re-fetch issue (asApp) → WorkItem                  parse markers → INSERT draft (UNIQUE source) → audit
        ▼
approved decisions in scope (project / labels / components; empty scope = never)
        ▼
matcher(text, rules)  — pure, bounded, deterministic
        ▼
INSERT evaluation  PK = type:id:contentHash:decisionId:revision   ← duplicate events are no-ops
        ▼
conditional upsert of flag (one per issue × decision)            ← lost races retried once

Approve / revise ─► queue {decisionId, revision, cursor} ─► consumer: one JQL page (50) per run,
                    stops on a newer revision, at most 500 issues per backfill
```

The flag state machine is in `src/domain/flagState.ts`. A new revision of the decision or an edit to the issue re-opens a flag. "Not a conflict" and "overridden" stick for the same revision. No conflict on re-check clears the flag.

## 5. Storage (Forge SQL)

| Table            | Key                                      | Holds                                                                                             |
| ---------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `decisions`      | `id`, UNIQUE `(source_type, source_ref)` | Decision text, scope/rules/deciders as JSON, status, revision, source link and ≤1000-char excerpt |
| `evaluations`    | `eval_key`                               | One row per (item content, decision revision), with the matched phrases                           |
| `flags`          | `(item_type, item_id, decision_id)`      | Current state per issue × decision; index `(decision_id, status)`                                 |
| `resolutions`    | `id`                                     | Append-only: acknowledge / override (reason) / not a conflict                                     |
| `decision_audit` | `id`                                     | Append-only: create, edit, approve, revoke, supersede                                             |

Migrations run through `migrationRunner`, enqueued on install, on upgrade and hourly. Timestamps are epoch ms. Every query is parameterized, and LIMIT values are clamped integers.

**Minimal data.** The app stores Atlassian ids and keys, the decision text, and short excerpts. It never stores issue descriptions or page bodies; the content hash is computed in memory. Names are looked up live, as the viewer. Personal data is account ids only, and they are reported weekly (§9).

## 6. Permissions (server side, as the user, fail closed)

| Action                            | Check                                                                                                                  |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| See a decision (register, Rovo)   | `BROWSE_PROJECTS` on at least one project in its scope. Empty scope means nobody sees it                               |
| See the panel / flags on an issue | Issue re-fetched `asUser()`. Without access the panel shows nothing                                                    |
| See a decision's source excerpt   | The viewer can open the source issue; otherwise it shows "restricted"                                                  |
| Save a draft / edit               | `BROWSE_PROJECTS` on every project in scope                                                                            |
| Approve, revise, revoke           | Custom permission **or** `ADMINISTER_PROJECTS` on **every** scoped project (old and new scope); `*` needs `ADMINISTER` |
| Resolve a flag                    | `EDIT_ISSUES` on the issue                                                                                             |
| Rovo: list conflicts, impact view | Each flagged issue re-read `asUser()`. Restricted issues are dropped, never counted                                    |
| Rovo: propose a draft             | Identity from the invocation context (never from inputs); `BROWSE_PROJECTS` on every named project; `*` refused        |

Any error in a permission call means **deny**. Since v5.6 the HTTP status is logged, with no user data. Display conditions are never used for authorization.

## 7. Rovo

| Action                         | Verb   | Does                                                                                                      |
| ------------------------------ | ------ | --------------------------------------------------------------------------------------------------------- |
| `search-decisions`             | GET    | Approved decisions the caller can see, by words and/or project                                            |
| `explain-decision`             | GET    | What, why, who decided, who approved, when, source link                                                   |
| `check-text-against-decisions` | GET    | Runs the matcher on a plan or draft ticket. Stores nothing                                                |
| `decisions-affecting-issue`    | GET    | Flags on an issue and its child issues (JQL `parent =`, as the user)                                      |
| `list-open-conflicts`          | GET    | Unresolved flags on issues the caller can open, grouped by decision                                       |
| `propose-decision`             | CREATE | Saves a decision the user confirmed as an inert draft. Rovo shows its own "Please review" card (verified) |

All inputs come from the LLM. They are Zod-validated and never used for authorization. Outputs use plain words ("Possible conflict"), never internal codes.

Verified limits:

- An agent built with Forge cannot read the Confluence page being viewed.
- The actions do not run on Confluence pages, because the app is installed in Jira only.
- So capture from Confluence happens in Jira's Rovo chat, from pasted text plus the page link. Only the numeric page id is kept from the link (`src/domain/links.ts`).

## 8. Teamwork Graph (read only)

Curated queries are called `asUser()`, so results are permission-filtered by the graph:

- `atlassianTeamsBySpace`: teams linked to each project in a decision's scope (impact view, issue panel).
- `jiraSpaceWorkItems`: most recently updated work per scoped project, marked with this decision's flag (impact view). On the demo site it returned only recently active items, so it is labelled "most recently updated", not "all".
- `jiraWorkItemHierarchy`: related work on the issue panel. Preview limitation: any `kinds` argument fails with "In evaluation not implemented yet", and without it the result was empty on both sites.

Scopes: `read:graph:issue:jira`, `read:graph:project:jira`, `read:graph:team:atlassian`. Graph failures degrade to a short notice; they never break the panel. The graph's write path (`graph:connector`) is for third-party data and was not used (D-06).

## 9. Privacy

A weekly scheduled trigger reports every stored account id with `privacy.reportPersonalData`. For accounts reported `closed`, the id is replaced with `erased-account` everywhere: creator, approver, deciders, resolvers and audit. `updated` needs no action, because no profile data is cached. See [PRIVACY.md](PRIVACY.md).

## 10. Scopes (least privilege)

| Scope                       | Why                                                                                                                                                |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read:jira-work`            | Required by the issue created, updated and commented events. Read issues and comments; JQL search for backfill and child issues; permission checks |
| `read:jira-user`            | Show deciders and approvers by name in Rovo answers (`/rest/api/3/user`, as the user)                                                              |
| `read:graph:issue:jira`     | Teamwork Graph work items                                                                                                                          |
| `read:graph:project:jira`   | Teamwork Graph space (project) nodes                                                                                                               |
| `read:graph:team:atlassian` | Teams linked to a project                                                                                                                          |
| `report:personal-data`      | Weekly personal data report (`privacy.reportPersonalData`). Without it the report-accounts API answers 401                                         |

Not requested:

- `write:jira-work`: the app never writes to Jira.
- Any Confluence scope: see D-11.
- `storage:app`: Forge SQL does not need it.
- Any `permissions.external`.

## 11. Bounds and resilience

| Limit                                | Value                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------- |
| Matcher text                         | 20,000 chars; 50 phrases × 200 chars; ≤12 tokens a phrase; 300 compiled phrases; 20 hits |
| Decisions evaluated per item         | 200                                                                                      |
| Backfill                             | 50 issues per run, 500 per decision revision, stops on a newer revision                  |
| Event retries                        | `InvocationError` with `retryAfter` 30 s on 429 / 5xx                                    |
| Rovo / impact view                   | ≤30 flags re-checked as the user, ≤15 shown, ≤5 projects in the graph view               |
| Teamwork Graph                       | `first` clamped to 25 (curated-query limit)                                              |
| No user-supplied regular expressions | Patterns are literal words plus `*` for exactly one word                                 |
