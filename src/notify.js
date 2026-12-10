const { q } = require('./db');

function notify(userId, submissionId, message) {
  if (!userId) return;
  q.run(
    'INSERT INTO notifications (user_id, submission_id, message) VALUES (?, ?, ?)',
    userId, submissionId || null, message
  );
}

function notifyRoles(roles, submissionId, message, excludeUserId) {
  if (!roles.length) return;
  const placeholders = roles.map(() => '?').join(',');
  const users = q.all(`SELECT id FROM users WHERE active = 1 AND role IN (${placeholders})`, ...roles);
  for (const user of users) {
    if (user.id !== excludeUserId) notify(user.id, submissionId, message);
  }
}

module.exports = { notify, notifyRoles };
