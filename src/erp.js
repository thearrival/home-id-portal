const crypto = require('crypto');
const { db, q, now } = require('./db');
const { TYPE_MAP } = require('./catalog');
const config = require('./config');

/**
 * ERP / CRM adapter contract
 * --------------------------
 * The real Home ID integration client must implement:
 *
 *   writeSubmission(submission) -> { module: string, recordRef: string }
 *
 * Rules for the production adapter:
 *  - Authenticate with the Home ID ERP/CRM API (never embed credentials in the browser).
 *  - Be idempotent: the same submission reference must never create a second record.
 *  - Validate master data (supplier/customer/project) before writing.
 *  - Return the ERP module and the created record reference.
 *  - Throw on any non-2xx response so the portal can mark the sync as failed and retry.
 *
 * `ERP_MODE=mock` uses the local erp_records table so the whole workflow is demonstrable.
 */

function payloadOf(sub) {
  return {
    source: 'home-id-portal',
    submissionRef: sub.ref,
    type: sub.type,
    title: sub.title,
    amount: sub.amount,
    currency: sub.currency,
    supplierId: sub.supplier_id,
    customerId: sub.customer_id,
    projectId: sub.project_id,
    employeeId: sub.employee_id,
    department: sub.department,
    externalRef: sub.external_ref,
    description: sub.description,
  };
}

function payloadHash(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function writeToErpMock(sub) {
  const info = TYPE_MAP[sub.type] || { module: 'general' };
  return {
    module: info.module,
    recordRef: `ERP-${info.module.toUpperCase()}-${new Date().getFullYear()}-${String(sub.id).padStart(5, '0')}`,
  };
}

function writeToErp(sub) {
  if (config.erpMode === 'live') {
    // Replace with the Home ID ERP/CRM HTTP client once its API details are available.
    throw new Error('The live Home ID ERP adapter is not configured yet. Set ERP_MODE=mock or implement src/erp.js.');
  }
  return writeToErpMock(sub);
}

function syncSubmission(submissionId) {
  const sub = q.get('SELECT * FROM submissions WHERE id = ?', submissionId);
  if (!sub) throw new Error('Submission not found.');

  const existing = q.get('SELECT * FROM erp_links WHERE submission_id = ?', submissionId);
  if (existing) return { duplicate: true, link: existing };

  const idempotencyKey = `HID-SUB-${sub.id}`;
  const payload = payloadOf(sub);
  const hash = payloadHash(payload);

  db.exec('BEGIN IMMEDIATE');
  try {
    let record = q.get('SELECT * FROM erp_records WHERE idempotency_key = ?', idempotencyKey);
    if (!record) {
      const result = writeToErp(sub);
      q.run(
        'INSERT INTO erp_records (module, record_ref, idempotency_key, payload) VALUES (?, ?, ?, ?)',
        result.module, result.recordRef, idempotencyKey, JSON.stringify(payload)
      );
      record = q.get('SELECT * FROM erp_records WHERE idempotency_key = ?', idempotencyKey);
    }
    q.run(
      'INSERT INTO erp_links (submission_id, module, record_ref, idempotency_key, payload_hash, synced_at) VALUES (?, ?, ?, ?, ?, ?)',
      sub.id, record.module, record.record_ref, idempotencyKey, hash, now()
    );
    q.run("UPDATE submissions SET status = 'completed', erp_status = 'synced', updated_at = ? WHERE id = ?", now(), sub.id);
    q.run(
      "INSERT INTO submission_events (submission_id, actor_id, action, note) VALUES (?, NULL, 'erp_synced', ?)",
      sub.id, `Linked to ${record.module} ${record.record_ref}.`
    );
    db.exec('COMMIT');
    return { duplicate: false, module: record.module, recordRef: record.record_ref };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function markErpError(submissionId, message) {
  q.run("UPDATE submissions SET erp_status = 'error', updated_at = ? WHERE id = ?", now(), submissionId);
  q.run(
    "INSERT INTO submission_events (submission_id, actor_id, action, note) VALUES (?, NULL, 'erp_error', ?)",
    submissionId, String(message).slice(0, 500)
  );
}

module.exports = { syncSubmission, markErpError, payloadOf };
