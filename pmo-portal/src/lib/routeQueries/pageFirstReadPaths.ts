/** Pages whose first reads are in routeQueries/pageFirstReads. That file loads only for them. */
export const PAGE_FIRST_READ_PATHS = ['/procurement/new', '/administration/stock-transfers', '/administration/users', '/material-requests', '/crews', '/stock/ledger', '/stock/documents', '/equipment', '/finance/reports', '/calendar', '/incidents/closing-time',
  '/finance/payables', '/finance/receivables', '/finance/receivables/invoices', '/finance/receivables/payments', '/projects/work-in-hand', '/finance/work-in-hand', '/sales',
  '/expiring-documents', '/equipment/expiring', '/administration/integrations', '/equipment/assets', '/quantity-changes', '/people', '/finance/billing-board', '/finance/billing-plan',
  '/journals', '/safety', '/stock/materials', '/stock/setup', '/stock/reorder', '/stock/at-risk', '/stock/transfers', '/stock/usage-standards', '/timesheets/review', '/views', '/imprest'];
/** Record pages whose first reads are in that file too. */
export const RECORD_FIRST_READ = new RegExp('^/(?:(?:companies|contacts|procurement|meetings|incidents)/(?!new$|closing-time$)[^/]+(?:/[^/]+)?'
  + '|procurement/[^/]+/purchase-orders/[^/]+/print'
  + '|(?:equipment/assets|expenses|imprest|views|sales-invoices|incoming-payments|quantity-changes|subcontract-certificates|site-reports|tasks|material-requests|stock/documents|stock/transfers)/(?!new$|crews$|settings$)[^/]+)$');

/** Whether a route of the page list, such as `/tasks/:taskId`, starts its reads from that file, so the start page downloads it early. */
export const usesPageFirstReads = (route: string): boolean => {
  const path = route.replace(/:\w+/g, 'id');
  return path === '/projects' || PAGE_FIRST_READ_PATHS.includes(path) || RECORD_FIRST_READ.test(path);
};
