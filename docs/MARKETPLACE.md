# Marketplace listing pack (optional bonus)

The Codegeist 2026 bonus "Best Marketplace published app" counts an app that is **published or submitted for listing**. You provide the listing link or the Marketplace review-ticket link.

## Read this first

1. **A second app registration is required.** Atlassian's distribution docs say that once an app is "submitted for listing on Marketplace, or has a license in the app manifest, it can't be shared via installation link". Judges must get an install link, so:
   - **App A**, the current id `58fad6e7-…`, is set to _Sharing_ and gives the **judges' install link**. It is never submitted to Marketplace.
   - **App B** is a copy of the same code under a new app id, created with `forge register`, and is the one **submitted for listing**.
2. **Publishing a Developer Space to Marketplace cannot be undone.** You do that step yourself.
3. **The listing must be free and Jira-only.** Apps compatible with both Jira and Confluence "can only be listed … as paid apps". Decision Ledger is Jira-only, so a free listing is fine.
4. **Bonus scoring.** A submission can win at most one bonus prize. We already qualify for Rovo and Teamwork Graph, so Marketplace is an extra chance, not a requirement.

## Steps

| #   | Step                                                                                                                         | Who                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| 1   | Make a copy of the repo for App B and run `forge register` in it (new app id, same code)                                     | Claude, with your OK |
| 2   | Deploy App B to production                                                                                                   | Claude               |
| 3   | Developer console → App B → **Distribution** → **Sharing** (required before listing)                                         | You                  |
| 4   | Publish your Developer Space to the Atlassian Marketplace (creates or links a Marketplace partner profile; **irreversible**) | You                  |
| 5   | Create the listing in the Marketplace partner portal with the copy below, then submit for approval                           | You                  |
| 6   | Copy the **review ticket** link into Devpost                                                                                 | You                  |

## Listing copy

- **App name:** Decision Ledger
- **Tagline:** Approved team decisions, checked against every new Jira work item.
- **Summary:** Capture decisions from Jira comments, approve them with a dedicated permission, and get a clear, explainable flag when new work contradicts one. A Rovo agent explains why.
- **Highlights:**
  1. **Decisions that stay decided.** A `Decision:` line in any comment becomes a draft. People with the "Approve decisions" permission approve it, and new work in scope is checked automatically.
  2. **Explainable, never blocking.** Every flag shows the exact phrase that matched, why the decision was made, and who decided it. Acknowledge, override with a reason, or mark it not a conflict, all on the record.
  3. **Ask Rovo.** "Why did we decide this?", "Does this plan contradict anything?", "What conflicts are open?" Answers respect each user's Jira permissions.
- **Description:** use README.md sections _How it works_, _Why you can trust it_ and _Limitations_.
- **Screenshots:** `docs/evidence/walkthrough/` 05 (issue panel), 03 (rule tester), 09 (impact view), 10 (Rovo plan check), 02 (register).
- **Logo:** make a PNG from `assets/icons/decision-ledger.svg` at the size the listing form asks for.
- **Privacy policy URL:** a **public** URL for `PRIVACY.md`. This needs a public repo, or the page published somewhere public.
- **Support:** your support email, or the repository's issue tracker.
- **Pricing:** Free.
- **Data security & privacy answers:**
  - **Data storage:** Forge hosted storage (Forge SQL); no egress.
  - **Personal data:** Atlassian account ids only, reported weekly; closed accounts erased.
  - **Runs on Atlassian:** eligible.
  - Details in PRIVACY.md.
