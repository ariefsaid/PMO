/**
 * The result shapes `find` returns (FR-ACG-013). Deliberately small: the model gets enough to choose
 * a type or an action, and the reply stays inside its character budget (NFR-ACG-002). No row data
 * ever appears here — `find` runs with no database call (FR-ACG-015).
 */
import type { Lang } from './types.ts';

export type ResultKind = 'record' | 'action' | 'guide' | 'term';

export interface ResultColumn {
  name: string;
  type: string;
  /** This column may be summed (`sum`). */
  sum: boolean;
  /** This column may be grouped by (`group_by`). */
  group: boolean;
}

export interface EntityResult {
  kind: 'record';
  key: string;
  description: string;
  columns: ResultColumn[];
  /** Set when the entity needs a filter to be read at all. */
  requiredFilter?: string;
  /** Money-read roles only (FR-ACG-061); the role gate already hid it from everyone else. */
  money: boolean;
  /** The 600-character result budget cut the column list; the entity has more (FR-ACG-013). */
  columnsTruncated?: true;
}

export interface ActionResult {
  kind: 'action';
  name: string;
  description: string;
  args: { name: string; type: string; required: boolean; allowed?: string[] }[];
  /** The confirm rule, in the model's own terms (FR-ACG-030). */
  requiresConfirmation: true;
  roles?: string[];
}

export interface GuideResult {
  kind: 'guide';
  title: string;
  section: string;
  /** At most MAX_RESULT_CHARS characters (FR-ACG-013). */
  excerpt: string;
  path: string;
  roles: string;
  language: Lang;
  /** True when the page has no chunk in the requested language and the English one is shown (FR-ACG-055). */
  englishFallback?: true;
}

export interface TermResult {
  kind: 'term';
  key: string;
  text: string;
  language: Lang;
  /** True when the term has no text in the requested language and the other one is shown (FR-ACG-055). */
  englishFallback?: true;
}

export type FindResult = EntityResult | ActionResult | GuideResult | TermResult;

export interface FindOptions {
  query: string;
  kind?: ResultKind;
  /** Default 5, hard maximum 8 (FR-ACG-011). */
  limit?: number;
  lang: Lang;
}

export interface FindReply {
  query: string;
  language: Lang;
  results: FindResult[];
  /** How many entries matched before the limit and the reply cap — 0 means nothing matched. */
  matched: number;
  /** At least one guide page had no chunk in the requested language (FR-ACG-055). */
  englishFallback: boolean;
  /** The reply cap dropped results (NFR-ACG-002). */
  truncated: boolean;
  /** One line the model can quote instead of inventing a suggestion (FR-ACG-014). */
  note?: string;
}
