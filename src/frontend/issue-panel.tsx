import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Checkbox,
  Code,
  Heading,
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
  Text,
  TextArea,
  User,
  xcss,
} from '@forge/react';
import { call, valueOf } from './api';
import { formatDate, RESULT_LABEL, STATUS_LABEL } from './format';
import type { GraphContext, PanelFlag, PanelState } from '../handlers/panelResolver';

const card = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  padding: 'space.200',
});

type Action = 'acknowledge' | 'override' | 'false_positive';

function FlagCard({
  flag,
  canResolve,
  busy,
  onResolve,
}: {
  flag: PanelFlag;
  canResolve: boolean;
  busy: boolean;
  onResolve: (f: PanelFlag, a: Action) => void;
}) {
  const result = RESULT_LABEL[flag.result] ?? { text: flag.result, appearance: 'moved' as const };
  const status = STATUS_LABEL[flag.status] ?? { text: flag.status, appearance: 'default' as const };
  const d = flag.decision;
  const actionable = canResolve && (flag.status === 'open' || flag.status === 'acknowledged');
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={result.appearance}>{result.text}</Lozenge>
          <Lozenge appearance={status.appearance}>{status.text}</Lozenge>
        </Inline>
        <Heading size="small">{d.title}</Heading>
        {d.statement.trim() !== d.title.trim() && <Text>{d.statement}</Text>}
        {d.rationale !== '' && (
          <Text>
            <Text as="strong">Why: </Text>
            {d.rationale}
          </Text>
        )}
        {flag.hits.length > 0 && (
          <Stack space="space.050">
            <Text>
              <Text as="strong">What matched</Text>
            </Text>
            {flag.hits.slice(0, 3).map((h) => (
              <Text key={`${h.kind}-${h.phrase}`}>
                <Code>{h.phrase}</Code> in “{h.snippet}”{h.negated ? ' (negated, shown for review)' : ''}
              </Text>
            ))}
          </Stack>
        )}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text>Decided by</Text>
          {d.deciders.length === 0 ? (
            <Text>(not recorded)</Text>
          ) : (
            d.deciders.map((a) => <User key={a} accountId={a} />)
          )}
        </Inline>
        {d.approvedBy !== null && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text>Approved by</Text>
            <User accountId={d.approvedBy} />
            <Text>on {formatDate(d.approvedAt)}</Text>
          </Inline>
        )}
        {d.source === 'restricted' ? (
          <Text>Source: you don't have access to where this decision was made.</Text>
        ) : d.source !== null ? (
          <Stack space="space.050">
            <Link href={d.source.url}>Open where this was decided</Link>
          </Stack>
        ) : null}
        {actionable && (
          <ButtonGroup label="Resolve this flag">
            {flag.status === 'open' && (
              <Button
                isDisabled={busy}
                onClick={() => {
                  onResolve(flag, 'acknowledge');
                }}
              >
                Acknowledge, I'll revise
              </Button>
            )}
            <Button
              isDisabled={busy}
              onClick={() => {
                onResolve(flag, 'override');
              }}
            >
              Override with reason
            </Button>
            <Button
              isDisabled={busy}
              appearance="subtle"
              onClick={() => {
                onResolve(flag, 'false_positive');
              }}
            >
              Not a conflict
            </Button>
          </ButtonGroup>
        )}
      </Stack>
    </Box>
  );
}

function GraphSection({ graph }: { graph: GraphContext | null }) {
  if (graph === null) return <Spinner size="small" label="Loading Teamwork Graph context" />;
  if (!graph.echo.ok) {
    return <Text>Teamwork Graph context unavailable here ({graph.echo.reason}).</Text>;
  }
  return (
    <Stack space="space.100">
      <Heading size="xsmall">Connected work (Teamwork Graph)</Heading>
      {graph.teams.ok ? (
        graph.teams.data.length > 0 ? (
          <Text>Teams linked to this project: {graph.teams.data.map((t) => t.name).join(', ')}</Text>
        ) : (
          <Text>No teams are linked to this project in the graph.</Text>
        )
      ) : (
        <Text>Teams: unavailable ({graph.teams.reason})</Text>
      )}
      {graph.parent !== null && (
        <Text>
          Part of <Link href={`/browse/${graph.parent.key}`}>{graph.parent.key}</Link> {graph.parent.summary}
        </Text>
      )}
      {graph.parent !== null && graph.siblings.ok && graph.siblings.data.length > 0 && (
        <Stack space="space.050">
          <Text>Other work under {graph.parent.key} you can see:</Text>
          {graph.siblings.data.slice(0, 5).map((w) => (
            <Inline key={w.key} space="space.050" alignBlock="center">
              <Text>
                • {w.url !== null ? <Link href={w.url}>{w.key}</Link> : w.key} {w.summary}
              </Text>
              {w.flagged && <Lozenge appearance="removed">Also conflicts</Lozenge>}
            </Inline>
          ))}
        </Stack>
      )}
      {graph.related.ok ? (
        graph.related.data.length > 0 ? (
          <Stack space="space.050">
            <Text>Work under this item you can see:</Text>
            {graph.related.data.map((w) => (
              <Text key={w.key}>
                • {w.url !== null ? <Link href={w.url}>{w.key}</Link> : w.key} {w.summary}
              </Text>
            ))}
          </Stack>
        ) : (
          graph.parent === null && <Text>No parent, child or linked work items found in the graph.</Text>
        )
      ) : (
        <Text>Related work: unavailable ({graph.related.reason})</Text>
      )}
    </Stack>
  );
}

function App() {
  const [state, setState] = useState<PanelState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<{ flag: PanelFlag; action: Action } | null>(null);
  const [reason, setReason] = useState('');
  const [propose, setPropose] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [graph, setGraph] = useState<GraphContext | null>(null);

  const load = useCallback(async (fn: 'getIssueState' | 'recheckIssue') => {
    setBusy(true);
    const r = await call<PanelState>(fn);
    setBusy(false);
    if (r.ok) {
      setState(r.data);
      setError(null);
    } else setError(r.error.message);
  }, []);

  useEffect(() => {
    let active = true;
    void call<PanelState>('getIssueState').then((r) => {
      if (!active) return;
      if (r.ok) setState(r.data);
      else setError(r.error.message);
    });
    void call<GraphContext>('getGraphContext').then((r) => {
      if (!active) return;
      const failed = { ok: false as const, reason: r.ok ? '' : r.error.message };
      setGraph(
        r.ok ? r.data : { echo: failed, related: failed, teams: failed, parent: null, siblings: failed },
      );
    });
    return () => {
      active = false;
    };
  }, []);

  const submit = async (flag: PanelFlag, action: Action, why: string, proposeNew: boolean) => {
    setBusy(true);
    const r = await call<{ status: string; newDecisionId: string | null; state: PanelState }>('resolveFlag', {
      decisionId: flag.decisionId,
      action,
      reason: why,
      proposeSupersedingDecision: proposeNew,
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      return;
    }
    setState(r.data.state);
    setError(null);
    setNotice(
      r.data.newDecisionId
        ? 'Override recorded. A draft decision to replace the old one is waiting for approval in Decision Ledger.'
        : 'Recorded. Thank you.',
    );
    setDialog(null);
    setReason('');
    setPropose(false);
  };

  const onResolve = (flag: PanelFlag, action: Action) => {
    if (action === 'acknowledge') void submit(flag, action, '', false);
    else setDialog({ flag, action });
  };

  if (state === null && error === null) return <Spinner label="Loading decisions" />;

  const open = state?.flags.filter((f) => f.status === 'open').length ?? 0;
  return (
    <Stack space="space.200">
      {error !== null && (
        <SectionMessage appearance="error" title="Decision Ledger">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {notice !== null && (
        <SectionMessage appearance="success">
          <Text>{notice}</Text>
        </SectionMessage>
      )}
      {state !== null && (
        <>
          {state.flags.length === 0 ? (
            <SectionMessage appearance="success" title="No conflicts found">
              <Text>This work doesn't match any approved decision's contradiction rules.</Text>
            </SectionMessage>
          ) : (
            <Text>
              {open > 0
                ? `${open} approved decision${open === 1 ? '' : 's'} may conflict with this work. Nothing is blocked. Review and resolve below.`
                : 'All flags on this work have been resolved.'}
            </Text>
          )}
          {state.flags.map((f) => (
            <FlagCard
              key={f.decisionId}
              flag={f}
              canResolve={state.canResolve}
              busy={busy}
              onResolve={onResolve}
            />
          ))}
          {!state.canResolve && state.flags.length > 0 && (
            <Text>Only people who can edit this issue can resolve flags.</Text>
          )}
          {state.drafts.length > 0 && (
            <SectionMessage appearance="information" title="Draft decisions captured from this issue">
              <Stack space="space.050">
                {state.drafts.map((d) => (
                  <Text key={d.id}>• {d.title}</Text>
                ))}
                <Text>
                  Drafts do nothing until someone with permission approves them in Apps → Decision Ledger.
                </Text>
              </Stack>
            </SectionMessage>
          )}
          <GraphSection graph={graph} />
          {state.history.length > 0 && (
            <Stack space="space.050">
              <Heading size="xsmall">Recent resolutions</Heading>
              {state.history.map((h) => (
                <Inline
                  key={`${h.decisionId}-${h.createdAt}`}
                  space="space.100"
                  alignBlock="center"
                  shouldWrap
                >
                  <User accountId={h.actorAccountId} />
                  <Text>
                    {h.action.replace('_', ' ')} on {formatDate(h.createdAt)}
                    {h.reason !== '' ? `: “${h.reason}”` : ''}
                  </Text>
                </Inline>
              ))}
            </Stack>
          )}
          <Inline>
            <Button
              appearance="subtle"
              isDisabled={busy}
              onClick={() => {
                void load('recheckIssue');
              }}
            >
              {busy ? 'Checking…' : 'Re-check now'}
            </Button>
          </Inline>
        </>
      )}
      <ModalTransition>
        {dialog !== null && (
          <Modal
            onClose={() => {
              setDialog(null);
            }}
          >
            <ModalHeader>
              <ModalTitle>
                {dialog.action === 'override'
                  ? 'Override this decision for this work'
                  : 'Mark as not a conflict'}
              </ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.150">
                <Text>
                  <Text as="strong">{dialog.flag.decision.title}</Text>
                </Text>
                <Label labelFor="reason">
                  {dialog.action === 'override'
                    ? 'Why is overriding right here? (required)'
                    : 'What did the rule get wrong? (optional, helps tune it)'}
                </Label>
                <TextArea
                  id="reason"
                  defaultValue=""
                  maxLength={1000}
                  onChange={(e) => {
                    setReason(valueOf(e));
                  }}
                />
                {dialog.action === 'override' && (
                  <Checkbox
                    label="Propose a new decision that replaces this one (needs approval)"
                    isChecked={propose}
                    onChange={() => {
                      setPropose(!propose);
                    }}
                  />
                )}
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button
                appearance="subtle"
                onClick={() => {
                  setDialog(null);
                }}
              >
                Cancel
              </Button>
              <Button
                appearance="primary"
                isDisabled={busy || (dialog.action === 'override' && reason.trim().length < 5)}
                onClick={() => {
                  void submit(dialog.flag, dialog.action, reason, propose);
                }}
              >
                Record
              </Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
