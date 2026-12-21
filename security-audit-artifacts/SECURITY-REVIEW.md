# Decision Ledger: Forge security review

- **Date:** 2026-12-18
- **Code reviewed:** commit `a1bc36b` (app version 5.10.0)
- **Method:** manual white-box review following the `forge-security-review` rule set: the global baseline, plus the authn/authz, Rovo agents, injection, entry points and tenant isolation categories. The deterministic layer ran on 2026-12-18 with the user's approval: OpenGrep 1.16.2 with the 46 Forge rules, and FSRT v0.1.1. Both binaries were checksum-verified. See "Deterministic findings" and "Coverage and evidence gaps".

## Summary

| Area             | Posture                                                                                                                                                                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry points     | 2 UI Kit modules with resolvers (14 resolver functions), 3 event triggers, 2 scheduled triggers, 2 queue consumers, 6 Rovo actions. No web triggers, no `apiRoute`, no remotes.                                                                                   |
| AuthZ            | Every user-invoked path re-checks as the user (`asUser()` reads or `mypermissions`). Errors deny. `asApp()` is used only in event, queue and scheduled handlers (no user input) and once in `recheckIssue`, right after an `asUser()` check on the same issue id. |
| Rovo             | All actions read as the caller. The create action takes identity from the invocation context, validates every LLM input, and is a draft only; Rovo shows its own confirmation card.                                                                               |
| Injection        | All SQL is parameterized. Interpolated `LIMIT` values are integers clamped by `safeLimit`. JQL values are quoted and escaped (`scopeToJql`, tested). No `eval`, `Function`, `innerHTML` or `executeRaw`.                                                          |
| Tenant isolation | Forge SQL is per installation. Module-level state is stateless (`new SqlStore()`); per-request caches only.                                                                                                                                                       |
| Egress / CSP     | No `permissions.external`, no `permissions.content`. Bundled icon. Runs on Atlassian eligible.                                                                                                                                                                    |
| Secrets          | None in code or config. The seed script reads the user's token from the environment on their own machine and never logs it.                                                                                                                                       |
| Dependencies     | `npm audit`: 0 vulnerabilities after overriding `prosemirror-view` to ≥1.42.3 (GHSA for a paste-handling XSS, via `@forge/react` → `@atlaskit/*`).                                                                                                                |

**Confirmed findings: 1 (Low), fixed in v5.11.0.** Security concerns needing validation: 5, of which 1 is fixed.

| Item                               | Status                                                                                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-1 restricted comments and issues | **Fixed** (v5.11.0): capture skips comments with `visibility` and issues with a security level; unknown counts as restricted. Tests: `test/client.test.ts`. |
| Concern 2: `*` scope on drafts     | **Fixed** (v5.11.0): `saveDecision` requires Jira admin for `*`.                                                                                            |
| Concerns 1, 3, 4, 5                | Open, documented.                                                                                                                                           |

---

## Confirmed exploitable findings

### F-1 Decisions captured from restricted comments or issues are shown to people who cannot see the source

- **CVSS 3.1:** `CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:U/C:L/I:N/A:N`, **3.5 (Low)**
- **CWE:** CWE-863 (Incorrect Authorization), CWE-200 (Exposure of Sensitive Information)

**Trace.**

1. Source: a Jira comment whose `visibility` is restricted to a role or group, or a comment on an issue with an issue security level.
2. Capture: `onIssueCommented` reads the comment **as the app**. `getCommentText` ignores the comment's `visibility` field:
   ```ts
   const res = await requester(who).requestJira(route`/rest/api/3/issue/${issueId}/comment/${commentId}`, {
   ```
   (`src/jira/client.ts`, called with `'app'` from `src/handlers/events.ts`: `const c = await getCommentText('app', issue.id, comment.id);`)
3. Storage: `captureFromJiraComment` stores the statement, the rationale and a 1,000-character excerpt as a draft scoped to the issue's project.
4. Sink 1, the register: `listDecisions` and `getDecision` return whole decisions, including `statement`, `rationale` and `sourceExcerpt`, to anyone who can browse **one** project in scope (`visibleTo`). They do not check that the viewer can see the source comment or issue.
5. Sink 2, the issue panel: `loadState` lists "drafts captured from this issue" to anyone who can open the issue, regardless of comment visibility.

**Exploitability and impact.** A user in project PLAT who is not in the restricted role can read a decision their colleagues wrote in a restricted comment, as soon as it is posted, before any approver acts. On the panel, issue-level security is honoured, because the panel re-reads the issue as the user and gates the excerpt with `visibleSource`. Comment-level restriction is not honoured anywhere, and the register does not apply `visibleSource` at all. The exposure is limited to text the victim deliberately marked with `Decision:`.

**PoC.**

1. As a project admin of `PLAT`, add a comment on any PLAT issue, with visibility _Administrators_ (lock icon in the comment editor):
   `Decision: Acquire ACME Corp in Q2.` / `Why: Board approved on 17 Dec.`
2. As a second user who can browse PLAT but is not in the _Administrators_ role, open **Apps → Decision Ledger → Drafts**. The draft "Acquire ACME Corp in Q2" shows, and opening it shows the reason and the excerpt.
3. As the same user, open the issue. The Decision Ledger panel lists the draft under the drafts captured from this issue.
4. **Expected secure behavior:** restricted comments are not captured, or the draft is visible only to people who can see the comment.

**Remediation (advisory).**

- At capture, skip comments that have a `visibility` restriction and issues that have a security level.
- Alternatively, store a `restricted` marker and, in `listDecisions`, `getDecision` and the panel, show drafts and excerpts only after an `asUser()` read of the source comment succeeds.
- Add a test with a restricted comment fixture.

---

## Security concerns (needs validation)

1. **Open-flag counts include issues the viewer cannot see.** `listDecisions` returns `openFlags` from `countOpenFlagsByDecision()`, which counts every issue. A viewer can learn that N issues they cannot open conflict with a decision. That is a count only; no keys or text are exposed. The impact view and Rovo already re-check each issue as the user. Consider counting only visible issues, or labelling it "across all issues".
2. **Any user who can see a draft can widen its scope to `*`.** `browseChecker` returns `true` for `'*'`, so `requireBrowseAll(['*'])` passes in `saveDecision` for drafts. A user who can already read a draft (which requires browse on one scope project) could republish its text to every user of the site. Approving `*` still needs Jira admin. Consider requiring `ADMINISTER` to set `*` even on drafts.
3. **No rate limit on draft creation.** Drafts can be created through `Decision:` comments (at most 5 per comment), `saveDecision`, and `propose-decision`. Any user can create them, by design, because drafts are inert. Storage could grow, bounded by Forge SQL quotas. Consider a per-user daily cap.
4. **Indirect prompt injection through matched snippets.** Rovo answers include snippets of issue text the caller can already read. A crafted issue summary could try to steer the agent. Impact is limited: read actions are permission-checked, the only write action creates an inert draft, and Rovo shows a confirmation card before running it. Needs runtime validation against adversarial issue text.
5. **Logged error messages.** `safely()` and some handlers log `e.message`. Jira error bodies are not logged (only status codes), and no tokens are handled. Review log output in production for incidental personal data.

## Verified as safe (selected)

- `recheckIssue`: `getIssue('user', issue.id)` precedes `getIssue('app', issue.id)` on the same id (`src/handlers/panelResolver.ts`).
- `resolveFlag`: `canEditIssue(issue.id)` as the user; the issue id comes from the platform context, not the payload. The decision id from the payload is checked to be approved, and the flag key is (issue, decision).
- `approveDecision` and `revokeDecision`: `requireApprover(cur.scope.jiraProjects)` on the stored scope, not the payload. Editing an approved decision checks the old and new scope together.
- Rovo actions:
  - Every read goes through `canBrowseProject` / `getIssue('user')`.
  - `propose-decision` takes the actor from `context.principal.accountId`, refuses `*`, and checks browse on each project.
  - Links are reduced to a numeric page id on `*.atlassian.net/wiki`.
  - All of this is covered in `test/rovoActions.test.ts`.
- Privacy erasure acts only on account ids the app itself reported (`runPrivacyCycle`), and `eraseAccount` re-validates the id format before running `LIKE`.

## Deterministic findings (triage)

Every hit was checked against the code and the manifest. No hit was confirmed.

| Tool / rule                                                  | Location                                                             | Verdict                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenGrep `forge-webtrigger-missing-auth` (ERROR)             | `src/handlers/queues.ts` `runBackfillConsumer`                       | **Dropped, not a web trigger.** The manifest wires `run-backfill` → `index.runBackfillConsumer` to a queue `consumer` (`decision-backfill`). The app declares no `webtrigger` modules. The rule's own guidance requires manifest correlation for this check.        |
| OpenGrep `forge-module-state-holds-request-data` (WARNING)   | `src/handlers/queues.ts` `backfillQueue.push(...)`                   | **False positive.** `backfillQueue` is a module-level `Queue({ key })` and is only called; no request or tenant data is written to module scope. The push body goes to the platform queue for this installation.                                                    |
| OpenGrep `forge-sensitive-data-console-logging` (2× WARNING) | `docs/forge-template/src-original/resolvers/*.js` `console.log(req)` | **Not deployed** (the original `forge create` scaffold, kept for reference). The folder was removed from the repo in response.                                                                                                                                      |
| FSRT v0.1.1                                                  | all entry points                                                     | **0 findings, but not evidence.** For every function key, FSRT logged `analyzing resolver def: DefId(809)` and reported `"scanned": [""]`. It does not appear to resolve handlers re-exported from `src/index.ts` (`export { handler as panelResolver } from ...`). |

## Coverage and evidence gaps

| Tool / category                      | Status                                                                                                                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FSRT (atlassian-labs, pinned v0.1.1) | **Run** (last on 2026-12-21): 0 findings, but **not evidence**: it reports `"scanned": [""]` because it does not resolve handlers re-exported from `src/index.ts`.                                       |
| OpenGrep 1.16.2 + 46 Forge rules     | **Run** over all source files (last on 2026-12-21, after the privacy-report change): 2 hits, both triaged above as not vulnerabilities.                                                                  |
| `npm audit`                          | Run: 0 vulnerabilities.                                                                                                                                                                                  |
| `forge lint`                         | Run: no issues.                                                                                                                                                                                          |
| Category indexes loaded              | Global, authn-authz, rovo-agents, injection, webtrigger-entrypoints.                                                                                                                                     |
| Not loaded                           | egress-remotes (no egress declared), secrets-storage (no secrets), manifest-config (no CSP or content permissions), tenant-isolation and auditing (reviewed manually against the global baseline), misc. |
| Runtime verification needed          | F-1 PoC on a site with two users; concern 4 (adversarial prompts).                                                                                                                                       |

OpenGrep's result is a real pass over all source files. FSRT's zero is **not** a clean result. To get FSRT coverage, a later change could point the manifest handlers at modules that export the functions directly.
