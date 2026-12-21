# Judge walkthrough (about 10 minutes)

> Status: verified 2026-12-18 from a clean **production** install via the installation link on a Jira Free site (rohanmoholkar.atlassian.net): install → register loads → `Decision:` comment becomes a draft → approve → new issue flagged as Possible conflict. The Rovo steps were verified on a Rovo-enabled site (development install). Re-checked 2026-12-22 on production 3.0.0: the sidebar shows **1 possible conflict** and the panel shows the decision.

## What you need

- A Jira Cloud site where you are a **site admin**. A project admin is enough for approving decisions.
- **For the Rovo steps (5–6):** a site with Rovo enabled (Jira Standard, Premium or Enterprise with Rovo, or a Forge demo site). Everything else works on Jira Free.
- The **installation link** from the Devpost submission.

## 1. Install (1 minute)

Open the installation link, choose your site, and accept. The app asks for read-only access to Jira work, user names, and Teamwork Graph issues, projects and teams, plus Atlassian's personal data reporting API (it reports which user accounts it stores, as Atlassian's privacy guide requires). It never writes to Jira.

Wait about a minute after installing: the app creates its database tables in the background. If the register shows "Something went wrong" right after install, reload it.

## 2. Create demo data (2 minutes)

**Option A (manual):**

1. In any project (say `PROJ`), open an issue and add this comment:
   ```
   Decision: All card payments go through PayGate. No product team calls Stripe directly.
   Why: Keeps PCI scope to one certified service and one place for refunds and fraud rules.
   Avoid: stripe sdk, call stripe, direct card capture
   ```
2. Create an issue in `PROJ` called **Call Stripe SDK from checkout service**.

**Option B (script, run on your own machine):**

```bash
JIRA_SITE=https://your-site.atlassian.net JIRA_EMAIL=you@example.com JIRA_API_TOKEN=… \
  node scripts/seed-demo.mjs PROJ
```

This creates two decision comments and four work items with known outcomes.

## 3. Approve a decision (2 minutes)

1. Go to **Apps → Decision Ledger**. The comment has become a **draft** on the _Drafts_ tab. Drafts never flag anything.
2. Open it. Check the scope (your project) and the contradiction phrases.
3. Optional: paste "we should call the Stripe SDK" into **Test these rules** to see the match before enforcing.
4. Add yourself under **Deciders**, then click **Approve and enforce**. Approval needs the _Approve decisions_ project permission or project admin on every project in scope; without it the button is disabled.

Approval re-checks existing issues in scope in the background (about 10 seconds).

## 4. See and resolve a conflict (2 minutes)

1. Open **Call Stripe SDK from checkout service**. In the right sidebar, under **Apps**, **Decision Ledger** shows **1 possible conflict**. Expand it, or add the full panel with the **Apps** button near the issue title.
2. The panel shows **Possible conflict** with _All payments go through PayGate_. It shows:
   - why the decision was made
   - the exact phrases that matched
   - who decided and who approved it, and when
3. Click **Override with reason**. Enter a reason, tick **Propose a new decision**, and confirm. The resolution is recorded, and a "Revisit: …" draft appears in the register.
4. Edit the issue summary so it no longer mentions Stripe. After re-check, the flag clears.

**Things to notice:**

- Nothing blocked saving.
- Someone who cannot see the source issue sees "restricted" instead of the excerpt.
- On the approved decision, the **Impact** section lists flagged work plus the teams and recent work from Teamwork Graph.

## 5. Ask the Rovo agent (2 minutes, Rovo sites)

1. Click **Ask Rovo**. Open the agent menu (it says **Rovo ⌄**) and choose **Decision Ledger**. The default Rovo agent cannot use Decision Ledger's actions.
2. Try:
   - _What conflicts with our decisions are open right now?_
   - _Why did we decide to use PayGate?_
   - _Does this plan contradict anything: integrate the Stripe SDK directly in mobile checkout_

Answers come from the same deterministic matcher and permission checks as the panel. The agent shows the matched phrase and says that literal matching can miss paraphrases.

## 6. Capture a decision with Rovo (1 minute, Rovo sites)

In the Decision Ledger agent chat in Jira, paste:

> Save this as a draft for project PROJ, from https://your-site.atlassian.net/wiki/spaces/X/pages/123/Notes: Decision: Card details are collected only in PayGate hosted fields. Why: keeps card data out of our apps and logs.

The agent shows the draft. Say yes, and Rovo shows its own **Please review** card; click **Confirm**. The draft appears on the _Drafts_ tab, marked "Transcribed by Rovo", with a link to the page. It does nothing until someone approves it.

Note: the agent also appears on Confluence pages, but its actions only run in Jira, where the app is installed. See README, _Limitations_.

## Where to look in the code

| What                                          | File                                                      |
| --------------------------------------------- | --------------------------------------------------------- |
| The matcher (normalization, negation, bounds) | `src/domain/matcher.ts`                                   |
| Permission checks (as the user, fail closed)  | `src/jira/permissions.ts`                                 |
| Idempotent evaluation and race handling       | `src/services/evaluation.ts`                              |
| Rovo actions and their security tests         | `src/handlers/rovoActions.ts`, `test/rovoActions.test.ts` |
| Teamwork Graph reads                          | `src/twg/graph.ts`                                        |
