/* ══════════════════════════════════════════════════════════════════════
   +5 // terminal theme — Shared Runtime (Theme, Lang, Progress, Copy, Keys)
   Uses the exact same localStorage('pref-theme') key as overkazaf/blogs!
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  var savedTheme = localStorage.getItem('pref-theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);

  var params = new URLSearchParams(window.location.search);
  var urlLang = params.get('lang');
  var savedLang = urlLang || localStorage.getItem('pref-lang') || document.documentElement.getAttribute('data-default-lang') || 'en';
  if (savedLang !== 'zh' && savedLang !== 'en') savedLang = 'en';
  document.documentElement.setAttribute('data-lang', savedLang);
})();

document.addEventListener('DOMContentLoaded', function () {
  // 1. Reading progress bar
  var prog = document.getElementById('reading-progress');
  if (!prog) {
    prog = document.createElement('div');
    prog.id = 'reading-progress';
    document.body.prepend(prog);
  }

  // 2. Floating [^] top button (exact match with overkazaf/blogs)
  var topBtn = document.getElementById('back-to-top');
  if (!topBtn) {
    topBtn = document.createElement('button');
    topBtn.id = 'back-to-top';
    topBtn.textContent = '[^] top';
    topBtn.setAttribute('aria-label', 'Back to top');
    document.body.appendChild(topBtn);
  }
  topBtn.addEventListener('click', function () {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  window.addEventListener('scroll', function () {
    var total = document.documentElement.scrollHeight - window.innerHeight;
    var pct = total > 0 ? Math.min(100, Math.max(0, (window.scrollY / total) * 100)) : 0;
    prog.style.width = pct + '%';
    topBtn.classList.toggle('visible', window.scrollY > 360);
  }, { passive: true });

  // 3. Theme toggle (dark CRT <-> paper terminal)
  function syncThemeLabel() {
    var cur = document.documentElement.getAttribute('data-theme') || 'dark';
    document.querySelectorAll('[data-action="toggle-theme"]').forEach(function (btn) {
      btn.textContent = cur === 'dark' ? '[paper]' : '[crt]';
      btn.title = cur === 'dark' ? 'Switch to Paper Terminal (Light)' : 'Switch to CRT Phosphor (Dark)';
    });
  }
  document.querySelectorAll('[data-action="toggle-theme"]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme') || 'dark';
      var next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('pref-theme', next);
      syncThemeLabel();
    });
  });
  syncThemeLabel();

  // 4. Language toggle (supports both data-i18n JSON map AND .en/.zh dual-node pattern)
  function applyLang(lang) {
    document.documentElement.setAttribute('data-lang', lang);
    document.documentElement.setAttribute('lang', lang === 'zh' ? 'zh-CN' : 'en');
    localStorage.setItem('pref-lang', lang);
    if (window.P5_I18N && window.P5_I18N[lang]) {
      var dict = window.P5_I18N[lang];
      document.querySelectorAll('[data-i18n]').forEach(function (el) {
        var k = el.getAttribute('data-i18n');
        if (dict[k] !== undefined) el.textContent = dict[k];
      });
      document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
        var k = el.getAttribute('data-i18n-html');
        if (dict[k] !== undefined) el.innerHTML = dict[k];
      });
      document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
        var k = el.getAttribute('data-i18n-placeholder');
        if (dict[k] !== undefined) el.setAttribute('placeholder', dict[k]);
      });
    }
    document.querySelectorAll('[data-action="toggle-lang"]').forEach(function (btn) {
      btn.textContent = lang === 'zh' ? '[EN]' : '[中文]';
    });
  }
  document.querySelectorAll('[data-action="toggle-lang"]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-lang') || 'en';
      applyLang(cur === 'en' ? 'zh' : 'en');
    });
  });
  applyLang(document.documentElement.getAttribute('data-lang') || 'en');

  // 5. One-click copy buttons for .p5-code blocks
  document.querySelectorAll('.p5-copy').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var box = btn.closest('.p5-code');
      var pre = box ? box.querySelector('pre') : null;
      var text = btn.getAttribute('data-copy') || (pre ? pre.innerText : '');
      if (!text) return;
      navigator.clipboard.writeText(text.trim()).then(function () {
        var orig = btn.textContent;
        btn.textContent = 'copied ✓';
        btn.classList.add('copied');
        setTimeout(function () {
          btn.textContent = orig;
          btn.classList.remove('copied');
        }, 1400);
      });
    });
  });

  // 6. Active menu section tracking
  var navLinks = Array.from(document.querySelectorAll('.p5-menu a[href^="#"]'));
  var secPairs = navLinks.map(function (a) {
    var id = a.getAttribute('href').slice(1);
    return { a: a, el: id ? document.getElementById(id) : null };
  }).filter(function (x) { return x.el; });

  if (secPairs.length) {
    window.addEventListener('scroll', function () {
      var pos = window.scrollY + 130;
      var cur = secPairs[0];
      secPairs.forEach(function (p) {
        if (p.el.offsetTop <= pos) cur = p;
      });
      secPairs.forEach(function (p) { p.a.classList.remove('active'); });
      if (cur) cur.a.classList.add('active');
    }, { passive: true });
  }

  // 7. Geek keyboard shortcuts (/ search, t theme, l lang)
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || e.metaKey || e.ctrlKey || e.altKey) {
      if (e.key === 'Escape' && (tag === 'input' || tag === 'textarea')) e.target.blur();
      return;
    }
    if (e.key === '/') {
      var inp = document.querySelector('.p5-filter-input, input[type="search"]');
      if (inp) { e.preventDefault(); inp.focus(); }
    } else if (e.key === 't') {
      var tb = document.querySelector('[data-action="toggle-theme"]');
      if (tb) tb.click();
    } else if (e.key === 'l') {
      var lb = document.querySelector('[data-action="toggle-lang"]');
      if (lb) lb.click();
    }
  });
});
