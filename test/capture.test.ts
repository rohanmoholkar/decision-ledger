import { describe, expect, it } from 'vitest';
import { parseDecisionMarkers } from '../src/domain/marker';
import { adfToText } from '../src/domain/adf';

describe('parseDecisionMarkers (Jira comment convention)', () => {
  it('parses a single decision with rationale, avoid phrases and scope', () => {
    const text = [
      'After the review today:',
      'Decision: We will not support IE11 in the customer portal.',
      'Why: Under 0.3% of sessions and it blocks modern CSS.',
      'Avoid: support ie11, ie11 polyfill',
      'Labels: frontend, portal',
    ].join('\n');
    const [d] = parseDecisionMarkers(text);
    expect(d?.statement).toBe('We will not support IE11 in the customer portal.');
    expect(d?.rationale).toBe('Under 0.3% of sessions and it blocks modern CSS.');
    expect(d?.contradictionPhrases).toEqual(['support ie11', 'ie11 polyfill']);
    expect(d?.labels).toEqual(['frontend', 'portal']);
    expect(d?.title.length).toBeLessThanOrEqual(80);
  });

  it('is case-insensitive and tolerates bullets and extra spaces', () => {
    const [d] = parseDecisionMarkers('  - DECISION:   All payments go through PayGate. ');
    expect(d?.statement).toBe('All payments go through PayGate.');
  });

  it('accepts "Rationale:" as an alias for "Why:"', () => {
    const [d] = parseDecisionMarkers('Decision: X\nRationale: because Y');
    expect(d?.rationale).toBe('because Y');
  });

  it('parses multiple decisions in one comment, capped', () => {
    const text = Array.from({ length: 12 }, (_, i) => `Decision: thing ${i}`).join('\n');
    expect(parseDecisionMarkers(text)).toHaveLength(5);
  });

  it('ignores "decision" that is not at the start of a line', () => {
    expect(parseDecisionMarkers('We made a decision: no.')).toEqual([]);
  });

  it('ignores empty statements', () => {
    expect(parseDecisionMarkers('Decision:   \nWhy: nothing')).toEqual([]);
  });

  it('truncates oversized fields', () => {
    const [d] = parseDecisionMarkers(`Decision: ${'x'.repeat(5000)}`);
    expect(d?.statement.length).toBeLessThanOrEqual(500);
  });

  it('returns nothing for text without markers', () => {
    expect(parseDecisionMarkers('just a normal comment')).toEqual([]);
  });
});

describe('adfToText', () => {
  it('extracts text from Atlassian Document Format with block separation', () => {
    const doc = {
      type: 'doc',
      version: 1,
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Decision: no IE11' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Why: ' },
            { type: 'text', text: 'cost', marks: [{ type: 'strong' }] },
          ],
        },
      ],
    };
    expect(adfToText(doc)).toBe('Decision: no IE11\nWhy: cost');
  });

  it('handles mentions, hard breaks and lists', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] },
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', text: 'two' },
                    { type: 'hardBreak' },
                    { type: 'mention', attrs: { text: '@Ana' } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(adfToText(doc)).toBe('one\ntwo\n@Ana');
  });

  it('accepts plain strings (API v2 style) and null', () => {
    expect(adfToText('plain')).toBe('plain');
    expect(adfToText(null)).toBe('');
    expect(adfToText(undefined)).toBe('');
  });

  it('survives hostile input: deep nesting, wrong types, huge text', () => {
    let deep: Record<string, unknown> = { type: 'text', text: 'bottom' };
    for (let i = 0; i < 5000; i++) deep = { type: 'paragraph', content: [deep] };
    expect(() => adfToText(deep)).not.toThrow();
    expect(adfToText({ type: 'doc', content: 'nope' })).toBe('');
    expect(adfToText({ type: 'doc', content: [{ type: 'text', text: 42 }] })).toBe('');
    const big = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(100_000) }] }],
    };
    expect(adfToText(big).length).toBeLessThanOrEqual(20_000);
  });
});
