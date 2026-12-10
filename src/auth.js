const crypto = require('crypto');
const { q, now } = require('./db');
const config = require('./config');

const ROLES = ['employee', 'manager', 'finance', 'admin'];

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored) return false;
  const [algo, salt, hash] = stored.split(':');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function validatePassword(password) {
  if (!password || password.length < 10) return 'Password must be at least 10 characters.';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) return 'Use upper and lower case letters.';
  if (!/\d/.test(password)) return 'Include at least one number.';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Include at least one symbol.';
  return null;
}

function createSession(userId, ip, userAgent) {
  const id = crypto.randomBytes(32).toString('hex');
  const csrf = crypto.randomBytes(32).toString('hex');
  const createdAt = now();
  const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3600 * 1000).toISOString();
  q.run(
    'INSERT INTO sessions (id, user_id, csrf, ip, user_agent, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, userId, csrf, ip || null, userAgent || null, createdAt, expiresAt
  );
  return { id, csrf, expiresAt };
}

function getSession(id) {
  if (!id) return null;
  purged();
  return q.get(
    `SELECT s.id AS session_id, s.csrf, s.expires_at, u.id AS user_id, u.name, u.email, u.role, u.department, u.active
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > ?`,
    id, now()
  ) || null;
}

function destroySession(id) {
  if (id) q.run('DELETE FROM sessions WHERE id = ?', id);
}

function purgeUserSessions(userId) {
  q.run('DELETE FROM sessions WHERE user_id = ?', userId);
}

let lastPurge = 0;
function purged() {
  if (Date.now() - lastPurge < 60_000) return;
  lastPurge = Date.now();
  q.run('DELETE FROM sessions WHERE expires_at <= ?', now());
}

module.exports = {
  ROLES,
  hashPassword,
  verifyPassword,
  validatePassword,
  createSession,
  getSession,
  destroySession,
  purgeUserSessions,
};
