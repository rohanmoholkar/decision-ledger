#!/usr/bin/env node
/**
 * Seed demo data for Decision Ledger on YOUR Jira Cloud site (run it yourself; credentials stay on your machine).
 *
 *   JIRA_SITE=https://your-site.atlassian.net \
 *   JIRA_EMAIL=you@example.com \
 *   JIRA_API_TOKEN=...  (create at https://id.atlassian.com/manage-profile/security/api-tokens) \
 *   node scripts/seed-demo.mjs PROJ [--dry-run]
 *
 * It creates, in project PROJ (all labelled `decision-ledger-demo`):
 *   1. A "decision record" issue with two comments that use the `Decision:` marker. Decision Ledger turns each
 *      into an inert DRAFT; nothing is enforced until someone with permission approves it.
 *   2. Work items that contradict, mention, or ignore those decisions, so approval shows every panel state.
 * Re-running is safe: it stops if demo issues already exist (pass --force to add another set).
 */
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const projectKey = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const force = args.includes('--force');

const site = (process.env.JIRA_SITE ?? '').replace(/\/+$/, '');
const email = process.env.JIRA_EMAIL ?? '';
const token = process.env.JIRA_API_TOKEN ?? '';

function fail(msg) {
  console.error(`seed-demo: ${msg}`);
  process.exit(1);
}

if (!projectKey || !/^[A-Z][A-Z0-9_]{1,9}$/.test(projectKey))
  fail('usage: node scripts/seed-demo.mjs PROJ [--dry-run] [--force]');
if (!/^https:\/\/[a-z0-9-]+\.atlassian\.net$/.test(site))
  fail('JIRA_SITE must look like https://your-site.atlassian.net');
if (!dryRun && (!email || !token)) fail('set JIRA_EMAIL and JIRA_API_TOKEN (or use --dry-run)');

const LABEL = 'decision-ledger-demo';
const auth = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;

const adf = (...paragraphs) => ({
  type: 'doc',
  version: 1,
  content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});

const data = JSON.parse(readFileSync(new URL('./seed-data.json', import.meta.url), 'utf8'));
const DECISIONS = data.decisionComments;
const WORK = data.workItems.map((w) => [w.summary, w.note]);

async function jira(method, path, body) {
  const res = await fetch(`${site}${path}`, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) fail(`${method} ${path} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text === '' ? {} : JSON.parse(text);
}

async function main() {
  console.log(`Seeding project ${projectKey} on ${site}${dryRun ? ' (dry run)' : ''}`);
  if (dryRun) {
    console.log('Would create a decision record issue with these comments:');
    for (const d of DECISIONS) console.log(`  ---\n  ${d.join('\n  ')}`);
    console.log('Would create work items:');
    for (const [summary, expect] of WORK)
      console.log(`  - ${summary}   [expected after approval: ${expect}]`);
    return;
  }

  await jira('GET', `/rest/api/3/project/${encodeURIComponent(projectKey)}`);
  const existing = await jira('POST', '/rest/api/3/search/jql', {
    jql: `project = "${projectKey}" AND labels = "${LABEL}"`,
    maxResults: 1,
    fields: ['summary'],
  });
  if ((existing.issues ?? []).length > 0 && !force)
    fail(`demo issues already exist in ${projectKey} (use --force to add more)`);

  const types = await jira(
    'GET',
    `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`,
  );
  const list = types.issueTypes ?? types.values ?? [];
  const type = list.find((t) => !t.subtask && /^(task|story)$/i.test(t.name)) ?? list.find((t) => !t.subtask);
  if (!type) fail(`no usable issue type in ${projectKey}`);

  const create = (summary, ...paragraphs) =>
    jira('POST', '/rest/api/3/issue', {
      fields: {
        project: { key: projectKey },
        issuetype: { id: type.id },
        summary,
        labels: [LABEL],
        ...(paragraphs.length ? { description: adf(...paragraphs) } : {}),
      },
    });

  const record = await create(
    'Architecture decisions: checkout and portal',
    'Decisions from the 18 Dec architecture review.',
  );
  for (const lines of DECISIONS)
    await jira('POST', `/rest/api/3/issue/${record.key}/comment`, { body: adf(...lines) });
  console.log(`Created ${record.key} with ${DECISIONS.length} decision comments (they arrive as drafts).`);

  for (const [summary, expect] of WORK) {
    const issue = await create(summary);
    console.log(`Created ${issue.key}: ${summary}   [after approval: ${expect}]`);
  }
  console.log(
    '\nNext: open Jira > Apps > Decision Ledger > Drafts, review each draft, then "Approve and enforce".',
  );
  console.log(
    'Approval re-checks existing in-scope work; open the issues above to see the Decision Ledger panel.',
  );
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
