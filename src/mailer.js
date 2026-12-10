const nodemailer = require('nodemailer');

const host = process.env.SMTP_HOST;
const user = process.env.SMTP_USER;
const pass = process.env.SMTP_PASS;
const configured = Boolean(host && user && pass);

const mailTo = process.env.MAIL_TO || 'info@home-idgroup.com';
const from = process.env.MAIL_FROM || 'Home-ID Portal <no-reply@home-idgroup.com>';

const transporter = configured
  ? nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || 'false') === 'true',
      auth: { user, pass },
    })
  : null;

/**
 * Sends portal mail. Never throws: without SMTP credentials it logs instead,
 * so the submission workflow keeps working while email is being configured.
 */
async function sendMail({ subject, text, to }) {
  const target = to || mailTo;
  if (!transporter) {
    console.log(`[mail:not-configured] ${target} :: ${subject}`);
    return { sent: false, reason: 'not_configured' };
  }
  try {
    const info = await transporter.sendMail({ from, to: target, subject, text });
    return { sent: true, id: info.messageId };
  } catch (err) {
    console.error('[mail:error]', err.message);
    return { sent: false, reason: 'error' };
  }
}

module.exports = { sendMail, isConfigured: () => configured, mailTo };
