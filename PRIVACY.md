# Privacy and data handling

Decision Ledger runs entirely on Atlassian's Forge platform. It has no servers of its own and sends no data outside Atlassian. Every deploy is reported "eligible for the Runs on Atlassian program".

## What the app stores

All of this is in Forge SQL, inside your site's installation. Forge keeps data in your site's data residency region.

| Data                                                                                         | Why                               | Personal data?             |
| -------------------------------------------------------------------------------------------- | --------------------------------- | -------------------------- |
| Decision title, statement, reason, scope and rules                                           | The register                      | Only if you write it there |
| Source link and an excerpt of at most 1,000 characters of the comment the decision came from | So approvers can check the source | Possibly (free text)       |
| Jira issue ids and keys, content hashes, matched phrases (with up to 6 words each side)      | Flags and idempotency             | No                         |
| Atlassian account ids: who created, decided, approved or resolved                            | Accountability and audit trail    | **Yes (account ids only)** |
| Resolution reasons ("Override: contract requires IE11 until March")                          | Audit trail                       | Possibly (free text)       |

The app **does not store**:

- issue descriptions, comment bodies beyond the excerpt, or Confluence page bodies (the content hash is computed in memory)
- names, emails or avatars (names are fetched live, as the viewer, when shown)

## Who can see what

Every read checks permissions as the person asking. If a check errors, access is denied.

- You see a decision only if you can browse at least one project in its scope.
- You see a conflict only if you can open that issue.
- You see the source excerpt only if you can open the source issue.
- The Rovo agent uses the same checks. It never returns account ids, only display names you are allowed to see.

## Rovo

Rovo is Atlassian's AI. When you ask the Decision Ledger agent a question, our actions return only data you are allowed to see, and Rovo phrases the answer. Rovo never decides what is flagged and never approves anything. Drafts it proposes need a person to approve them. The app does not use Forge LLM APIs or any third-party AI.

## Personal data reporting and erasure

As required by Atlassian's user privacy guide for apps that store personal data, a weekly scheduled trigger (`weekly-privacy-report`) reports every stored account id with `privacy.reportPersonalData` (the app declares the `report:personal-data` scope for this). It sends each id with the earliest time the app stored it. Ids go in batches of 90, one request at a time; if a request fails, the other batches still go through, and the failure is logged without account ids.

- If Atlassian reports an account as **closed**, its id is replaced with `erased-account` everywhere: decision creator, approver, deciders, resolutions and audit log.
- **updated** needs no action, because the app keeps no copy of profile data.

Free-text fields (decision text, reasons, excerpts) are written by your team and stay under your control: edit or revoke a decision to change it.

## Uninstalling

Uninstalling the app stops all processing. Forge hosted storage is deleted under Atlassian's [hosted storage data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/).

## Contact

This is a Codegeist 2026 hackathon project. For privacy questions, open an issue in the project repository.
