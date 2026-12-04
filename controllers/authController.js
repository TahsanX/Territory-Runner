const { createClient } = require('@supabase/supabase-js');
const { sendSignupConfirmationEmail } = require('../utils/email');
const cloudinary = require('../utils/cloudinary');
const Profile = require('../models/Profile');
const UserStatistics = require('../models/UserStatistics');
const logger = require('../utils/logger');
const { verifyToken } = require('../middleware/authMiddleware');

/**
 * Supabase Auth owns accounts, password hashing, OAuth and token issuance.
 * Signup passes through here so the confirmation mail goes out via Resend;
 * otherwise what remains is profile reading and the session-cookie exchange.
 */

const supabaseClient = (key) => createClient(process.env.SUPABASE_URL, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const COOKIE_BASE = {
  httpOnly: true,                                    // not readable by injected scripts
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
};

function setSessionCookies(res, accessToken, refreshToken, expiresIn) {
  const maxAge = (Number(expiresIn) || 3600) * 1000;
  res.cookie('sb-access-token', accessToken, { ...COOKIE_BASE, maxAge });
  if (refreshToken) {
    res.cookie('sb-refresh-token', refreshToken, {
      ...COOKIE_BASE,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }
}

/** Safety net for accounts created before the on_auth_user_created trigger. */
function ensureProfile(claims) {
  return Profile.ensureExists(claims.sub, {
    username: claims.user_metadata?.username
      || claims.user_metadata?.full_name
      || claims.user_metadata?.name
      || (claims.email ? claims.email.split('@')[0] : null),
    avatarUrl: claims.user_metadata?.avatar_url,
  });
}

/**
 * POST /api/auth/signup
 *
 * admin.generateLink() creates the unconfirmed user and returns the token
 * without Supabase sending any mail; we deliver it through Resend. Calling it
 * again for a still-unconfirmed address issues a fresh link.
 */
exports.signUp = async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const username = String(req.body?.username || '').trim();
    const password = req.body?.password;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }
    if (username.length < 2 || username.length > 50) {
      return res.status(400).json({ message: 'Username must be 2-50 characters.' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters.' });
    }

    const { data, error } = await supabaseClient(process.env.SUPABASE_SERVICE_ROLE_KEY)
      .auth.admin.generateLink({
        type: 'signup', email, password, options: { data: { username } },
      });

    if (error) {
      logger.warn({ err: error.message }, 'Signup rejected');
      const status = error.status >= 400 && error.status < 500 ? error.status : 502;
      return res.status(status).json({ message: error.message });
    }

    const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const confirmUrl = `${appUrl}/auth/confirm?token_hash=${encodeURIComponent(data.properties.hashed_token)}`;

    try {
      await sendSignupConfirmationEmail(email, confirmUrl);
    } catch (err) {
      logger.error({ err }, 'Failed to send confirmation email');
      return res.status(502).json({
        message: 'We could not send the confirmation email. Please try signing up again.',
      });
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};

const renderConfirm = (res, status, tokenHash, error) =>
  res.status(status).render('confirm', {
    title: 'Confirm email', user: null, tokenHash, error,
  });

/**
 * GET /auth/confirm only shows a button. Mail scanners open links, so verifying
 * on GET would let them use up the single-use token before the person clicks.
 */
exports.showConfirm = (req, res) => {
  const tokenHash = String(req.query.token_hash || '');
  if (!tokenHash) return renderConfirm(res, 400, '', 'This confirmation link is incomplete.');
  return renderConfirm(res, 200, tokenHash, null);
};

exports.confirmEmail = async (req, res, next) => {
  try {
    const { data, error } = await supabaseClient(process.env.SUPABASE_ANON_KEY)
      .auth.verifyOtp({ type: 'signup', token_hash: String(req.body?.token_hash || '') });

    if (error || !data.session) {
      logger.debug({ err: error?.message }, 'Email confirmation failed');
      return renderConfirm(res, 400, '',
        'This link is invalid, expired or already used. Try signing in, or sign up again for a new link.');
    }

    const { access_token: accessToken, refresh_token: refreshToken, expires_in: expiresIn } = data.session;
    const claims = await verifyToken(accessToken);
    await ensureProfile(claims);
    setSessionCookies(res, accessToken, refreshToken, expiresIn);
    res.redirect(303, '/');
  } catch (err) {
    next(err);
  }
};

/**
 * Exchange Supabase tokens for httpOnly cookies.
 *
 * The browser completes sign-in with supabase-js and posts the resulting
 * session here. Previously the JWT was kept in localStorage, which is readable
 * by any injected script; it also could not be read during server-side EJS
 * rendering, which is why the page-level auth guard never worked.
 */
exports.createSession = async (req, res, next) => {
  try {
    const { access_token: accessToken, refresh_token: refreshToken, expires_in: expiresIn } = req.body || {};

    if (!accessToken) {
      return res.status(400).json({ message: 'access_token is required.' });
    }

    // Validate before trusting it, so a forged token cannot be stored as a cookie.
    let claims;
    try {
      claims = await verifyToken(accessToken);
    } catch (err) {
      logger.debug({ err: err.message }, 'Session token rejected');
      return res.status(401).json({ message: 'Invalid access token.' });
    }

    // Profile first. The cookie used to be set before this, so when ensureProfile
    // threw, Set-Cookie still went out with the 500 — the next attempt then sailed
    // in on that cookie, which made a hard failure look intermittent.
    await ensureProfile(claims);
    setSessionCookies(res, accessToken, refreshToken, expiresIn);

    logger.info({ userId: claims.sub }, 'Session established');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};

exports.destroySession = (req, res) => {
  res.clearCookie('sb-access-token', { path: '/' });
  res.clearCookie('sb-refresh-token', { path: '/' });
  res.json({ ok: true });
};

exports.getUserProfile = async (req, res, next) => {
  try {
    const profile = await Profile.findWithStats(req.user.id);
    if (!profile) return res.status(404).json({ message: 'Profile not found.' });

    const [areaRank, distanceRank] = await Promise.all([
      UserStatistics.rankFor(req.user.id, 'area'),
      UserStatistics.rankFor(req.user.id, 'distance'),
    ]);

    res.json({
      user: {
        id: profile.id,
        username: profile.username,
        email: req.user.email,
        avatarUrl: profile.avatar_url,
        weightKg: Number(profile.weight_kg),
        createdAt: profile.created_at,
      },
      stats: {
        totalDistance: Number(profile.total_distance),
        totalTime: profile.total_time,
        totalCalories: profile.total_calories,
        totalTerritoryArea: Number(profile.total_territory_area),
        totalRunningSessions: profile.total_running_sessions,
      },
      ranks: { area: areaRank, distance: distanceRank },
    });
  } catch (err) {
    next(err);
  }
};

exports.updateProfile = async (req, res, next) => {
  try {
    const { username, weightKg, avatarUrl } = req.body || {};

    if (username !== undefined) {
      const name = String(username).trim();
      if (name.length < 2 || name.length > 50) {
        return res.status(400).json({ message: 'Username must be 2-50 characters.' });
      }
    }
    if (weightKg !== undefined) {
      const w = Number(weightKg);
      if (!Number.isFinite(w) || w <= 20 || w >= 400) {
        return res.status(400).json({ message: 'Weight must be between 20 and 400 kg.' });
      }
    }
    // Anything else would let a caller point every avatar on the leaderboard at
    // a URL of their choosing.
    if (avatarUrl !== undefined && !cloudinary.isOwnDeliveryUrl(avatarUrl)) {
      return res.status(400).json({ message: 'Avatar must be an image uploaded through this app.' });
    }

    const updated = await Profile.update(req.user.id, {
      username: username !== undefined ? String(username).trim() : undefined,
      weightKg: weightKg !== undefined ? Number(weightKg) : undefined,
      avatarUrl,
    });
    if (!updated) return res.status(404).json({ message: 'Profile not found.' });

    res.json({ user: updated });
  } catch (err) {
    // 23505 is Postgres' unique_violation, raised by the UNIQUE on username.
    if (err.code === '23505') {
      return res.status(409).json({ message: 'That username is already taken.' });
    }
    next(err);
  }
};

/**
 * GET /api/auth/avatar-signature
 *
 * The browser uploads straight to Cloudinary and only asks us to sign it, so
 * the API secret stays here and the image bytes never pass through a function
 * that is billed by duration and capped at 4.5 MB per request.
 */
exports.getAvatarSignature = (req, res) => {
  if (!cloudinary.isConfigured()) {
    return res.status(503).json({ message: 'Avatar uploads are not configured on this server.' });
  }
  res.json(cloudinary.signedUpload(req.user.id));
};

/**
 * DELETE /api/auth/account
 *
 * Deleting the Supabase auth user cascades to the profile, runs, territories,
 * statistics and daily activity (config/schema.sql). territory_events keeps its
 * rows with this user nulled out, so other runners' histories stay readable.
 */
exports.deleteAccount = async (req, res, next) => {
  try {
    // Best effort: a stranded image must not stop the account being deleted.
    await cloudinary.destroyAvatar(req.user.id).catch((err) => {
      logger.warn({ err: err.message, userId: req.user.id }, 'Could not remove avatar');
    });

    const { error } = await supabaseClient(process.env.SUPABASE_SERVICE_ROLE_KEY)
      .auth.admin.deleteUser(req.user.id);

    if (error) {
      logger.error({ err: error.message, userId: req.user.id }, 'Account deletion failed');
      return res.status(502).json({ message: 'Could not delete the account. Please try again.' });
    }

    res.clearCookie('sb-access-token', { path: '/' });
    res.clearCookie('sb-refresh-token', { path: '/' });
    logger.info({ userId: req.user.id }, 'Account deleted');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};

/** Public config the browser needs. Only ever the anon key — never service-role. */
exports.getPublicConfig = (req, res) => {
  res.json({
    supabaseUrl: process.env.SUPABASE_URL || null,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || null,
    enableFacebook: process.env.ENABLE_FACEBOOK_OAUTH === 'true',
    enableGoogle: process.env.ENABLE_GOOGLE_OAUTH === 'true',
    maptilerKey: process.env.MAPTILER_KEY || null,
    maptilerStyle: process.env.MAPTILER_STYLE || 'streets-v2',
  });
};
