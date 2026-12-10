const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { q } = require('../src/db');
const { hashPassword } = require('../src/auth');
const config = require('../src/config');

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%&*?';
const ALL = UPPER + LOWER + DIGITS + SYMBOLS;
const pick = (set) => set[crypto.randomInt(set.length)];

function generate(length = 20) {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < length) chars.push(pick(ALL));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

const users = q.all('SELECT id, name, email, role FROM users ORDER BY id');
if (!users.length) {
  console.error('No users found. Seed or create an admin first.');
  process.exit(1);
}

const lines = ['Home-ID portal credentials (keep private)', `Generated: ${new Date().toISOString()}`, ''];
for (const user of users) {
  const password = generate();
  q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), user.id);
  lines.push(`${user.role.padEnd(8)}  ${user.email.padEnd(30)}  ${password}`);
}
q.run('DELETE FROM sessions');

const file = path.join(config.root, `credentials-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`);
fs.writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });

console.log(lines.join('\n'));
console.log(`\nSaved to ${file}`);
console.log('All existing sessions were signed out.');
