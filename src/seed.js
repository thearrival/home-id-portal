const { q, now } = require('./db');
const { hashPassword } = require('./auth');

const USERS = [
  { name: 'Portal Administrator', email: 'admin@home-id.local', password: 'Admin!2345', role: 'admin', department: 'Management' },
  { name: 'Layla Al-Harbi', email: 'manager@home-id.local', password: 'Manager!2345', role: 'manager', department: 'Projects' },
  { name: 'Omar Al-Zahrani', email: 'finance@home-id.local', password: 'Finance!2345', role: 'finance', department: 'Finance' },
  { name: 'Sara Al-Qahtani', email: 'employee@home-id.local', password: 'Employee!2345', role: 'employee', department: 'Procurement' },
  { name: 'Yousef Al-Otaibi', email: 'design@home-id.local', password: 'Designer!2345', role: 'employee', department: 'Design' },
];

const SUPPLIERS = [
  ['Al Noor Lighting', '300111222333', 'sales@alnoor.example', '+966 55 111 2233'],
  ['Gulf Stone & Marble', '300222333444', 'hello@gulfstone.example', '+966 55 222 3344'],
  ['Saudi Wood Works', '300333444555', 'orders@saudiwood.example', '+966 55 333 4455'],
  ['Emirates Appliances', '300444555666', 'b2b@emiratesapp.example', '+971 4 555 6677'],
];

const CUSTOMERS = [
  ['Al Faisaliah Developments', '310111222333', 'projects@faisaliah.example', '+966 11 222 3344'],
  ['Dar Al Rayan', '310222333444', 'contact@daralrayan.example', '+966 12 333 4455'],
  ['Riyadh Living Group', '310333444555', 'hello@riyadhliving.example', '+966 11 444 5566'],
  ['Jeddah Interiors', '310444555666', 'info@jeddahinteriors.example', '+966 12 555 6677'],
];

const PROJECTS = [
  ['HID-RYD-01', 'Villa Riyadh 01', 1],
  ['HID-JED-02', 'Jeddah Majlis Fit-out', 2],
  ['HID-DMM-03', 'Dammam Commercial Tower', 3],
  ['HID-SHW-04', 'Home-ID Showroom', null],
];

function seedIfEmpty() {
  const existing = q.get('SELECT COUNT(*) AS n FROM users');
  if (existing.n > 0) {
    console.log('Seed skipped: database already has users.');
    return false;
  }

  for (const u of USERS) {
    q.run(
      'INSERT INTO users (name, email, password_hash, role, department) VALUES (?, ?, ?, ?, ?)',
      u.name, u.email, hashPassword(u.password), u.role, u.department
    );
  }
  for (const s of SUPPLIERS) q.run('INSERT INTO suppliers (name, tax_id, email, phone) VALUES (?, ?, ?, ?)', ...s);
  for (const c of CUSTOMERS) q.run('INSERT INTO customers (name, tax_id, email, phone) VALUES (?, ?, ?, ?)', ...c);
  for (const p of PROJECTS) q.run('INSERT INTO projects (code, name, customer_id) VALUES (?, ?, ?)', ...p);

  const admin = q.get('SELECT id FROM users WHERE email = ?', 'admin@home-id.local');
  const manager = q.get('SELECT id FROM users WHERE email = ?', 'manager@home-id.local');
  const finance = q.get('SELECT id FROM users WHERE email = ?', 'finance@home-id.local');
  const employee = q.get('SELECT id FROM users WHERE email = ?', 'employee@home-id.local');
  const designer = q.get('SELECT id FROM users WHERE email = ?', 'design@home-id.local');

  const monthsAgo = (n) => new Date(Date.now() - n * 30 * 24 * 3600 * 1000).toISOString();
  const demo = [
    { type: 'invoice_purchase', title: 'Lighting package — Villa Riyadh 01', amount: 84500, supplier: 1, project: 1, owner: employee.id, dept: 'Procurement', status: 'completed', erp: 'synced', created: monthsAgo(5) },
    { type: 'invoice_sales', title: 'Majlis furniture — Dar Al Rayan', amount: 162000, customer: 2, project: 2, owner: designer.id, dept: 'Design', status: 'approved', erp: 'error', created: monthsAgo(4) },
    { type: 'expense', title: 'Site visit travel and accommodation', amount: 1850, owner: employee.id, dept: 'Procurement', status: 'under_review', erp: 'pending', created: monthsAgo(2) },
    { type: 'import_export', title: 'Shipment documents — appliances container', amount: null, supplier: 4, project: 3, owner: employee.id, dept: 'Procurement', status: 'submitted', erp: 'pending', created: monthsAgo(1) },
    { type: 'quotation', title: 'Landscape quotation — Dammam tower', amount: 48000, customer: 3, project: 3, owner: designer.id, dept: 'Design', status: 'rejected', erp: 'not_required', created: monthsAgo(1) },
    { type: 'project_expense', title: 'Marble samples and delivery', amount: 3200, project: 2, owner: employee.id, dept: 'Procurement', status: 'approved', erp: 'synced', created: monthsAgo(0) },
    { type: 'supplier', title: 'New supplier profile — Emirates Appliances', amount: null, supplier: 4, owner: employee.id, dept: 'Procurement', status: 'draft', erp: 'pending', created: monthsAgo(0) },
  ];

  let seq = 1;
  for (const s of demo) {
    const info = require('./catalog').TYPE_MAP[s.type];
    const ref = `HID-2026-${info.code}-${String(seq++).padStart(4, '0')}`;
    const res = q.run(
      `INSERT INTO submissions (ref, type, title, amount, supplier_id, customer_id, project_id, employee_id, department, description, status, erp_status, submitted_at, reviewed_at, reviewed_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ref, s.type, s.title, s.amount, s.supplier || null, s.customer || null, s.project || null, s.owner, s.dept,
      'Seeded demonstration record.', s.status, s.erp,
      s.status === 'draft' ? null : s.created,
      ['approved', 'completed', 'rejected'].includes(s.status) ? s.created : null,
      ['approved', 'completed', 'rejected'].includes(s.status) ? manager.id : null,
      s.created, s.created
    );
    const id = Number(res.lastInsertRowid);
    q.run('INSERT INTO submission_events (submission_id, actor_id, action, note, created_at) VALUES (?, ?, ?, ?, ?)', id, s.owner, 'created', 'Submission created.', s.created);
    if (s.status !== 'draft') q.run('INSERT INTO submission_events (submission_id, actor_id, action, note, created_at) VALUES (?, ?, ?, ?, ?)', id, s.owner, 'submitted', 'Submitted for review.', s.created);
    if (['approved', 'completed', 'rejected'].includes(s.status)) {
      q.run('INSERT INTO submission_events (submission_id, actor_id, action, note, created_at) VALUES (?, ?, ?, ?, ?)', id, manager.id, s.status === 'rejected' ? 'rejected' : 'approved', s.status === 'rejected' ? 'Please revise the quotation scope.' : 'Approved.', s.created);
    }
    if (s.erp === 'synced') {
      const recordRef = `ERP-${info.module.toUpperCase()}-2026-${String(1000 + id)}`;
      q.run('INSERT INTO erp_links (submission_id, module, record_ref, idempotency_key, payload_hash, synced_at) VALUES (?, ?, ?, ?, ?, ?)', id, info.module, recordRef, `HID-SUB-${id}`, 'seed', s.created);
      q.run('INSERT INTO erp_records (module, record_ref, idempotency_key, payload) VALUES (?, ?, ?, ?)', info.module, recordRef, `HID-SUB-${id}`, JSON.stringify({ ref, title: s.title, amount: s.amount }));
    }
  }

  console.log('Seed complete.');
  console.log('Demo users:');
  USERS.forEach((u) => console.log(`  ${u.role.padEnd(8)} ${u.email}  /  ${u.password}`));
  return true;
}

if (require.main === module) {
  seedIfEmpty();
}

module.exports = { seedIfEmpty };
