/**
 * Client-side logic for /forgot-password.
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
    btn.textContent = on ? 'Sending…' : 'Send reset link';
  }

  function init() {
    var form = $('forgot-form');
    if (!form) return;

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      message('');
      var email = $('email').value.trim();
      if (!email) return message('Enter your email address.', true);

      busy(true);
      try {
        await window.TRApi.post('/api/auth/forgot-password', { email: email }, { allowUnauthorized: true });
        // Always show success (server never reveals whether email exists)
        form.classList.add('hidden');
        $('success-state').classList.remove('hidden');
      } catch (err) {
        busy(false);
        message(err.message || 'Something went wrong. Please try again.', true);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
}(window));

