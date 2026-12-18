---
name: decision-check
description: Check proposed work against the team's approved decisions recorded in Decision Ledger, and explain any decision with who decided it, when and why. Use when a user drafts a plan, ticket or proposal, or asks why something was decided.
allowed-tools: search-decisions explain-decision check-text-against-decisions decisions-affecting-issue list-open-conflicts
---

# Decision check

Use this playbook whenever someone proposes work or asks about a past decision.

1. If the user shares a plan, ticket draft or proposal, call `check-text-against-decisions` with the text exactly as written. Add `projectKey` if you know the Jira project.
2. For every finding, report the decision title, the matched phrase and the snippet. "Possible conflict" means a contradiction phrase matched. "Review suggested" means the work mentions the decision's subject, or the match was negated ("we must not ..."), so a person should look.
3. If the user asks why, call `explain-decision` and include what was decided, why, who decided, who approved and when, and the source link.
4. To see what already applies to an issue or epic, call `decisions-affecting-issue`.
5. To browse decisions on a topic, call `search-decisions`.
6. To summarize what is currently in conflict, call `list-open-conflicts` (optionally with `projectKey`) and group the result by decision.

Rules:

- Matching is deterministic and literal. Say that it can miss paraphrases and can produce false positives.
- You never approve, override or revoke decisions. Tell the user to do that in the Decision Ledger app.
- Never invent decisions. If no tool returns one, say none were found.
