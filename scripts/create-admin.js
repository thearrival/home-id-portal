const { q } = require('../src/db');
const { hashPassword, validatePassword } = require('../src/auth');

const [name, email, password] = process.argv.slice(2);

if (!name || !email || !password) {
  console.error('Usage: npm run create-admin -- "Full name" email@home-id.sa "StrongPassword!1"');
  process.exit(1);
}
const passwordError = validatePassword(password);
if (passwordError) {
  console.error(passwordError);
  process.exit(1);
}
if (q.get('SELECT id FROM users WHERE email = ?', email.toLowerCase().trim())) {
  console.error('A user with that email already exists.');
  process.exit(1);
}

q.run(
  'INSERT INTO users (name, email, password_hash, role, department) VALUES (?, ?, ?, ?, ?)',
  name.trim(), email.toLowerCase().trim(), hashPassword(password), 'admin', 'Management'
);
console.log(`Administrator created: ${email}`);
