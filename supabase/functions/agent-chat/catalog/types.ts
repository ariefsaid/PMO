export type Lang = 'en' | 'id';
export interface Localised { en: string; id: string }
export type BaseRole = 'Admin' | 'Executive' | 'Project Manager' | 'Finance' | 'Engineer';

export interface CatalogColumn { name: string; type: 'text' | 'number' | 'boolean' | 'date' | 'timestamp' | 'uuid' | 'json'; numeric: boolean; groupable: boolean }

export interface CatalogEntity {
  key: string;                       // what the model passes as `entity`
  kind: 'table' | 'recipe';
  table: string;                     // table or masked view the caller's session reads ('' for a recipe)
  recipe?: 'overdue_work' | 'stock_on_hand' | 'stock_movements';
  description: Localised;            // <= 160 chars each
  aliases: string[];                 // search words, en and id mixed
  columns: CatalogColumn[];          // never includes the tenancy column
  groupUnrestricted?: boolean;        // legacy entries without a group-by whitelist
  requiredFilter?: string;
  internalFilters?: { column: string; value: null }[];
  planKey?: string;                  // undefined = core
  readRoles?: BaseRole[];            // preflight hint; undefined = all
  money: boolean;                    // money-read roles only (FR-ACG-061)
  wave: 1 | 2;
  link?: string;                     // in-app link template, e.g. '/work-orders/:id'
}

export interface ActionArg {
  name: string;                      // model-facing name
  param?: string;                    // database parameter or column when different
  type: 'string' | 'number' | 'integer' | 'boolean' | 'uuid' | 'date' | 'array' | 'object';
  required: boolean;
  enum?: string[]; maxLength?: number; minimum?: number; maximum?: number;
  description: Localised;
  items?: ActionArg[];               // for array of objects
}

export interface CatalogAction {
  name: string;
  kind: 'rpc' | 'insert' | 'custom';
  target: string;                    // rpc name | table | existing AgentAction name for 'custom'
  fixed: Record<string, string | number | boolean | null>;  // applied AFTER model args; the model cannot override
  payload?: readonly { readonly param: string; readonly from: readonly string[] }[];
  args: ActionArg[];
  clientRequestParam?: string;       // e.g. 'p_client_request_id', filled from the approval id
  description: Localised;
  aliases: string[];
  summary: Localised;                // template with {arg} holes resolved by the server
  planKey?: string;
  roles?: BaseRole[];                // preflight hint
  can?: { action: string; entity: string };   // deputy re-auth mapping (replaces getPermissionCheck cases)
  job: string;                       // jtbd id(s), documentation only
  link?: string;
  autoApprove?: boolean;             // true only for update_task_status (decided D-5)
  group: 'everyone' | 'site' | 'office' | 'finance';
}

export interface GuideChunk { id: string; page: string; title: string; section: string; lang: Lang; roles: string; text: string; planKey?: string; readRoles?: BaseRole[] }
export interface Catalog { version: string; entities: CatalogEntity[]; actions: CatalogAction[]; terms: { key: string; lang: Lang; text: string }[] }
