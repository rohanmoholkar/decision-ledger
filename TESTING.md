# Testing

## Run it

```bash
nvm use            # Node 24 (see .nvmrc)
npm ci
npm run check      # typecheck + lint + format check + tests
npm run test:coverage
npm audit --audit-level=high
forge lint         # manifest and scope checks (needs the Forge CLI)
```

CI runs the same steps, apart from `forge lint`, on every push to `main` (`.github/workflows/ci.yml`).

## What the automated tests cover

As of 2026-12-21: **161 tests in 13 files, all passing.** Coverage of `src/domain` and `src/services` is about 97% of lines and 90% of branches. CI fails below 90% lines, 90% functions or 85% branches.

| File                  | Tests | What it proves                                                                                                                                                                                               |
| --------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `matcher.test.ts`     | 22    | Normalization (Unicode, zero-width chars, `IE11` → `ie 11`), aliases, `*` wildcard, negation → review, bounds, no regex injection                                                                            |
| `evaluate.test.ts`    | 24    | Scope rules (empty scope never matches, `*`, labels and components), content hash stability, flag state machine                                                                                              |
| `capture.test.ts`     | 12    | `Decision:` / `Why:` / `Avoid:` parsing, limits, ADF to text                                                                                                                                                 |
| `services.test.ts`    | 29    | Drafts are inert; duplicate events are no-ops; concurrent flag writes; approve, revise, revoke, supersede; resolutions; every refusal path                                                                   |
| `rovoActions.test.ts` | 20    | Rovo actions: hidden projects and issues never leak, ids never returned, malformed LLM input refused, drafts attributed to the caller from context, `*` refused, foreign links dropped, idempotent proposals |
| `graph.test.ts`       | 6     | Teamwork Graph: ARIs, named queries, page-size cap, parsing, graceful failure on HTTP, GraphQL errors and garbage                                                                                            |
| `impact.test.ts`      | 4     | Impact view drops issues the viewer cannot open and never counts them                                                                                                                                        |
| `links.test.ts`       | 16    | Only a numeric page id survives from a user-supplied link; other hosts, `http:` and `javascript:` are refused                                                                                                |
| `privacy.test.ts`     | 4     | Every stored account id is reported once; closed accounts are erased everywhere; unknown ids in a response are ignored                                                                                       |
| `seedData.test.ts`    | 5     | The demo seed script's promised outcomes match the real matcher                                                                                                                                              |
| `client.test.ts`      | 4     | Restricted comments and issues with a security level are detected, so capture can fail closed                                                                                                                |
| `format.test.ts`      | 6     | UI helpers, local dates, JQL escaping                                                                                                                                                                        |

Storage is exercised through `test/memoryStore.ts`. It has the same uniqueness and conditional-write semantics as the SQL schema, so idempotency and race handling are tested without a database.

## What is not covered automatically (honest gaps)

- **UI Kit components** (`src/frontend/*.tsx`): checked live only.
- **The register and panel resolvers** (`src/handlers/registerResolver.ts`, `panelResolver.ts`): their permission rules are simple calls into `src/jira/permissions.ts` and the tested services. They were verified live (below), not unit tested.
- **SQL dialect**: `SqlStore` runs only on Forge SQL. Every query has been exercised on the live sites, apart from the privacy queries, which are verified by the scheduled run (see PROGRESS.md).
- **Rovo's language model**: answers vary. The deterministic parts (actions) are tested. The agent behaviour below was checked by hand.

## Verified live

Site: https://one-atlas-g0c6l.atlassian.net (Forge demo site; Jira, Confluence, Rovo). Earlier checks were on a Jira Free site.

| Scenario                                                                                                                 | Result |
| ------------------------------------------------------------------------------------------------------------------------ | ------ |
| `Decision:` comment → draft appears in the register; approve → backfill re-checks existing issues                        | Pass   |
| New issue "Call Stripe SDK from checkout service" → panel shows **Possible conflict** with matched phrases               | Pass   |
| Word-order miss produced "Review suggested"; adding a phrase and saving revision 2 re-checked the issue and escalated it | Pass   |
| Override with a reason, with "propose superseding decision" → resolution recorded, "Revisit: …" draft created            | Pass   |
| Approve button disabled without permission; enabled for project admin                                                    | Pass   |
| Rovo: "Does this plan contradict anything: integrate the Stripe SDK…" → Possible conflict, matched phrase, who/when      | Pass   |
| Rovo: "Can you summarize the contradictions found?" → open conflicts grouped by decision                                 | Pass   |
| Rovo: capture from pasted Confluence text and link → Rovo "Please review" card → 2 drafts with working page link         | Pass   |
| Impact view: flagged work plus teams and recent work from Teamwork Graph                                                 | Pass   |
| Every deploy: "eligible for the Runs on Atlassian program"                                                               | Pass   |

## Demo data

`scripts/seed-demo.mjs` creates a decision-record issue with two `Decision:` comments, plus four work items with known outcomes. You run it on your own site with your own API token; it never leaves your machine. `node scripts/seed-demo.mjs PROJ --dry-run` shows what it would do. `test/seedData.test.ts` keeps its promised outcomes honest.
