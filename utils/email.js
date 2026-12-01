/**
 * Email service powered by Resend.
 *
 * Used for transactional emails such as password-reset links. The Resend API
 * key and verified sender address are read from the environment.
 */
const { Resend } = require('resend');
const logger = require('./logger');

const API_KEY = process.env.RESEND_API_KEY;
const FROM = process.env.RESEND_FROM_EMAIL || 'Territory Runner <noreply@resend.dev>';

let resend = null;

function getClient() {
  if (resend) return resend;
  if (!API_KEY) {
    throw new Error(
      'RESEND_API_KEY is not set. Add it to .env to enable password-reset emails.'
    );
  }
  resend = new Resend(API_KEY);
  return resend;
}

/**
 * Send a password-reset email with a tokenised link.
 *
 * @param {string} to       Recipient email address
 * @param {string} resetUrl Full URL including the token query parameter
 */
async function sendPasswordResetEmail(to, resetUrl) {
  const client = getClient();

  const { data, error } = await client.emails.send({
    from: FROM,
    to: [to],
    subject: 'Reset your Territory Runner password',
    html: `
      <!DOCTYPE html>
      <html lang="en">
      <head><meta charset="UTF-8"></head>
      <body style="margin:0;padding:0;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f8fafc;">
        <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px;">
          <tr><td align="center">
            <table width="420" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;padding:40px;box-shadow:0 1px 3px rgba(0,0,0,.08);">
              <tr><td>
                <h1 style="margin:0 0 8px;font-size:20px;color:#1e293b;">Territory Runner</h1>
                <p style="margin:0 0 24px;font-size:14px;color:#64748b;">Password reset request</p>
                <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#334155;">
                  We received a request to reset your password. Click the button below to choose a new one.
                  This link expires in <strong>1 hour</strong>.
                </p>
                <table cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
                  <tr><td style="background:#2563eb;border-radius:8px;padding:12px 28px;">
                    <a href="${resetUrl}" target="_blank" style="color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;">
                      Reset password
                    </a>
                  </td></tr>
                </table>
                <p style="margin:0 0 8px;font-size:12px;color:#94a3b8;">
                  If you did not request this, you can safely ignore this email.
                </p>
                <p style="margin:0;font-size:12px;color:#cbd5e1;">
                  Or copy this link: <a href="${resetUrl}" style="color:#2563eb;word-break:break-all;">${resetUrl}</a>
                </p>
              </td></tr>
            </table>
          </td></tr>
        </table>
      </body>
      </html>
    `,
    text: [
      'Reset your Territory Runner password',
      '',
      'We received a request to reset your password.',
      'Visit the link below to choose a new one (expires in 1 hour):',
      '',
      resetUrl,
      '',
      'If you did not request this, you can safely ignore this email.',
    ].join('\n'),
  });

  if (error) {
    logger.error({ err: error, to }, 'Resend email failed');
    throw new Error('Failed to send password-reset email.');
  }

  logger.info({ emailId: data?.id, to }, 'Password-reset email sent');
  return data;
}

/**
 * Send the "confirm your email" message for a new account.
 *
 * @param {string} to         Recipient email address
 * @param {string} confirmUrl Full URL including the token_hash query parameter
 */
async function sendSignupConfirmationEmail(to, confirmUrl) {
  const client = getClient();

  const { data, error } = await client.emails.send({
    from: FROM,
    to: [to],
    subject: 'Confirm your Territory Runner account',
    html: `
      <!DOCTYPE html>
      <html lang="en">
      <head><meta charset="UTF-8"></head>
      <body style="margin:0;padding:40px 20px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f8fafc;">
        <div style="max-width:420px;margin:0 auto;background:#ffffff;border-radius:12px;padding:40px;">
          <h1 style="margin:0 0 8px;font-size:20px;color:#1e293b;">Territory Runner</h1>
          <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#334155;">
            Thanks for signing up. Confirm your email address to activate your account.
          </p>
          <p style="margin:0 0 24px;">
            <a href="${confirmUrl}" target="_blank" style="display:inline-block;background:#2563eb;border-radius:8px;padding:12px 28px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;">Confirm email</a>
          </p>
          <p style="margin:0 0 8px;font-size:12px;color:#94a3b8;">
            If you did not create this account, you can safely ignore this email.
          </p>
          <p style="margin:0;font-size:12px;color:#94a3b8;word-break:break-all;">
            Or copy this link: <a href="${confirmUrl}" style="color:#2563eb;">${confirmUrl}</a>
          </p>
        </div>
      </body>
      </html>
    `,
    text: [
      'Confirm your Territory Runner account',
      '',
      'Visit the link below to activate your account:',
      '',
      confirmUrl,
      '',
      'If you did not create this account, you can safely ignore this email.',
    ].join('\n'),
  });

  if (error) {
    logger.error({ err: error, to }, 'Resend email failed');
    throw new Error('Failed to send confirmation email.');
  }

  logger.info({ emailId: data?.id, to }, 'Signup confirmation email sent');
  return data;
}

module.exports = { sendPasswordResetEmail, sendSignupConfirmationEmail };

