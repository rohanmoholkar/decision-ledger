import { describe, expect, it } from 'vitest';
import { compileRules, matchText, normalizeText, tokenize, LIMITS } from '../src/domain/matcher';
import type { DecisionRules } from '../src/domain/types';

const ie11: DecisionRules = {
  contradictionPhrases: ['support ie11', 'ie11 polyfill', 'add * support for ie11'],
  aliases: { ie11: ['internet explorer 11', 'msie 11'] },
  subjectTerms: ['ie11'],
};

const run = (text: string, rules: DecisionRules = ie11) => matchText(text, compileRules(rules));

describe('normalizeText', () => {
  it('lowercases, strips punctuation and splits letter/digit boundaries', () => {
    expect(normalizeText('Add IE-11 support!')).toBe('add ie 11 support');
    expect(normalizeText('IE11')).toBe('ie 11');
    expect(normalizeText('ie 11')).toBe('ie 11');
  });

  it('removes zero-width and other format characters used to dodge matching', () => {
    expect(normalizeText('I\u200BE\u200D11')).toBe('ie 11');
    expect(normalizeText('ie\u00AD11')).toBe('ie 11');
  });

  it('folds full-width and compatibility characters (NFKC)', () => {
    expect(normalizeText('ＩＥ１１')).toBe('ie 11');
  });

  it('drops apostrophes so contractions become single tokens', () => {
    expect(tokenize("We won't do it")).toEqual(['we', 'wont', 'do', 'it']);
    expect(tokenize('We won’t do it')).toEqual(['we', 'wont', 'do', 'it']);
  });

  it('caps very long input', () => {
    const long = 'a '.repeat(LIMITS.maxTextChars);
    expect(normalizeText(long).length).toBeLessThanOrEqual(LIMITS.maxTextChars);
  });
});

describe('matchText: results', () => {
  it('returns NO_CONFLICT for unrelated text', () => {
    expect(run('Refactor the billing service retry logic').result).toBe('NO_CONFLICT');
  });

  it('flags a direct contradiction as POSSIBLE_CONFLICT', () => {
    const r = run('As a user I want the portal to support IE11');
    expect(r.result).toBe('POSSIBLE_CONFLICT');
    expect(r.hits[0]?.phrase).toBe('support ie11');
    expect(r.hits[0]?.kind).toBe('contradiction');
  });

  it('matches spelling variants: IE 11, IE-11, ie11', () => {
    for (const t of ['support IE 11', 'Support ie-11 please', 'SUPPORT IE11']) {
      expect(run(t).result, t).toBe('POSSIBLE_CONFLICT');
    }
  });

  it('expands aliases', () => {
    expect(run('We should support Internet Explorer 11 for the bank').result).toBe('POSSIBLE_CONFLICT');
    expect(run('Ship an MSIE 11 polyfill').result).toBe('POSSIBLE_CONFLICT');
  });

  it('supports single-word wildcards', () => {
    expect(run('add legacy support for IE11').result).toBe('POSSIBLE_CONFLICT');
    // wildcard is exactly one word
    expect(run('add support for IE11').result).not.toBe('POSSIBLE_CONFLICT');
    expect(run('add very old legacy support for IE11').result).not.toBe('POSSIBLE_CONFLICT');
  });

  it('respects word boundaries (no substring matches)', () => {
    const rules: DecisionRules = { contradictionPhrases: ['use redis'], aliases: {}, subjectTerms: [] };
    expect(run('we use redisson client', rules).result).toBe('NO_CONFLICT');
    expect(run('we use redis cluster', rules).result).toBe('POSSIBLE_CONFLICT');
  });

  it('marks subject-only mentions as REVIEW_REQUIRED', () => {
    const r = run('Investigate IE11 usage in analytics');
    expect(r.result).toBe('REVIEW_REQUIRED');
    expect(r.hits.every((h) => h.kind === 'subject')).toBe(true);
  });

  it('downgrades negated contradictions to REVIEW_REQUIRED instead of flagging', () => {
    const r = run('We must not support IE11 in the new portal');
    expect(r.result).toBe('REVIEW_REQUIRED');
    expect(r.hits[0]?.negated).toBe(true);
    expect(run("Don't support IE11").result).toBe('REVIEW_REQUIRED');
    expect(run('Never ship an ie11 polyfill').result).toBe('REVIEW_REQUIRED');
  });

  it('still flags when one occurrence is negated and another is not', () => {
    expect(run('We will not drop it. Also support IE11 for one client.').result).toBe('POSSIBLE_CONFLICT');
  });

  it('returns a short snippet around the hit, not the whole text', () => {
    const filler = 'lorem '.repeat(200);
    const r = run(`${filler} please support IE11 ${filler}`);
    expect(r.hits[0]?.snippet.split(' ').length).toBeLessThanOrEqual(1 + LIMITS.snippetRadius * 2 + 4);
    expect(r.hits[0]?.snippet).toContain('support ie 11');
  });

  it('is deterministic', () => {
    const t = 'Support IE11 and add an IE11 polyfill';
    expect(run(t)).toEqual(run(t));
  });

  it('deduplicates hits for the same phrase', () => {
    const r = run('support ie11. support ie11. support ie11.');
    expect(r.hits.filter((h) => h.phrase === 'support ie11')).toHaveLength(1);
  });
});

describe('compileRules: adversarial and bounds', () => {
  it('treats regex metacharacters literally', () => {
    const rules: DecisionRules = { contradictionPhrases: ['(a+)+$', '.*'], aliases: {}, subjectTerms: [] };
    const c = compileRules(rules);
    expect(matchText('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!', c).result).toBe('NO_CONFLICT');
  });

  it('drops phrases that are empty after normalization or start with a wildcard', () => {
    const c = compileRules({
      contradictionPhrases: ['   ', '!!!', '* everything', 'ok phrase'],
      aliases: {},
      subjectTerms: [],
    });
    expect(c.contradiction.map((p) => p.source)).toEqual(['ok phrase']);
  });

  it('caps alias expansion to avoid combinatorial blow-up', () => {
    const aliases: Record<string, string[]> = {};
    const words = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (const w of words) aliases[w] = Array.from({ length: 10 }, (_, i) => `${w}${i}x`);
    const c = compileRules({ contradictionPhrases: [words.join(' ')], aliases, subjectTerms: [] });
    expect(c.contradiction.length).toBeLessThanOrEqual(LIMITS.maxCompiledPhrases);
  });

  it('runs quickly on worst-case sized input', () => {
    const phrases = Array.from({ length: LIMITS.maxPhrases }, (_, i) => `alpha beta * gamma${i}`);
    const c = compileRules({ contradictionPhrases: phrases, aliases: {}, subjectTerms: [] });
    const text = 'alpha beta x '.repeat(5000);
    const start = performance.now();
    matchText(text, c);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('handles empty text and empty rules', () => {
    expect(run('').result).toBe('NO_CONFLICT');
    expect(
      matchText('support ie11', compileRules({ contradictionPhrases: [], aliases: {}, subjectTerms: [] }))
        .result,
    ).toBe('NO_CONFLICT');
  });
});
