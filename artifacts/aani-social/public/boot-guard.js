/*
 * boot-guard.js — أداة كشف أسباب الشاشة البيضاء (ملف معزول تماماً).
 *
 * لا يستورد أي شيء، لا يعدّل App.tsx أو main.tsx، ولا يغلف fetch أو
 * console.error، ولا يمنع إقلاع React مهما حدث. دوره فقط:
 *   - يسجّل داخلياً الأخطاء الحقيقية الصادرة من نطاق التطبيق (يتجاهل
 *     «Script error.» المُقنَّعة بلا كائن خطأ أو من نطاق خارجي) وفشل تحميل
 *     وسوم <script>/<link>.
 *   - بعد 4 ثوانٍ من تحميل الصفحة يفحص #root:
 *       • غير فارغ → React أقلع، يتوقف فوراً بلا أي فعل.
 *       • فارغ → يعرض بطاقة تشخيص صغيرة أسفل الشاشة (زر × يغلقها فقط).
 */
(function () {
  'use strict';

  var realErrors = [];      // {kind:'js', message, file, line, col}
  var failedResources = []; // {kind:'resource', tag, src}
  var rejectedPromises = []; // {kind:'rejection', message, file, line}
  var fired = false;

  function isCrossOrigin(url) {
    try {
      return new URL(url, window.location.href).origin !== window.location.origin;
    } catch (error) {
      return false;
    }
  }

  // أخطاء الشبكة العابرة المعروفة لا تُسجَّل (فشل fetch مؤقت لا يمنع الإقلاع)
  function isTransientNetworkProblem(text) {
    return /(failed to fetch|networkerror|load failed|network request failed|aborted|timed?\s?out|err_(?:network|internet|connection|name)_\w+|fetch is aborted)/i.test(text || '');
  }

  // أول إطار مفيد من الـstack: اسم الملف والسطر فقط — بلا أي بيانات جلسة أو قيم متغيرات
  function firstStackFrame(error) {
    try {
      var frames = String(error.stack || '').split('\n');
      for (var i = 0; i < frames.length; i++) {
        var frame = frames[i].trim();
        if (frame && frame.indexOf('boot-guard.js') === -1) return frame.slice(0, 220);
      }
    } catch (error2) { /* تجاهل */ }
    return '';
  }

  // مرحلة الالتقاط فقط لرصد فشل تحميل وسوم script/link؛ لا يعدّل أي سلوك.
  window.addEventListener('error', function (event) {
    try {
      var target = event.target;
      if (target && target !== window && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) {
        failedResources.push({ kind: 'resource', tag: target.tagName, src: target.src || target.href || '' });
        return;
      }
      if (target && target !== window && target.tagName) return; // مورد آخر — ليس خطأ JS

      // «Script error.» المُقنَّعة: بلا كائن خطأ أو بلا ملف أو من نطاق خارجي — تُتجاهل تماماً.
      var message = event.message || '';
      if (event.error === null || !event.filename || /^script error\.?$/i.test(message) || isCrossOrigin(event.filename)) {
        return;
      }
      realErrors.push({
        kind: 'js',
        message: message,
        file: event.filename,
        line: event.lineno,
        col: event.colno,
      });
    } catch (error) { /* هذه الأداة لا تفشل إطلاقاً */ }
  }, true);

  // مستمع خفيف لرفض الوعود: يُسجَّل فقط ما يمكن التحقق من مصدره (نطاق
  // التطبيق، رسالة واضحة). بلا preventDefault — لا نُخفي شيئاً عن Console.
  window.addEventListener('unhandledrejection', function (event) {
    try {
      var reason = event.reason;
      if (reason === undefined || reason === null) return; // مُجهَّل المصدر — تجاهل
      var message = reason instanceof Error ? String(reason.message || '') : (typeof reason === 'string' ? reason : '');
      if (!message || isTransientNetworkProblem(message)) return;
      var frame = reason instanceof Error ? firstStackFrame(reason) : '';
      // رفض بلا مصدر قابل للتحقق (مثل سلاسل من سكربتات خارجية) — تجاهل
      if (!frame && reason instanceof Error && !reason.stack) return;
      rejectedPromises.push({
        kind: 'rejection',
        message: message.slice(0, 220),
        file: frame,
      });
    } catch (error) { /* هذه الأداة لا تفشل إطلاقاً */ }
  });

  function formatFirstProblem() {
    if (realErrors.length > 0) {
      var first = realErrors[0];
      return 'أول خطأ برمجي: ' + first.message + '\nالملف: ' + first.file + ':' + first.line + ':' + first.col;
    }
    if (failedResources.length > 0) {
      var resource = failedResources[0];
      return 'أول ملف فشل تحميله: <' + resource.tag + '> ' + resource.src;
    }
    if (rejectedPromises.length > 0) {
      var rejection = rejectedPromises[0];
      return 'أول رفض وعد غير معالج: ' + rejection.message + (rejection.file ? '\nالمصدر: ' + rejection.file : '');
    }
    return 'لا أخطاء حقيقية مسجلة من نطاق التطبيق.';
  }

  // عنوان خدمة الـAPI: على الويب يبقى المسار نسبياً (/api) ويوجّهه Netlify أو
  // وسيط التطوير. داخل تطبيق Android/iOS أصل الـWebView هو https://localhost،
  // فلا خادم API هناك: يُقرأ العنوان من وسم aani-api-base الذي يُحقنه البناء
  // (src/lib/apiBase.ts) بنفس سياسة runtime:
  // - الغياب: سياسة runtime نفسها (الغياب = العنوان المؤكَّد) — يُقرأ العنوان
  //   المؤكَّد من وسم aani-api-base-default الذي يكتبه البناء دائماً، فلا عنوان
  //   ثانٍ مكتوب هنا. بلا وسمين (بناء أقدم من الوسمين) لا عنوان مؤكَّد يُفحص.
  // - القيمة الصالحة: الوسم يحملها.
  // - القيمة غير الصالحة (أو الوسم الحاضر الفارغ): الوسم يحمل سبب الرفض في
  //   data-problem أو محتوى فارغاً، فلا fallback هنا أيضاً — لا فحص لعنوان
  //   سيرفضه runtime. الغياب ليس حاضراً فارغاً: هذا يُرفض، وذاك يستعمل العنوان.
  var API_HEALTH_PATH = '/api/health';
  var API_BASE_META_NAME = 'aani-api-base';
  var API_BASE_PROBLEM_ATTRIBUTE = 'data-problem';

  function isNativeRuntime() {
    try {
      return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function'
        && window.Capacitor.isNativePlatform());
    } catch (error) { return false; }
  }

  // قاعدة https صالحة من محتوى وسم، أو '' (لا عنوان نسبي ولا مضيف مخترع).
  function metaBase(meta) {
    if (!meta) return '';
    var base = (meta.getAttribute('content') || '').trim().replace(/\/+$/, '');
    return /^https:\/\/[a-z0-9.-]/i.test(base) ? base : '';
  }

  /**
   * هدف فحص الصحة من الوسم: {url, problem}. على الويب نسبي، وعلى الأجهزة
   * يُقرأ الوسم بنفس سياسة apiBase.ts بلا fallback للقيمة غير الصالحة.
   */
  function apiHealthTarget() {
    if (!isNativeRuntime()) return { url: API_HEALTH_PATH, problem: '' };
    var meta = document.querySelector('meta[name="aani-api-base"]');
    // وسم غائب: سياسة runtime نفسها (الغياب = العنوان المؤكَّد) — القاعدة من
    // وسم العنوان المؤكَّد الذي يكتبه البناء، لا من عنوان مكتوب في هذا الملف.
    if (!meta) {
      var fallbackBase = metaBase(document.querySelector('meta[name="aani-api-base-default"]'));
      if (!fallbackBase) return { url: '', problem: 'meta_missing' };
      return { url: fallbackBase + API_HEALTH_PATH, problem: '' };
    }
    var problem = (meta.getAttribute(API_BASE_PROBLEM_ATTRIBUTE) || '').trim();
    if (problem) return { url: '', problem: problem };
    // https فقط: لا عنوان نسبي ولا مضيف آخر يُخترع. الوسم الحاضر الفارغ ليس
    // غياباً: يُرفض صراحةً بدل استعمال العنوان المؤكَّد.
    var base = metaBase(meta);
    if (!base) return { url: '', problem: 'invalid_url' };
    return { url: base + API_HEALTH_PATH, problem: '' };
  }

  function probeHealth() {
    var target = apiHealthTarget();
    if (target.problem || !target.url) {
      // السياسة نفسها في runtime: القيمة المضبوطة غير الصالحة لا تُستبدل بعنوان
      // بديل، والوسم الحاضر بسبب رفض أو فارغاً يعني بناءً بعنوان غير صالح.
      healthLine.textContent = 'الخادم الخلفي /api/health: عنوان خدمة الـAPI غير صالح '
        + 'في بناء التطبيق (' + (target.problem || 'invalid_url') + ') '
        + '— لا فحص ولا عنوان بديل غير المؤكَّد.';
      return;
    }
    try {
      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = controller ? window.setTimeout(function () { controller.abort(); }, 4000) : 0;
      fetch(target.url, { cache: 'no-store', signal: controller ? controller.signal : undefined })
        .then(function (response) {
          var ok = response.status >= 200 && response.status < 300;
          healthLine.textContent = 'الخادم الخلفي /api/health: HTTP ' + response.status + (ok ? ' — يستجيب' : ' — استجابة غير سليمة');
        })
        .catch(function () {
          healthLine.textContent = 'الخادم الخلفي /api/health: لا استجابة (غير مستجيب أو متوقف)';
        })
        .finally(function () { if (timer) window.clearTimeout(timer); });
    } catch (error) {
      healthLine.textContent = 'الخادم الخلفي /api/health: تعذر الفحص';
    }
  }

  var healthLine = null;

  function buildCard() {
    var card = document.createElement('div');
    card.id = 'boot-guard-card';
    card.setAttribute('dir', 'rtl');
    card.style.cssText = 'position:fixed;bottom:max(10px,env(safe-area-inset-bottom));left:10px;right:10px;margin:0 auto;max-width:560px;z-index:2147483647;'
      + 'background:#18181b;color:#e4e4e7;border:1px solid rgba(255,255,255,0.18);border-radius:12px;padding:12px 14px;'
      + 'font:12px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 10px 30px rgba(0,0,0,0.45);';

    var header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;';
    var title = document.createElement('strong');
    title.textContent = 'كشف أسباب الشاشة البيضاء';
    header.appendChild(title);
    var close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'إغلاق');
    close.textContent = '×';
    close.style.cssText = 'border:0;background:transparent;color:#a1a1aa;font-size:18px;line-height:1;cursor:pointer;padding:0 4px;';
    close.addEventListener('click', function () {
      if (card.parentNode) card.parentNode.removeChild(card);
    });
    header.appendChild(close);
    card.appendChild(header);

    var rootLine = document.createElement('div');
    rootLine.textContent = 'حالة #root: فارغ — لم يُركّب React بعد 4 ثوانٍ.';
    card.appendChild(rootLine);

    var problemLine = document.createElement('pre');
    problemLine.style.cssText = 'margin:6px 0 0;white-space:pre-wrap;word-break:break-word;color:#fca5a5;font:11px/1.6 ui-monospace,Menlo,monospace;';
    problemLine.textContent = formatFirstProblem();
    card.appendChild(problemLine);

    healthLine = document.createElement('div');
    healthLine.textContent = 'الخادم الخلفي /api/health: جارٍ الفحص…';
    card.appendChild(healthLine);

    document.body.appendChild(card);
    probeHealth();
  }

  function check() {
    if (fired) return;
    fired = true;
    try {
      var root = document.getElementById('root');
      if (root && root.childElementCount > 0) return; // React أقلع — لا فعل إطلاقاً
      if (!document.body) return;
      buildCard();
    } catch (error) { /* هذه الأداة لا تفشل إطلاقاً */ }
  }

  function schedule() {
    window.setTimeout(check, 4000);
  }

  if (document.readyState === 'complete') {
    schedule();
  } else {
    window.addEventListener('load', schedule);
  }
})();
