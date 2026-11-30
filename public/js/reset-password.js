/**
 * Client-side logic for /reset-password?token=<token>.
 */
(function (window) {
  'use strict';

  function $(id) { return document.getElementById(id); }

  function message(text, isError) {
    var node = $('form-message');
    if (!node) return;
    node.textContent = text || '';
    node.className = 'mt-4 text-center text-xs ' + (isError ? 'text-danger' : 'text-ink-400');
  }

  function busy(on) {
    var btn = $('btn-submit');
    if (!btn) return;
    btn.disabled = on;
    btn.textContent = on ? 'Resetting…' : 'Reset password';
  }

  function show(id) {
    ['loading-state', 'invalid-state', 'reset-form', 'success-state'].forEach(function (s) {
      var el = $(s);
      if (el) el.classList.toggle('hidden', s !== id);
    });
  }

  async function init() {
    var params = new URLSearchParams(window.location.search);
    var token = params.get('token');

    if (!token) {
      show('invalid-state');
      return;
    }

    // Verify the token before showing the form
    try {
      var result = await window.TRApi.get('/api/auth/verify-reset-token', { token: token }, { allowUnauthorized: true });
      if (!result || !result.valid) {
        show('invalid-state');
        return;
      }
    } catch (err) {
      show('invalid-state');
      return;
    }

    show('reset-form');

    var form = $('reset-form');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      message('');

      var password = $('password').value;
      var confirm = $('confirm').value;

      if (password.length < 8) return message('Password must be at least 8 characters.', true);
      if (password !== confirm) return message('The passwords do not match.', true);

      busy(true);
      try {
        await window.TRApi.post('/api/auth/reset-password', {
          token: token,
          password: password,
        }, { allowUnauthorized: true });

        show('success-state');
        message('');
      } catch (err) {
        busy(false);
        message(err.message || 'Something went wrong. Please try again.', true);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
}(window));

