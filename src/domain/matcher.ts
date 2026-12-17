/**
 * Deterministic contradiction matcher.
 *
 * Design rules (see DECISIONS.md D-05):
 *  - No user-supplied regular expressions. Phrases are word sequences; `*` matches exactly one word.
 *  - Text is normalized (NFKC, lowercase, format chars removed, punctuation -> space,
 *    letter/digit boundaries split) so "IE11", "IE 11" and "IE-11" are the same.
 *  - A contradiction preceded (within NEGATION_WINDOW words, same sentence) by a negation word is
 *    downgraded to REVIEW_REQUIRED rather than flagged.
 *  - Every input is capped, so the worst case is bounded.
 *
 * Known limitation (stated in README): it does not understand paraphrase or meaning.
 */
import type { DecisionRules, Hit, MatchOutcome } from './types';

export const LIMITS = {
  maxTextChars: 20_000,
  maxPhrases: 50,
  maxPhraseChars: 200,
  maxPhraseTokens: 12,
  maxAliasesPerTerm: 10,
  maxCompiledPhrases: 300,
  snippetRadius: 6,
  maxHits: 20,
} as const;

const NEGATION_WINDOW = 3;
const NEGATORS = new Set([
  'not',
  'no',
  'never',
  'dont',
  'doesnt',
  'didnt',
  'wont',
  'cannot',
  'cant',
  'shouldnt',
  'mustnt',
  'without',
  'nor',
]);
const WILDCARD = '*';

const FORMAT_CHARS = /\p{Cf}/gu;
const APOSTROPHES = /['\u2019\u2018\u02BC]/g;
const LETTER_DIGIT = /(\p{L})(\p{N})|(\p{N})(\p{L})/gu;
const NON_WORD = /[^\p{L}\p{N}*]+/gu;
const SENTENCE_BREAK = /[.!?;\n\r]+/;

function normalizeChunk(input: string, keepWildcard: boolean): string {
  let s = input.normalize('NFKC').replace(FORMAT_CHARS, '').toLowerCase().replace(APOSTROPHES, '');
  // Split letter/digit boundaries twice (overlapping matches like "a1b").
  s = s.replace(LETTER_DIGIT, splitBoundary).replace(LETTER_DIGIT, splitBoundary);
  s = s.replace(NON_WORD, ' ');
  if (!keepWildcard) s = s.replace(/\*/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

function splitBoundary(_m: string, a?: string, b?: string, c?: string, d?: string): string {
  return a !== undefined && b !== undefined ? `${a} ${b}` : `${c ?? ''} ${d ?? ''}`;
}

/** Normalize free text for matching (wildcards are not meaningful in text). */
export function normalizeText(text: string): string {
  return normalizeChunk(text.slice(0, LIMITS.maxTextChars), false).slice(0, LIMITS.maxTextChars);
}

export function tokenize(text: string): string[] {
  const n = normalizeText(text);
  return n === '' ? [] : n.split(' ');
}

interface CompiledPhrase {
  source: string;
  tokens: string[];
}

export interface CompiledRules {
  contradiction: CompiledPhrase[];
  subject: CompiledPhrase[];
}

function phraseTokens(phrase: string): string[] | null {
  if (phrase.length > LIMITS.maxPhraseChars) return null;
  const n = normalizeChunk(phrase, true);
  if (n === '') return null;
  const tokens = n.split(' ').slice(0, LIMITS.maxPhraseTokens);
  if (tokens[0] === WILDCARD || tokens.every((t) => t === WILDCARD)) return null;
  return tokens;
}

function sameSeq(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((t, i) => t === b[i]);
}

function replaceAll(tokens: string[], key: string[], alt: string[]): string[] | null {
  const out: string[] = [];
  let found = false;
  for (let i = 0; i < tokens.length;) {
    if (sameSeq(tokens.slice(i, i + key.length), key)) {
      out.push(...alt);
      i += key.length;
      found = true;
    } else {
      out.push(tokens[i] as string);
      i += 1;
    }
  }
  return found ? out : null;
}

function compileList(
  phrases: string[],
  aliasPairs: [string[], string[][]][],
  budget: { left: number },
): CompiledPhrase[] {
  const out: CompiledPhrase[] = [];
  const seen = new Set<string>();
  const push = (source: string, tokens: string[]) => {
    const k = tokens.join(' ');
    if (budget.left <= 0 || seen.has(k) || tokens.length > LIMITS.maxPhraseTokens) return;
    seen.add(k);
    out.push({ source, tokens });
    budget.left -= 1;
  };

  for (const raw of phrases.slice(0, LIMITS.maxPhrases)) {
    const base = phraseTokens(raw);
    if (!base) continue;
    const source = raw.trim().replace(/\s+/g, ' ').toLowerCase();
    let variants: string[][] = [base];
    for (const [key, alts] of aliasPairs) {
      const next: string[][] = [];
      for (const v of variants) {
        next.push(v);
        for (const alt of alts) {
          if (next.length >= LIMITS.maxCompiledPhrases) break;
          const r = replaceAll(v, key, alt);
          if (r) next.push(r);
        }
      }
      variants = next.slice(0, LIMITS.maxCompiledPhrases);
    }
    for (const v of variants) push(source, v);
  }
  return out;
}

export function compileRules(rules: DecisionRules): CompiledRules {
  const aliasPairs: [string[], string[][]][] = [];
  for (const [term, alts] of Object.entries(rules.aliases).slice(0, LIMITS.maxPhrases)) {
    const key = phraseTokens(term);
    if (!key || key.includes(WILDCARD)) continue;
    const altTokens = alts
      .slice(0, LIMITS.maxAliasesPerTerm)
      .map((a) => phraseTokens(a))
      .filter((t): t is string[] => t !== null && !t.includes(WILDCARD));
    aliasPairs.push([key, altTokens]);
  }
  const budget = { left: LIMITS.maxCompiledPhrases };
  const contradiction = compileList(rules.contradictionPhrases, aliasPairs, budget);
  const subject = compileList(rules.subjectTerms, aliasPairs, budget);
  return { contradiction, subject };
}

interface TokenStream {
  tokens: string[];
  sentence: number[];
  firstIndex: Map<string, number[]>;
}

function stream(text: string): TokenStream {
  const tokens: string[] = [];
  const sentence: number[] = [];
  text
    .slice(0, LIMITS.maxTextChars)
    .split(SENTENCE_BREAK)
    .forEach((chunk, idx) => {
      const n = normalizeChunk(chunk, false);
      if (n === '') return;
      for (const t of n.split(' ')) {
        tokens.push(t);
        sentence.push(idx);
      }
    });
  const firstIndex = new Map<string, number[]>();
  tokens.forEach((t, i) => {
    const list = firstIndex.get(t);
    if (list) list.push(i);
    else firstIndex.set(t, [i]);
  });
  return { tokens, sentence, firstIndex };
}

function matchesAt(s: TokenStream, p: string[], at: number): boolean {
  if (at + p.length > s.tokens.length) return false;
  const sent = s.sentence[at];
  for (let j = 0; j < p.length; j++) {
    if (s.sentence[at + j] !== sent) return false;
    const pt = p[j];
    if (pt !== WILDCARD && pt !== s.tokens[at + j]) return false;
  }
  return true;
}

function isNegated(s: TokenStream, at: number): boolean {
  const sent = s.sentence[at];
  for (let k = Math.max(0, at - NEGATION_WINDOW); k < at; k++) {
    if (s.sentence[k] === sent && NEGATORS.has(s.tokens[k] as string)) return true;
  }
  return false;
}

function snippet(s: TokenStream, at: number, len: number): string {
  const from = Math.max(0, at - LIMITS.snippetRadius);
  const to = Math.min(s.tokens.length, at + len + LIMITS.snippetRadius);
  return `${from > 0 ? '… ' : ''}${s.tokens.slice(from, to).join(' ')}${to < s.tokens.length ? ' …' : ''}`;
}

function findHits(s: TokenStream, phrases: CompiledPhrase[], kind: Hit['kind']): Hit[] {
  const hits = new Map<string, Hit>();
  for (const p of phrases) {
    const starts = s.firstIndex.get(p.tokens[0] as string) ?? [];
    for (const at of starts) {
      if (!matchesAt(s, p.tokens, at)) continue;
      const negated = kind === 'contradiction' && isNegated(s, at);
      const prev = hits.get(p.source);
      // Prefer recording a non-negated occurrence: one plain contradiction is enough to flag.
      if (!prev || (prev.negated && !negated)) {
        hits.set(p.source, { kind, phrase: p.source, snippet: snippet(s, at, p.tokens.length), negated });
      }
      if (!negated) break;
    }
    if (hits.size >= LIMITS.maxHits) break;
  }
  return [...hits.values()];
}

export function matchText(text: string, rules: CompiledRules): MatchOutcome {
  const s = stream(text);
  if (s.tokens.length === 0) return { result: 'NO_CONFLICT', hits: [] };

  const contradictions = findHits(s, rules.contradiction, 'contradiction');
  if (contradictions.some((h) => !h.negated)) {
    return { result: 'POSSIBLE_CONFLICT', hits: contradictions.filter((h) => !h.negated) };
  }
  const subjects = findHits(s, rules.subject, 'subject');
  const review = [...contradictions, ...subjects];
  return review.length > 0
    ? { result: 'REVIEW_REQUIRED', hits: review }
    : { result: 'NO_CONFLICT', hits: [] };
}
