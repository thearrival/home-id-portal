const path = require('path');

const root = path.resolve(__dirname, '..');

module.exports = {
  root,
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  dataDir: process.env.PORTAL_DATA_DIR ? path.resolve(process.env.PORTAL_DATA_DIR) : path.join(root, 'data'),
  uploadDir: process.env.PORTAL_UPLOAD_DIR ? path.resolve(process.env.PORTAL_UPLOAD_DIR) : path.join(root, 'uploads'),
  publicDir: path.join(root, 'public'),
  sessionTtlHours: 12,
  maxFileSize: 15 * 1024 * 1024,
  maxFiles: 5,
  erpMode: process.env.ERP_MODE || 'mock',
};
