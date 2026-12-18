/** The seed script promises what each demo work item will show after approval. Prove it with the real matcher. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDecisionMarkers } from '../src/domain/marker';
import { compileRules, matchText } from '../src/domain/matcher';
import type { EvaluationResult } from '../src/domain/types';

interface SeedData {
  decisionComments: string[][];
  workItems: { summary: string; expected: EvaluationResult }[];
}
const data = JSON.parse(
  readFileSync(new URL('../scripts/seed-data.json', import.meta.url), 'utf8'),
) as SeedData;

const rank: Record<EvaluationResult, number> = { NO_CONFLICT: 0, REVIEW_REQUIRED: 1, POSSIBLE_CONFLICT: 2 };

describe('seed demo data', () => {
  const decisions = data.decisionComments.flatMap((lines) => parseDecisionMarkers(lines.join('\n')));

  it('each decision comment parses into exactly one draft with phrases and a reason', () => {
    expect(decisions).toHaveLength(data.decisionComments.length);
    for (const d of decisions) {
      expect(d.contradictionPhrases.length).toBeGreaterThan(0);
      expect(d.rationale).not.toBe('');
    }
  });

  it.each(data.workItems)('"$summary" -> $expected', ({ summary, expected }) => {
    const worst = decisions
      .map((d) =>
        matchText(
          summary,
          compileRules({ contradictionPhrases: d.contradictionPhrases, aliases: {}, subjectTerms: [] }),
        ),
      )
      .map((m) => m.result)
      .reduce<EvaluationResult>((a, b) => (rank[b] > rank[a] ? b : a), 'NO_CONFLICT');
    expect(worst).toBe(expected);
  });
});
