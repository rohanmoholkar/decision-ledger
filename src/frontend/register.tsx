import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Code,
  DynamicTable,
  Heading,
  HelperMessage,
  Inline,
  Label,
  Link,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
  User,
  UserPicker,
  xcss,
} from '@forge/react';
import { call, valueOf, type Result } from './api';
import {
  formatAliases,
  formatDate,
  parseAliases,
  RESULT_LABEL,
  splitLines,
  splitList,
  STATUS_LABEL,
} from './format';
import type { Decision, MatchOutcome } from '../domain/types';
import type { DecisionImpact } from '../services/impact';

type Row = Decision & { openFlags: number };
type Project = { key: string; name: string };

const panel = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  padding: 'space.200',
});

interface FormState {
  title: string;
  statement: string;
  rationale: string;
  projects: string;
  labels: string;
  components: string;
  phrases: string;
  aliases: string;
  subjects: string;
  deciders: string[];
}

const emptyForm: FormState = {
  title: '',
  statement: '',
  rationale: '',
  projects: '',
  labels: '',
  components: '',
  phrases: '',
  aliases: '',
  subjects: '',
  deciders: [],
};

const toForm = (d: Decision): FormState => ({
  title: d.title,
  statement: d.statement,
  rationale: d.rationale,
  projects: d.scope.jiraProjects.join(', '),
  labels: d.scope.labels.join(', '),
  components: d.scope.components.join(', '),
  phrases: d.rules.contradictionPhrases.join('\n'),
  aliases: formatAliases(d.rules.aliases),
  subjects: d.rules.subjectTerms.join(', '),
  deciders: d.deciders,
});

const toPayload = (f: FormState) => ({
  title: f.title,
  statement: f.statement,
  rationale: f.rationale,
  scope: {
    jiraProjects: splitList(f.projects).map((p) => (p === '*' ? p : p.toUpperCase())),
    labels: splitList(f.labels),
    components: splitList(f.components),
    confluenceSpaces: [],
  },
  rules: {
    contradictionPhrases: splitLines(f.phrases),
    aliases: parseAliases(f.aliases),
    subjectTerms: splitList(f.subjects),
  },
  deciders: f.deciders,
});

function Field(props: { id: string; label: string; help?: string; children: React.ReactNode }) {
  return (
    <Stack space="space.050">
      <Label labelFor={props.id}>{props.label}</Label>
      {props.children}
      {props.help !== undefined && <HelperMessage>{props.help}</HelperMessage>}
    </Stack>
  );
}

const IMPACT_ORDER = ['open', 'acknowledged', 'overridden', 'false_positive'] as const;

/** Where an approved decision is being felt: our flags, plus teams and recent work from Teamwork Graph. */
function ImpactSection({ id }: { id: string }) {
  const [impact, setImpact] = useState<DecisionImpact | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void call<DecisionImpact>('getDecisionImpact', { id }).then((r) => {
      if (!active) return;
      if (r.ok) setImpact(r.data);
      else setError(r.error.message);
    });
    return () => {
      active = false;
    };
  }, [id]);

  if (error !== null) return <Text>Impact unavailable: {error}</Text>;
  if (impact === null) return <Spinner size="small" label="Loading impact" />;
  const total = IMPACT_ORDER.reduce((n, s) => n + impact.counts[s], 0);

  return (
    <Box xcss={panel}>
      <Stack space="space.150">
        <Heading size="xsmall">Impact</Heading>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text>
            {total === 0
              ? 'No work you can see has been flagged.'
              : `Flagged work you can see: ${String(total)}`}
          </Text>
          {IMPACT_ORDER.filter((s) => impact.counts[s] > 0).map((s) => (
            <Lozenge key={s} appearance={STATUS_LABEL[s]?.appearance ?? 'default'}>
              {`${STATUS_LABEL[s]?.text ?? s} ${String(impact.counts[s])}`}
            </Lozenge>
          ))}
        </Inline>
        {impact.work.map((w) => (
          <Inline key={w.key} space="space.100" alignBlock="center" shouldWrap>
            <Link href={`/browse/${w.key}`}>{w.key}</Link>
            <Text>{w.summary}</Text>
            <Lozenge appearance={STATUS_LABEL[w.status]?.appearance ?? 'default'}>
              {STATUS_LABEL[w.status]?.text ?? w.status}
            </Lozenge>
          </Inline>
        ))}
        {impact.truncated && <Text>Showing the most recently flagged work only.</Text>}

        <Heading size="xsmall">Teams and recent work in scope (Teamwork Graph)</Heading>
        {impact.allProjects && <Text>This decision applies to every project, so no per-project view.</Text>}
        {impact.spaces.length === 0 && !impact.allProjects && (
          <Text>No projects in this decision&apos;s scope that you can see.</Text>
        )}
        {impact.spaces.map((sp) => (
          <Stack key={sp.projectKey} space="space.050">
            <Text as="strong">
              {sp.projectName} ({sp.projectKey})
            </Text>
            <Text>
              {sp.teams.ok
                ? sp.teams.data.length > 0
                  ? `Teams: ${sp.teams.data.map((t) => t.name).join(', ')}`
                  : 'Teams: none linked to this project in the graph'
                : `Teams: unavailable (${sp.teams.reason})`}
            </Text>
            {sp.recent.ok ? (
              sp.recent.data.length > 0 ? (
                <Stack space="space.025">
                  <Text>Most recently updated work:</Text>
                  {sp.recent.data.map((w) => (
                    <Inline key={w.key} space="space.100" alignBlock="center" shouldWrap>
                      {w.url !== null ? <Link href={w.url}>{w.key}</Link> : <Text>{w.key}</Text>}
                      <Text>{w.summary}</Text>
                      {w.flag !== null ? (
                        <Lozenge appearance={STATUS_LABEL[w.flag]?.appearance ?? 'default'}>
                          {STATUS_LABEL[w.flag]?.text ?? w.flag}
                        </Lozenge>
                      ) : (
                        <Lozenge appearance="success">No flag</Lozenge>
                      )}
                    </Inline>
                  ))}
                </Stack>
              ) : (
                <Text>No recent work found in the graph.</Text>
              )
            ) : (
              <Text>Recent work: unavailable ({sp.recent.reason})</Text>
            )}
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}

function Editor({ id, projects, onDone }: { id: string | null; projects: Project[]; onDone: () => void }) {
  const [decision, setDecision] = useState<Decision | null>(null);
  const [canApprove, setCanApprove] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [formVersion, setFormVersion] = useState(0);
  const formKey = `v${formVersion}`;
  const [loading, setLoading] = useState(id !== null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [sample, setSample] = useState('');
  const [preview, setPreview] = useState<MatchOutcome | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');

  const apply = useCallback((r: Result<{ decision: Decision; canApprove: boolean }>) => {
    if (!r.ok) {
      setMessage({ kind: 'error', text: r.error.message });
      return;
    }
    setDecision(r.data.decision);
    setCanApprove(r.data.canApprove);
    setForm(toForm(r.data.decision));
    setFormVersion((n) => n + 1);
  }, []);

  const load = useCallback(
    async (decisionId: string) => {
      apply(await call<{ decision: Decision; canApprove: boolean }>('getDecision', { id: decisionId }));
    },
    [apply],
  );

  useEffect(() => {
    let active = true;
    if (id !== null) {
      void call<{ decision: Decision; canApprove: boolean }>('getDecision', { id }).then((r) => {
        if (!active) return;
        apply(r);
        setLoading(false);
      });
    }
    return () => {
      active = false;
    };
  }, [id, apply]);

  // Inputs are uncontrolled (defaultValue): UI Kit round-trips each keystroke, so a controlled
  // value lags and overwrites fast typing. Functional updates avoid stale-closure lost edits.
  const set = (k: keyof FormState) => (e: { target: { value?: unknown } }) => {
    const v = valueOf(e);
    setForm((f) => ({ ...f, [k]: v }));
  };

  const save = async () => {
    setBusy(true);
    const payload = decision
      ? { ...toPayload(form), id: decision.id, expectedRevision: decision.revision }
      : toPayload(form);
    const r = await call<Decision>('saveDecision', payload);
    setBusy(false);
    if (!r.ok) {
      setMessage({ kind: 'error', text: r.error.message });
      return;
    }
    setMessage({
      kind: 'success',
      text:
        r.data.status === 'approved'
          ? `Saved as revision ${r.data.revision}. Re-checking in-scope issues.`
          : 'Draft saved.',
    });
    await load(r.data.id);
  };

  const approve = async () => {
    if (!decision) return;
    setBusy(true);
    const r = await call<Decision>('approveDecision', {
      id: decision.id,
      expectedRevision: decision.revision,
    });
    setBusy(false);
    if (!r.ok) {
      setMessage({ kind: 'error', text: r.error.message });
      return;
    }
    setMessage({
      kind: 'success',
      text: 'Approved. Existing in-scope issues are being checked in the background.',
    });
    await load(decision.id);
  };

  const revoke = async () => {
    if (!decision) return;
    setBusy(true);
    const r = await call<Decision>('revokeDecision', {
      id: decision.id,
      expectedRevision: decision.revision,
      reason: revokeReason,
    });
    setBusy(false);
    setRevoking(false);
    if (!r.ok) {
      setMessage({ kind: 'error', text: r.error.message });
      return;
    }
    setMessage({ kind: 'success', text: 'Revoked. It no longer flags work.' });
    await load(decision.id);
  };

  const test = async () => {
    const r = await call<MatchOutcome>('previewRules', { text: sample, rules: toPayload(form).rules });
    if (r.ok) setPreview(r.data);
    else setMessage({ kind: 'error', text: r.error.message });
  };

  if (loading) return <Spinner label="Loading decision" />;
  const editable = decision === null || decision.status === 'draft' || decision.status === 'approved';
  const status = decision ? STATUS_LABEL[decision.status] : STATUS_LABEL.draft;

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Button appearance="subtle" onClick={onDone}>
          ← All decisions
        </Button>
        {status && <Lozenge appearance={status.appearance}>{status.text}</Lozenge>}
        {decision && <Text>Revision {decision.revision}</Text>}
      </Inline>
      {message && (
        <SectionMessage appearance={message.kind === 'error' ? 'error' : 'success'}>
          <Text>{message.text}</Text>
        </SectionMessage>
      )}
      {decision?.status === 'approved' && (
        <SectionMessage appearance="information">
          <Text>
            This decision is enforced. Saving changes creates a new revision and re-checks in-scope issues.
          </Text>
        </SectionMessage>
      )}
      {decision?.status === 'approved' && <ImpactSection key={decision.revision} id={decision.id} />}

      <Field id="title" label="Title">
        <Textfield
          id="title"
          key={formKey}
          defaultValue={form.title}
          maxLength={200}
          onChange={set('title')}
          isReadOnly={!editable}
        />
      </Field>
      <Field id="statement" label="Decision (what we decided)">
        <TextArea
          id="statement"
          key={formKey}
          defaultValue={form.statement}
          maxLength={500}
          onChange={set('statement')}
          isReadOnly={!editable}
        />
      </Field>
      <Field id="rationale" label="Why">
        <TextArea
          id="rationale"
          key={formKey}
          defaultValue={form.rationale}
          maxLength={2000}
          onChange={set('rationale')}
          isReadOnly={!editable}
        />
      </Field>

      <Heading size="small">Scope</Heading>
      <Field
        id="projects"
        label="Jira projects"
        help={`Comma-separated project keys, or * for all. Yours: ${projects.map((p) => p.key).join(', ') || 'loading…'}`}
      >
        <Textfield
          id="projects"
          key={formKey}
          defaultValue={form.projects}
          onChange={set('projects')}
          isReadOnly={!editable}
        />
      </Field>
      <Inline space="space.200" grow="fill">
        <Field id="labels" label="Only issues with these labels (optional)">
          <Textfield
            id="labels"
            key={formKey}
            defaultValue={form.labels}
            onChange={set('labels')}
            isReadOnly={!editable}
          />
        </Field>
        <Field id="components" label="Only these components (optional)">
          <Textfield
            id="components"
            key={formKey}
            defaultValue={form.components}
            onChange={set('components')}
            isReadOnly={!editable}
          />
        </Field>
      </Inline>

      <Heading size="small">Enforcement rules</Heading>
      <Text>
        Matching is exact by design: phrases match whole words, case-insensitively, and <Code>*</Code> stands
        for exactly one word. It will miss paraphrases. Negated mentions (“we must not…”) are shown for review
        instead of flagged.
      </Text>
      <Field
        id="phrases"
        label="Contradiction phrases (one per line)"
        help="Work containing one of these is flagged as a possible conflict."
      >
        <TextArea
          id="phrases"
          key={formKey}
          defaultValue={form.phrases}
          onChange={set('phrases')}
          isReadOnly={!editable}
        />
      </Field>
      <Field id="aliases" label="Aliases (one per line: term = other spelling, other spelling)">
        <TextArea
          id="aliases"
          key={formKey}
          defaultValue={form.aliases}
          onChange={set('aliases')}
          isReadOnly={!editable}
        />
      </Field>
      <Field
        id="subjects"
        label="Subject terms (comma-separated)"
        help="Work mentioning these without a contradiction is marked “review suggested”."
      >
        <Textfield
          id="subjects"
          key={formKey}
          defaultValue={form.subjects}
          onChange={set('subjects')}
          isReadOnly={!editable}
        />
      </Field>

      <Heading size="small">Deciders</Heading>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {form.deciders.map((a) => (
          <Inline key={a} space="space.050" alignBlock="center">
            <User accountId={a} />
            {editable && (
              <Button
                spacing="compact"
                appearance="subtle"
                onClick={() => {
                  setForm((f) => ({ ...f, deciders: f.deciders.filter((x) => x !== a) }));
                }}
              >
                Remove
              </Button>
            )}
          </Inline>
        ))}
      </Inline>
      {editable && form.deciders.length < 20 && (
        <UserPicker
          label="Add a decider"
          name="decider"
          onChange={(u: { id?: string } | null) => {
            // Runtime may send null when the picker is cleared, despite the declared type.
            const id = u?.id;
            if (id)
              setForm((f) => ({
                ...f,
                deciders: f.deciders.includes(id) ? f.deciders : [...f.deciders, id],
              }));
          }}
        />
      )}

      <Box xcss={panel}>
        <Stack space="space.100">
          <Heading size="xsmall">Test these rules</Heading>
          <TextArea
            id="sample"
            placeholder="Paste an issue summary or description"
            defaultValue=""
            onChange={(e) => {
              setSample(valueOf(e));
            }}
          />
          <Inline space="space.100" alignBlock="center">
            <Button
              onClick={() => {
                void test();
              }}
            >
              Test
            </Button>
            {preview && (
              <Lozenge appearance={RESULT_LABEL[preview.result]?.appearance ?? 'default'}>
                {RESULT_LABEL[preview.result]?.text ?? preview.result}
              </Lozenge>
            )}
          </Inline>
          {preview?.hits.map((h) => (
            <Text key={`${h.kind}-${h.phrase}`}>
              <Code>{h.phrase}</Code> ({h.kind}
              {h.negated ? ', negated' : ''}) in “{h.snippet}”
            </Text>
          ))}
        </Stack>
      </Box>

      {decision && decision.sourceExcerpt !== '' && (
        <Stack space="space.050">
          <Heading size="xsmall">Captured from</Heading>
          <Text>“{decision.sourceExcerpt}”</Text>
          {decision.sourceUrl !== '' && (
            <Link href={decision.sourceUrl}>
              {decision.sourceType === 'confluence_page' ? 'Open the Confluence page' : 'Open the source'}
            </Link>
          )}
        </Stack>
      )}
      {decision?.approvedBy && (
        <Inline space="space.100" alignBlock="center">
          <Text>Approved by</Text>
          <User accountId={decision.approvedBy} />
          <Text>on {formatDate(decision.approvedAt)}</Text>
        </Inline>
      )}

      {editable && (
        <ButtonGroup label="Decision actions">
          <Button
            appearance={decision?.status === 'draft' && canApprove ? 'default' : 'primary'}
            isDisabled={busy}
            onClick={() => {
              void save();
            }}
          >
            {decision?.status === 'approved' ? 'Save new revision' : 'Save draft'}
          </Button>
          {decision?.status === 'draft' && (
            <Button
              appearance="primary"
              isDisabled={busy || !canApprove}
              onClick={() => {
                void approve();
              }}
            >
              Approve and enforce
            </Button>
          )}
          {decision && canApprove && (
            <Button
              appearance="warning"
              isDisabled={busy}
              onClick={() => {
                setRevoking(true);
              }}
            >
              Revoke
            </Button>
          )}
        </ButtonGroup>
      )}
      {decision?.status === 'draft' && !canApprove && (
        <Text>
          You can edit this draft, but approving it needs the “Approve decisions” project permission (or
          project admin) on every project in its scope.
        </Text>
      )}

      <ModalTransition>
        {revoking && (
          <Modal
            onClose={() => {
              setRevoking(false);
            }}
          >
            <ModalHeader>
              <ModalTitle>Revoke this decision?</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.100">
                <Text>It will stop flagging work. The history is kept.</Text>
                <Label labelFor="revokeReason">Reason (required)</Label>
                <TextArea
                  id="revokeReason"
                  defaultValue=""
                  onChange={(e) => {
                    setRevokeReason(valueOf(e));
                  }}
                />
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button
                appearance="subtle"
                onClick={() => {
                  setRevoking(false);
                }}
              >
                Cancel
              </Button>
              <Button
                appearance="danger"
                isDisabled={busy || revokeReason.trim() === ''}
                onClick={() => {
                  void revoke();
                }}
              >
                Revoke
              </Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Stack>
  );
}

function DecisionTable({ rows, onOpen }: { rows: Row[]; onOpen: (id: string) => void }) {
  if (rows.length === 0) return <Text>Nothing here yet.</Text>;
  return (
    <DynamicTable
      head={{
        cells: [
          { key: 'title', content: 'Decision' },
          { key: 'status', content: 'Status' },
          { key: 'scope', content: 'Projects' },
          { key: 'flags', content: 'Open flags' },
          { key: 'updated', content: 'Updated' },
          { key: 'open', content: '' },
        ],
      }}
      rows={rows.map((d) => ({
        key: d.id,
        cells: [
          { key: 'title', content: d.title },
          {
            key: 'status',
            content: (
              <Lozenge appearance={STATUS_LABEL[d.status]?.appearance ?? 'default'}>
                {STATUS_LABEL[d.status]?.text ?? d.status}
              </Lozenge>
            ),
          },
          { key: 'scope', content: d.scope.jiraProjects.join(', ') },
          { key: 'flags', content: String(d.openFlags) },
          { key: 'updated', content: formatDate(d.updatedAt) },
          {
            key: 'open',
            content: (
              <Button
                onClick={() => {
                  onOpen(d.id);
                }}
              >
                Open
              </Button>
            ),
          },
        ],
      }))}
    />
  );
}

function App() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const r = await call<Row[]>('listDecisions', { status: 'all' });
    if (r.ok) {
      setRows(r.data);
      setError(null);
    } else setError(r.error.message);
  }, []);

  useEffect(() => {
    let active = true;
    void call<Row[]>('listDecisions', { status: 'all' }).then((r) => {
      if (!active) return;
      if (r.ok) setRows(r.data);
      else setError(r.error.message);
    });
    void call<Project[]>('listProjects').then((r) => {
      if (active && r.ok) setProjects(r.data);
    });
    return () => {
      active = false;
    };
  }, []);

  if (editing !== null) {
    return (
      <Editor
        id={editing === 'new' ? null : editing}
        projects={projects}
        onDone={() => {
          setEditing(null);
          void refresh();
        }}
      />
    );
  }

  const by = (s: Decision['status']) => (rows ?? []).filter((d) => d.status === s);
  return (
    <Stack space="space.200">
      <Inline alignInline="end">
        <Button
          appearance="primary"
          onClick={() => {
            setEditing('new');
          }}
        >
          New decision
        </Button>
      </Inline>
      <Text>
        Your team decided it once. Approved decisions are checked against Jira work as it's created and
        edited. Matching is deterministic and explainable, a person approves every decision, and nothing ever
        blocks saving.
      </Text>
      <SectionMessage appearance="information" title="Capture decisions from Jira comments">
        <Text>
          Start a line with <Text as="strong">Decision:</Text> in any Jira comment. Optional lines:{' '}
          <Text as="strong">Why:</Text>, <Text as="strong">Avoid:</Text> (comma-separated phrases),{' '}
          <Text as="strong">Labels:</Text>, <Text as="strong">Components:</Text>. It arrives here as a draft
          that does nothing until approved.
        </Text>
      </SectionMessage>
      {error !== null && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {rows === null && error === null ? (
        <Spinner label="Loading decisions" />
      ) : (
        <Tabs id="decision-tabs">
          <TabList>
            <Tab>{`Drafts (${by('draft').length})`}</Tab>
            <Tab>{`Approved (${by('approved').length})`}</Tab>
            <Tab>{`History (${by('superseded').length + by('revoked').length})`}</Tab>
          </TabList>
          <TabPanel>
            <DecisionTable rows={by('draft')} onOpen={setEditing} />
          </TabPanel>
          <TabPanel>
            <DecisionTable rows={by('approved')} onOpen={setEditing} />
          </TabPanel>
          <TabPanel>
            <DecisionTable rows={[...by('superseded'), ...by('revoked')]} onOpen={setEditing} />
          </TabPanel>
        </Tabs>
      )}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
