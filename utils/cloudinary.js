const crypto = require('crypto');

/**
 * Signed Cloudinary uploads, without the SDK.
 *
 * The browser uploads the file straight to Cloudinary and only asks us to sign
 * the request. That keeps the API secret on the server and keeps image bytes
 * out of the serverless function, which has a 4.5 MB request limit and is
 * billed by duration.
 *
 * Each user's avatar is stored at a fixed public_id and overwritten, so a
 * person has exactly one avatar object rather than an orphan per upload.
 */

const RAW = process.env.CLOUDINARY_URL || '';

/** cloudinary://<api_key>:<api_secret>@<cloud_name> */
function parse(url) {
  const m = /^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/.exec(url.trim());
  if (!m) return null;
  return { apiKey: m[1], apiSecret: m[2], cloudName: m[3].replace(/\/+$/, '') };
}

const config = RAW ? parse(RAW) : null;

const isConfigured = () => Boolean(config);

/** Cloudinary signs the sorted `k=v` pairs with the secret appended. */
function sign(params, apiSecret) {
  const canonical = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(canonical + apiSecret).digest('hex');
}

/**
 * Everything the browser needs for one upload. The signature covers the
 * public_id, so a signature issued for one user cannot be used to overwrite
 * another user's avatar.
 */
function signedUpload(userId) {
  if (!config) throw new Error('CLOUDINARY_URL is not set.');

  const params = {
    invalidate: 'true',
    overwrite: 'true',
    public_id: `territory-runner/avatars/${userId}`,
    timestamp: Math.floor(Date.now() / 1000),
  };

  return {
    url: `https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`,
    apiKey: config.apiKey,
    signature: sign(params, config.apiSecret),
    ...params,
  };
}

/**
 * Only accept a delivery URL from our own cloud. Without this the PATCH would
 * take any URL a caller supplied and render it on the leaderboard — an easy
 * way to point every avatar at a tracker or something worse.
 */
function isOwnDeliveryUrl(value) {
  if (!config || typeof value !== 'string') return false;
  let parsed;
  try { parsed = new URL(value); } catch { return false; }
  return parsed.protocol === 'https:'
    && parsed.hostname === 'res.cloudinary.com'
    && parsed.pathname.startsWith(`/${config.cloudName}/`);
}

/** Remove a user's avatar object. Best effort: a failure must not block deletion. */
async function destroyAvatar(userId) {
  if (!config) return;
  const timestamp = Math.floor(Date.now() / 1000);
  const public_id = `territory-runner/avatars/${userId}`;
  const signature = sign({ invalidate: 'true', public_id, timestamp }, config.apiSecret);

  const body = new URLSearchParams({
    public_id, timestamp: String(timestamp), invalidate: 'true',
    api_key: config.apiKey, signature,
  });

  await fetch(`https://api.cloudinary.com/v1_1/${config.cloudName}/image/destroy`, {
    method: 'POST', body, signal: AbortSignal.timeout(8000),
  });
}

module.exports = { isConfigured, signedUpload, isOwnDeliveryUrl, destroyAvatar };
