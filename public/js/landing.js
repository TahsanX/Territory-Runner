/**
 * Landing page behaviour: scroll reveals, counters, the tagline wipe, the
 * testimonial carousel and the mobile menu.
 *
 * Everything here is progressive. The markup renders complete and legible
 * without this file, so each effect starts by hiding or dimming content that
 * is already on the page, and only after confirming motion is wanted.
 */
(function (window, document) {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function each(selector, fn, root) {
    Array.prototype.forEach.call((root || document).querySelectorAll(selector), fn);
  }

  /** Observe once, then stop watching. */
  function once(el, fn, margin) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        io.unobserve(entry.target);
        fn(entry.target);
      });
    }, { rootMargin: margin || '0px 0px -10% 0px' });
    io.observe(el);
  }

  // --- Scroll reveals ------------------------------------------------------

  function initReveals() {
    each('[data-reveal]', function (el) {
      el.classList.add('reveal-armed');
      once(el, function (target) {
        target.classList.remove('reveal-armed');
        target.classList.add('reveal-in');
      });
    });
  }

  // --- Counters ------------------------------------------------------------

  function format(value, decimals) {
    return value.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function countUp(el) {
    var target = Number(el.getAttribute('data-count'));
    var decimals = Number(el.getAttribute('data-decimals')) || 0;
    if (!isFinite(target) || target <= 0) return;

    var duration = 1600;
    var start = null;

    function frame(now) {
      if (start === null) start = now;
      var t = Math.min((now - start) / duration, 1);
      // Decelerating curve, so the number settles rather than stopping dead.
      var eased = 1 - Math.pow(1 - t, 3);
      el.textContent = format(target * eased, decimals);
      if (t < 1) window.requestAnimationFrame(frame);
      else el.textContent = format(target, decimals);
    }

    window.requestAnimationFrame(frame);
  }

  function initCounters() {
    each('[data-count]', function (el) {
      once(el, countUp);
    });
  }

  // --- Tagline reveal ------------------------------------------------------

  /**
   * Each word is wrapped, dimmed, and brought back to full colour in reading
   * order as the line scrolls up. The lit state is the CSS default, so a
   * failure here leaves the sentence readable rather than invisible.
   */
  function initTagline() {
    var el = document.querySelector('[data-tagline]');
    if (!el) return;

    var words = el.textContent.trim().split(/\s+/);
    el.textContent = '';

    words.forEach(function (word, i) {
      var span = document.createElement('span');
      span.className = 'lp-word lp-word-dim';
      span.textContent = word;
      el.appendChild(span);
      if (i < words.length - 1) el.appendChild(document.createTextNode(' '));
    });

    var spans = el.querySelectorAll('.lp-word');

    once(el, function () {
      spans.forEach(function (span, i) {
        // Reading-order stagger, capped so a long line still finishes quickly.
        window.setTimeout(function () {
          span.classList.remove('lp-word-dim');
        }, Math.min(i * 70, 1400));
      });
    }, '0px 0px -25% 0px');
  }

  // --- Testimonial carousel ------------------------------------------------

  function initCarousel() {
    var root = document.querySelector('[data-carousel]');
    if (!root) return;

    var track = root.querySelector('[data-carousel-track]');
    var slides = track.children;
    var dotsBox = document.querySelector('[data-carousel-dots]');
    var prev = document.querySelector('[data-carousel-prev]');
    var next = document.querySelector('[data-carousel-next]');
    var index = 0;
    var timer = null;

    function perView() {
      if (!slides.length) return 1;
      return Math.max(1, Math.round(root.clientWidth / slides[0].offsetWidth));
    }

    function maxIndex() {
      return Math.max(0, slides.length - perView());
    }

    function render() {
      index = Math.min(index, maxIndex());
      var offset = slides.length ? slides[0].offsetWidth * index : 0;
      track.style.transform = 'translateX(-' + offset + 'px)';

      if (!dotsBox) return;
      dotsBox.textContent = '';
      for (var i = 0; i <= maxIndex(); i++) {
        var dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'lp-dot ' + (i === index ? 'lp-dot-active' : 'w-1.5');
        dot.setAttribute('aria-label', 'Go to slide ' + (i + 1));
        dot.addEventListener('click', go.bind(null, i));
        dotsBox.appendChild(dot);
      }
    }

    function go(to) {
      var max = maxIndex();
      index = to > max ? 0 : (to < 0 ? max : to);
      render();
    }

    function start() {
      if (reduceMotion || timer) return;
      timer = window.setInterval(function () { go(index + 1); }, 5000);
    }

    function stop() {
      window.clearInterval(timer);
      timer = null;
    }

    if (prev) prev.addEventListener('click', function () { stop(); go(index - 1); });
    if (next) next.addEventListener('click', function () { stop(); go(index + 1); });

    root.addEventListener('mouseenter', stop);
    root.addEventListener('mouseleave', start);
    root.addEventListener('focusin', stop);

    // Swipe. Horizontal intent only, so a vertical scroll started on a card
    // still scrolls the page.
    var startX = null;
    root.addEventListener('touchstart', function (e) {
      startX = e.touches[0].clientX;
      stop();
    }, { passive: true });

    root.addEventListener('touchend', function (e) {
      if (startX === null) return;
      var dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) > 40) go(index + (dx < 0 ? 1 : -1));
      startX = null;
    });

    var resizeTimer;
    window.addEventListener('resize', function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(render, 150);
    });

    render();
    start();
  }

  // --- Mobile menu ---------------------------------------------------------

  function initMenu() {
    var btn = document.getElementById('lp-menu-btn');
    var menu = document.getElementById('lp-menu');
    if (!btn || !menu) return;

    var items = menu.querySelectorAll('.lp-menu-item');
    var bars = btn.querySelector('[data-menu-icon="bars"]');
    var cross = btn.querySelector('[data-menu-icon="close"]');

    /**
     * The two icons cross-fade and counter-rotate, so the button shows state.
     * Both halves of each pair are toggled: leaving the losing class in place
     * would let whichever Tailwind emits last win, showing both icons at once.
     */
    function icon(open) {
      if (!bars || !cross) return;
      bars.classList.toggle('opacity-100', !open);
      bars.classList.toggle('rotate-0', !open);
      bars.classList.toggle('opacity-0', open);
      bars.classList.toggle('rotate-90', open);

      cross.classList.toggle('opacity-0', !open);
      cross.classList.toggle('-rotate-90', !open);
      cross.classList.toggle('opacity-100', open);
      cross.classList.toggle('rotate-0', open);
    }

    function close() {
      icon(false);
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', 'Open menu');
      menu.hidden = true;
      menu.classList.remove('flex');
      menu.classList.add('hidden');
      document.body.style.overflow = '';
    }

    function open() {
      icon(true);
      btn.setAttribute('aria-expanded', 'true');
      btn.setAttribute('aria-label', 'Close menu');
      menu.hidden = false;
      menu.classList.remove('hidden');
      menu.classList.add('flex');
      document.body.style.overflow = 'hidden';

      Array.prototype.forEach.call(items, function (item, i) {
        item.style.opacity = '0';
        item.style.transform = 'translateY(8px)';
        window.setTimeout(function () {
          item.style.transition = 'opacity 300ms var(--ease), transform 300ms var(--ease)';
          item.style.opacity = '1';
          item.style.transform = 'translateY(0)';
        }, reduceMotion ? 0 : Math.min(i * 60, 400));
      });
    }

    btn.addEventListener('click', function () {
      if (btn.getAttribute('aria-expanded') === 'true') close();
      else open();
    });

    Array.prototype.forEach.call(items, function (item) {
      item.addEventListener('click', close);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') close();
    });
  }

  // --- Hero route ----------------------------------------------------------

  /** Draws the loop once, so the shape reads as a route rather than an outline. */
  function initRoute() {
    var route = document.getElementById('lp-route');
    if (!route || reduceMotion || !route.getTotalLength) return;

    var length = route.getTotalLength();
    route.style.strokeDasharray = length;
    route.style.strokeDashoffset = length;
    route.style.transition = 'stroke-dashoffset 2.2s var(--ease)';

    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        route.style.strokeDashoffset = '0';
      });
    });
  }

  function init() {
    initMenu();
    initCarousel();
    initTagline();

    // Movement is replaced by the finished state when it is not wanted; the
    // counters still run, since a changing number is the content itself.
    if (!reduceMotion) {
      initReveals();
      initRoute();
    }
    initCounters();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}(window, document));
