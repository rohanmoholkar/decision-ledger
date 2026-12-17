/**
 * Jira comment capture convention (documented in README):
 *
 *   Decision: <statement>              (required, at the start of a line)
 *   Why: <rationale>                   (or "Rationale:")
 *   Avoid: <phrase>, <phrase>          (suggested contradiction phrases)
 *   Labels: a, b    Components: x, y   (optional scope filters)
 *
 * The result is only ever a DRAFT. Drafts are inert until a person approves them.
 */
export interface ParsedDecision {
  title: string;
  statement: string;
  rationale: string;
  contradictionPhrases: string[];
  labels: string[];
  components: string[];
}

export const MARKER_LIMITS = {
  maxDecisions: 5,
  statement: 500,
  rationale: 1000,
  title: 80,
  listItems: 20,
  item: 200,
};

const LINE = /^\s*(?:[-*•]\s*)?(decision|why|rationale|avoid|labels|components)\s*:\s*(.*)$/i;

const list = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '')
    .slice(0, MARKER_LIMITS.listItems)
    .map((x) => x.slice(0, MARKER_LIMITS.item));

export function makeTitle(statement: string): string {
  if (statement.length <= MARKER_LIMITS.title) return statement;
  const cut = statement.slice(0, MARKER_LIMITS.title - 1);
  const space = cut.lastIndexOf(' ');
  return `${space > 40 ? cut.slice(0, space) : cut}…`;
}

export function parseDecisionMarkers(text: string): ParsedDecision[] {
  const found: ParsedDecision[] = [];
  let current: ParsedDecision | null = null;

  for (const line of text.slice(0, 20_000).split(/\r?\n/)) {
    const m = LINE.exec(line);
    if (!m) continue;
    const field = (m[1] ?? '').toLowerCase();
    const value = (m[2] ?? '').trim();

    if (field === 'decision') {
      if (found.length >= MARKER_LIMITS.maxDecisions) break;
      const statement = value.slice(0, MARKER_LIMITS.statement);
      current =
        statement === ''
          ? null
          : {
              title: makeTitle(statement),
              statement,
              rationale: '',
              contradictionPhrases: [],
              labels: [],
              components: [],
            };
      if (current) found.push(current);
      continue;
    }
    if (!current) continue;
    if (field === 'why' || field === 'rationale') current.rationale = value.slice(0, MARKER_LIMITS.rationale);
    else if (field === 'avoid') current.contradictionPhrases = list(value);
    else if (field === 'labels') current.labels = list(value);
    else current.components = list(value);
  }
  return found;
}
