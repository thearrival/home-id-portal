const { e, icon, fmtMoney, fmtDate, fmtShortDate, initials, fmtBytes } = require('./util');
const { SUBMISSION_TYPES, TYPE_MAP, STATUSES, STATUS_MAP, DEPARTMENT_LIST } = require('./catalog');
const { MONTHS } = require('./i18n');

const NAV = [
  { href: '/', label: 'Dashboard', icon: 'grid', key: 'dashboard' },
  { href: '/submissions', label: 'Submissions', icon: 'file', key: 'submissions' },
  { href: '/submissions/new', label: 'New submission', icon: 'plus', key: 'new' },
  { href: '/directory', label: 'Directory', icon: 'building', key: 'directory' },
  { href: '/notifications', label: 'Notifications', icon: 'bell', key: 'notifications' },
];

function layout({ title, user, active, content, unread = 0, csrf, bodyClass = '', ctx = {} }) {
  const { t = (key) => key, lang = 'en', dir = 'ltr', langLinks = {} } = ctx;
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow, noarchive">
  <meta name="color-scheme" content="light">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <title>${e(title)} · Home-ID Portal</title>
  <link rel="stylesheet" href="/app.css">
</head>
<body class="${bodyClass}">
${user ? sidebar(user, active, t, lang) : ''}
<div class="app-main ${user ? '' : 'app-main--bare'}">
  ${user ? topbar(user, title, unread, csrf, t, lang, langLinks) : ''}
  <main class="content">${content}</main>
</div>
<div class="scrim" data-menu-close></div>
<script src="/app.js"></script>
</body>
</html>`;
}

function languageSwitch(lang, langLinks, t) {
  return `<div class="lang-switch" role="group" aria-label="${e(t('top.language'))}">
    <a href="${e(langLinks.en || '?lang=en')}" class="${lang === 'en' ? 'is-active' : ''}" lang="en" ${lang === 'en' ? 'aria-current="true"' : ''}>EN</a>
    <a href="${e(langLinks.ar || '?lang=ar')}" class="${lang === 'ar' ? 'is-active' : ''}" lang="ar" ${lang === 'ar' ? 'aria-current="true"' : ''}>ع</a>
  </div>`;
}

function sidebar(user, active, t = (key) => key, lang = 'en') {
  const items = NAV.slice();
  if (user.role === 'admin') items.push({ href: '/admin/users', icon: 'users', key: 'users' });
  return `
  <aside class="sidebar" id="sidebar">
    <a class="sidebar__brand" href="/" aria-label="${e(t('nav.dashboard'))}">
      <img src="/brand/home-id-logo-light.png" alt="Home-ID" width="640" height="220">
    </a>
    <p class="sidebar__caption">${e(t('shell.caption'))}</p>
    <nav class="nav" aria-label="${e(t('nav.main'))}">
      ${items.map((item) => `
        <a class="nav-item ${active === item.key ? 'is-active' : ''}" href="${item.href}" ${active === item.key ? 'aria-current="page"' : ''}>
          ${icon(item.icon)}<span>${e(t('nav.' + item.key))}</span>
        </a>`).join('')}
    </nav>
    <div class="sidebar__foot">
      <span class="sidebar__dot"></span>
      <span>${e(t('shell.erp'))}</span>
    </div>
  </aside>`;
}

function topbar(user, title, unread, csrf, t = (key) => key, lang = 'en', langLinks = {}) {
  return `
  <header class="topbar">
    <button class="icon-btn menu-btn" type="button" data-menu-toggle aria-label="${e(t('top.openNav'))}" aria-controls="sidebar" aria-expanded="false">${icon('menu')}</button>
    <h1 class="topbar__title">${e(title)}</h1>
    <div class="topbar__right">
      ${languageSwitch(lang, langLinks, t)}
      <a class="icon-btn bell" href="/notifications" aria-label="${e(t('top.notifications'))}${unread ? ` (${unread})` : ''}">
        ${icon('bell')}${unread ? `<span class="bell__badge">${unread > 9 ? '9+' : unread}</span>` : ''}
      </a>
      <div class="who">
        <span class="avatar avatar--${e(user.role)}">${e(initials(user.name))}</span>
        <span class="who__copy"><strong>${e(user.name)}</strong><small>${e(t('role.' + user.role))} · ${e(deptLabel(user.department, t))}</small></span>
      </div>
      <form method="post" action="/logout" class="logout-form">
        <input type="hidden" name="_csrf" value="${e(csrf)}">
        <button class="icon-btn" type="submit" aria-label="${e(t('top.signout'))}" title="${e(t('top.signout'))}">${icon('logout')}</button>
      </form>
    </div>
  </header>`;
}

function pageHead(title, sub, actions = '') {
  return `<div class="page-head"><div><h2>${e(title)}</h2>${sub ? `<p>${e(sub)}</p>` : ''}</div>${actions ? `<div class="page-head__actions">${actions}</div>` : ''}</div>`;
}

function loginView({ csrf, error, ctx = {} } = {}) {
  const { t = (key) => key, lang = 'en', langLinks = {} } = ctx;
  return layout({
    title: t('login.title'),
    user: null,
    csrf,
    ctx,
    bodyClass: 'body--auth',
    content: `
    <div class="auth">
      <div class="auth__card">
        <img class="auth__logo" src="/brand/home-id-logo.png" alt="Home-ID" width="640" height="220">
        <p class="auth__eyebrow">${e(t('login.eyebrow'))}</p>
        <h1>${e(t('login.title'))}</h1>
        <p class="auth__sub">${e(t('login.sub'))}</p>
        ${error ? `<div class="alert alert--bad" role="alert">${e(error)}</div>` : ''}
        <form method="post" action="/login" class="form">
          <input type="hidden" name="_csrf" value="${e(csrf || '')}">
          <div class="field">
            <label for="email">${e(t('login.email'))}</label>
            <input id="email" name="email" type="email" autocomplete="username" required autofocus placeholder="name@home-idgroup.com">
          </div>
          <div class="field">
            <label for="password">${e(t('login.password'))}</label>
            <input id="password" name="password" type="password" autocomplete="current-password" required placeholder="••••••••••">
          </div>
          <button class="btn btn--dark btn--block" type="submit">${e(t('login.submit'))} ${icon('arrow')}</button>
        </form>
        <p class="auth__legal">${e(t('login.legal'))}</p>
      </div>
      <p class="auth__foot">${e(t('login.foot'))} ${languageSwitch(lang, langLinks, t)}</p>
    </div>`,
  });
}

function statCard({ label, value, hint, iconName, tone = '' }) {
  return `<div class="stat ${tone ? `stat--${tone}` : ''}">
    <span class="stat__icon">${icon(iconName)}</span>
    <span class="stat__label">${e(label)}</span>
    <strong class="stat__value">${value}</strong>
    ${hint ? `<span class="stat__hint">${e(hint)}</span>` : ''}
  </div>`;
}

function statusPill(status, t = (key) => key) {
  const s = STATUS_MAP[status] || { label: status, tone: 'neutral' };
  const key = `status.${status}`;
  const value = t(key);
  return `<span class="pill pill--${s.tone}">${e(value === key ? s.label : value)}</span>`;
}

function deptLabel(name, t = (key) => key) {
  const key = `dept.${name}`;
  const value = t(key);
  return value === key ? name : value;
}

function typeLabel(type, t = (key) => key) {
  const key = `type.${type}`;
  const value = t(key);
  return value === key ? (TYPE_MAP[type] ? TYPE_MAP[type].label : type) : value;
}

function dashboardView({ user, stats, recent, byDepartment, byEmployee, monthly, unread, csrf, notifications, ctx = {} }) {
  const { t = (key) => key, lang = 'en' } = ctx;
  const maxDept = Math.max(1, ...byDepartment.map((r) => r.n));
  const maxMonth = Math.max(1, ...monthly.map((r) => r.n));
  return layout({
    title: t('nav.dashboard'),
    user, active: 'dashboard', unread, csrf, ctx,
    content: `
    ${pageHead(t('dash.greeting', { name: user.name.split(' ')[0] }), t('dash.sub'), `<a class="btn btn--dark" href="/submissions/new">${icon('plus')} ${e(t('nav.new'))}</a>`)}
    <div class="stats">
      ${statCard({ label: t('stat.total'), value: stats.total, hint: t('stat.mine', { n: stats.mine }), iconName: 'file' })}
      ${statCard({ label: t('stat.pending'), value: stats.pending, hint: t('stat.pendingHint'), iconName: 'clock', tone: 'warn' })}
      ${statCard({ label: t('stat.approved'), value: stats.approved, hint: t('stat.approvedHint', { n: stats.completed }), iconName: 'check', tone: 'ok' })}
      ${statCard({ label: t('stat.rejected'), value: stats.rejected, hint: t('stat.rejectedHint'), iconName: 'x', tone: 'bad' })}
      ${statCard({ label: t('stat.value'), value: fmtMoney(stats.value), hint: t('stat.valueHint'), iconName: 'wallet' })}
    </div>

    <div class="grid grid--60">
      <section class="card">
        <div class="card__head"><h3>${e(t('recent.title'))}</h3><a class="link" href="/submissions">${e(t('recent.all'))} ${icon('arrow')}</a></div>
        ${recent.length ? `
        <div class="table-wrap"><table class="table">
          <thead><tr><th>${e(t('th.reference'))}</th><th>${e(t('th.submission'))}</th><th>${e(t('th.status'))}</th><th class="ta-right">${e(t('th.date'))}</th></tr></thead>
          <tbody>
            ${recent.map((r) => `<tr>
              <td><a class="mono" href="/submissions/${r.id}">${e(r.ref)}</a></td>
              <td><strong>${e(r.title)}</strong><small>${e(r.employee_name)} · ${e(typeLabel(r.type, t))}</small></td>
              <td>${statusPill(r.status, t)}</td>
              <td class="ta-right muted">${e(fmtShortDate(r.created_at))}</td>
            </tr>`).join('')}
          </tbody>
        </table></div>` : `<p class="empty">${e(t('empty.submissions'))}</p>`}
      </section>

      <section class="card">
        <div class="card__head"><h3>${e(t('dept.title'))}</h3><span class="muted">${e(t('dept.total', { n: byDepartment.reduce((n, r) => n + r.n, 0) }))}</span></div>
        <ul class="bars">
          ${byDepartment.length ? byDepartment.map((r) => `
            <li><span class="bars__label">${e(deptLabel(r.department, t))}</span><span class="bars__track"><i class="bar" data-bar="${Math.round((r.n / maxDept) * 100)}"></i></span><strong>${r.n}</strong></li>`).join('') : `<li class="empty">${e(t('empty.data'))}</li>`}
        </ul>
      </section>
    </div>

    <div class="grid grid--60">
      <section class="card">
        <div class="card__head"><h3>${e(t('months.title'))}</h3><span class="muted">${e(t('months.sub'))}</span></div>
        <div class="months">
          ${monthly.map((m) => `<div class="months__col">
            <span class="months__value">${m.n}</span>
            <span class="months__track"><i class="bar" data-bar-y="${Math.round((m.n / maxMonth) * 100)}"></i></span>
            <span class="months__label">${e((MONTHS[lang] || MONTHS.en)[Number(m.month.slice(5, 7)) - 1] || m.label)}</span>
          </div>`).join('')}
        </div>
      </section>

      <section class="card">
        <div class="card__head"><h3>${e(t('people.title'))}</h3><span class="muted">${e(t('people.sub'))}</span></div>
        <ul class="people">
          ${byEmployee.length ? byEmployee.map((p) => `<li><span class="avatar avatar--soft">${e(initials(p.name))}</span><span class="people__name">${e(p.name)}<small>${e(deptLabel(p.department, t))}</small></span><strong>${p.n}</strong></li>`).join('') : `<li class="empty">${e(t('empty.data'))}</li>`}
        </ul>
      </section>
    </div>

    <section class="card">
      <div class="card__head"><h3>${e(t('notif.title'))}</h3><a class="link" href="/notifications">${e(t('notif.open'))} ${icon('arrow')}</a></div>
      ${notifications.length ? `<ul class="notice-list">${notifications.map((n) => `<li class="${n.read_at ? '' : 'is-unread'}"><span class="dot"></span><span>${e(n.message)}</span><small>${e(fmtDate(n.created_at))}</small></li>`).join('')}</ul>` : `<p class="empty">${e(t('empty.new'))}</p>`}
    </section>`,
  });
}

function submissionsView({ user, rows, filters, total, page, pages, unread, csrf, ctx = {} }) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const action = user.role === 'employee' ? '' : `<a class="btn btn--ghost" href="/exports/submissions.csv${query ? `?${query}` : ''}">${icon('download')} Export CSV</a><a class="btn btn--dark" href="/submissions/new">${icon('plus')} New submission</a>`;
  return layout({
    title: 'Submissions',
    user, active: 'submissions', unread, csrf, ctx,
    content: `
    ${pageHead('Submissions', `${total} record${total === 1 ? '' : 's'} in your scope.`, action)}
    <form method="get" action="/submissions" class="filters card">
      <label class="filters__search"><span class="sr-only">Search</span>${icon('search')}<input name="q" value="${e(filters.q)}" placeholder="Search reference, title, employee…"></label>
      <select name="status" aria-label="Status">
        <option value="">All statuses</option>
        ${STATUSES.map((s) => `<option value="${s.key}" ${filters.status === s.key ? 'selected' : ''}>${e(s.label)}</option>`).join('')}
      </select>
      <select name="type" aria-label="Type">
        <option value="">All types</option>
        ${SUBMISSION_TYPES.map((t) => `<option value="${t.key}" ${filters.type === t.key ? 'selected' : ''}>${e(t.label)}</option>`).join('')}
      </select>
      <select name="department" aria-label="Department">
        <option value="">All departments</option>
        ${DEPARTMENT_LIST.map((d) => `<option value="${e(d)}" ${filters.department === d ? 'selected' : ''}>${e(d)}</option>`).join('')}
      </select>
      <select name="sort" aria-label="Sort">
        <option value="newest" ${filters.sort === 'newest' ? 'selected' : ''}>Newest first</option>
        <option value="oldest" ${filters.sort === 'oldest' ? 'selected' : ''}>Oldest first</option>
        <option value="amount" ${filters.sort === 'amount' ? 'selected' : ''}>Highest amount</option>
      </select>
      <button class="btn btn--dark" type="submit">${icon('search')} Apply</button>
      <a class="btn btn--ghost" href="/submissions">Reset</a>
    </form>

    <section class="card card--flush">
      ${rows.length ? `
      <div class="table-wrap"><table class="table table--hover">
        <thead><tr><th>Reference</th><th>Submission</th><th>Employee</th><th>Department</th><th class="ta-right">Amount</th><th>Status</th><th class="ta-right">Created</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr>
            <td><a class="mono" href="/submissions/${r.id}">${e(r.ref)}</a></td>
            <td><a class="table__title" href="/submissions/${r.id}"><strong>${e(r.title)}</strong><small>${e(TYPE_MAP[r.type] ? TYPE_MAP[r.type].label : r.type)}</small></a></td>
            <td>${e(r.employee_name)}</td>
            <td class="muted">${e(r.department)}</td>
            <td class="ta-right mono">${e(fmtMoney(r.amount, r.currency))}</td>
            <td>${statusPill(r.status)}</td>
            <td class="ta-right muted">${e(fmtShortDate(r.created_at))}</td>
          </tr>`).join('')}
        </tbody>
      </table></div>` : `<div class="empty-state">${icon('file')}<h3>No submissions match</h3><p>Try clearing the filters, or create a new submission.</p><a class="btn btn--dark" href="/submissions/new">${icon('plus')} New submission</a></div>`}
    </section>

    ${pages > 1 ? `<nav class="pager" aria-label="Pagination">
      <a class="btn btn--ghost ${page <= 1 ? 'is-disabled' : ''}" href="/submissions?${new URLSearchParams({ ...filters, page: page - 1 }).toString()}">Previous</a>
      <span>Page ${page} of ${pages}</span>
      <a class="btn btn--ghost ${page >= pages ? 'is-disabled' : ''}" href="/submissions?${new URLSearchParams({ ...filters, page: page + 1 }).toString()}">Next</a>
    </nav>` : ''}`,
  });
}

function submissionFormView({ user, values = {}, errors = [], suppliers, customers, projects, unread, csrf, editId, ctx = {} }) {
  const v = values;
  return layout({
    title: editId ? 'Edit submission' : 'New submission',
    user, active: 'new', unread, csrf, ctx,
    content: `
    <a class="back" href="/submissions">${icon('arrow', 'icon--flip')} Back to submissions</a>
    ${pageHead(editId ? 'Edit submission' : 'New submission', 'Attach the document and the details the ERP/CRM needs. Fields marked * are required.')}
    ${errors.length ? `<div class="alert alert--bad" role="alert"><strong>Please fix the following:</strong><ul>${errors.map((x) => `<li>${e(x)}</li>`).join('')}</ul></div>` : ''}
    <form method="post" action="${editId ? `/submissions/${editId}` : '/submissions'}" enctype="multipart/form-data" class="form form--page">
      <input type="hidden" name="_csrf" value="${e(csrf)}">
      <section class="card">
        <div class="card__head"><h3>Document details</h3><span class="muted">Step 1 of 3</span></div>
        <div class="form-grid">
          <div class="field field--wide">
            <label for="type">Submission type *</label>
            <select id="type" name="type" required>
              ${SUBMISSION_TYPES.map((t) => `<option value="${t.key}" data-party="${t.party || ''}" ${v.type === t.key ? 'selected' : ''}>${e(t.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field field--wide">
            <label for="title">Document title *</label>
            <input id="title" name="title" required maxlength="160" value="${e(v.title)}" placeholder="e.g. Lighting package — Villa Riyadh 01">
          </div>
          <div class="field">
            <label for="amount">Amount</label>
            <input id="amount" name="amount" type="number" min="0" step="0.01" value="${e(v.amount)}" placeholder="0.00">
          </div>
          <div class="field">
            <label for="currency">Currency</label>
            <select id="currency" name="currency">
              ${['SAR', 'USD', 'AED', 'CNY', 'EUR'].map((c) => `<option ${v.currency === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="supplier_id">Supplier</label>
            <select id="supplier_id" name="supplier_id" data-party-field="supplier">
              <option value="">— None —</option>
              ${suppliers.map((s) => `<option value="${s.id}" ${String(v.supplier_id) === String(s.id) ? 'selected' : ''}>${e(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="customer_id">Customer</label>
            <select id="customer_id" name="customer_id" data-party-field="customer">
              <option value="">— None —</option>
              ${customers.map((c) => `<option value="${c.id}" ${String(v.customer_id) === String(c.id) ? 'selected' : ''}>${e(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="project_id">Project</label>
            <select id="project_id" name="project_id">
              <option value="">— None —</option>
              ${projects.map((p) => `<option value="${p.id}" ${String(v.project_id) === String(p.id) ? 'selected' : ''}>${e(p.code)} · ${e(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="external_ref">External reference</label>
            <input id="external_ref" name="external_ref" maxlength="80" value="${e(v.external_ref)}" placeholder="Invoice / PO / container no.">
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card__head"><h3>Description</h3><span class="muted">Step 2 of 3</span></div>
        <div class="field">
          <label for="description">What is this document for?</label>
          <textarea id="description" name="description" rows="5" maxlength="2000" placeholder="Context, supplier, project, what should the ERP record link to…">${e(v.description)}</textarea>
        </div>
      </section>

      <section class="card">
        <div class="card__head"><h3>Attachments</h3><span class="muted">Step 3 of 3</span></div>
        <label class="dropzone" for="files">
          ${icon('upload', 'dropzone__icon')}
          <strong>Drop files here or click to browse</strong>
          <span>PDF, Word, Excel, CSV, TXT, JPG, PNG or WEBP · up to 5 files · 15 MB each</span>
          <input id="files" name="files" type="file" multiple accept=".pdf,.docx,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.webp">
        </label>
        <ul class="file-preview" data-file-preview></ul>
        <p class="hint">Files are stored privately and are only downloadable by people who can see this submission.</p>
      </section>

      <div class="form-actions">
        <a class="btn btn--ghost" href="/submissions">Cancel</a>
        <button class="btn btn--ghost" type="submit" name="action" value="draft">Save as draft</button>
        <button class="btn btn--dark" type="submit" name="action" value="submit">Submit for review ${icon('arrow')}</button>
      </div>
    </form>`,
  });
}

function partyName(sub) {
  if (sub.supplier_name) return `Supplier: ${sub.supplier_name}`;
  if (sub.customer_name) return `Customer: ${sub.customer_name}`;
  return '';
}

function submissionDetailView({ user, sub, docs, events, comments, canReview, canOwnerAct, transitions, erpLink, unread, csrf, notice, error, ctx = {} }) {
  const info = TYPE_MAP[sub.type] || { label: sub.type, module: 'general' };
  return layout({
    title: sub.ref,
    user, active: 'submissions', unread, csrf, ctx,
    content: `
    <a class="back" href="/submissions">${icon('arrow', 'icon--flip')} Back to submissions</a>
    ${notice ? `<div class="alert alert--ok">${e(notice)}</div>` : ''}
    ${error ? `<div class="alert alert--bad" role="alert">${e(error)}</div>` : ''}

    <div class="detail-head">
      <div>
        <p class="detail-head__ref mono">${e(sub.ref)} <span class="detail-head__type">${e(info.label)}</span></p>
        <h2>${e(sub.title)}</h2>
        <p class="detail-head__meta">${statusPill(sub.status)} <span>${e(sub.employee_name)}</span><span>${e(sub.department)}</span><span>${e(fmtDate(sub.created_at))}</span></p>
      </div>
      <div class="detail-head__amount">
        <span>Amount</span>
        <strong>${e(fmtMoney(sub.amount, sub.currency))}</strong>
      </div>
    </div>

    <div class="grid grid--detail">
      <div class="stack">
        <section class="card">
          <div class="card__head"><h3>Summary</h3></div>
          <dl class="meta">
            <div><dt>Type</dt><dd>${e(info.label)}</dd></div>
            <div><dt>Employee</dt><dd>${e(sub.employee_name)}</dd></div>
            <div><dt>Department</dt><dd>${e(sub.department)}</dd></div>
            <div><dt>Supplier / customer</dt><dd>${e(partyName(sub) || '—')}</dd></div>
            <div><dt>Project</dt><dd>${sub.project_name ? `${e(sub.project_code)} · ${e(sub.project_name)}` : '—'}</dd></div>
            <div><dt>External reference</dt><dd class="mono">${e(sub.external_ref || '—')}</dd></div>
            <div><dt>Submitted</dt><dd>${e(fmtDate(sub.submitted_at))}</dd></div>
            <div><dt>Reviewed</dt><dd>${sub.reviewed_at ? `${e(fmtDate(sub.reviewed_at))}${sub.reviewer_name ? ` · ${e(sub.reviewer_name)}` : ''}` : '—'}</dd></div>
          </dl>
          ${sub.description ? `<div class="prose">${e(sub.description).replace(/\n/g, '<br>')}</div>` : ''}
        </section>

        <section class="card">
          <div class="card__head"><h3>Documents</h3><span class="muted">${docs.length} file${docs.length === 1 ? '' : 's'}</span></div>
          ${docs.length ? `<ul class="docs">${docs.map((d) => `<li>
            <span class="docs__icon">${icon('file')}</span>
            <span class="docs__copy"><a href="/documents/${d.id}">${e(d.original_name)}</a><small>${e(fmtBytes(d.size))} · ${e(d.mime)} · ${e(fmtDate(d.created_at))} · by ${e(d.uploader_name)}</small></span>
            <a class="icon-btn" href="/documents/${d.id}" aria-label="Download ${e(d.original_name)}" title="Download">${icon('download')}</a>
          </li>`).join('')}</ul>` : '<p class="empty">No documents attached.</p>'}
        </section>

        <section class="card">
          <div class="card__head"><h3>Activity</h3></div>
          <ol class="timeline">
            ${events.map((ev) => `<li>
              <span class="timeline__dot"></span>
              <div><strong>${e(ev.action.replace(/_/g, ' '))}</strong>${ev.note ? `<p>${e(ev.note)}</p>` : ''}<small>${e(ev.actor_name || 'System')} · ${e(fmtDate(ev.created_at))}</small></div>
            </li>`).join('')}
          </ol>
        </section>

        <section class="card">
          <div class="card__head"><h3>Comments</h3><span class="muted">${comments.length}</span></div>
          ${comments.length ? `<ul class="comments">${comments.map((c) => `<li>
            <span class="avatar avatar--soft">${e(initials(c.author_name))}</span>
            <div><p>${e(c.body)}</p><small>${e(c.author_name)} · ${e(fmtDate(c.created_at))}</small></div>
          </li>`).join('')}</ul>` : '<p class="empty">No comments yet.</p>'}
          <form method="post" action="/submissions/${sub.id}/comment" class="comment-form">
            <input type="hidden" name="_csrf" value="${e(csrf)}">
            <label class="sr-only" for="comment">Comment</label>
            <textarea id="comment" name="body" rows="2" maxlength="1000" required placeholder="Add a note for the team…"></textarea>
            <button class="btn btn--ghost" type="submit">Comment</button>
          </form>
        </section>
      </div>

      <aside class="stack">
        <section class="card">
          <div class="card__head"><h3>Workflow</h3>${statusPill(sub.status)}</div>
          ${canReview && transitions.length ? `
          <form method="post" action="/submissions/${sub.id}/status" class="review-form">
            <input type="hidden" name="_csrf" value="${e(csrf)}">
            <label for="note">Review note</label>
            <textarea id="note" name="note" rows="3" maxlength="1000" placeholder="Required when rejecting or asking for changes."></textarea>
            <div class="review-form__actions">
              ${transitions.map((t) => `<button class="btn ${t.tone === 'ok' ? 'btn--ok' : t.tone === 'bad' ? 'btn--bad' : 'btn--ghost'}" type="submit" name="status" value="${t.key}">${e(t.label)}</button>`).join('')}
            </div>
          </form>` : canOwnerAct ? `
          <form method="post" action="/submissions/${sub.id}/status" class="review-form">
            <input type="hidden" name="_csrf" value="${e(csrf)}">
            <label for="note">Note <span class="muted">(optional)</span></label>
            <textarea id="note" name="note" rows="2" maxlength="1000" placeholder="Anything the reviewer should know?"></textarea>
            <button class="btn btn--dark" type="submit" name="status" value="submitted">${sub.status === 'rejected' ? 'Resubmit for review' : 'Submit for review'} ${icon('arrow')}</button>
          </form>` : '<p class="empty">No actions available for you.</p>'}
        </section>

        <section class="card">
          <div class="card__head"><h3>ERP / CRM</h3>${sub.erp_status === 'synced' ? '<span class="pill pill--ok">Synced</span>' : sub.erp_status === 'error' ? '<span class="pill pill--bad">Sync error</span>' : sub.erp_status === 'not_required' ? '<span class="pill pill--neutral">Not required</span>' : '<span class="pill pill--info">Pending</span>'}</div>
          ${erpLink ? `<dl class="meta meta--tight">
            <div><dt>Module</dt><dd>${e(erpLink.module)}</dd></div>
            <div><dt>ERP record</dt><dd class="mono">${e(erpLink.record_ref)}</dd></div>
            <div><dt>Synced</dt><dd>${e(fmtDate(erpLink.synced_at))}</dd></div>
          </dl>` : `<p class="empty">${sub.erp_status === 'error' ? 'The ERP write failed. An administrator can retry it.' : 'No ERP record yet. It is created when the submission is approved.'}</p>`}
          ${(user.role === 'admin' || user.role === 'finance') && sub.erp_status === 'error' ? `
          <form method="post" action="/submissions/${sub.id}/erp-retry">
            <input type="hidden" name="_csrf" value="${e(csrf)}">
            <button class="btn btn--ghost btn--block" type="submit">${icon('clock')} Retry ERP sync</button>
          </form>` : ''}
        </section>
      </aside>
    </div>`,
  });
}

function usersView({ user, users, auditRows = [], unread, csrf, error, notice, ctx = {} }) {
  return layout({
    title: 'Users & roles', user, active: 'users', unread, csrf, ctx,
    content: `
    ${pageHead('Users & roles', 'Accounts that can access the Home-ID portal.')}
    ${notice ? `<div class="alert alert--ok">${e(notice)}</div>` : ''}
    ${error ? `<div class="alert alert--bad" role="alert">${e(error)}</div>` : ''}
    <div class="grid grid--60">
      <section class="card card--flush">
        <div class="card__head card__head--pad"><h3>All accounts</h3><span class="muted">${users.length}</span></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Employee</th><th>Role & department</th><th>Status</th><th class="ta-right">Actions</th></tr></thead>
          <tbody>
            ${users.map((u) => `<tr>
              <td><span class="who who--inline"><span class="avatar avatar--${e(u.role)}">${e(initials(u.name))}</span><span class="who__copy"><strong>${e(u.name)}</strong><small>${e(u.email)}</small></span></span></td>
              <td>
                <form method="post" action="/admin/users/${u.id}/role" class="inline-form">
                  <input type="hidden" name="_csrf" value="${e(csrf)}">
                  <select name="role" aria-label="Role for ${e(u.name)}">
                    ${['employee', 'manager', 'finance', 'admin'].map((r) => `<option ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}
                  </select>
                  <select name="department" aria-label="Department for ${e(u.name)}">
                    ${DEPARTMENT_LIST.map((d) => `<option ${u.department === d ? 'selected' : ''}>${e(d)}</option>`).join('')}
                  </select>
                  <button class="btn btn--tiny" type="submit">Save</button>
                </form>
              </td>
              <td>${u.active ? '<span class="pill pill--ok">Active</span>' : '<span class="pill pill--bad">Disabled</span>'}</td>
              <td class="ta-right">
                <form method="post" action="/admin/users/${u.id}/active">
                  <input type="hidden" name="_csrf" value="${e(csrf)}">
                  <input type="hidden" name="active" value="${u.active ? '0' : '1'}">
                  <button class="btn btn--tiny ${u.active ? 'btn--bad' : 'btn--ok'}" type="submit" ${u.id === user.id ? 'disabled title="You cannot disable your own account"' : ''}>${u.active ? 'Disable' : 'Enable'}</button>
                </form>
              </td>
            </tr>`).join('')}
          </tbody>
        </table></div>
      </section>

      <section class="card">
        <div class="card__head"><h3>Create an account</h3></div>
        <form method="post" action="/admin/users" class="form">
          <input type="hidden" name="_csrf" value="${e(csrf)}">
          <div class="field"><label for="u-name">Full name</label><input id="u-name" name="name" required maxlength="80" placeholder="e.g. Nora Al-Saud"></div>
          <div class="field"><label for="u-email">Work email</label><input id="u-email" name="email" type="email" required placeholder="name@home-id.sa"></div>
          <div class="field"><label for="u-role">Role</label><select id="u-role" name="role">${['employee', 'manager', 'finance', 'admin'].map((r) => `<option>${r}</option>`).join('')}</select></div>
          <div class="field"><label for="u-dept">Department</label><select id="u-dept" name="department">${DEPARTMENT_LIST.map((d) => `<option>${e(d)}</option>`).join('')}</select></div>
          <div class="field"><label for="u-pass">Temporary password</label><input id="u-pass" name="password" type="password" required minlength="10" placeholder="Min. 10 chars, mixed case, number, symbol"><p class="hint">The employee should change it after first sign-in.</p></div>
          <button class="btn btn--dark btn--block" type="submit">${icon('plus')} Create account</button>
        </form>
      </section>
    </div>

    <section class="card card--flush">
      <div class="card__head card__head--pad"><h3>Audit trail</h3><span class="muted">Last 25 security events</span></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Detail</th><th>IP</th></tr></thead>
        <tbody>${auditRows.length ? auditRows.map((a) => `<tr>
          <td class="muted">${e(fmtDate(a.created_at))}</td>
          <td>${e(a.actor_name || 'System')}</td>
          <td><span class="pill pill--neutral">${e(a.action)}</span></td>
          <td>${e(a.detail || '')}</td>
          <td class="mono muted">${e(a.ip || '')}</td>
        </tr>`).join('') : '<tr><td colspan="5" class="empty">No events yet.</td></tr>'}</tbody>
      </table></div>
    </section>`,
  });
}

function directoryView({ user, suppliers, customers, projects, unread, csrf, ctx = {} }) {
  const block = (title, iconName, rows, columns) => `<section class="card card--flush">
    <div class="card__head card__head--pad"><h3>${icon(iconName)} ${e(title)}</h3><span class="muted">${rows.length}</span></div>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Name</th><th>${e(columns)}</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td><strong>${e(r.name)}</strong>${r.erp_ref ? `<small class="mono">${e(r.erp_ref)}</small>` : ''}</td><td class="muted">${e(r.tax_id || '')}<br>${e(r.email || '')} ${r.phone ? `· ${e(r.phone)}` : ''}</td></tr>`).join('') : '<tr><td colspan="2" class="empty">No records.</td></tr>'}</tbody>
    </table></div>
  </section>`;
  return layout({
    title: 'Directory', user, active: 'directory', unread, csrf, ctx,
    content: `${pageHead('Directory', 'Suppliers, customers and projects that submissions link to.')}
    ${block('Suppliers', 'box', suppliers, 'Tax ID / contact')}
    ${block('Customers', 'users', customers, 'Tax ID / contact')}
    ${block('Projects', 'folder', projects.map((p) => ({ ...p, name: `${p.code} · ${p.name}`, tax_id: p.customer_name || '', email: p.status })), 'Customer / status')}`,
  });
}

function notificationsView({ user, rows, unread, csrf, ctx = {} }) {
  return layout({
    title: 'Notifications', user, active: 'notifications', unread, csrf, ctx,
    content: `${pageHead('Notifications', `${rows.length} recent notification${rows.length === 1 ? '' : 's'}.`, rows.some((r) => !r.read_at) ? `<form method="post" action="/notifications/read"><input type="hidden" name="_csrf" value="${e(csrf)}"><button class="btn btn--ghost" type="submit">${icon('check')} Mark all read</button></form>` : '')}
    <section class="card card--flush">
      ${rows.length ? `<ul class="notifications">${rows.map((n) => `<li class="${n.read_at ? '' : 'is-unread'}">
        <span class="notifications__dot"></span>
        <div><p>${e(n.message)}</p><small>${e(fmtDate(n.created_at))}${n.ref ? ` · <a href="/submissions/${n.submission_id}">${e(n.ref)}</a>` : ''}</small></div>
      </li>`).join('')}</ul>` : `<div class="empty-state">${icon('bell')}<h3>Nothing yet</h3><p>Updates on your submissions will appear here.</p></div>`}
    </section>`,
  });
}

function errorView({ status, message, user, unread = 0, csrf = '', ctx = {} }) {
  return layout({
    title: `${status}`,
    user, active: '', unread, csrf, ctx,
    content: `<div class="error-state">
      <span class="error-state__code">${status}</span>
      <h2>${e(message)}</h2>
      <a class="btn btn--dark" href="${user ? '/' : '/login'}">${icon('arrow', user ? '' : 'icon--flip')} ${user ? 'Back to dashboard' : 'Back to sign in'}</a>
    </div>`,
  });
}

module.exports = {
  layout, loginView, dashboardView, submissionsView, submissionFormView, submissionDetailView,
  usersView, directoryView, notificationsView, errorView, statusPill,
};
