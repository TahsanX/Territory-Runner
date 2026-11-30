/**
 * Forgot-password / reset-password flow using Resend.
 *
 * How it works:
 *   1. User submits their email on /forgot-password.
 *   2. Server generates a cryptographically random token, hashes it (SHA-256),
 *      and stores the hash + expiry in the `password_reset_tokens` table.
 *   3. The plain token is embedded in a URL and sent via Resend.
 *   4. User clicks the link, lands on /reset-password?token=<plain>.
 *   5. Server hashes the incoming token, looks it up, checks expiry, then
 *      uses the Supabase Admin API to update the user's password.
 *   6. The token row is deleted after a successful reset.
 *
 * We deliberately avoid Supabase's built-in `resetPasswordForEmail` because
 * that sends through Supabase's own SMTP, which is severely rate-limited on
 * free plans and cannot be customised. Resend gives branded, reliable delivery.
 */

const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const { query } = require('../config/database');
const { sendPasswordResetEmail } = require('../utils/email');
const logger = require('../utils/logger');

const TOKEN_EXPIRY_MS = 60 * 60 * 1000; // 1 hour

// Admin client — service-role key bypasses RLS so we can update the password.
const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

/** Ensure the tokens table exists. Called once on startup. */
async function ensureTokensTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id          SERIAL PRIMARY KEY,
      email       TEXT NOT NULL,
      token_hash  TEXT NOT NULL UNIQUE,
      expires_at  TIMESTAMPTZ NOT NULL,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // Auto-clean expired rows
  await query(`
    CREATE INDEX IF NOT EXISTS idx_prt_expires
      ON password_reset_tokens (expires_at)
  `);
}

/**
 * POST /api/auth/forgot-password
 *
 * Always returns 200 regardless of whether the email exists, to prevent
 * account enumeration.
 */
exports.forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (!email || typeof email !== 'string') {
      return res.status(400).json({ message: 'Email is required.' });
    }

    const normalised = email.trim().toLowerCase();

    // Check if the user exists in Supabase Auth (via admin API)
    const { data: userList, error: lookupErr } =
      await supabaseAdmin.auth.admin.listUsers({ filter: `email.eq.${normalised}` });

    // Even if user does not exist, respond identically to prevent enumeration.
    // But only send the email if we found them.
    const userExists = !lookupErr && userList?.users?.length > 0;

    if (userExists) {
      // Delete any existing tokens for this email (only the latest counts)
      await query('DELETE FROM password_reset_tokens WHERE email = $1', [normalised]);

      // Generate a secure random token
      const plainToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(plainToken).digest('hex');
      const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_MS);

      await query(
        'INSERT INTO password_reset_tokens (email, token_hash, expires_at) VALUES ($1, $2, $3)',
        [normalised, tokenHash, expiresAt]
      );

      const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
      const resetUrl = `${appUrl}/reset-password?token=${plainToken}`;

      try {
        await sendPasswordResetEmail(normalised, resetUrl);
      } catch (emailErr) {
        logger.error({ err: emailErr, email: normalised }, 'Failed to send reset email');
        // Don't expose internal failures to the user
      }
    }

    // Always respond success to prevent account enumeration
    res.json({
      message: 'If an account with that email exists, we sent a reset link. Check your inbox.',
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/auth/reset-password
 *
 * Validates the token, then sets the new password via Supabase Admin API.
 */
exports.resetPassword = async (req, res, next) => {
  try {
    const { token, password } = req.body || {};

    if (!token || !password) {
      return res.status(400).json({ message: 'Token and new password are required.' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters.' });
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const { rows } = await query(
      'SELECT * FROM password_reset_tokens WHERE token_hash = $1 AND expires_at > NOW()',
      [tokenHash]
    );

    if (rows.length === 0) {
      return res.status(400).json({ message: 'This reset link is invalid or has expired.' });
    }

    const tokenRow = rows[0];

    // Find the Supabase user by email
    const { data: userList, error: lookupErr } =
      await supabaseAdmin.auth.admin.listUsers({ filter: `email.eq.${tokenRow.email}` });

    if (lookupErr || !userList?.users?.length) {
      return res.status(400).json({ message: 'User account not found.' });
    }

    const userId = userList.users[0].id;

    // Update the password via Supabase Admin API
    const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password: password,
    });

    if (updateErr) {
      logger.error({ err: updateErr, userId }, 'Failed to update password');
      return res.status(500).json({ message: 'Failed to update password. Please try again.' });
    }

    // Delete the used token (and any other expired tokens for cleanup)
    await query('DELETE FROM password_reset_tokens WHERE token_hash = $1', [tokenHash]);
    await query('DELETE FROM password_reset_tokens WHERE expires_at <= NOW()').catch(() => {});

    logger.info({ userId, email: tokenRow.email }, 'Password reset completed');
    res.json({ message: 'Password updated successfully. You can now sign in.' });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/auth/verify-reset-token?token=...
 *
 * Quick check so the UI can show an error immediately if the link is stale.
 */
exports.verifyResetToken = async (req, res, next) => {
  try {
    const { token } = req.query || {};
    if (!token) return res.status(400).json({ valid: false });

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const { rows } = await query(
      'SELECT 1 FROM password_reset_tokens WHERE token_hash = $1 AND expires_at > NOW()',
      [tokenHash]
    );

    res.json({ valid: rows.length > 0 });
  } catch (err) {
    next(err);
  }
};

exports.ensureTokensTable = ensureTokensTable;

