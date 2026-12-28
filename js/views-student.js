/* ============================================================
   views-student.js — student portal
   ============================================================ */
window.EduStudent = (function () {
  var E = window.Edu;
  var db = E.db;

  function head(title, sub) {
    return `<div class="page-head"><div><h1>${E.esc(title)}</h1>${sub ? `<div class="sub">${E.esc(sub)}</div>` : ''}</div></div>`;
  }

  async function myClassesWithTeachers() {
    var classes = await db.myClasses();
    if (!classes.length) return [];
    var ids = classes.map(function (c) { return c.teacher_id; });
    var t = await E.sb.from('edu_profiles').select('id,full_name').in('id', ids);
    var byId = {};
    (t.data || []).forEach(function (p) { byId[p.id] = p.full_name; });
    classes.forEach(function (c) { c.teacher_name = byId[c.teacher_id] || ''; });
    return classes;
  }

  async function home(view) {
    var me = E.state.profile;
    var classes = await myClassesWithTeachers();
    var lessons = await db.myLessons();
    var now = Date.now();
    var upcoming = lessons.filter(function (l) { return l.starts_at && new Date(l.starts_at).getTime() >= now && l.status !== 'canceled'; });
    var byId = {}; classes.forEach(function (c) { byId[c.id] = c; });

    view.innerHTML = head('أهلًا، ' + (me.full_name || ''), 'بوابة الطالب — فصولك وحصصك') +
      `<div class="grid g2" style="margin-bottom:18px">
        <div class="card">
          <div class="card-head"><h3 style="margin:0">حصصي القادمة</h3></div>
          ${upcoming.length ? upcoming.slice(0, 5).map(function (l) {
            return `<div class="list-item">
              <span class="dot ok"></span>
              <div class="grow"><strong>${E.esc(l.title)}</strong>
                <div class="small muted">${E.esc((byId[l.class_id] || {}).name || '')} • ${E.esc(E.fmtDate(l.starts_at) + ' — ' + E.fmtTime(l.starts_at))}</div></div>
              <a class="btn sm" href="#/lesson/${l.id}">فتح</a></div>`;
          }).join('') : `<div class="empty"><div class="big">📅</div><div>لا توجد حصص قادمة.</div></div>`}
        </div>
        <div class="card">
          <div class="card-head"><h3 style="margin:0">فصولي</h3>
            <a class="small" href="#/join">+ انضمام لفصل</a></div>
          ${classes.length ? classes.map(function (c) {
            return `<div class="list-item" style="cursor:pointer" onclick="location.hash='#/class/${c.id}'">
              <span class="dot ok"></span>
              <div class="grow"><strong>${E.esc(c.name)}</strong>
                <div class="small muted">${E.esc(c.teacher_name || '')}</div></div><span>›</span></div>`;
          }).join('') : `<div class="empty"><div class="big">🏫</div><div>لم تنضم لأي فصل بعد.</div>
            <a class="btn sm gold" style="margin-top:10px" href="#/join">الانضمام بكود الفصل</a></div>`}
        </div>
      </div>`;
  }

  async function join(view, code) {
    view.innerHTML = head('الانضمام إلى فصل', 'أدخل كود الفصل الذي أعطاه لك المعلم') +
      `<div class="card" style="max-width:520px">
        <div class="field"><label>كود الفصل</label>
          <input class="input" id="joinCode" placeholder="مثال: AB12CD" value="${E.esc(code || '')}" style="text-transform:uppercase;letter-spacing:2px;text-align:center;font-size:1.2rem;font-weight:800"></div>
        <div class="err-text" id="joinErr" style="margin-bottom:10px"></div>
        <button class="btn gold block" id="joinBtn">انضمام</button>
        <p class="hint" style="margin-top:12px">لو الكود مش معاك، اطلبه من مستر إسماعيل.</p>
      </div>`;

    async function doJoin() {
      var code = document.getElementById('joinCode').value.trim();
      var err = document.getElementById('joinErr');
      var btn = document.getElementById('joinBtn');
      err.textContent = '';
      if (!code) { err.textContent = 'اكتب كود الفصل.'; return; }
      btn.disabled = true; btn.textContent = 'جارٍ الانضمام…';
      try {
        var res = await db.joinClass(code);
        E.toast('تم الانضمام إلى ' + res.name, 'ok');
        location.hash = '#/class/' + res.class_id;
      } catch (e) {
        err.textContent = E.errMsg(e);
      } finally { btn.disabled = false; btn.textContent = 'انضمام'; }
    }
    document.getElementById('joinBtn').onclick = doJoin;
    document.getElementById('joinCode').onkeydown = function (e) { if (e.key === 'Enter') doJoin(); };
    if (code) doJoin();
  }

  async function classDetail(view, id) {
    var c = await db.getClass(id);
    if (!c) { view.innerHTML = '<div class="card">هذا الفصل غير متاح لحسابك.</div>'; return; }
    var lessons = await db.classLessons(id);
    var t = await E.sb.from('edu_profiles').select('full_name').eq('id', c.teacher_id).maybeSingle();
    var teacher = (t.data || {}).full_name || '';
    var now = Date.now();

    view.innerHTML = `<div class="page-head"><div><h1>${E.esc(c.name)}</h1>
        <div class="sub">${E.esc([c.grade, c.subject, c.group_name].filter(Boolean).join(' • '))}${teacher ? ' • المعلم: ' + E.esc(teacher) : ''}</div></div></div>
      <div class="card">
        <div class="card-head"><h3 style="margin:0">الحصص (${lessons.length})</h3></div>
        ${lessons.length ? `<div class="table-wrap"><table>
          <thead><tr><th>الحصة</th><th>الموعد</th><th>المدة</th><th></th></tr></thead>
          <tbody>${lessons.map(function (l) {
            var isFuture = l.starts_at && new Date(l.starts_at).getTime() > now;
            return `<tr><td><strong>${E.esc(l.title)}</strong>
                ${l.notes ? `<div class="small muted">${E.esc(l.notes)}</div>` : ''}</td>
              <td>${E.esc(E.fmtDate(l.starts_at, { day: 'numeric', month: 'short' }))}<div class="small muted">${E.esc(E.fmtTime(l.starts_at))}</div></td>
              <td>${l.duration_min} د</td>
              <td>${isFuture ? '<span class="badge ok">قادمة</span>' : l.status === 'ended' ? '<span class="badge">منتهية</span>' : '<span class="badge warn">لم تبدأ</span>'}
                <a class="btn sm ghost" href="#/lesson/${l.id}" style="margin-inline-start:6px">فتح</a></td></tr>`;
          }).join('')}</tbody></table></div>`
        : `<div class="empty"><div class="big">📅</div><div>لا توجد حصص في هذا الفصل بعد.</div></div>`}
      </div>
      <div id="classLib" style="margin-top:16px"></div>
      <a class="btn ghost" style="margin-top:16px" href="#/home">← رجوع</a>`;
    if (window.EduLib) window.EduLib.render(document.getElementById('classLib'), c.id, false);
  }

  async function lessonDetail(view, idOrCode, codeMaybe) {
    var l = null;
    if (idOrCode === 'code' && codeMaybe) {
      l = await db.getLessonByCode(codeMaybe);
      if (!l) {
        view.innerHTML = '<div class="card"><h3>الحصة غير متاحة</h3>' +
          '<p>كود الحصة غير صحيح، أو أنت غير منضم للفصل الخاص بها. اطلب من المعلم كود الفصل أولًا.</p>' +
          '<a class="btn ghost" href="#/join">الانضمام بكود الفصل</a></div>';
        return;
      }
    } else if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrCode || '')) {
      l = await db.getLessonByCode(String(idOrCode || '').toUpperCase());
    } else {
      l = await db.getLesson(idOrCode);
    }
    if (!l) { view.innerHTML = '<div class="card">الحصة غير متاحة.</div>'; return; }
    var c = await db.getClass(l.class_id);

    view.innerHTML = `<div class="page-head"><div><h1>${E.esc(l.title)}</h1>
        <div class="sub">${E.esc((c || {}).name || '')} • ${E.esc(E.fmtDateTime(l.starts_at))} • ${l.duration_min} دقيقة</div></div></div>
      <div class="card" style="max-width:640px">
        <div class="kv" style="margin-bottom:14px">
          <div class="k">كود الحصة</div><div><span class="code-pill">${E.esc(l.join_code)}</span></div>
          <div class="k">الحالة</div><div>${l.status === 'live' ? 'مباشرة الآن' : l.status === 'ended' ? 'منتهية' : 'لم تبدأ بعد'}</div>
        </div>
        ${l.notes ? `<p>${E.esc(l.notes)}</p>` : ''}
        <div class="row" style="margin-top:6px">
          <a class="btn gold" href="#/room/${l.id}">دخول الحصة</a>
          ${l.recording_url ? `<a class="btn" href="${E.esc(l.recording_url)}" target="_blank" rel="noopener">🎥 مشاهدة تسجيل الحصة</a>` : ''}
          <a class="btn ghost" href="#/class/${l.class_id}">← رجوع للفصل</a>
        </div>
        <div class="note-box" style="margin-top:14px">
          داخل الحصة: تسمع المعلم، وتكتب في الدردشة، وترفع يدك لطلب الكلام — والميكروفون يُفتح بإذن المعلم.
          اسمح للمتصفح باستخدام الميكروفون عند الطلب.
        </div>
      </div>
      <div id="lessonLib" style="margin-top:16px"></div>`;
    if (window.EduLib) window.EduLib.render(document.getElementById('lessonLib'), l.class_id, false, l.id);
  }


  function themePickerHtml() {
    var cur = (E.state.profile && E.state.profile.theme) || 'navy';
    var themes = [
      { id: 'navy', name: 'الكحلي والذهبي', c: ['#0e2344', '#c9a227', '#ffffff'] },
      { id: 'emerald', name: 'الزمردي', c: ['#064e3b', '#f59e0b', '#ffffff'] },
      { id: 'crimson', name: 'الأحمر الملكي', c: ['#7f1d1d', '#fbbf24', '#ffffff'] },
      { id: 'royal', name: 'البنفسجي الملكي', c: ['#4c1d95', '#fbbf24', '#ffffff'] }
    ];
    return `<div class="card" style="margin-top:16px">
      <h3>ألوان المنصة</h3>
      <p class="hint">اختر ألوانك — تُحفظ في حسابك وتظهر على أي جهاز تدخل منه.</p>
      <div class="theme-grid" id="themeGrid">
        ${themes.map(function (t) {
          return `<div class="theme-card ${cur === t.id ? 'active' : ''}" data-theme-id="${t.id}">
            <div class="theme-swatch">${t.c.map(function (c) { return `<span style="background:${c}"></span>`; }).join('')}</div>
            <div class="theme-name">${t.name}</div>
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }

  function bindThemePicker(root) {
    E.$$('[data-theme-id]', root).forEach(function (el) {
      el.onclick = async function () {
        var id = el.getAttribute('data-theme-id');
        await E.auth.setThemeStyle(id);
        E.$$('[data-theme-id]', root).forEach(function (x) { x.classList.toggle('active', x === el); });
        E.toast('تم تغيير الألوان', 'ok', 1800);
      };
    });
  }

  async function settings(view) {
    var me = E.state.profile;
    view.innerHTML = head('حسابي', 'بياناتك وكلمة المرور') +
      `<div class="grid g2">
        <div class="card">
          <h3>بياناتي</h3>
          <div class="field"><label>الاسم</label><input class="input" id="pName" value="${E.esc(me.full_name || '')}"></div>
          <div class="field"><label>الهاتف</label><input class="input" id="pPhone" value="${E.esc(me.phone || '')}"></div>
          <div class="field"><label>كود الدخول</label><input class="input" value="${E.esc(me.login_code || '—')}" disabled></div>
          <button class="btn gold" id="saveProfile">حفظ</button>
        </div>
        <div class="card">
          <h3>كلمة المرور</h3>
          <div class="field"><label>كلمة المرور الجديدة</label><input class="input" id="pPw" type="password" minlength="6"></div>
          <button class="btn" id="savePw">تغيير كلمة المرور</button>
        </div>
      </div>
      ${themePickerHtml()}`;
    bindThemePicker(view);
    document.getElementById('saveProfile').onclick = async function () {
      try {
        await E.auth.updateProfile({
          full_name: document.getElementById('pName').value.trim(),
          phone: document.getElementById('pPhone').value.trim() || null
        });
        E.toast('تم حفظ البيانات', 'ok');
        window.EduApp.route();
      } catch (e) { E.toast(E.errMsg(e), 'bad'); }
    };
    document.getElementById('savePw').onclick = async function () {
      var pw = document.getElementById('pPw').value;
      if (pw.length < 6) { E.toast('كلمة المرور قصيرة', 'bad'); return; }
      try {
        await E.auth.changePassword(pw);
        document.getElementById('pPw').value = '';
        E.toast('تم تغيير كلمة المرور', 'ok');
      } catch (e) { E.toast(E.errMsg(e), 'bad'); }
    };
  }

  return { home: home, join: join, classDetail: classDetail, lessonDetail: lessonDetail, settings: settings };
})();
