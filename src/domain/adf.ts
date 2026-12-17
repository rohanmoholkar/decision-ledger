/**
 * Flatten Atlassian Document Format (Jira REST v3 bodies) to plain text.
 * Defensive: input is external, so unknown shapes yield '' and depth/length are capped.
 */
const MAX_DEPTH = 100;
const MAX_CHARS = 20_000;
const BLOCKS = new Set([
  'paragraph',
  'heading',
  'listItem',
  'blockquote',
  'codeBlock',
  'tableCell',
  'tableHeader',
  'panel',
  'rule',
  'mediaSingle',
  'expand',
  'decisionItem',
  'taskItem',
]);

type Node = Record<string, unknown>;
const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && !Array.isArray(v);

export function adfToText(input: unknown): string {
  if (typeof input === 'string') return input.slice(0, MAX_CHARS);
  if (!isNode(input)) return '';

  const out: string[] = [];
  let size = 0;
  const emit = (s: string) => {
    if (size >= MAX_CHARS) return;
    const piece = s.slice(0, MAX_CHARS - size);
    out.push(piece);
    size += piece.length;
  };

  const walk = (node: Node, depth: number): void => {
    if (depth > MAX_DEPTH || size >= MAX_CHARS) return;
    const type = node.type;
    if (type === 'text') {
      if (typeof node.text === 'string') emit(node.text);
      return;
    }
    if (type === 'hardBreak') {
      emit('\n');
      return;
    }
    if (type === 'mention' || type === 'emoji' || type === 'status' || type === 'date') {
      const attrs = isNode(node.attrs) ? node.attrs : {};
      const t = attrs.text;
      if (typeof t === 'string') emit(t);
      return;
    }
    if (type === 'inlineCard' || type === 'blockCard') {
      const attrs = isNode(node.attrs) ? node.attrs : {};
      if (typeof attrs.url === 'string') emit(attrs.url);
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) if (isNode(child)) walk(child, depth + 1);
    }
    if (typeof type === 'string' && BLOCKS.has(type)) emit('\n');
  };

  walk(input, 0);
  return out
    .join('')
    .replace(/[ \t]*\n[\s]*/g, '\n')
    .trim()
    .slice(0, MAX_CHARS);
}
