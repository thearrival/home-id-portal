const SUBMISSION_TYPES = [
  { key: 'invoice_purchase', code: 'PI', label: 'Purchase invoice', module: 'purchasing', party: 'supplier', amountRequired: true },
  { key: 'invoice_sales', code: 'SI', label: 'Sales invoice', module: 'sales', party: 'customer', amountRequired: true },
  { key: 'expense', code: 'EX', label: 'Expense / payment request', module: 'finance', party: null, amountRequired: true },
  { key: 'supplier', code: 'SUP', label: 'Supplier information', module: 'partners', party: 'supplier', amountRequired: false },
  { key: 'customer', code: 'CUS', label: 'Customer information', module: 'partners', party: 'customer', amountRequired: false },
  { key: 'purchase_order', code: 'PO', label: 'Purchase order', module: 'purchasing', party: 'supplier', amountRequired: false },
  { key: 'sales_order', code: 'SO', label: 'Sales order', module: 'sales', party: 'customer', amountRequired: false },
  { key: 'quotation', code: 'QT', label: 'Quotation', module: 'sales', party: 'customer', amountRequired: false },
  { key: 'delivery_note', code: 'DN', label: 'Delivery note / shipping', module: 'logistics', party: null, amountRequired: false },
  { key: 'import_export', code: 'IE', label: 'Import / export document', module: 'logistics', party: 'supplier', amountRequired: false },
  { key: 'contract', code: 'CT', label: 'Contract / agreement', module: 'legal', party: null, amountRequired: false },
  { key: 'project_expense', code: 'PX', label: 'Project expense / document', module: 'projects', party: null, amountRequired: false, projectRequired: true },
  { key: 'admin_request', code: 'AD', label: 'Administrative request', module: 'admin', party: null, amountRequired: false },
  { key: 'other', code: 'OT', label: 'Other business submission', module: 'general', party: null, amountRequired: false },
];

const TYPE_MAP = Object.fromEntries(SUBMISSION_TYPES.map((t) => [t.key, t]));

const STATUSES = [
  { key: 'draft', label: 'Draft', tone: 'neutral' },
  { key: 'submitted', label: 'Submitted', tone: 'info' },
  { key: 'under_review', label: 'Under review', tone: 'warn' },
  { key: 'approved', label: 'Approved', tone: 'ok' },
  { key: 'rejected', label: 'Rejected', tone: 'bad' },
  { key: 'completed', label: 'Completed', tone: 'done' },
];
const STATUS_MAP = Object.fromEntries(STATUSES.map((s) => [s.key, s]));

const FINANCIAL_TYPES = ['invoice_purchase', 'invoice_sales', 'expense', 'purchase_order', 'sales_order', 'quotation', 'project_expense'];

const DEPARTMENT_LIST = ['Management', 'Finance', 'Projects', 'Procurement', 'Design', 'Operations', 'Sales'];

function typeLabel(key) {
  return TYPE_MAP[key] ? TYPE_MAP[key].label : key;
}

function statusLabel(key) {
  return STATUS_MAP[key] ? STATUS_MAP[key].label : key;
}

module.exports = {
  SUBMISSION_TYPES,
  TYPE_MAP,
  STATUSES,
  STATUS_MAP,
  FINANCIAL_TYPES,
  DEPARTMENT_LIST,
  typeLabel,
  statusLabel,
};
