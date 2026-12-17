# Decision Ledger: Architecture

Status: **Phase 1 design** (2026-12-18). Nothing here is built yet. Every platform fact below was
checked against the current Forge docs (Markdown sources from `developer.atlassian.com/platform/forge/llms.txt`)
on 2026-12-18. Items marked **VERIFY** must be confirmed with `forge lint` or a live spike in Phase 2.

## 1. What the app does

Decision Ledger captures team decisions from Jira comments, a manual form, and (P0.5) Confluence pages.
A person with the right permission approves each decision. The app then flags Jira work that appears
to contradict an approved decision.

**Trust model:** a deterministic TypeScript matcher decides what is flagged. A human approves every
decision before it is enforced. There is no AI in the decision path (Rovo is out of scope, see DECISIONS.md D-02).

## 2. Platform targets

| Item             | Choice                                                                         | Source                               |
| ---------------- | ------------------------------------------------------------------------------ | ------------------------------------ |
| Products         | Jira (P0), Confluence (P0.5 capture)                                           | —                                    |
| Function runtime | `nodejs26.x` (docs: "recommended"; `nodejs24.x` and `nodejs22.x` also allowed) | manifest-reference                   |
| Local CLI        | Node 24.24.0 (CLI supports 22.x/24.x only)                                     | getting-started (updated 2026-11-26) |
| UI               | UI Kit (`render: native`)                                                      | DECISIONS.md D-03                    |
| Storage          | Forge SQL                                                                      | DECISIONS.md D-04                    |
| Egress           | **None**. Aim for Runs on Atlassian eligibility                                | §8                                   |

## 3. Modules (all keys verified in the module reference)

| Module             | Key                            | Purpose                                                                                                             | Tier    |
| ------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------- |
| Issue panel        | `jira:issuePanel`              | Shows conflicts on this issue and lets the user resolve them. Also shows drafts captured from this issue's comments | P0      |
| Global page        | `jira:globalPage`              | Decision register: list, draft review, approve, edit scope and rules, manual form                                   | P0      |
| Project permission | `jira:projectPermission`       | Custom **"Approve decisions"** permission that admins grant in permission schemes                                   | P0      |
| Trigger            | `trigger`                      | `avi:jira:created:issue`, `avi:jira:updated:issue`, `avi:jira:commented:issue`, with filter `ignoreSelf: true`      | P0      |
| Consumer + queue   | `consumer`                     | Backfill: when a decision is approved or revised, re-evaluate in-scope issues in bounded batches                    | P0      |
| Function           | `function`                     | Handlers for the above                                                                                              | P0      |
| Byline item        | `confluence:contentBylineItem` | "Decisions on this page": capture drafts from the page                                                              | P0.5    |
| Trigger            | `trigger`                      | `avi:confluence:created:page`, `avi:confluence:updated:page` (capture only)                                         | P0.5    |
| Scheduled trigger  | `scheduledTrigger`             | Weekly personal-data reporting (privacy API); optional reconcile                                                    | Phase 5 |

Not used: Confluence has no `pagePanel` module. Its options are `contentBylineItem`, `pageBanner`
and `contentAction`. `pageBanner` is a possible later addition to surface Confluence conflicts (P4).

## 4. Data flow

```
Jira issue created/updated/commented
        │  (trigger, ignoreSelf, at-most 25 s runtime)
        ▼
normalize(issue) ─► contentHash = sha256(summary + description text + labels + components)
        │
        ├─ comment contains "Decision:" marker ─► insert DRAFT (inert)
        ▼
load APPROVED decisions whose scope matches (project / labels / components)
        ▼
matcher(text, decision.rules)  ── pure, deterministic, unit-tested
        ▼
INSERT evaluation ... UNIQUE(item, contentHash, decisionId, decisionRev)   ← idempotency
        ▼
upsert flag (one open flag per item×decision) ─► issue panel reads flags

Decision approved / revised ─► push {decisionId, rev, cursor} to queue
        ▼
consumer: JQL page of in-scope issues (bounded batch) → evaluate → push next cursor
```

**Results:** `NO_CONFLICT | POSSIBLE_CONFLICT | REVIEW_REQUIRED`

- `POSSIBLE_CONFLICT`: a contradiction phrase matched.
- `REVIEW_REQUIRED`: the item is in scope and touches the decision's subject terms, but no contradiction phrase matched. Shown quietly.
- Nothing ever blocks saving. The app only reads Jira and never writes to issues.

## 5. Storage schema (Forge SQL, created by `migrationRunner`)

```sql
decisions(
  id VARCHAR(36) PK, revision INT NOT NULL, title VARCHAR(200), statement TEXT, rationale TEXT,
  status ENUM('draft','approved','superseded','revoked'),
  scope_json JSON,            -- {jiraProjects:[], labels:[], components:[], confluenceSpaces:[]}
  rules_json JSON,            -- {contradictionPhrases:[], aliases:{}, subjectTerms:[]}
  source_type ENUM('jira_comment','confluence_page','manual'), source_ref VARCHAR(500),
  source_excerpt VARCHAR(1000),  -- minimal excerpt only
  supersedes_id VARCHAR(36) NULL,
  created_by VARCHAR(128), approved_by VARCHAR(128) NULL, approved_at DATETIME NULL,
  updated_at DATETIME, UNIQUE(source_type, source_ref)   -- re-capturing the same source is a no-op
)
decision_deciders(decision_id, account_id, PRIMARY KEY(decision_id, account_id))
evaluations(
  id BIGINT AUTO_INCREMENT PK, item_type ENUM('jira_issue','confluence_page'), item_id VARCHAR(64),
  content_hash CHAR(64), decision_id VARCHAR(36), decision_rev INT,
  result ENUM('NO_CONFLICT','POSSIBLE_CONFLICT','REVIEW_REQUIRED'), matched_json JSON, created_at DATETIME,
  UNIQUE(item_type, item_id, content_hash, decision_id, decision_rev)   -- duplicate events are no-ops
)
flags(
  item_type, item_id, decision_id, status ENUM('open','acknowledged','overridden','false_positive'),
  last_evaluation_id, updated_at, PRIMARY KEY(item_type, item_id, decision_id)
)
resolutions(id PK, item_type, item_id, decision_id, decision_rev, action, reason TEXT,
            actor_account_id, created_at, new_decision_id NULL)   -- append-only audit
```

Stored data is limited to Atlassian IDs and keys, the decision text, and excerpts of at most 1,000 characters.
The app never stores whole issue descriptions or page bodies. The content hash is computed in memory.

**Limits that matter** (limits-sql): 128 MiB in development, 1 GiB in production; 150 DML requests per second;
SELECT timeout 5 s. Forge storage is data-residency enabled (hosted-storage-data-lifecycle).

## 6. Permissions model (server side, fail closed)

| Action                           | Check (in resolver, `asUser()` where noted)                                                                                 | On error                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| View panel on issue              | Jira only renders the panel for users who can see the issue. Resolver re-fetches the issue `asUser()`                       | Show nothing                                 |
| See decision source excerpt      | `asUser()` read of the source (Jira comment or Confluence page)                                                             | Show "source restricted" without the excerpt |
| Approve, edit, revoke a decision | Custom "Approve decisions" permission **or** `ADMINISTER_PROJECTS` on **every** project in scope (`asUser()` mypermissions) | Deny                                         |
| Resolve a flag                   | User can **edit** the issue (`asUser()` permissions check)                                                                  | Deny                                         |
| Create a draft                   | Any user who can view the source item                                                                                       | Deny                                         |

Display conditions only control what is shown. They are never used for authorization.
Event handlers run with `asApp()`. Anything they store is shown later only through the `asUser()` checks above.

## 7. Scopes (least privilege; justify each)

| Scope                                                                                                                                      | Why                                                                                                                                                     | Tier    |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `read:jira-work`                                                                                                                           | Required by the issue created, updated and commented events (events-reference/jira). Also used to read issue fields and search in-scope issues with JQL | P0      |
| `storage:app`                                                                                                                              | App storage API (scopes-forge). **VERIFY** whether Forge SQL needs it                                                                                   | P0      |
| `read:confluence-content.summary`                                                                                                          | Required by Confluence page events (events-reference/confluence)                                                                                        | P0.5    |
| Confluence page-body read scope                                                                                                            | Parse the "Decision" section when capturing. **VERIFY** the exact scope with `forge lint`                                                               | P0.5    |
| `read:graph:project:jira`, `read:graph:team:atlassian`, `read:graph:issue:jira`, `read:graph:page:confluence`, `read:graph:user:atlassian` | Teamwork Graph reads (§9). Added only if the spike passes                                                                                               | P2      |
| `report:personal-data`                                                                                                                     | Privacy API, for reporting stored account IDs (Marketplace requirement)                                                                                 | Phase 5 |

Deliberately **not** requested: `write:jira-work` (the app never edits issues), `write:confluence-content`
(only needed for trashed and deleted page events, which the app doesn't use), and any `external.fetch` permission.

## 8. Runs on Atlassian

Criteria (runs-on-atlassian): only Atlassian-hosted compute and storage, data residency that matches the host,
and no egress except analytics that excludes in-scope End-User Data. Eligibility is detected automatically
and can be checked with `forge eligibility`.

**What would disqualify the app:** any `permissions.external` fetch, script, image or style entry, Forge Remote,
third-party analytics carrying user data, or an icon or font loaded from an external URL.
The plan: bundled icons only, no remotes, run `forge eligibility` in CI before every release.
Docs note: Preview releases of Forge SQL may report inaccurate eligibility, and redeploying fixes it.

## 9. Teamwork Graph (P2): what is actually possible

Verified facts (call-the-teamwork-graph-api, teamwork-graph/scopes, limitations-and-considerations):

- **Read only.** "All Teamwork Graph API scopes are read-only — there is no write access."
- It's in Preview, supported, and its schema may change with one month's notice. Raw Cypher isn't available to new apps; use **curated queries** or persisted Cypher.
- Calls are `asUser()` only, from a resolver or the bridge, and every row is permission-filtered for that user. **They can't be called from event triggers.**
- **Installing an app with graph scopes requires an organization admin.** A missing scope fails _silently_: the query returns without that data.
- Writing via `graph:connector` exists but is meant for **third-party** data. It's Jira-only, admins configure it as a Rovo connector, and there's no "decision" object type. **Not viable** (DECISIONS.md D-06).

**Planned read integration** (curated queries, max 25 rows each):

- `atlassianTeamsBySpace(spaceAri)`: "Teams affected" by a decision scoped to that Jira project.
- `jiraWorkItemHierarchy(id)`: roll a child issue's conflicts up to its epic ("what decisions affect this epic").
- `confluencePageOwners(id)`, `confluencePageContributors(id)`: suggest deciders when capturing from a page.

**Gate:** the first step in Phase 4 is an `echo` query spike on rohanmoholkar.atlassian.net (Free plan).
If the API is unavailable there, we claim nothing for the Teamwork Graph bonus.

## 10. MCP and Rovo

The `rovo:mcp` module (Preview) can expose tools to third-party MCP clients, but **requires Rovo to be activated**
(build-a-hello-world-rovo-mcp). Rovo is not available on the target site, so P1 and P4 (MCP) are **out**.
See DECISIONS.md D-02.

## 11. Bounds and resilience

- Trigger handlers: 25 s runtime (limits-invocation). Each event does one issue fetch, one SQL read of in-scope decisions, and N matcher calls in memory. Target under 2 s.
- Consumer: 55 s by default (up to 900 s with `timeoutSeconds`). Each run handles one JQL page of at most 50 issues, then pushes the next cursor. Async events are delivered at least once and the cyclic push limit is 1,000, so the backfill is capped at 1,000 batches and idempotent.
- Retries: return `InvocationError` with `retryAfter` on 429 or transient errors. At most 4 retries.
- The matcher enforces input caps: text is truncated to 20,000 characters, each decision has at most 50 phrases, and each phrase is at most 200 characters. Patterns are literal or glob only, with no user-supplied regular expressions (prevents ReDoS).
