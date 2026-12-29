/* ============================================================
   app.js — auth screens, shell, router
   ============================================================ */
(function () {
  var E = window.Edu;
  var authScreen = document.getElementById('auth-screen');
  var appScreen = document.getElementById('app-screen');
  var view = document.getElementById('view');
  var side = document.getElementById('side');

  function errMsg(e) {
    var m = (e && (e.message || e.error_description || e.msg)) || String(e || '');
    var map = {
      'Invalid login credentials': 'بيانات الدخول غير صحيحة. راجع كود الدخول أو البريد وكلمة المرور.',
      'Email not confirmed': 'الحساب يحتاج تأكيد البريد الإلكتروني. راجع بريدك ثم حاول مرة أخرى.',
      'User already registered': 'هذا البريد مسجّل بالفعل. سجّل الدخول بدلًا من إنشاء حساب جديد.',
      'Password should be at least 6 characters': 'كلمة المرور قصيرة: 6 أحرف على الأقل.',
      'Email rate limit exceeded': 'محاولات كثيرة في وقت قصير. انتظر دقيقة ثم حاول.',
      'over_email_send_rate_limit': 'محاولات كثيرة في وقت قصير. انتظر دقيقة ثم حاول.',
      'Email address is invalid': 'صيغة البريد الإلكتروني غير صحيحة.',
      'Signups not allowed for this instance': 'إنشاء الحسابات مغلق حاليًا. تواصل مع المعلم.'
    };
    for (var k in map) if (m.indexOf(k) > -1) return map[k];
    if (m.indexOf('class_not_found') > -1) return 'كود الفصل غير صحيح. راجع الكود مع المعلم.';
    if (m.indexOf('class_closed') > -1) return 'هذا الفصل مغلق حاليًا ولا يقبل طلابًا جدد.';
    if (m.indexOf('blocked_from_class') > -1) return 'تم منعك من الدخول لهذا الفصل. تواصل مع المعلم.';
    if (m.indexOf('not_your_class') > -1) return 'هذا الفصل ليس من فصولك.';
    if (m.indexOf('invalid input syntax for type uuid') > -1) return 'الرابط غير صحيح. ارجع للصفحة من القائمة وحاول مرة أخرى.';
    if (m.indexOf('permission denied') > -1 || m.indexOf('row-level security') > -1) return 'مالكش صلاحية للعملية دي.';
    if (m.indexOf('Failed to fetch') > -1 || m.indexOf('NetworkError') > -1) return 'تعذّر الاتصال بالخادم. راجع الإنترنت وحاول مرة أخرى.';
    return m || 'حدث خطأ غير متوقع.';
  }
  E.errMsg = errMsg;

  /* ---------------- auth screen ---------------- */
  function showAuth(mode) {
    appScreen.classList.add('hide');
    authScreen.classList.remove('hide');
    var tab = mode === 'signup' ? 'signup' : 'login';
    authScreen.innerHTML =
      '<div class="auth-wrap"><div class="auth-card">' +
      '<div class="row" style="gap:10px;margin-bottom:6px">' +
      '<span class="avatar" style="width:44px;height:44px;border-radius:13px;font-size:1rem">إ.ب</span>' +
      '<div><strong>منصة مستر إسماعيل بيومي</strong><div class="small muted">Mr. Ismail Baiomy Educational Platform</div></div></div>' +
      '<div class="tabs">' +
      '<button data-tab="login" class="' + (tab === 'login' ? 'active' : '') + '">تسجيل الدخول</button>' +
      '<button data-tab="signup" class="' + (tab === 'signup' ? 'active' : '') + '">حساب طالب جديد</button>' +
      '</div>' +
      '<form id="loginForm" class="' + (tab === 'login' ? '' : 'hide') + '">' +
      '<div class="field"><label for="li">البريد الإلكتروني أو كود الدخول</label>' +
      '<input class="input" id="li" autocomplete="username" placeholder="example@mail.com أو S12345" required></div>' +
      '<div class="field"><label for="lp">كلمة المرور</label>' +
      '<input class="input" id="lp" type="password" autocomplete="current-password" required></div>' +
      '<div id="loginErr" class="err-text" style="margin-bottom:10px"></div>' +
      '<button class="btn gold block" type="submit" id="loginBtn">دخول</button>' +
      '<p class="hint" style="margin-top:12px">الطالب يدخل بكود الدخول الذي سلّمه له المعلم (مثل S12345) وكلمة المرور الخاصة به.</p>' +
      '</form>' +
      '<form id="signupForm" class="' + (tab === 'signup' ? '' : 'hide') + '">' +
      '<div class="field"><label for="sn">الاسم بالكامل</label><input class="input" id="sn" required></div>' +
      '<div class="field"><label for="se">البريد الإلكتروني</label><input class="input" id="se" type="email" autocomplete="email" required></div>' +
      '<div class="field"><label for="sp">كلمة المرور</label><input class="input" id="sp" type="password" autocomplete="new-password" minlength="6" required>' +
      '<div class="hint">6 أحرف على الأقل.</div></div>' +
      '<div id="signupErr" class="err-text" style="margin-bottom:10px"></div>' +
      '<button class="btn gold block" type="submit" id="signupBtn">إنشاء الحساب</button>' +
      '<p class="hint" style="margin-top:12px">بعد إنشاء الحساب تدخل كود الفصل الذي أعطاه لك المعلم للانضمام.</p>' +
      '</form>' +
      '<p class="center small" style="margin-top:16px"><a href="index.html">← العودة للصفحة الرئيسية</a></p>' +
      '</div></div>';

    E.$$('[data-tab]', authScreen).forEach(function (b) {
      b.onclick = function () { showAuth(b.getAttribute('data-tab')); };
    });

    document.getElementById('loginForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var btn = document.getElementById('loginBtn');
      var err = document.getElementById('loginErr');
      err.textContent = ''; btn.disabled = true; btn.textContent = 'جارٍ الدخول…';
      try {
        await E.auth.login(document.getElementById('li').value, document.getElementById('lp').value);
        await boot();
      } catch (e) {
        err.textContent = errMsg(e);
      } finally { btn.disabled = false; btn.textContent = 'دخول'; }
    };

    document.getElementById('signupForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var btn = document.getElementById('signupBtn');
      var err = document.getElementById('signupErr');
      err.textContent = ''; btn.disabled = true; btn.textContent = 'جارٍ الإنشاء…';
      try {
        var data = await E.auth.signup(
          document.getElementById('sn').value,
          document.getElementById('se').value,
          document.getElementById('sp').value
        );
        if (!data.session) {
          err.textContent = 'تم إنشاء الحساب. راجع بريدك لتأكيد الحساب ثم سجّل الدخول.';
        } else {
          await boot();
          location.hash = '#/join';
        }
      } catch (e) {
        err.textContent = errMsg(e);
      } finally { btn.disabled = false; btn.textContent = 'إنشاء الحساب'; }
    };
  }

  /* ---------------- shell ---------------- */
  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/);
    return (parts[0] || '؟').slice(0, 1) + (parts[1] ? parts[1].slice(0, 1) : '');
  }

  function renderShell(profile) {
    authScreen.classList.add('hide');
    appScreen.classList.remove('hide');
    var isTeacher = profile.role === 'teacher';
    document.getElementById('roleLabel').textContent = isTeacher ? 'لوحة المعلم' : 'بوابة الطالب';
    document.getElementById('whoName').textContent = profile.full_name || '';
    document.getElementById('whoAvatar').textContent = initials(profile.full_name);
    document.getElementById('logoutBtn').onclick = async function () {
      await E.auth.logout();
      location.hash = '#/login';
      showAuth('login');
    };
    var items = isTeacher ? [
      { href: '#/dashboard', icon: '🏠', label: 'الرئيسية' },
      { href: '#/classes', icon: '🏫', label: 'الفصول' },
      { href: '#/lessons', icon: '📅', label: 'الحصص' },
      { href: '#/students', icon: '🧑‍🎓', label: 'الطلاب' },
      { href: '#/exams', icon: '📝', label: 'الاختبارات' },
      { href: '#/grades', icon: '📊', label: 'الدرجات' },
      { href: '#/messages', icon: '💬', label: 'الرسايل' },
      { sep: true },
      { href: '#/settings', icon: '⚙️', label: 'الإعدادات' }
    ] : [
      { href: '#/home', icon: '🏠', label: 'الرئيسية' },
      { href: '#/join', icon: '🔑', label: 'الانضمام لفصل' },
      { href: '#/exams', icon: '📝', label: 'اختباراتي' },
      { href: '#/grades', icon: '📊', label: 'درجاتي' },
      { href: '#/messages', icon: '💬', label: 'الرسايل' },
      { href: '#/settings', icon: '⚙️', label: 'حسابي' }
    ];
    side.innerHTML = items.map(function (it) {
      if (it.sep) return '<div class="sep"></div>';
      return '<a href="' + it.href + '" data-nav="' + it.href + '"><span>' + it.icon + '</span><span>' + it.label + '</span></a>';
    }).join('');
  }

  function markActive(hash) {
    var act = null;
    E.$$('#side a').forEach(function (a) {
      var h = a.getAttribute('data-nav');
      var on = hash === h || (h !== '#/dashboard' && h !== '#/home' && hash.indexOf(h) === 0);
      a.classList.toggle('active', on);
      if (on) act = a;
    });
    // on phones the bar scrolls sideways; keep the current item in view
    if (act && window.innerWidth <= 900) {
      try { act.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (e) { act.scrollIntoView(false); }
    }
  }

  function loading() { view.innerHTML = '<div class="loading"><span class="spinner"></span> جارٍ التحميل…</div>'; }
  function fail(e) {
    view.innerHTML = '<div class="card"><h3>تعذّر تحميل الصفحة</h3><p class="err-text">' + E.esc(errMsg(e)) + '</p>' +
      '<button class="btn ghost" onclick="location.reload()">إعادة المحاولة</button></div>';
  }

  /* ---------------- router ---------------- */
  async function route() {
    var profile = E.state.profile;
    if (!profile) { showAuth('login'); return; }
    var hash = location.hash || '#/';
    var parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    var page = parts[0] || (profile.role === 'teacher' ? 'dashboard' : 'home');
    markActive('#/' + page);
    if (page !== 'messages' && window.EduMessages) window.EduMessages.stop();

    // public-ish routes
    if (page === 'login') { showAuth('login'); return; }
    if (page === 'signup') { showAuth('signup'); return; }

    renderShell(profile);
    loading();
    try {
      if (profile.role === 'teacher') {
        if (page === 'dashboard') await window.EduTeacher.dashboard(view);
        else if (page === 'classes') await window.EduTeacher.classes(view);
        else if (page === 'class') await window.EduTeacher.classDetail(view, parts[1]);
        else if (page === 'lessons') await window.EduTeacher.lessons(view);
        else if (page === 'students') await window.EduTeacher.students(view);
        else if (page === 'lesson') await window.EduTeacher.lessonDetail(view, parts[1], parts[2]);
        else if (page === 'room') await window.EduRoom.open(view, parts[1]);
        else if (page === 'exams') await window.EduExams.teacherExams(view, parts[1]);
        else if (page === 'exam') await window.EduExams.examEditor(view, parts[1]);
        else if (page === 'exam-results') await window.EduExams.results(view, parts[1]);
        else if (page === 'grades') await window.EduExams.grades(view);
        else if (page === 'messages') await (parts[1] ? window.EduMessages.thread(view, parts[1]) : window.EduMessages.inbox(view));
        else if (page === 'settings') await window.EduTeacher.settings(view);
        else { location.hash = '#/dashboard'; }
      } else {
        if (page === 'home') await window.EduStudent.home(view);
        else if (page === 'join') await window.EduStudent.join(view, parts[1]);
        else if (page === 'class') await window.EduStudent.classDetail(view, parts[1]);
        else if (page === 'lesson') await window.EduStudent.lessonDetail(view, parts[1], parts[2]);
        else if (page === 'room') await window.EduRoom.open(view, parts[1]);
        else if (page === 'exams') await window.EduExams.studentExams(view);
        else if (page === 'take') await window.EduExams.take(view, parts[1]);
        else if (page === 'result') await window.EduExams.result(view, parts[1]);
        else if (page === 'grades') await window.EduExams.grades(view);
        else if (page === 'messages') await (parts[1] ? window.EduMessages.thread(view, parts[1]) : window.EduMessages.inbox(view));
        else if (page === 'settings') await window.EduStudent.settings(view);
        else { location.hash = '#/home'; }
      }
    } catch (e) { fail(e); }
    if (window.EduMessages) setTimeout(function () { window.EduMessages.refreshBadge(); }, 400);
  }

  async function boot() {
    try {
      var profile = await E.auth.loadProfile();
      if (!profile) { showAuth(location.hash.indexOf('signup') > -1 ? 'signup' : 'login'); return; }
      if (profile.theme) E.auth.applyThemeStyle(profile.theme);
      var nextRoute = new URLSearchParams(location.search).get('next');
      if (nextRoute) {
        try {
          var u = new URL(location.href);
          u.searchParams.delete('next');
          history.replaceState(null, '', u.toString());
        } catch (e) {}
        location.hash = '#/' + nextRoute;
        return;
      }
      renderShell(profile);
      if (!location.hash || location.hash === '#/' || location.hash === '#/login' || location.hash === '#/signup') {
        location.hash = profile.role === 'teacher' ? '#/dashboard' : '#/home';
        return;
      }
      route();
    } catch (e) {
      showAuth('login');
      E.toast(errMsg(e), 'bad');
    }
  }

  window.addEventListener('hashchange', function () {
    if (E.state.profile) route();
    else if (location.hash.indexOf('#/signup') > -1) showAuth('signup');
    else if (location.hash.indexOf('#/login') > -1) showAuth('login');
  });

  window.EduApp = { boot: boot, route: route, showAuth: showAuth };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
