const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-id-portal-test-'));
const port = 4700 + Math.floor(Math.random() * 250);
const base = `http://127.0.0.1:${port}`;
const jar = new Map();
let server;
let serverOutput = '';
let csrf = '';
let passed = 0;
let failed = 0;

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  → got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function storeCookies(res) {
  const cookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const cookie of cookies) {
    const pair = cookie.split(';')[0];
    const i = pair.indexOf('=');
    const name = pair.slice(0, i).trim();
    const value = pair.slice(i + 1).trim();
    if (/max-age=0/i.test(cookie) || !value) jar.delete(name);
    else jar.set(name, value);
  }
}

async function req(pathname, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(base + pathname, { ...options, headers, redirect: 'manual' });
  storeCookies(res);
  return res;
}

function csrfFrom(html) {
  const m = html.match(/name="_csrf" value="([^"]+)"/);
  return m ? m[1] : '';
}

async function login(email, password) {
  jar.clear();
  const page = await req('/login');
  const token = csrfFrom(await page.text());
  const res = await req('/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: token, email, password }).toString(),
  });
  const dash = await req('/');
  const html = await dash.text();
  csrf = csrfFrom(html);
  return { res, html };
}

async function start() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'test',
      PORTAL_DATA_DIR: path.join(temp, 'data'),
      PORTAL_UPLOAD_DIR: path.join(temp, 'uploads'),
      PORTAL_SEED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => { serverOutput += d; });
  server.stderr.on('data', (d) => { serverOutput += d; });
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Server did not start.\n${serverOutput}`);
}

(async () => {
  await start();

  let res = await req('/');
  check('guest is redirected to login', res.status, 302);
  check('guest redirect target', res.headers.get('location'), '/login');

  const loginPage = await req('/login');
  const loginToken = csrfFrom(await loginPage.text());
  res = await req('/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: loginToken, email: 'employee@home-id.local', password: 'WrongPassword!1' }).toString(),
  });
  check('wrong password is rejected', res.status, 401);

  const employee = await login('employee@home-id.local', 'Employee!2345');
  check('employee can sign in', employee.res.status, 302);
  check('dashboard renders', employee.html.includes('Dashboard'), true);

  res = await req('/submissions', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ type: 'expense', title: 'No CSRF' }).toString(),
  });
  check('missing CSRF is rejected', res.status, 403);

  const fd = new FormData();
  fd.set('_csrf', csrf);
  fd.set('type', 'expense');
  fd.set('title', 'QA expense');
  fd.set('amount', '1250.50');
  fd.set('currency', 'SAR');
  fd.set('description', 'QA test document');
  fd.set('action', 'submit');
  fd.set('files', new Blob([Buffer.from('%PDF-1.4\n%%EOF\n')], { type: 'application/pdf' }), 'receipt.pdf');
  res = await req('/submissions', { method: 'POST', body: fd });
  check('submission create redirects', res.status, 302);
  const location = res.headers.get('location') || '';
  const id = (location.match(/\/submissions\/(\d+)/) || [])[1];
  check('submission id returned', Boolean(id), true);

  const detail = await (await req(`/submissions/${id}`)).text();
  check('detail shows the title', detail.includes('QA expense'), true);
  check('detail shows the document', detail.includes('receipt.pdf'), true);
  const docId = (detail.match(/\/documents\/(\d+)/) || [])[1];
  check('document id present', Boolean(docId), true);

  res = await req(`/documents/${docId}`);
  const downloaded = Buffer.from(await res.arrayBuffer());
  check('owner can download the document', res.status === 200 && downloaded.toString('latin1').startsWith('%PDF'), true);

  res = await req(`/submissions/${id}/status`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, status: 'approved' }).toString(),
  });
  check('employee cannot approve', res.status, 403);

  const bad = new FormData();
  bad.set('_csrf', csrf);
  bad.set('type', 'expense');
  bad.set('title', 'Fake PDF');
  bad.set('amount', '10');
  bad.set('action', 'submit');
  bad.set('files', new Blob([Buffer.from('this is not a pdf')], { type: 'application/pdf' }), 'fake.pdf');
  res = await req('/submissions', { method: 'POST', body: bad });
  check('invalid file signature is rejected', res.status, 422);
  check('invalid file gets a clear error', (await res.text()).includes('not a valid'), true);

  await login('design@home-id.local', 'Designer!2345');
  res = await req(`/submissions/${id}`);
  check('other employee cannot view', res.status, 403);
  res = await req(`/documents/${docId}`);
  check('other employee cannot download', res.status, 403);

  await login('manager@home-id.local', 'Manager!2345');
  res = await req(`/submissions/${id}`);
  check('manager outside the department cannot view', res.status, 403);

  await login('finance@home-id.local', 'Finance!2345');
  res = await req(`/submissions/${id}`);
  check('finance can view', res.status, 200);
  res = await req(`/submissions/${id}/status`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, status: 'under_review', note: 'Reviewing the receipt.' }).toString(),
  });
  check('finance starts review', res.status, 302);
  res = await req(`/submissions/${id}/status`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, status: 'approved', note: 'Approved in QA.' }).toString(),
  });
  check('finance approves', res.status, 302);
  const after = await (await req(`/submissions/${id}`)).text();
  check('submission is completed', after.includes('Completed'), true);
  check('ERP record is linked', /ERP-[A-Z]+-\d{4}-\d{5}/.test(after), true);

  res = await req('/exports/submissions.csv');
  check('finance can export CSV', res.status, 200);
  check('CSV contains the submission', (await res.text()).includes('QA expense'), true);

  await login('employee@home-id.local', 'Employee!2345');
  res = await req('/exports/submissions.csv');
  check('employee cannot export', res.status, 403);
  const notifications = await (await req('/notifications')).text();
  check('employee received the approval notification', notifications.includes('approved'), true);

  await login('admin@home-id.local', 'Admin!2345');
  const newEmail = `qa+${Date.now()}@home-id.local`;
  res = await req('/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, name: 'QA User', email: newEmail, role: 'employee', department: 'Finance', password: 'QaUser!2345' }).toString(),
  });
  check('admin creates a user', res.status, 302);
  const adminPage = await (await req('/admin/users')).text();
  check('admin page lists the user', adminPage.includes(newEmail), true);
  check('audit trail is visible', adminPage.includes('Audit trail'), true);
  const newLogin = await login(newEmail, 'QaUser!2345');
  check('new user can sign in', newLogin.res.status, 302);

  console.log(`\n${passed}/${passed + failed} checks passed`);
  server.kill();
  await new Promise((resolve) => { server.once('exit', resolve); setTimeout(resolve, 2000); });
  try { fs.rmSync(temp, { recursive: true, force: true }); } catch (err) { console.warn(`Temp cleanup skipped (${err.code}).`); }
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error('TEST HARNESS ERROR', err);
  if (serverOutput) console.error(serverOutput);
  if (server) server.kill();
  process.exit(2);
});
