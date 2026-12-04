/**
 * Account drawer: avatar, display name, weight, and account deletion.
 *
 * The image goes straight from the browser to Cloudinary using a signature
 * fetched from the server, so the API secret stays server-side and the file
 * never passes through a serverless function capped at 4.5 MB per request.
 */
(function (window, document) {
  'use strict';

  var MAX_BYTES = 5 * 1024 * 1024;
  var CONFIRM_PHRASE = 'delete my account';

  function $(id) { return document.getElementById(id); }

  var drawer, scrim, lastFocus = null;
  var current = { username: '', weightKg: null, avatarUrl: null };
  var pendingAvatar;          // uploaded but not yet saved; undefined = untouched

  // --- Open / close --------------------------------------------------------

  function open() {
    lastFocus = document.activeElement;
    scrim.hidden = false;
    drawer.hidden = false;
    // Next frame, so the transition has a start state to animate from.
    window.requestAnimationFrame(function () {
      scrim.classList.add('is-open');
      drawer.classList.add('is-open');
    });
    document.body.style.overflow = 'hidden';
    load();
    var name = $('profile-username');
    if (name) name.focus();
  }

  function close() {
    scrim.classList.remove('is-open');
    drawer.classList.remove('is-open');
    document.body.style.overflow = '';
    window.setTimeout(function () {
      scrim.hidden = true;
      drawer.hidden = true;
    }, 300);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  // --- Rendering -----------------------------------------------------------

  function paintAvatar(url, initial) {
    var img = $('profile-avatar');
    var fallback = $('profile-avatar-fallback');
    var remove = $('avatar-remove');

    if (url) {
      img.src = url;
      img.hidden = false;
      fallback.hidden = true;
      remove.hidden = false;
    } else {
      img.hidden = true;
      img.removeAttribute('src');
      fallback.hidden = false;
      fallback.textContent = (initial || '·').slice(0, 1).toUpperCase();
      remove.hidden = true;
    }

    // Keep the nav in step so the change is visible without a reload.
    var navImg = $('nav-avatar');
    var navFallback = $('nav-avatar-fallback');
    if (navImg && navFallback) {
      if (url) {
        navImg.src = url;
        navImg.hidden = false;
        navFallback.hidden = true;
      } else {
        navImg.hidden = true;
        navFallback.hidden = false;
        navFallback.textContent = (initial || '·').slice(0, 1).toUpperCase();
      }
    }
  }

  function message(text, isError) {
    var node = $('profile-message');
    if (!node) return;
    node.textContent = text || '';
    node.className = 'mt-3 text-center text-xs ' + (isError ? 'text-danger' : 'text-ink-400');
  }

  async function load() {
    try {
      var data = await window.TRApi.get('/api/auth/profile');
      current = {
        username: data.user.username || '',
        weightKg: data.user.weightKg,
        avatarUrl: data.user.avatarUrl || null,
      };
      pendingAvatar = undefined;
      $('profile-username').value = current.username;
      $('profile-weight').value = current.weightKg;
      paintAvatar(current.avatarUrl, current.username);
      message('');
    } catch (err) {
      message(err.message || 'Could not load your profile.', true);
    }
  }

  // --- Avatar upload -------------------------------------------------------

  async function uploadAvatar(file) {
    if (file.size > MAX_BYTES) {
      message('That image is over 5 MB. Pick a smaller one.', true);
      return;
    }

    message('Uploading…');
    var signed = await window.TRApi.get('/api/auth/avatar-signature');

    var form = new FormData();
    form.append('file', file);
    form.append('api_key', signed.apiKey);
    form.append('timestamp', signed.timestamp);
    form.append('public_id', signed.public_id);
    form.append('overwrite', signed.overwrite);
    form.append('invalidate', signed.invalidate);
    form.append('signature', signed.signature);

    var res = await fetch(signed.url, { method: 'POST', body: form });
    var body = await res.json();
    if (!res.ok) throw new Error((body.error && body.error.message) || 'Upload failed.');

    // Cloudinary reuses the same public_id, so the URL only changes by version.
    // Hold it until Save, which is what actually writes it to the profile.
    pendingAvatar = body.secure_url;
    paintAvatar(pendingAvatar, $('profile-username').value || current.username);
    message('Photo ready. Save to apply it.');
  }

  // --- Save ----------------------------------------------------------------

  async function save() {
    var btn = $('profile-save');
    var username = $('profile-username').value.trim();
    var weight = Number($('profile-weight').value);

    if (username.length < 2 || username.length > 50) {
      return message('Display name must be 2 to 50 characters.', true);
    }
    if (!isFinite(weight) || weight <= 20 || weight >= 400) {
      return message('Weight must be between 20 and 400 kg.', true);
    }

    var payload = { username: username, weightKg: weight };
    if (pendingAvatar !== undefined) payload.avatarUrl = pendingAvatar;

    btn.disabled = true;
    btn.textContent = 'Saving…';
    try {
      var data = await window.TRApi.patch('/api/auth/profile', payload);
      current = {
        username: data.user.username,
        weightKg: Number(data.user.weight_kg),
        avatarUrl: data.user.avatar_url || null,
      };
      pendingAvatar = undefined;
      paintAvatar(current.avatarUrl, current.username);

      var nav = $('nav-username');
      if (nav) nav.textContent = current.username;

      if (window.TRUi && window.TRUi.toast) window.TRUi.toast('Profile updated.', 'success');
      message('');
    } catch (err) {
      message(err.message || 'Could not save your changes.', true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save changes';
    }
  }

  // --- Deletion ------------------------------------------------------------

  async function destroyAccount() {
    var btn = $('delete-final');
    btn.disabled = true;
    btn.textContent = 'Deleting…';
    try {
      await deleteRequest();
      window.location.href = '/';
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Delete for good';
      message(err.message || 'Could not delete the account.', true);
    }
  }

  /** TRApi has no delete() helper, and this is its only caller. */
  async function deleteRequest() {
    var res = await fetch('/api/auth/account', {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    if (!res.ok) {
      var data = null;
      try { data = await res.json(); } catch (e) { /* no body */ }
      throw new Error((data && data.message) || ('Request failed (' + res.status + ')'));
    }
  }

  // --- Wiring --------------------------------------------------------------

  function init() {
    drawer = $('profile-drawer');
    scrim = $('profile-scrim');
    if (!drawer || !scrim) return;

    var trigger = $('profile-btn');
    if (trigger) trigger.addEventListener('click', open);
    $('profile-close').addEventListener('click', close);
    scrim.addEventListener('click', close);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !drawer.hidden) close();
    });

    $('avatar-pick').addEventListener('click', function () { $('avatar-file').click(); });

    $('avatar-file').addEventListener('change', async function (e) {
      var file = e.target.files && e.target.files[0];
      e.target.value = '';                       // so picking the same file again fires
      if (!file) return;
      try {
        await uploadAvatar(file);
      } catch (err) {
        message(err.message || 'Could not upload that image.', true);
      }
    });

    $('avatar-remove').addEventListener('click', function () {
      pendingAvatar = null;
      paintAvatar(null, $('profile-username').value || current.username);
      message('Photo will be removed. Save to apply it.');
    });

    $('profile-save').addEventListener('click', save);

    $('account-delete').addEventListener('click', function () {
      $('delete-confirm').hidden = false;
      $('delete-phrase').focus();
    });

    $('delete-cancel').addEventListener('click', function () {
      $('delete-confirm').hidden = true;
      $('delete-phrase').value = '';
      $('delete-final').disabled = true;
    });

    // Typing the phrase is the gate: this is not undoable.
    $('delete-phrase').addEventListener('input', function (e) {
      $('delete-final').disabled = e.target.value.trim().toLowerCase() !== CONFIRM_PHRASE;
    });

    $('delete-final').addEventListener('click', destroyAccount);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}(window, document));
