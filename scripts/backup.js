const fs = require('fs');
const path = require('path');
const { db } = require('../src/db');
const config = require('../src/config');

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupRoot = path.join(config.root, 'backups');
const target = path.join(backupRoot, stamp);
fs.mkdirSync(target, { recursive: true });

const dbCopy = path.join(target, 'portal.db');
// VACUUM INTO produces a consistent copy even while the server is running.
db.exec(`VACUUM INTO '${dbCopy.replace(/'/g, "''")}'`);

if (fs.existsSync(config.uploadDir)) {
  fs.cpSync(config.uploadDir, path.join(target, 'uploads'), { recursive: true });
}

console.log(`Backup written to ${target}`);
