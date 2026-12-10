const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { db, q, now } = require('./src/db');
const config = require('./src/config');
const { hashPassword, verifyPassword, validatePassword, createSession, getSession, destroySession, purgeUserSessions, ROLES } = require('./src/auth');
const { SUBMISSION_TYPES, TYPE_MAP, STATUSES, STATUS_MAP, DEPARTMENT_LIST, FINANCIAL_TYPES } = require('./src/catalog');
const { normalizeLang, translator } = require('./src/i18n');
const views = require('./src/views');
const { seedIfEmpty } = require('./src/seed');
const { syncSubmission, markErpError } = require('./src/erp');
const { notify, notifyRoles } = require('./src/notify');
const { sendMail } = require('./src/mailer');
const { e, fmtMoney, fmtDate } = require('./src/util');

const app = express();
app.disable('x-powered-by');
if (config.env === 'production') app.set('trust proxy', 1);

const DUMMY_HASH = hashPassword(crypto.randomBytes(24).toString('hex'));
const SESSION_COOKIE = 'hid_session';
const LOGIN_COOKIE = 'hid_login_csrf';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header) return out;
  header.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const key = part.slice(0, i).trim();
    const val = part.slice(i + 1).trim();
    try { out[key] = decodeURIComponent(val); } catch { out[key] = val; }
  });
  return out;
}

function serializeCookie(name, value, { maxAge, httpOnly = true, sameSite = 'Lax', path: cookiePath = '/', secure = config.env === 'production' } = {}) {
  let out = `${name}=${encodeURIComponent(value)}; Path=${cookiePath}; SameSite=${sameSite}`;
  if (httpOnly) out += '; HttpOnly';
  if (secure) out += '; Secure';
  if (maxAge != null) out += `; Max-Age=${maxAge}`;
  return out;
}

function sendError(req, res, status, message) {
  res.status(status).send(views.errorView({ ctx: ctx(req),
    status,
    message,
    user: req.user,
    unread: req.unread || 0,
    csrf: req.session ? req.session.csrf : '',
  }));
}

function ctx(req) {
  return { t: req.t, lang: req.lang, dir: req.dir, langLinks: req.langLinks };
}

function scopeFor(user) {
  if (user.role === 'employee') return { sql: 's.employee_id = ?', params: [user.id] };
  if (user.role === 'manager') return { sql: 's.department = ?', params: [user.department] };
  return { sql: '1 = 1', params: [] };
}

function canView(user, sub) {
  if (user.role === 'admin' || user.role === 'finance') return true;
  if (user.role === 'manager') return sub.department === user.department || sub.employee_id === user.id;
  return sub.employee_id === user.id;
}

function canReview(user, sub) {
  if (user.role === 'admin' || user.role === 'finance') return true;
  if (user.role === 'manager') return sub.department === user.department;
  return false;
}

function transitionsFor(user, sub) {
  const out = [];
  const reviewer = canReview(user, sub);
  const owner = user.id === sub.employee_id;
  if (reviewer && sub.status === 'submitted') out.push({ key: 'under_review', label: 'Start review', tone: 'ghost' });
  if (reviewer && sub.status === 'under_review') {
    out.push({ key: 'approved', label: 'Approve', tone: 'ok' });
    out.push({ key: 'rejected', label: 'Reject', tone: 'bad' });
  }
  if (owner && (sub.status === 'draft' || sub.status === 'rejected')) {
    out.push({ key: 'submitted', label: sub.status === 'rejected' ? 'Resubmit for review' : 'Submit for review', tone: 'dark' });
  }
  return out;
}

function submissionFilter(user, f) {
  const clauses = [];
  const params = [];
  const scope = scopeFor(user);
  clauses.push(scope.sql);
  params.push(...scope.params);
  if (f.q) {
    clauses.push('(s.ref LIKE ? OR s.title LIKE ? OR u.name LIKE ?)');
    const like = `%${f.q}%`;
    params.push(like, like, like);
  }
  if (f.status && STATUS_MAP[f.status]) { clauses.push('s.status = ?'); params.push(f.status); }
  if (f.type && TYPE_MAP[f.type]) { clauses.push('s.type = ?'); params.push(f.type); }
  if (f.department && DEPARTMENT_LIST.includes(f.department)) { clauses.push('s.department = ?'); params.push(f.department); }
  return { where: clauses.join(' AND '), params };
}

function orderBy(sort) {
  if (sort === 'oldest') return 's.created_at ASC';
  if (sort === 'amount') return 'COALESCE(s.amount, 0) DESC, s.created_at DESC';
  return 's.created_at DESC';
}

function csvCell(value) {
  const s = value == null ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function audit(req, action, entity, entityId, detail) {
  q.run(
    'INSERT INTO audit_log (actor_id, action, entity, entity_id, detail, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
    req.user ? req.user.id : null, action, entity || null, entityId == null ? null : entityId,
    detail || null, req.ip || null, String(req.get('user-agent') || '').slice(0, 200)
  );
}

/* ------------------------------------------------------------------ */
/* Uploads                                                            */
/* ------------------------------------------------------------------ */
const ALLOWED_EXT = new Set(['.pdf', '.docx', '.xlsx', '.csv', '.txt', '.jpg', '.jpeg', '.png', '.webp']);
const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function extOf(name) { return path.extname(String(name || '')).toLowerCase(); }

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(config.uploadDir, new Date().toISOString().slice(0, 7));
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => cb(null, `${crypto.randomBytes(18).toString('hex')}${extOf(file.originalname)}`),
});

const upload = multer({
  storage,
  limits: { fileSize: config.maxFileSize, files: config.maxFiles },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_EXT.has(extOf(file.originalname))) return cb(new Error('Unsupported file type.'));
    cb(null, true);
  },
});

function sniffKind(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(16);
  fs.readSync(fd, buf, 0, 16, 0);
  fs.closeSync(fd);
  if (buf.subarray(0, 4).toString('latin1') === '%PDF') return 'pdf';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (buf[0] === 0x50 && buf[1] === 0x4b) return 'zip';
  if (buf[0] === 0xd0 && buf[1] === 0xcf) return 'ole';
  return 'text';
}

const EXPECTED_KIND = { '.pdf': 'pdf', '.png': 'png', '.jpg': 'jpg', '.jpeg': 'jpg', '.webp': 'webp', '.docx': 'zip', '.xlsx': 'zip', '.csv': 'text', '.txt': 'text' };

function validMagic(file) {
  const expected = EXPECTED_KIND[extOf(file.originalname)];
  return expected && sniffKind(file.path) === expected;
}

function cleanupFiles(files) {
  (files || []).forEach((f) => { try { fs.unlinkSync(f.path); } catch {} });
}

/* ------------------------------------------------------------------ */
/* Middleware                                                         */
/* ------------------------------------------------------------------ */
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (config.env === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

app.use(express.static(config.publicDir, { maxAge: config.env === 'production' ? '1h' : 0 }));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));

app.use((req, res, next) => {
  req.cookies = parseCookies(req);
  req.session = getSession(req.cookies[SESSION_COOKIE]);
  req.user = req.session
    ? { id: req.session.user_id, name: req.session.name, email: req.session.email, role: req.session.role, department: req.session.department }
    : null;
  req.unread = req.user ? q.get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', req.user.id).n : 0;
  res.locals.user = req.user;
  next();
});

app.use((req, res, next) => {
  const requested = req.query.lang;
  const lang = normalizeLang(requested || req.cookies.hid_lang || 'en');
  if (requested) res.append('Set-Cookie', serializeCookie('hid_lang', lang, { maxAge: 365 * 24 * 3600 }));
  req.lang = lang;
  req.dir = lang === 'ar' ? 'rtl' : 'ltr';
  req.t = translator(lang);
  const withLang = (code) => {
    const url = new URL(req.originalUrl, 'http://local');
    url.searchParams.set('lang', code);
    return `${url.pathname}${url.search}`;
  };
  req.langLinks = { en: withLang('en'), ar: withLang('ar') };
  next();
});

function requireAuth(req, res, next) {
  if (!req.user) return res.redirect('/login');
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (!roles.includes(req.user.role)) return sendError(req, res, 403, 'You do not have access to this page.');
    next();
  };
}

function checkCsrf(req, res, next) {
  const token = (req.body && req.body._csrf) || req.get('x-csrf-token');
  if (!req.session || !token || token !== req.session.csrf) {
    cleanupFiles(req.files);
    return sendError(req, res, 403, 'Your form expired. Refresh the page and try again.');
  }
  next();
}

/* Login rate limit */
const loginAttempts = new Map();
function attemptKey(req, email) { return `${req.ip}|${String(email || '').toLowerCase()}`; }
function isBlocked(key) {
  const a = loginAttempts.get(key);
  if (!a) return false;
  if (Date.now() > a.reset) { loginAttempts.delete(key); return false; }
  return a.count >= 8;
}
function recordFailure(key) {
  const a = loginAttempts.get(key) || { count: 0, reset: Date.now() + 10 * 60 * 1000 };
  a.count += 1;
  loginAttempts.set(key, a);
}

/* ------------------------------------------------------------------ */
/* Auth routes                                                        */
/* ------------------------------------------------------------------ */
app.get('/health', (req, res) => res.json({ ok: true, service: 'home-id-portal' }));

app.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  const csrf = crypto.randomBytes(24).toString('hex');
  res.append('Set-Cookie', serializeCookie(LOGIN_COOKIE, csrf, { maxAge: 600 }));
  res.send(views.loginView({ ctx: ctx(req), csrf }));
});

app.post('/login', (req, res) => {
  const loginCsrf = req.cookies[LOGIN_COOKIE];
  if (!loginCsrf || loginCsrf !== req.body._csrf) {
    return res.status(403).send(views.loginView({ ctx: ctx(req), csrf: loginCsrf || '', error: 'Your sign-in form expired. Please try again.' }));
  }
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const key = attemptKey(req, email);
  if (isBlocked(key)) {
    return res.status(429).send(views.loginView({ ctx: ctx(req), csrf: loginCsrf, error: 'Too many attempts. Try again in a few minutes.' }));
  }
  const user = q.get('SELECT * FROM users WHERE email = ? AND active = 1', email);
  const ok = verifyPassword(password, user ? user.password_hash : DUMMY_HASH) && !!user;
  if (!ok) {
    recordFailure(key);
    return res.status(401).send(views.loginView({ ctx: ctx(req), csrf: loginCsrf, error: 'Email or password is incorrect.' }));
  }
  loginAttempts.delete(key);
  if (req.session) destroySession(req.session.session_id);
  const session = createSession(user.id, req.ip, req.get('user-agent'));
  res.append('Set-Cookie', serializeCookie(SESSION_COOKIE, session.id, { maxAge: config.sessionTtlHours * 3600 }));
  res.append('Set-Cookie', serializeCookie(LOGIN_COOKIE, '', { maxAge: 0 }));
  q.run(
    'INSERT INTO audit_log (actor_id, action, entity, entity_id, detail, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
    user.id, 'login', 'user', user.id, 'Signed in.', req.ip || null, String(req.get('user-agent') || '').slice(0, 200)
  );
  res.redirect('/');
});

app.post('/logout', requireAuth, checkCsrf, (req, res) => {
  audit(req, 'logout', 'user', req.user.id, 'Signed out.');
  destroySession(req.session.session_id);
  res.append('Set-Cookie', serializeCookie(SESSION_COOKIE, '', { maxAge: 0 }));
  res.redirect('/login');
});

/* ------------------------------------------------------------------ */
/* Dashboard                                                          */
/* ------------------------------------------------------------------ */
app.get('/', requireAuth, (req, res) => {
  const scope = scopeFor(req.user);
  const where = scope.sql;
  const params = scope.params;
  const count = (extra = '', ...more) => q.get(`SELECT COUNT(*) AS n FROM submissions s WHERE ${where} ${extra}`, ...params, ...more).n;
  const stats = {
    total: count(),
    mine: q.get('SELECT COUNT(*) AS n FROM submissions s WHERE s.employee_id = ?', req.user.id).n,
    pending: count("AND s.status IN ('submitted','under_review')"),
    approved: count("AND s.status IN ('approved','completed')"),
    completed: count("AND s.status = 'completed'"),
    rejected: count("AND s.status = 'rejected'"),
    value: q.get(`SELECT COALESCE(SUM(s.amount), 0) AS v FROM submissions s WHERE ${where}`, ...params).v,
  };
  const recent = q.all(`SELECT s.*, u.name AS employee_name FROM submissions s JOIN users u ON u.id = s.employee_id WHERE ${where} ORDER BY s.created_at DESC LIMIT 6`, ...params);
  const byDepartment = q.all(`SELECT s.department, COUNT(*) AS n FROM submissions s WHERE ${where} GROUP BY s.department ORDER BY n DESC`, ...params);
  const byEmployee = q.all(`SELECT u.name, u.department, COUNT(*) AS n FROM submissions s JOIN users u ON u.id = s.employee_id WHERE ${where} GROUP BY u.id ORDER BY n DESC LIMIT 5`, ...params);
  const monthly = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const key = d.toISOString().slice(0, 7);
    const row = q.get(`SELECT COUNT(*) AS n, COALESCE(SUM(s.amount), 0) AS total FROM submissions s WHERE ${where} AND substr(s.created_at, 1, 7) = ?`, ...params, key);
    monthly.push({ month: key, label: d.toLocaleString('en', { month: 'short' }), n: row.n, total: row.total });
  }
  const notifications = q.all('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 4', req.user.id);
  res.send(views.dashboardView({ ctx: ctx(req), user: req.user, stats, recent, byDepartment, byEmployee, monthly, unread: req.unread, csrf: req.session.csrf, notifications }));
});

/* ------------------------------------------------------------------ */
/* Submissions                                                        */
/* ------------------------------------------------------------------ */
function readFilters(query) {
  return {
    q: String(query.q || '').trim().slice(0, 80),
    status: STATUS_MAP[query.status] ? query.status : '',
    type: TYPE_MAP[query.type] ? query.type : '',
    department: DEPARTMENT_LIST.includes(query.department) ? query.department : '',
    sort: ['newest', 'oldest', 'amount'].includes(query.sort) ? query.sort : 'newest',
  };
}

app.get('/submissions', requireAuth, (req, res) => {
  const filters = readFilters(req.query);
  const { where, params } = submissionFilter(req.user, filters);
  const perPage = 20;
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const total = q.get(`SELECT COUNT(*) AS n FROM submissions s JOIN users u ON u.id = s.employee_id WHERE ${where}`, ...params).n;
  const pages = Math.max(1, Math.ceil(total / perPage));
  const rows = q.all(
    `SELECT s.*, u.name AS employee_name FROM submissions s JOIN users u ON u.id = s.employee_id
      WHERE ${where} ORDER BY ${orderBy(filters.sort)} LIMIT ? OFFSET ?`,
    ...params, perPage, (page - 1) * perPage
  );
  res.send(views.submissionsView({ ctx: ctx(req), user: req.user, rows, filters, total, page: Math.min(page, pages), pages, unread: req.unread, csrf: req.session.csrf }));
});

app.get('/exports/submissions.csv', requireAuth, (req, res) => {
  if (req.user.role === 'employee') return sendError(req, res, 403, 'Export is not available for employee accounts.');
  const filters = readFilters(req.query);
  const { where, params } = submissionFilter(req.user, filters);
  const rows = q.all(
    `SELECT s.*, u.name AS employee_name FROM submissions s JOIN users u ON u.id = s.employee_id
      WHERE ${where} ORDER BY ${orderBy(filters.sort)}`,
    ...params
  );
  const header = ['Reference', 'Title', 'Type', 'Employee', 'Department', 'Amount', 'Currency', 'Status', 'ERP status', 'Created'];
  const lines = rows.map((r) => [
    r.ref, r.title, TYPE_MAP[r.type] ? TYPE_MAP[r.type].label : r.type, r.employee_name, r.department,
    r.amount == null ? '' : r.amount, r.currency, r.status, r.erp_status, r.created_at,
  ].map(csvCell).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="home-id-submissions-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(`\uFEFF${[header.map(csvCell).join(','), ...lines].join('\r\n')}`);
});

function formData(req, res, errors = [], values = {}) {
  const suppliers = q.all('SELECT id, name FROM suppliers ORDER BY name');
  const customers = q.all('SELECT id, name FROM customers ORDER BY name');
  const projects = q.all('SELECT id, code, name FROM projects ORDER BY code');
  res.status(errors.length ? 422 : 200).send(views.submissionFormView({ ctx: ctx(req),
    user: req.user, values, errors, suppliers, customers, projects, unread: req.unread, csrf: req.session.csrf,
  }));
}

app.get('/submissions/new', requireAuth, (req, res) => formData(req, res));

app.post('/submissions', requireAuth, (req, res, next) => {
  upload.array('files', config.maxFiles)(req, res, (uploadErr) => {
    if (uploadErr) {
      cleanupFiles(req.files);
      const msg = uploadErr.code === 'LIMIT_FILE_SIZE' ? `Each file must be under ${Math.round(config.maxFileSize / 1024 / 1024)} MB.`
        : uploadErr.code === 'LIMIT_FILE_COUNT' ? `You can attach up to ${config.maxFiles} files.`
        : uploadErr.message || 'Upload failed.';
      return formData(req, res, [msg], req.body);
    }
    next();
  });
}, checkCsrf, (req, res) => {
  const type = TYPE_MAP[req.body.type];
  const title = String(req.body.title || '').trim();
  const amountRaw = String(req.body.amount || '').trim();
  const amount = amountRaw ? Number(amountRaw) : null;
  const currency = ['SAR', 'USD', 'AED', 'CNY', 'EUR'].includes(req.body.currency) ? req.body.currency : 'SAR';
  const supplierId = req.body.supplier_id ? Number(req.body.supplier_id) : null;
  const customerId = req.body.customer_id ? Number(req.body.customer_id) : null;
  const projectId = req.body.project_id ? Number(req.body.project_id) : null;
  const description = String(req.body.description || '').trim().slice(0, 2000);
  const externalRef = String(req.body.external_ref || '').trim().slice(0, 80);
  const action = req.body.action === 'draft' ? 'draft' : 'submit';
  const files = req.files || [];
  const errors = [];

  if (!type) errors.push('Choose a valid submission type.');
  if (!title) errors.push('Document title is required.');
  if (title.length > 160) errors.push('Document title is too long (160 characters max).');
  if (amountRaw && (!Number.isFinite(amount) || amount < 0)) errors.push('Amount must be a positive number.');
  if (type && type.amountRequired && !amountRaw) errors.push('Amount is required for this document type.');
  if (type && type.party === 'supplier' && !supplierId) errors.push('Choose a supplier for this document.');
  if (type && type.party === 'customer' && !customerId) errors.push('Choose a customer for this document.');
  if (type && type.projectRequired && !projectId) errors.push('Choose the project this document belongs to.');
  if (supplierId && !q.get('SELECT id FROM suppliers WHERE id = ?', supplierId)) errors.push('That supplier no longer exists.');
  if (customerId && !q.get('SELECT id FROM customers WHERE id = ?', customerId)) errors.push('That customer no longer exists.');
  if (projectId && !q.get('SELECT id FROM projects WHERE id = ?', projectId)) errors.push('That project no longer exists.');
  if (action === 'submit' && !files.length) errors.push('Attach at least one document before submitting for review.');
  for (const file of files) {
    if (!validMagic(file)) errors.push(`"${file.originalname}" is not a valid ${extOf(file.originalname)} file.`);
  }

  if (errors.length) {
    cleanupFiles(files);
    return formData(req, res, [...new Set(errors)], req.body);
  }

  const ts = now();
  const status = action === 'draft' ? 'draft' : 'submitted';
  let submissionId;
  try {
    db.exec('BEGIN IMMEDIATE');
    const tmpRef = `TMP-${crypto.randomUUID()}`;
    const result = q.run(
      `INSERT INTO submissions (ref, type, title, amount, currency, supplier_id, customer_id, project_id, employee_id, department, description, external_ref, status, erp_status, submitted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      tmpRef, type.key, title, amount, currency, supplierId, customerId, projectId, req.user.id, req.user.department,
      description || null, externalRef || null, status, status === 'submitted' ? ts : null, ts, ts
    );
    submissionId = Number(result.lastInsertRowid);
    const ref = `HID-${new Date().getFullYear()}-${type.code}-${String(submissionId).padStart(4, '0')}`;
    q.run('UPDATE submissions SET ref = ? WHERE id = ?', ref, submissionId);

    for (const file of files) {
      const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file.path)).digest('hex');
      const rel = path.relative(config.uploadDir, file.path).split(path.sep).join('/');
      q.run(
        'INSERT INTO documents (submission_id, category, original_name, stored_name, mime, size, sha256, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        submissionId, 'supporting', path.basename(file.originalname).slice(0, 200), rel,
        MIME_BY_EXT[extOf(file.originalname)] || 'application/octet-stream', file.size, sha256, req.user.id
      );
    }

    q.run("INSERT INTO submission_events (submission_id, actor_id, action, note) VALUES (?, ?, 'created', ?)", submissionId, req.user.id, `Created as ${status}.`);
    if (status === 'submitted') {
      q.run("INSERT INTO submission_events (submission_id, actor_id, action, note) VALUES (?, ?, 'submitted', 'Submitted for review.')", submissionId, req.user.id);
    }
    db.exec('COMMIT');
    audit(req, 'submission.create', 'submission', submissionId, `${ref} (${status})`);

    if (status === 'submitted') {
      notifyRoles(['manager', 'finance', 'admin'], submissionId, `New submission ${ref} by ${req.user.name}: ${title}`, req.user.id);
      void sendMail({
        subject: `New ${type.label} ${ref}`,
        text: `${req.user.name} submitted ${ref}\n${title}\nAmount: ${amount == null ? 'n/a' : `${currency} ${amount}`}\nDepartment: ${req.user.department}\n\nReview it in the Home-ID portal.`,
      });
    }
    res.redirect(`/submissions/${submissionId}?notice=${encodeURIComponent(status === 'draft' ? 'Draft saved.' : 'Submitted for review.')}`);
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    cleanupFiles(files);
    console.error(err);
    formData(req, res, ['Could not save the submission. Please try again.'], req.body);
  }
});

function loadSubmission(req) {
  return q.get(
    `SELECT s.*, u.name AS employee_name, sup.name AS supplier_name, c.name AS customer_name,
            p.code AS project_code, p.name AS project_name, r.name AS reviewer_name
       FROM submissions s
       JOIN users u ON u.id = s.employee_id
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       LEFT JOIN customers c ON c.id = s.customer_id
       LEFT JOIN projects p ON p.id = s.project_id
       LEFT JOIN users r ON r.id = s.reviewed_by
      WHERE s.id = ?`,
    Number(req.params.id)
  );
}

app.get('/submissions/:id', requireAuth, (req, res) => {
  const sub = loadSubmission(req);
  if (!sub) return sendError(req, res, 404, 'Submission not found.');
  if (!canView(req.user, sub)) return sendError(req, res, 403, 'You cannot view this submission.');
  const docs = q.all('SELECT d.*, u.name AS uploader_name FROM documents d JOIN users u ON u.id = d.uploaded_by WHERE d.submission_id = ? ORDER BY d.id', sub.id);
  const events = q.all('SELECT ev.*, u.name AS actor_name FROM submission_events ev LEFT JOIN users u ON u.id = ev.actor_id WHERE ev.submission_id = ? ORDER BY ev.id ASC', sub.id);
  const comments = q.all('SELECT c.*, u.name AS author_name FROM comments c JOIN users u ON u.id = c.author_id WHERE c.submission_id = ? ORDER BY c.id ASC', sub.id);
  const erpLink = q.get('SELECT * FROM erp_links WHERE submission_id = ?', sub.id);
  const transitions = transitionsFor(req.user, sub);
  const canOwnerAct = req.user.id === sub.employee_id && (sub.status === 'draft' || sub.status === 'rejected');
  res.send(views.submissionDetailView({ ctx: ctx(req),
    user: req.user, sub, docs, events, comments, erpLink,
    canReview: canReview(req.user, sub), canOwnerAct, transitions,
    unread: req.unread, csrf: req.session.csrf,
    notice: req.query.notice ? String(req.query.notice).slice(0, 200) : '',
    error: req.query.error ? String(req.query.error).slice(0, 200) : '',
  }));
});

app.post('/submissions/:id/status', requireAuth, checkCsrf, (req, res) => {
  const sub = loadSubmission(req);
  if (!sub) return sendError(req, res, 404, 'Submission not found.');
  if (!canView(req.user, sub)) return sendError(req, res, 403, 'You cannot change this submission.');
  const allowed = transitionsFor(req.user, sub).map((t) => t.key);
  const target = String(req.body.status || '');
  if (!allowed.includes(target)) return sendError(req, res, 403, 'That status change is not allowed.');
  const note = String(req.body.note || '').trim().slice(0, 1000);
  if (target === 'rejected' && !note) {
    return res.redirect(`/submissions/${sub.id}?error=${encodeURIComponent('A note is required when rejecting a submission.')}`);
  }

  const ts = now();
  const isReview = ['under_review', 'approved', 'rejected'].includes(target);
  if (isReview) {
    q.run('UPDATE submissions SET status = ?, reviewed_at = ?, reviewed_by = ?, updated_at = ? WHERE id = ?', target, ts, req.user.id, ts, sub.id);
  } else {
    q.run('UPDATE submissions SET status = ?, reviewed_at = NULL, reviewed_by = NULL, updated_at = ? WHERE id = ?', target, ts, sub.id);
  }
  q.run(
    'INSERT INTO submission_events (submission_id, actor_id, action, note) VALUES (?, ?, ?, ?)',
    sub.id, req.user.id, target, note || null
  );
  audit(req, 'submission.status', 'submission', sub.id, `${sub.ref}: ${sub.status} → ${target}`);

  const label = STATUS_MAP[target] ? STATUS_MAP[target].label : target;
  if (sub.employee_id !== req.user.id) notify(sub.employee_id, sub.id, `Your submission ${sub.ref} is now ${label}.`);
  if (target === 'submitted') notifyRoles(['manager', 'finance', 'admin'], sub.id, `Submission ${sub.ref} was resubmitted by ${req.user.name}.`, req.user.id);
  void sendMail({
    subject: `${sub.ref} is now ${label}`,
    text: `Submission ${sub.ref} (${sub.title})\nFrom: ${sub.status} → ${target}\nBy: ${req.user.name}${note ? `\n\nNote: ${note}` : ''}`,
  });

  let notice = `Status updated to ${label}.`;
  if (target === 'approved') {
    try {
      const synced = syncSubmission(sub.id);
      notice = `Approved and linked to ${synced.module} ${synced.recordRef}.`;
      notify(sub.employee_id, sub.id, `Your submission ${sub.ref} was approved and recorded in the ERP.`);
    } catch (err) {
      markErpError(sub.id, err.message);
      notifyRoles(['finance', 'admin'], sub.id, `ERP sync failed for ${sub.ref}. Please retry.`);
      void sendMail({ subject: `ERP sync failed for ${sub.ref}`, text: err.message });
      notice = 'Approved, but the ERP sync failed. Finance or an administrator can retry it.';
    }
  }
  res.redirect(`/submissions/${sub.id}?notice=${encodeURIComponent(notice)}`);
});

app.post('/submissions/:id/erp-retry', requireAuth, requireRole('admin', 'finance'), checkCsrf, (req, res) => {
  const sub = loadSubmission(req);
  if (!sub) return sendError(req, res, 404, 'Submission not found.');
  try {
    const synced = syncSubmission(sub.id);
    audit(req, 'erp.retry', 'submission', sub.id, `Synced ${synced.module} ${synced.recordRef}.`);
    res.redirect(`/submissions/${sub.id}?notice=${encodeURIComponent(`ERP sync complete: ${synced.module} ${synced.recordRef}.`)}`);
  } catch (err) {
    markErpError(sub.id, err.message);
    audit(req, 'erp.retry_failed', 'submission', sub.id, err.message);
    res.redirect(`/submissions/${sub.id}?error=${encodeURIComponent('ERP sync failed again: ' + err.message)}`);
  }
});

app.post('/submissions/:id/comment', requireAuth, checkCsrf, (req, res) => {
  const sub = loadSubmission(req);
  if (!sub) return sendError(req, res, 404, 'Submission not found.');
  if (!canView(req.user, sub)) return sendError(req, res, 403, 'You cannot comment on this submission.');
  const body = String(req.body.body || '').trim().slice(0, 1000);
  if (!body) return res.redirect(`/submissions/${sub.id}`);
  q.run('INSERT INTO comments (submission_id, author_id, body) VALUES (?, ?, ?)', sub.id, req.user.id, body);
  if (sub.employee_id !== req.user.id) notify(sub.employee_id, sub.id, `${req.user.name} commented on ${sub.ref}.`);
  res.redirect(`/submissions/${sub.id}?notice=${encodeURIComponent('Comment added.')}`);
});

app.get('/documents/:id', requireAuth, (req, res) => {
  const doc = q.get(
    `SELECT d.*, s.employee_id, s.department FROM documents d JOIN submissions s ON s.id = d.submission_id WHERE d.id = ?`,
    Number(req.params.id)
  );
  if (!doc) return sendError(req, res, 404, 'Document not found.');
  if (!canView(req.user, doc)) return sendError(req, res, 403, 'You cannot download this document.');
  const abs = path.resolve(config.uploadDir, doc.stored_name);
  if (!abs.startsWith(path.resolve(config.uploadDir) + path.sep) || !fs.existsSync(abs)) {
    return sendError(req, res, 404, 'The stored file is missing.');
  }
  audit(req, 'document.download', 'document', doc.id, doc.original_name);
  res.setHeader('Content-Type', doc.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(abs, doc.original_name);
});

/* ------------------------------------------------------------------ */
/* Notifications                                                      */
/* ------------------------------------------------------------------ */
app.get('/notifications', requireAuth, (req, res) => {
  const rows = q.all(
    `SELECT n.*, s.ref FROM notifications n LEFT JOIN submissions s ON s.id = n.submission_id
      WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 100`,
    req.user.id
  );
  res.send(views.notificationsView({ ctx: ctx(req), user: req.user, rows, unread: req.unread, csrf: req.session.csrf }));
});

app.post('/notifications/read', requireAuth, checkCsrf, (req, res) => {
  q.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', now(), req.user.id);
  res.redirect('/notifications');
});

/* ------------------------------------------------------------------ */
/* Directory                                                          */
/* ------------------------------------------------------------------ */
app.get('/directory', requireAuth, (req, res) => {
  const suppliers = q.all('SELECT * FROM suppliers ORDER BY name');
  const customers = q.all('SELECT * FROM customers ORDER BY name');
  const projects = q.all('SELECT p.*, c.name AS customer_name FROM projects p LEFT JOIN customers c ON c.id = p.customer_id ORDER BY p.code');
  res.send(views.directoryView({ ctx: ctx(req), user: req.user, suppliers, customers, projects, unread: req.unread, csrf: req.session.csrf }));
});

/* ------------------------------------------------------------------ */
/* Admin: users                                                       */
/* ------------------------------------------------------------------ */
app.get('/admin/users', requireRole('admin'), (req, res) => {
  const users = q.all('SELECT id, name, email, role, department, active, created_at FROM users ORDER BY name');
  const auditRows = q.all('SELECT a.*, u.name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT 25');
  res.send(views.usersView({ ctx: ctx(req), user: req.user, users, auditRows, unread: req.unread, csrf: req.session.csrf, notice: req.query.notice, error: req.query.error }));
});

app.post('/admin/users', requireRole('admin'), checkCsrf, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const email = String(req.body.email || '').trim().toLowerCase();
  const role = ROLES.includes(req.body.role) ? req.body.role : 'employee';
  const department = DEPARTMENT_LIST.includes(req.body.department) ? req.body.department : 'General';
  const password = String(req.body.password || '');
  const passwordError = validatePassword(password);
  let error = '';
  if (!name) error = 'Name is required.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error = 'A valid email is required.';
  else if (passwordError) error = passwordError;
  else if (q.get('SELECT id FROM users WHERE email = ?', email)) error = 'That email already has an account.';
  if (error) return res.redirect(`/admin/users?error=${encodeURIComponent(error)}`);
  const result = q.run('INSERT INTO users (name, email, password_hash, role, department) VALUES (?, ?, ?, ?, ?)', name, email, hashPassword(password), role, department);
  audit(req, 'user.create', 'user', Number(result.lastInsertRowid), `${email} (${role})`);
  res.redirect(`/admin/users?notice=${encodeURIComponent('Account created.')}`);
});

app.post('/admin/users/:id/role', requireRole('admin'), checkCsrf, (req, res) => {
  const id = Number(req.params.id);
  const target = q.get('SELECT * FROM users WHERE id = ?', id);
  if (!target) return sendError(req, res, 404, 'User not found.');
  const role = ROLES.includes(req.body.role) ? req.body.role : target.role;
  const department = DEPARTMENT_LIST.includes(req.body.department) ? req.body.department : target.department;
  if (target.role === 'admin' && role !== 'admin') {
    const admins = q.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").n;
    if (admins <= 1) return res.redirect(`/admin/users?error=${encodeURIComponent('You cannot remove the last active administrator.')}`);
  }
  q.run('UPDATE users SET role = ?, department = ? WHERE id = ?', role, department, id);
  audit(req, 'user.role', 'user', id, `${target.role}/${target.department} → ${role}/${department}`);
  res.redirect(`/admin/users?notice=${encodeURIComponent('User updated.')}`);
});

app.post('/admin/users/:id/active', requireRole('admin'), checkCsrf, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.redirect(`/admin/users?error=${encodeURIComponent('You cannot disable your own account.')}`);
  const target = q.get('SELECT * FROM users WHERE id = ?', id);
  if (!target) return sendError(req, res, 404, 'User not found.');
  const active = req.body.active === '1' ? 1 : 0;
  if (!active && target.role === 'admin') {
    const admins = q.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").n;
    if (admins <= 1) return res.redirect(`/admin/users?error=${encodeURIComponent('You cannot disable the last active administrator.')}`);
  }
  q.run('UPDATE users SET active = ? WHERE id = ?', active, id);
  if (!active) purgeUserSessions(id);
  audit(req, 'user.active', 'user', id, active ? 'enabled' : 'disabled');
  res.redirect(`/admin/users?notice=${encodeURIComponent(active ? 'Account enabled.' : 'Account disabled and signed out.')}`);
});

/* ------------------------------------------------------------------ */
/* Errors                                                             */
/* ------------------------------------------------------------------ */
app.use((req, res) => sendError(req, res, 404, 'Page not found.'));
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  sendError(req, res, 500, 'Something went wrong. Please try again.');
});

/* ------------------------------------------------------------------ */
/* Boot                                                               */
/* ------------------------------------------------------------------ */
if (process.env.PORTAL_SEED === '1') seedIfEmpty();

app.listen(config.port, () => {
  console.log(`Home-ID portal listening on http://localhost:${config.port} (${config.env})`);
});

module.exports = app;
