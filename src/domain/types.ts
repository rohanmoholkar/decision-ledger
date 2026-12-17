/** Core domain types. Pure data: no Forge imports here so everything is unit-testable. */

export type DecisionStatus = 'draft' | 'approved' | 'superseded' | 'revoked';
export type EvaluationResult = 'NO_CONFLICT' | 'POSSIBLE_CONFLICT' | 'REVIEW_REQUIRED';
export type FlagStatus = 'open' | 'acknowledged' | 'overridden' | 'false_positive' | 'cleared';
export type ResolutionAction = 'acknowledge' | 'override' | 'false_positive';
export type SourceType = 'jira_comment' | 'confluence_page' | 'manual';
export type ItemType = 'jira_issue' | 'confluence_page';

export interface DecisionScope {
  /** Jira project keys. `*` means every project. Empty means "not enforced in Jira" (fail closed). */
  jiraProjects: string[];
  /** If non-empty, the item must carry at least one of these labels. */
  labels: string[];
  /** If non-empty, the item must be in at least one of these components. */
  components: string[];
  confluenceSpaces: string[];
}

export interface DecisionRules {
  /** Phrases whose presence suggests the work contradicts the decision. `*` = exactly one word. */
  contradictionPhrases: string[];
  /** term -> alternative spellings, applied to both phrase lists. */
  aliases: Record<string, string[]>;
  /** Words that mean "this work touches the decision's subject" (REVIEW_REQUIRED if no contradiction). */
  subjectTerms: string[];
}

export interface Decision {
  id: string;
  revision: number;
  title: string;
  statement: string;
  rationale: string;
  status: DecisionStatus;
  scope: DecisionScope;
  rules: DecisionRules;
  sourceType: SourceType;
  sourceRef: string;
  sourceUrl: string;
  sourceExcerpt: string;
  supersedesId: string | null;
  deciders: string[];
  createdBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  updatedAt: string;
}

/** The minimal view of a decision the matcher needs. */
export type ApprovedDecision = Pick<Decision, 'id' | 'revision' | 'title' | 'scope' | 'rules'>;

/** Normalized piece of work (Jira issue today, Confluence page later). */
export interface WorkItem {
  type: ItemType;
  id: string;
  key: string;
  projectKey: string;
  summary: string;
  /** Plain text of the body (ADF already flattened). */
  text: string;
  labels: string[];
  components: string[];
}

export interface Hit {
  kind: 'contradiction' | 'subject';
  phrase: string;
  snippet: string;
  negated: boolean;
}

export interface MatchOutcome {
  result: EvaluationResult;
  hits: Hit[];
}

export interface Evaluation extends MatchOutcome {
  decisionId: string;
  decisionRev: number;
  contentHash: string;
  key: string;
}

export interface FlagRecord {
  status: FlagStatus;
  decisionRev: number;
  contentHash: string;
  result: EvaluationResult;
}
