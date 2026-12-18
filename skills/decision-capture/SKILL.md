---
name: decision-capture
description: Turn decisions the user pastes from a meeting note, Confluence page or chat into inert Decision Ledger drafts, after the user confirms the exact text. Use when the user asks to capture, record or save a decision.
allowed-tools: propose-decision
---

# Decision capture

Rovo proposes; a person decides. Drafts never flag or block anything until someone with the "Approve decisions" permission approves them in the Decision Ledger app.

1. Ask the user to paste the decision text, and the link to the page it came from if there is one. You cannot read pages yourself.
2. Find each decision: lines starting with "Decision:", Confluence decision items, or sentences that clearly record an agreement. Copy the wording. Never invent a decision, a reason or a decider.
3. For each decision, show the title, the decision, the reason ("no reason given" if there is none), the Jira project keys, and short phrases that would contradict it. Ask for the project keys if you do not know them.
4. Only after the user says yes, call `propose-decision` once per decision, passing the page link as `sourceLink`.
5. Report what was saved, which drafts already existed, and that each draft needs review and approval in the Decision Ledger app.
