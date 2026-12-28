/* ============================================================
   core.js — Supabase client, helpers, data layer
   ============================================================ */
window.Edu = (function () {
  var cfg = window.EDU_CONFIG;
  var sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  var state = { session: null, profile: null, cache: {} };
  var STUDENT_DOMAIN = 'students.ismail.local';

  /* ---------------- small helpers ---------------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function toast(msg, kind, ms) {
    var box = document.getElementById('toasts');
    if (!box) return;
    var t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; }, ms || 3600);
    setTimeout(function () { t.remove(); }, (ms || 3600) + 350);
  }

  function modal(opts) {
    // opts: {title, body (html), actions:[{label,cls,onClick(close)}], wide}
    var back = document.createElement('div');
    back.className = 'modal-back';
    var box = document.createElement('div');
    box.className = 'modal' + (opts.wide ? ' wide' : '');
    box.innerHTML = '<h3>' + esc(opts.title || '') + '</h3><div class="modal-body">' + (opts.body || '') + '</div>';
    var acts = document.createElement('div');
    acts.className = 'actions';
    var close = function () { back.remove(); };
    (opts.actions || [{ label: 'إغلاق', cls: 'ghost' }]).forEach(function (a) {
      var b = document.createElement('button');
      b.className = 'btn ' + (a.cls || '');
      b.textContent = a.label;
      b.onclick = function () {
        if (a.onClick) { var r = a.onClick(close, box); if (r === false) return; }
        if (a.keepOpen !== true) close();
      };
      acts.appendChild(b);
    });
    box.appendChild(acts);
    back.appendChild(box);
    back.addEventListener('click', function (e) { if (e.target === back && opts.dismissible !== false) close(); });
    document.body.appendChild(back);
    var first = box.querySelector('input,select,textarea');
    if (first) setTimeout(function () { first.focus(); }, 60);
    return { el: box, close: close };
  }

  function confirmBox(title, text, okLabel) {
    return new Promise(function (resolve) {
      var m = modal({
        title: title,
        body: '<p>' + esc(text) + '</p>',
        actions: [
          { label: okLabel || 'تأكيد', cls: 'danger', onClick: function () { resolve(true); } },
          { label: 'إلغاء', cls: 'ghost', onClick: function () { resolve(false); } }
        ],
        dismissible: true
      });
      // if dismissed by backdrop, treat as cancel
      var back = m.el.parentElement;
      var obs = new MutationObserver(function () {
        if (!document.body.contains(back)) { resolve(false); obs.disconnect(); }
      });
      obs.observe(document.body, { childList: true });
    });
  }

  function copyText(text, okMsg) {
    var done = function () { toast(okMsg || 'تم النسخ', 'ok'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('تعذّر النسخ — انسخ النص يدويًا', 'bad'); }
      ta.remove();
    }
  }

  /* ---------------- dates ---------------- */
  var TZ = 'Africa/Cairo';
  function fmtDate(ts, opts) {
    if (!ts) return '—';
    var d = new Date(ts);
    if (isNaN(d)) return '—';
    return new Intl.DateTimeFormat('ar-EG', Object.assign({ timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }, opts || {})).format(d);
  }
  function fmtTime(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return new Intl.DateTimeFormat('ar-EG', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(d);
  }
  function fmtDateTime(ts) { return ts ? fmtDate(ts) + ' — ' + fmtTime(ts) : '—'; }
  function weekday(ts) {
    if (!ts) return '';
    return new Intl.DateTimeFormat('ar-EG', { timeZone: TZ, weekday: 'long' }).format(new Date(ts));
  }
  function toLocalInput(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function relFuture(ts) {
    if (!ts) return '';
    var diff = new Date(ts).getTime() - Date.now();
    var mins = Math.round(diff / 60000);
    if (Math.abs(mins) < 1) return 'الآن';
    if (mins > 0) {
      if (mins < 60) return 'بعد ' + mins + ' دقيقة';
      if (mins < 1440) return 'بعد ' + Math.round(mins / 60) + ' ساعة';
      return 'بعد ' + Math.round(mins / 1440) + ' يوم';
    }
    var a = Math.abs(mins);
    if (a < 60) return 'منذ ' + a + ' دقيقة';
    if (a < 1440) return 'منذ ' + Math.round(a / 60) + ' ساعة';
    return 'منذ ' + Math.round(a / 1440) + ' يوم';
  }

  /* ---------------- phone / whatsapp ---------------- */
  function normalizePhone(raw) {
    var d = String(raw || '').replace(/[^\d+]/g, '');
    if (!d) return '';
    if (d.indexOf('+') === 0) return d.slice(1);
    if (d.indexOf('00') === 0) return d.slice(2);
    if (d.indexOf('20') === 0 && d.length >= 11) return d;
    if (d.indexOf('0') === 0) return '20' + d.slice(1);
    return d;
  }
  function waShare(text) { return 'https://wa.me/?text=' + encodeURIComponent(text); }
  function waTo(phone, text) {
    var p = normalizePhone(phone);
    return 'https://wa.me/' + p + (text ? '?text=' + encodeURIComponent(text) : '');
  }

  /* ---------------- auth ---------------- */
  function codeToEmail(code) {
    var c = String(code || '').trim().toLowerCase();
    if (!c) return '';
    return c.indexOf('@') > -1 ? c : c + '@' + STUDENT_DOMAIN;
  }
  function isEmail(v) { return String(v || '').indexOf('@') > -1; }

  async function login(identifier, password) {
    var email = isEmail(identifier) ? identifier.trim() : codeToEmail(identifier);
    var res = await sb.auth.signInWithPassword({ email: email, password: password });
    if (res.error) throw res.error;
    return res.data;
  }
  async function signup(name, email, password) {
    var res = await sb.auth.signUp({
      email: email.trim(),
      password: password,
      options: { data: { full_name: name.trim() } }
    });
    if (res.error) throw res.error;
    return res.data;
  }
  async function logout() {
    await sb.auth.signOut();
    state.session = null; state.profile = null; state.cache = {};
  }
  async function loadProfile() {
    var s = await sb.auth.getSession();
    state.session = s.data.session || null;
    if (!state.session) { state.profile = null; return null; }
    var r = await sb.from('edu_profiles').select('*').eq('id', state.session.user.id).maybeSingle();
    if (r.error) throw r.error;
    state.profile = r.data;
    return r.data;
  }
  function applyThemeStyle(name) {
    if (window.EDU_SET_THEME_STYLE) window.EDU_SET_THEME_STYLE(name || 'navy');
    else document.documentElement.setAttribute('data-theme-style', name || 'navy');
  }
  async function setThemeStyle(name) {
    applyThemeStyle(name);
    if (!state.session) return;
    try {
      var r = await sb.from('edu_profiles').update({ theme: name }).eq('id', state.session.user.id);
      if (r.error) throw r.error;
      if (state.profile) state.profile.theme = name;
    } catch (e) { toast('تم التغيير على هذا الجهاز فقط — تعذّر حفظه في الحساب', 'warn'); }
  }
  async function updateProfile(patch) {
    var r = await sb.from('edu_profiles').update(patch).eq('id', state.session.user.id).select().maybeSingle();
    if (r.error) throw r.error;
    state.profile = r.data;
    return r.data;
  }
  async function changePassword(newPassword) {
    var r = await sb.auth.updateUser({ password: newPassword });
    if (r.error) throw r.error;
    return true;
  }

  /* ---------------- data: classes ---------------- */
  async function createClass(p) {
    var r = await sb.rpc('edu_create_class', {
      p_name: p.name, p_grade: p.grade || null, p_subject: p.subject || 'English',
      p_group: p.group || null, p_notes: p.notes || null
    });
    if (r.error) throw r.error;
    return Array.isArray(r.data) ? r.data[0] : r.data;
  }
  async function myClasses() {
    var r = await sb.from('edu_classes').select('*').order('created_at', { ascending: false });
    if (r.error) throw r.error;
    return r.data || [];
  }
  async function getClass(id) {
    var r = await sb.from('edu_classes').select('*').eq('id', id).maybeSingle();
    if (r.error) throw r.error;
    return r.data;
  }
  async function getClassByCode(code) {
    var r = await sb.from('edu_classes').select('*').eq('join_code', String(code || '').toUpperCase()).maybeSingle();
    if (r.error) throw r.error;
    return r.data;
  }
  async function updateClass(id, patch) {
    var r = await sb.from('edu_classes').update(patch).eq('id', id).select().maybeSingle();
    if (r.error) throw r.error;
    return r.data;
  }
  async function deleteClass(id) {
    // الحذف يمرّ من دالة بمعرّف صريح: لا حذف مباشر من الجداول بجلسة المستخدم
    var r = await sb.rpc('edu_delete_class', { p_id: id });
    if (r.error) throw r.error;
  }

  /* ---------------- data: students ---------------- */
  async function classMembers(classId) {
    var m = await sb.from('edu_class_students').select('*').eq('class_id', classId);
    if (m.error) throw m.error;
    var ids = (m.data || []).map(function (x) { return x.student_id; });
    if (!ids.length) return [];
    var p = await sb.from('edu_profiles').select('id,full_name,phone,login_code,email,created_at').in('id', ids);
    if (p.error) throw p.error;
    var byId = {};
    (p.data || []).forEach(function (x) { byId[x.id] = x; });
    return (m.data || []).map(function (row) {
      var s = byId[row.student_id] || {};
      return {
        id: row.student_id, status: row.status, joined_at: row.joined_at,
        full_name: s.full_name || '—', phone: s.phone || '', login_code: s.login_code || '',
        email: s.email || '', created_at: s.created_at
      };
    }).sort(function (a, b) { return (a.full_name || '').localeCompare(b.full_name || '', 'ar'); });
  }
  async function addStudents(classId, rows) {
    var r = await sb.rpc('edu_add_students', { p_class_id: classId, p_students: rows });
    if (r.error) throw r.error;
    return r.data || [];
  }
  async function resetStudentPassword(studentId) {
    var r = await sb.rpc('edu_reset_student_password', { p_student_id: studentId });
    if (r.error) throw r.error;
    return r.data;
  }
  async function setMemberStatus(classId, studentId, status) {
    var r = await sb.from('edu_class_students').update({ status: status })
      .eq('class_id', classId).eq('student_id', studentId);
    if (r.error) throw r.error;
  }
  async function removeMember(classId, studentId) {
    var r = await sb.rpc('edu_remove_student', { p_class_id: classId, p_student_id: studentId });
    if (r.error) throw r.error;
  }
  async function joinClass(code) {
    var r = await sb.rpc('edu_join_class', { p_code: code });
    if (r.error) throw r.error;
    return r.data;
  }
  async function allMyStudents() {
    var cls = await myClasses();
    var out = [];
    for (var i = 0; i < cls.length; i++) {
      var mem = await classMembers(cls[i].id);
      mem.forEach(function (s) { s.class_name = cls[i].name; s.class_id = cls[i].id; out.push(s); });
    }
    return out;
  }

  /* ---------------- data: lessons ---------------- */
  async function createLesson(p) {
    var r = await sb.rpc('edu_create_lesson', {
      p_class_id: p.class_id, p_title: p.title, p_kind: p.kind || 'live',
      p_starts_at: p.starts_at || null, p_duration_min: p.duration_min || 60,
      p_notes: p.notes || null
    });
    if (r.error) throw r.error;
    return Array.isArray(r.data) ? r.data[0] : r.data;
  }
  async function classLessons(classId) {
    var r = await sb.from('edu_lessons').select('*').eq('class_id', classId).order('starts_at', { ascending: true });
    if (r.error) throw r.error;
    return r.data || [];
  }
  async function myLessons() {
    var r = await sb.from('edu_lessons').select('*').order('starts_at', { ascending: true });
    if (r.error) throw r.error;
    return r.data || [];
  }
  async function getLesson(id) {
    var r = await sb.from('edu_lessons').select('*').eq('id', id).maybeSingle();
    if (r.error) throw r.error;
    return r.data;
  }
  async function getLessonByCode(code) {
    var r = await sb.from('edu_lessons').select('*').ilike('join_code', String(code).trim()).maybeSingle();
    if (r.error) throw r.error;
    return r.data;
  }
  async function updateLesson(id, patch) {
    var r = await sb.from('edu_lessons').update(patch).eq('id', id).select().maybeSingle();
    if (r.error) throw r.error;
    return r.data;
  }
  async function deleteLesson(id) {
    var r = await sb.rpc('edu_delete_lesson', { p_id: id });
    if (r.error) throw r.error;
  }

  /* ---------------- data: attendance ---------------- */
  async function lessonAttendance(lessonId) {
    var r = await sb.from('edu_attendance').select('*').eq('lesson_id', lessonId);
    if (r.error) throw r.error;
    return r.data || [];
  }
  async function setAttendance(lessonId, studentId, status) {
    var r = await sb.from('edu_attendance').upsert({
      lesson_id: lessonId, student_id: studentId, status: status,
      joined_at: status === 'absent' ? null : new Date().toISOString(), updated_at: new Date().toISOString()
    }, { onConflict: 'lesson_id,student_id' });
    if (r.error) throw r.error;
  }

  /* ---------------- invite text ---------------- */
  function siteBase() { return location.origin + location.pathname.replace(/[^/]*$/, ''); }
  function lessonLink(code) { return siteBase() + 'app.html#/lesson/code/' + encodeURIComponent(code); }
  function classLink(code) { return siteBase() + 'app.html#/join/' + encodeURIComponent(code); }

  function lessonInviteText(opts) {
    var lines = [];
    lines.push('السلام عليكم 🌿');
    lines.push('حصة: ' + opts.title);
    if (opts.className) lines.push('الفصل: ' + opts.className);
    if (opts.startsAt) lines.push('الموعد: ' + weekday(opts.startsAt) + ' ' + fmtDate(opts.startsAt) + ' — ' + fmtTime(opts.startsAt));
    if (opts.duration) lines.push('المدة: ' + opts.duration + ' دقيقة');
    lines.push('رابط الدخول: ' + opts.link);
    lines.push('كود الحصة: ' + opts.code);
    lines.push('');
    lines.push('مستر إسماعيل بيومي — معلم خبير لغة إنجليزية');
    return lines.join('\n');
  }
  function credentialsText(s) {
    return 'بيانات دخول منصة مستر إسماعيل بيومي\nالاسم: ' + s.full_name +
      '\nكود الدخول: ' + (s.login_code || '—') + '\nكلمة المرور: ' + (s.password || '—') +
      '\nرابط المنصة: ' + siteBase() + 'app.html';
  }

  return {
    cfg: cfg, sb: sb, state: state,
    esc: esc, $: $, $$: $$, toast: toast, modal: modal, confirm: confirmBox, copy: copyText,
    fmtDate: fmtDate, fmtTime: fmtTime, fmtDateTime: fmtDateTime, weekday: weekday,
    toLocalInput: toLocalInput, relFuture: relFuture, normalizePhone: normalizePhone,
    waShare: waShare, waTo: waTo, codeToEmail: codeToEmail, isEmail: isEmail,
    auth: { login: login, signup: signup, logout: logout, loadProfile: loadProfile, updateProfile: updateProfile, changePassword: changePassword, applyThemeStyle: applyThemeStyle, setThemeStyle: setThemeStyle },
    db: {
      createClass: createClass, myClasses: myClasses, getClass: getClass, getClassByCode: getClassByCode, updateClass: updateClass,
      deleteClass: deleteClass, classMembers: classMembers, addStudents: addStudents,
      resetStudentPassword: resetStudentPassword, setMemberStatus: setMemberStatus,
      removeMember: removeMember, joinClass: joinClass, allMyStudents: allMyStudents,
      createLesson: createLesson, classLessons: classLessons, myLessons: myLessons,
      getLesson: getLesson, getLessonByCode: getLessonByCode, updateLesson: updateLesson,
      deleteLesson: deleteLesson, lessonAttendance: lessonAttendance, setAttendance: setAttendance
    },
    links: { lessonLink: lessonLink, classLink: classLink, lessonInviteText: lessonInviteText, credentialsText: credentialsText, siteBase: siteBase }
  };
})();
