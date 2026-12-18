# Decision Ledger: Design decisions

Each entry: the decision, why, and what would change it. Newest at the bottom.

## D-01 Product name and repo

`decision-ledger` is the repo, package and app name. "Decision Ledger" is the display name. (2026-12-18)

## D-02 No Rovo, no MCP

**Decision:** P1 (Rovo agent) and P4 (MCP) are out of scope.
**Why:** the target site is on Jira/Confluence Free with no Rovo. Rovo is documented for Standard, Premium and Enterprise plans.
Both `rovo:agent` and `rovo:mcp` require Rovo to be activated. The user chose not to use a Forge demo site (2026-12-18).
**Consequence:** no AI anywhere in the app. The README and Devpost won't claim the Rovo or MCP bonuses.
**Would change if:** Rovo becomes available on a site we can test on before 22 Dec.

## D-03 UI Kit, not Custom UI

**Why:** the docs say to prefer UI Kit for issue panels and global pages. UI Kit components are native Atlassian Design System
components with design tokens and light/dark theming enabled automatically, so the accessibility and theme requirements
come for free. It needs no Content Security Policy configuration and no bundled single-page app, which keeps egress at zero.
Our UI is just forms, lists, lozenges and buttons, and UI Kit covers all of them.
**Would change if:** we need a component UI Kit doesn't have, such as a rich diff view.

## D-04 Forge SQL for storage

**Why:**

- The Forge docs index says to "prefer Forge SQL … for new designs".
- `UNIQUE` constraints give us idempotency at the database level, which the key-value store can't do; it uses last-write-wins.
- The data is relational (decisions, deciders, evaluations, flags, resolutions), and scope queries are natural in SQL.
- It's data-residency enabled.
- 128 MiB in development and 1 GiB in production is far more than we need.

**Cost:** schema changes go through `migrationRunner`. SELECT queries time out after 5 s.
**Would change if:** Forge SQL isn't provisioned on install or is unreliable in the development environment. Then fall back to the
Custom Entity Store, using deterministic keys plus transactions (at most 25 operations each) for idempotency.

## D-05 Deterministic matcher decides; humans approve

- Rules are literal phrases with aliases, plus glob patterns (`*` wildcard only). They're matched case-insensitively and with normalized whitespace, on word boundaries.
- No user-supplied regular expressions, to prevent ReDoS.
- Matching uses exact or pattern rules, by design. The matcher **will** miss paraphrases and **will** flag some false positives. Users can mark false positives and tune the rules. The docs will state this limitation plainly.
- Drafts are inert until approved by someone with the "Approve decisions" permission (or project admin on every scoped project).

## D-06 Teamwork Graph: read, not write

**Why:** the Teamwork Graph API is read-only. The only write path is a `graph:connector`, which is meant for third-party data
and configured by an admin as a Rovo connector. It's Jira-only and has no decision object type. Using it for our own data
would go against its stated purpose and couldn't be configured without Rovo.
**Plan:** read the graph with curated queries as the viewing user (teams affected, epic rollup, page owners).
That qualifies as "reading from the graph". It's gated on a Phase 4 spike, because availability on a Free site isn't documented.

## D-07 Approver permission: custom project permission with an admin fallback

**Decision:** use `jira:projectPermission` "Approve decisions", **or** `ADMINISTER_PROJECTS` on every project in scope.
**Why:** a custom permission is the proper Jira way to do this. But Jira Free doesn't allow editing permission schemes (**VERIFY on site**),
and judges may be on Free sites too. The admin fallback still fails closed.

## D-08 Idempotency key

The key is `(item_type, item_id, content_hash, decision_id, decision_rev)`, enforced by a UNIQUE index on `evaluations`.
**Why:** Jira issues have no content version number, so we hash the evaluated text. Events delivered more than once, retries, and updates
that don't change the text (assignee, status) all hit the same row, so they're no-ops. A new decision revision correctly re-evaluates.

## D-09 Two app registrations: one for judges, one for Marketplace

**Why:** distribute-your-apps says apps "that have been submitted for listing on Marketplace can't be shared via installation link".
Judges need an installation link.
**Plan:** app A ("Decision Ledger") is shared with judges by installation link. App B is the same code, registered separately, and submitted
to Marketplace. Listing requires a **published** Developer Space. Publishing can't be undone, needs a billing account and the Marketplace
Partner Agreement, and is the user's decision (human gate 6B).

## D-10 No external egress

No `permissions.external`, no Forge Remote, no analytics. Icons are bundled. `forge eligibility` is checked before every release.

## D-11 Confluence capture goes through Rovo in Jira, not a Confluence install (2026-12-18)

Forge storage is not shared between products. The Forge SQL docs say data stored for one Atlassian app "is not accessible from other Atlassian apps". So a Confluence page event handler could not write to the register's database. Atlassian's docs also say an app compatible with both Jira and Confluence "can only be listed on Marketplace as paid apps". The user chose the Rovo route:

- `propose-decision` (actionVerb CREATE) saves a decision the user confirmed in chat as an inert draft. Rovo shows its own "Please review" card before a CREATE action runs (observed 2026-12-18).
- It lives in a second skill, `decision-capture`. The agent only saw tools that came through its skills (observed). `decision-check` stays read-only so other agents can reuse it safely.
- The Confluence link is reduced to a numeric page id (`src/domain/links.ts`) and rebuilt as a same-site relative link, so LLM-supplied URLs are never stored.
- Same page and same statement are idempotent, via `source_ref = pageId:sha256(statement)`.

Observed limits (demo site, 2026-12-18):

- A Forge agent cannot read the Confluence page being viewed. It gets the page only as a reference.
- The agent shows up on Confluence pages, but its actions do not run there: the function is never invoked, because the app is installed in Jira only. Capture therefore happens in Jira's Rovo chat, with pasted text and the page link. The prompt and skill say so.

## D-12 Rovo-facing outputs use plain language (2026-12-18)

Actions return "Possible conflict", "Review suggested", "Open", and so on, never enum codes. They give no example issue keys that may not exist on the site. Results stay deterministic. Rovo only phrases them.

## D-13 Decision impact view reuses existing scopes (2026-12-18)

The impact view on an approved decision uses `atlassianTeamsBySpace` and `jiraSpaceWorkItems` as the viewer, plus our own flags with each issue re-read as the viewer. It needs no new scopes. On the demo site the graph returned only recently active items (1 of 1000+ in PLAT), so it is labelled "most recently updated work" and is not presented as complete.
