/* ============================================================
   views-teacher.js — teacher dashboard & management screens
   ============================================================ */
window.EduTeacher = (function () {
  var E = window.Edu;
  var db = E.db;

  var GRADES = ['الأول الابتدائي', 'الثاني الابتدائي', 'الثالث الابتدائي', 'الرابع الابتدائي',
    'الخامس الابتدائي', 'السادس الابتدائي', 'الأول الإعدادي', 'الثاني الإعدادي', 'الثالث الإعدادي',
    'الأول الثانوي', 'الثاني الثانوي', 'الثالث الثانوي'];

  function head(title, sub, actions) {
    return `<div class="page-head"><div><h1>${E.esc(title)}</h1>${sub ? `<div class="sub">${E.esc(sub)}</div>` : ''}</div>
      <div class="row">${actions || ''}</div></div>`;
  }
  function stat(k, v, icon) {
    return `<div class="stat"><div class="i">${icon || ''}</div><div class="k">${E.esc(k)}</div><div class="v">${E.esc(String(v))}</div></div>`;
  }
  function lessonStatusBadge(l) {
    if (l.status === 'live') return '<span class="badge bad">مباشرة الآن</span>';
    if (l.status === 'ended') return '<span class="badge">منتهية</span>';
    if (l.status === 'canceled') return '<span class="badge bad">ملغاة</span>';
    if (l.starts_at && new Date(l.starts_at) > new Date()) return '<span class="badge ok">قادمة</span>';
    return '<span class="badge warn">لم تبدأ بعد</span>';
  }

  /* ==================== DASHBOARD ==================== */
  async function dashboard(view) {
    var me = E.state.profile;
    var classes = await db.myClasses();
    var lessons = await db.myLessons();
    var students = await db.allMyStudents();
    var now = Date.now();
    var upcoming = lessons.filter(function (l) { return l.starts_at && new Date(l.starts_at).getTime() > now && l.status !== 'canceled'; });
    var past = lessons.filter(function (l) { return l.status === 'ended' || (l.starts_at && new Date(l.starts_at).getTime() < now); });
    var next = upcoming[0];
    var byId = {};
    classes.forEach(function (c) { byId[c.id] = c; });

    view.innerHTML = head('أهلًا، ' + (me.full_name || ''), 'لوحة المعلم — ملخص سريع لعملك على المنصة',
      `<a class="btn gold" href="#/classes">إدارة الفصول</a>`) +
      `<div class="grid g4" style="margin-bottom:18px">
        ${stat('الفصول', classes.length, '🏫')}
        ${stat('الطلاب', students.length, '🧑‍🎓')}
        ${stat('حصص قادمة', upcoming.length, '📅')}
        ${stat('حصص منتهية', past.length, '✅')}
      </div>` +
      `<div class="grid g2">
        <div class="card">
          <div class="card-head"><h3>الحصة القادمة</h3>${next ? lessonStatusBadge(next) : ''}</div>
          ${next ? `
            <div class="kv" style="margin-bottom:12px">
              <div class="k">الحصة</div><div>${E.esc(next.title)}</div>
              <div class="k">الفصل</div><div>${E.esc((byId[next.class_id] || {}).name || '—')}</div>
              <div class="k">الموعد</div><div>${E.esc(E.weekday(next.starts_at) + ' ' + E.fmtDate(next.starts_at) + ' — ' + E.fmtTime(next.starts_at))}</div>
              <div class="k">المدة</div><div>${next.duration_min} دقيقة</div>
              <div class="k">كود الحصة</div><div><span class="code-pill">${E.esc(next.join_code)}</span></div>
            </div>
            <div class="row">
              <a class="btn sm" href="#/lesson/${next.id}">تفاصيل الحصة</a>
              <button class="btn sm ghost" data-copy-link="${E.esc(next.join_code)}">نسخ رابط الدعوة</button>
              <button class="btn sm wa" data-wa-lesson="${next.id}">دعوة واتساب</button>
            </div>`
          : `<div class="empty"><div class="big">📅</div><div>لا توجد حصص قادمة.</div>
             <div class="small muted" style="margin-top:6px">ابدأ بإنشاء فصل ثم أضف حصة من داخل الفصل.</div>
             <a class="btn sm ghost" style="margin-top:12px" href="#/classes">الفصول</a></div>`}
        </div>
        <div class="card">
          <div class="card-head"><h3>آخر الفصول</h3><a class="small" href="#/classes">عرض الكل</a></div>
          ${classes.length ? classes.slice(0, 4).map(function (c) {
            var n = students.filter(function (s) { return s.class_id === c.id; }).length;
            return `<div class="list-item" style="cursor:pointer" onclick="location.hash='#/class/${c.id}'">
              <span class="dot ${c.is_open ? 'ok' : 'warn'}"></span>
              <div class="grow"><strong>${E.esc(c.name)}</strong>
                <div class="small muted">${E.esc(c.grade || '')} • ${n} ${n === 1 ? 'طالب' : 'طلاب'} • كود <span class="code-pill">${E.esc(c.join_code)}</span></div></div>
              <span>›</span></div>`;
          }).join('') : `<div class="empty"><div class="big">🏫</div><div>لا توجد فصول بعد.</div>
            <button class="btn sm gold" style="margin-top:10px" onclick="location.hash='#/classes'">إنشاء أول فصل</button></div>`}
        </div>
      </div>`;

    E.$$('[data-copy-link]', view).forEach(function (b) {
      b.onclick = function () { E.copy(E.links.lessonLink(b.getAttribute('data-copy-link')), 'تم نسخ رابط الدعوة'); };
    });
    var waBtn = E.$('[data-wa-lesson]', view);
    if (waBtn) waBtn.onclick = function () { shareLessonWhatsApp(next, byId[next.class_id]); };
  }

  /* ==================== CLASSES ==================== */
  async function classes(view) {
    var list = await db.myClasses();
    var all = await db.allMyStudents();
    view.innerHTML = head('الفصول الدراسية', 'أنشئ فصلًا لكل صف ومادة ومجموعة، ولكل فصل كود انضمام خاص',
      `<button class="btn gold" id="newClassBtn">+ فصل جديد</button>`) +
      (list.length ? `<div class="grid g3">` + list.map(function (c) {
        var n = all.filter(function (s) { return s.class_id === c.id; }).length;
        return `<div class="card class-card" onclick="location.hash='#/class/${c.id}'">
          <div class="card-head"><h3 style="margin:0">${E.esc(c.name)}</h3>
            ${c.is_open ? '<span class="badge ok">مفتوح</span>' : '<span class="badge warn">مغلق</span>'}</div>
          <div class="small muted">${E.esc([c.grade, c.subject, c.group_name].filter(Boolean).join(' • '))}</div>
          <div class="row" style="margin-top:12px">
            <span class="badge gold">كود: <span class="code-pill">${E.esc(c.join_code)}</span></span>
            <span class="badge">${n} ${n === 1 ? 'طالب' : 'طلاب'}</span>
          </div>
        </div>`;
      }).join('') + `</div>`
        : `<div class="card"><div class="empty"><div class="big">🏫</div>
            <div>لا توجد فصول بعد. أنشئ أول فصل لتبدأ.</div></div></div>`);

    document.getElementById('newClassBtn').onclick = function () { newClassModal(); };
  }

  function newClassModal() {
    var m = E.modal({
      title: 'فصل جديد',
      body: `<div class="field"><label>اسم الفصل</label>
          <input class="input" id="cName" placeholder="مثال: سادس 1 — إنجليزي — مجموعة أ" required></div>
        <div class="grid g2" style="gap:12px">
          <div class="field"><label>الصف الدراسي</label><select class="input" id="cGrade">
            <option value="">— اختر —</option>${GRADES.map(function (g) { return `<option>${g}</option>`; }).join('')}
          </select></div>
          <div class="field"><label>المادة</label><input class="input" id="cSubject" value="English"></div>
        </div>
        <div class="field"><label>المجموعة (اختياري)</label><input class="input" id="cGroup" placeholder="مجموعة أ / مجموعة السبت"></div>
        <div class="field"><label>ملاحظات (اختياري)</label><textarea class="input" id="cNotes"></textarea></div>
        <div class="err-text" id="cErr"></div>`,
      actions: [
        {
          label: 'إنشاء الفصل', cls: 'gold', keepOpen: true, onClick: async function (close, box) {
            var name = box.querySelector('#cName').value.trim();
            var err = box.querySelector('#cErr');
            if (!name) { err.textContent = 'اسم الفصل مطلوب.'; return false; }
            var btn = box.querySelector('.actions .btn.gold'); btn.disabled = true; btn.textContent = 'جارٍ الإنشاء…';
            try {
              var c = await db.createClass({
                name: name,
                grade: box.querySelector('#cGrade').value,
                subject: box.querySelector('#cSubject').value,
                group: box.querySelector('#cGroup').value,
                notes: box.querySelector('#cNotes').value
              });
              close();
              E.toast('تم إنشاء الفصل — كود الانضمام: ' + c.join_code, 'ok', 5000);
              location.hash = '#/class/' + c.id;
            } catch (e) {
              err.textContent = E.errMsg(e);
              btn.disabled = false; btn.textContent = 'إنشاء الفصل';
            }
          }
        },
        { label: 'إلغاء', cls: 'ghost' }
      ]
    });
  }

  /* ==================== CLASS DETAIL ==================== */
  async function classDetail(view, id, tab) {
    if (id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      var byCode = await db.getClassByCode(id);
      if (byCode) { location.replace('#/class/' + byCode.id); return; }
      view.innerHTML = '<div class="card"><h3>الفصل غير موجود</h3><p>الكود غير صحيح أو الفصل مش من فصولك.</p>' +
        '<a class="btn ghost" href="#/classes">← كل الفصول</a></div>';
      return;
    }
    var c = await db.getClass(id);
    if (!c) { view.innerHTML = '<div class="card">الفصل غير موجود.</div>'; return; }
    var members = await db.classMembers(id);
    var lessons = await db.classLessons(id);
    tab = tab || 'students';
    var openLessons = lessons.filter(function (l) { return l.status !== 'ended'; }).length;

    view.innerHTML = `<div class="page-head">
        <div><h1>${E.esc(c.name)}</h1>
          <div class="sub">${E.esc([c.grade, c.subject, c.group_name].filter(Boolean).join(' • '))}</div></div>
        <div class="row">
          <a class="btn sm gold" href="#/exams/${c.id}">اختبارات الفصل</a>
          <button class="btn sm ghost" id="copyClassLink">نسخ رابط الانضمام</button>
          <button class="btn sm" id="copyClassCode">كود: ${E.esc(c.join_code)}</button>
        </div>
      </div>
      <div class="grid g4" style="margin-bottom:18px">
        ${stat('الطلاب', members.length, '🧑‍🎓')}
        ${stat('الحصص', lessons.length, '📅')}
        ${stat('حصص غير منتهية', openLessons, '⏳')}
        ${stat('حالة الفصل', c.is_open ? 'مفتوح' : 'مغلق', c.is_open ? '🔓' : '🔒')}
      </div>
      <div class="tabbar">
        <button data-tab="students" class="${tab === 'students' ? 'active' : ''}">الطلاب</button>
        <button data-tab="lessons" class="${tab === 'lessons' ? 'active' : ''}">الحصص</button>
        <button data-tab="library" class="${tab === 'library' ? 'active' : ''}">المكتبة</button>
        <button data-tab="settings" class="${tab === 'settings' ? 'active' : ''}">إعدادات الفصل</button>
      </div>
      <div id="tabBody"></div>`;

    document.getElementById('copyClassLink').onclick = function () { E.copy(E.links.classLink(c.join_code), 'تم نسخ رابط الانضمام'); };
    document.getElementById('copyClassCode').onclick = function () { E.copy(c.join_code, 'تم نسخ كود الفصل'); };
    E.$$('[data-tab]', view).forEach(function (b) {
      b.onclick = function () {
        E.$$('[data-tab]', view).forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        renderTab(b.getAttribute('data-tab'));
      };
    });

    var body = document.getElementById('tabBody');
    function renderTab(t) {
      if (t === 'students') return renderStudents(body, c, members);
      if (t === 'lessons') return renderLessons(body, c, lessons);
      if (t === 'library') return window.EduLib.render(body, c.id, true);
      return renderClassSettings(body, c);
    }
    renderTab(tab);
  }

  function renderStudents(body, c, members) {
    body.innerHTML = `<div class="card">
      <div class="card-head">
        <h3 style="margin:0">طلاب الفصل (${members.length})</h3>
        <div class="row">
          <button class="btn sm gold" id="addStu">+ إضافة طلاب</button>
          <button class="btn sm ghost" id="importStu">استيراد Excel / CSV</button>
          <button class="btn sm ghost" id="copyCreds" ${members.length ? '' : 'disabled'}>نسخ بيانات الدخول</button>
        </div>
      </div>
      <div class="note-box" style="margin-bottom:14px">
        كل طالب له كود دخول وكلمة مرور خاصة به. سلّمها له عبر واتساب، ويدخل بها من صفحة «دخول الطالب». كلمة المرور تظهر مرة واحدة عند الإنشاء — ولو ضاعت استخدم «كلمة مرور جديدة».
      </div>
      ${members.length ? `<div class="table-wrap"><table>
        <thead><tr><th>الاسم</th><th>كود الدخول</th><th>الهاتف</th><th>الحالة</th><th>إجراءات</th></tr></thead>
        <tbody>${members.map(function (s) {
          return `<tr>
            <td><strong>${E.esc(s.full_name)}</strong></td>
            <td><span class="code-pill">${E.esc(s.login_code || '—')}</span></td>
            <td>${E.esc(s.phone || '—')}</td>
            <td>${s.status === 'active' ? '<span class="badge ok">نشط</span>' :
              s.status === 'blocked' ? '<span class="badge bad">محظور</span>' : '<span class="badge warn">مُزال</span>'}</td>
            <td><div class="row">
              <button class="btn sm ghost" data-act="reset" data-id="${s.id}" data-name="${E.esc(s.full_name)}">كلمة مرور جديدة</button>
              <button class="btn sm ghost" data-act="${s.status === 'blocked' ? 'unblock' : 'block'}" data-id="${s.id}">
                ${s.status === 'blocked' ? 'إلغاء الحظر' : 'حظر'}</button>
              <button class="btn sm danger" data-act="remove" data-id="${s.id}" data-name="${E.esc(s.full_name)}">حذف</button>
            </div></td>
          </tr>`;
        }).join('')}</tbody></table></div>`
        : `<div class="empty"><div class="big">🧑‍🎓</div><div>لا يوجد طلاب في هذا الفصل بعد.</div></div>`}
    </div>`;

    document.getElementById('addStu').onclick = function () { addStudentsModal(c, members); };
    document.getElementById('importStu').onclick = function () { importStudentsModal(c, members); };
    var cc = document.getElementById('copyCreds');
    if (cc) cc.onclick = function () {
      var txt = members.map(function (s) {
        return `${s.full_name} — كود: ${s.login_code || '—'}`;
      }).join('\n') + `\n\nرابط المنصة: ${E.links.siteBase()}app.html`;
      E.copy(txt, 'تم نسخ أسماء الطلاب وأكوادهم');
    };

    E.$$('[data-act]', body).forEach(function (b) {
      b.onclick = async function () {
        var act = b.getAttribute('data-act'), sid = b.getAttribute('data-id');
        try {
          if (act === 'reset') {
            var ok = await E.confirm('كلمة مرور جديدة', 'سيتم إنشاء كلمة مرور جديدة للطالب «' + (b.getAttribute('data-name') || '') + '» وعرضها لك مرة واحدة.', 'إنشاء');
            if (!ok) return;
            var pw = await db.resetStudentPassword(sid);
            E.modal({
              title: 'كلمة المرور الجديدة',
              body: `<p>الطالب: <strong>${E.esc(b.getAttribute('data-name') || '')}</strong></p>
                     <p>كلمة المرور: <span class="code-pill" id="newPw">${E.esc(pw)}</span></p>
                     <p class="hint">انسخها الآن — لن تُعرض مرة أخرى.</p>`,
              actions: [
                { label: 'نسخ', cls: 'gold', onClick: function () { E.copy(pw, 'تم نسخ كلمة المرور'); } },
                { label: 'إغلاق', cls: 'ghost' }
              ]
            });
          } else if (act === 'block' || act === 'unblock') {
            await db.setMemberStatus(c.id, sid, act === 'block' ? 'blocked' : 'active');
            E.toast('تم تحديث حالة الطالب', 'ok');
            window.EduApp.route();
          } else if (act === 'remove') {
            var ok2 = await E.confirm('حذف من الفصل', 'سيُزال الطالب «' + (b.getAttribute('data-name') || '') + '» من هذا الفصل. حسابه يبقى موجودًا.', 'حذف');
            if (!ok2) return;
            await db.removeMember(c.id, sid);
            E.toast('تم حذف الطالب من الفصل', 'ok');
            window.EduApp.route();
          }
        } catch (e) { E.toast(E.errMsg(e), 'bad'); }
      };
    });
  }

  function addStudentsModal(c, members) {
    var m = E.modal({
      title: 'إضافة طلاب إلى ' + c.name,
      wide: true,
      body: `<p class="hint">اكتب كل طالب في سطر: <strong>الاسم</strong> أو <strong>الاسم، رقم الهاتف</strong>.
              سيُنشأ لكل طالب كود دخول وكلمة مرور تلقائيًا.</p>
        <div class="field"><label>الطلاب</label>
          <textarea class="input" id="bulk" style="min-height:170px" placeholder="أحمد محمد، 01012345678&#10;سارة علي"></textarea></div>
        <div class="err-text" id="bulkErr"></div>
        <div id="bulkResult"></div>`,
      actions: [
        {
          label: 'إضافة', cls: 'gold', keepOpen: true, onClick: async function (close, box) {
            var lines = box.querySelector('#bulk').value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
            var err = box.querySelector('#bulkErr');
            if (!lines.length) { err.textContent = 'اكتب اسمًا واحدًا على الأقل.'; return false; }
            var rows = lines.map(function (l) {
              var parts = l.split(/[,;،؛\t]+/).map(function (x) { return x.trim(); });
              return { name: parts[0], phone: parts[1] || null };
            });
            var btn = box.querySelector('.actions .btn.gold');
            btn.disabled = true; btn.textContent = 'جارٍ الإضافة…';
            try {
              var res = await db.addStudents(c.id, rows);
              var ok = res.filter(function (r) { return !r.error; });
              var bad = res.filter(function (r) { return r.error; });
              box.querySelector('#bulkResult').innerHTML =
                `<div class="note-box" style="margin-top:8px">
                  تم إنشاء ${ok.length} حساب${bad.length ? ' — وفشل ' + bad.length : ''}.
                 </div>
                 ${ok.length ? `<div class="table-wrap" style="margin-top:10px"><table>
                    <thead><tr><th>الاسم</th><th>كود الدخول</th><th>كلمة المرور</th></tr></thead>
                    <tbody>${ok.map(function (r) {
                      return `<tr><td>${E.esc(r.name)}</td><td><span class="code-pill">${E.esc(r.login_code)}</span></td>
                        <td><span class="code-pill">${E.esc(r.password)}</span></td></tr>`;
                    }).join('')}</tbody></table></div>
                    <button class="btn sm ghost" id="copyNewCreds" style="margin-top:10px">نسخ بيانات الدخول</button>` : ''}
                 ${bad.length ? `<div class="err-text" style="margin-top:8px">${bad.map(function (r) { return E.esc(r.name + ': ' + r.error); }).join('<br>')}</div>` : ''}`;
              box.querySelector('#bulk').value = '';
              var cb = box.querySelector('#copyNewCreds');
              if (cb) cb.onclick = function () {
                E.copy(ok.map(function (r) {
                  return `${r.name}\nكود الدخول: ${r.login_code}\nكلمة المرور: ${r.password}\n${E.links.siteBase()}app.html`;
                }).join('\n\n'), 'تم نسخ بيانات الدخول');
              };
              E.toast('تم إنشاء ' + ok.length + ' حساب', 'ok');
              var rowsNow = await db.classMembers(c.id);
              renderStudents(document.getElementById('tabBody'), c, rowsNow);
            } catch (e) {
              err.textContent = E.errMsg(e);
            } finally {
              btn.disabled = false; btn.textContent = 'إضافة';
            }
          }
        },
        { label: 'إغلاق', cls: 'ghost' }
      ]
    });
  }

  function parseCSV(text) {
    var rows = [];
    text.split(/\r?\n/).forEach(function (line) {
      if (!line.trim()) return;
      var cells = line.split(/[,;،؛\t]/).map(function (c) { return c.replace(/^"|"$/g, '').trim(); });
      rows.push(cells);
    });
    return rows;
  }

  function importStudentsModal(c, members) {
    E.modal({
      title: 'استيراد طلاب من ملف',
      wide: true,
      body: `<p class="hint">ملف Excel (xlsx) أو CSV. أول عمود = الاسم، والثاني (اختياري) = رقم الهاتف.
              لو الملف فيه صف عناوين مثل «الاسم / الهاتف» سيُتجاهل تلقائيًا.</p>
        <div class="field"><input type="file" id="fileIn" class="input" accept=".csv,.xlsx,.xls,text/csv"></div>
        <div id="impOut"></div>`,
      actions: [
        {
          label: 'استيراد', cls: 'gold', keepOpen: true, onClick: async function (close, box) {
            var f = box.querySelector('#fileIn').files[0];
            var out = box.querySelector('#impOut');
            if (!f) { out.innerHTML = '<div class="err-text">اختر ملفًا أولًا.</div>'; return false; }
            var btn = box.querySelector('.actions .btn.gold');
            btn.disabled = true; btn.textContent = 'جارٍ القراءة…';
            try {
              var rows = [];
              var isXlsx = /\.(xlsx|xls)$/i.test(f.name);
              if (isXlsx) {
                var buf = await f.arrayBuffer();
                var wb = window.XLSX.read(buf, { type: 'array' });
                var ws = wb.Sheets[wb.SheetNames[0]];
                var json = window.XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });
                rows = json.map(function (r) { return [String(r[0] || '').trim(), String(r[1] || '').trim()]; });
              } else {
                rows = parseCSV(await f.text());
              }
              rows = rows.filter(function (r) { return r[0] && !/^(الاسم|name|اسم الطالب)$/i.test(r[0]); });
              if (!rows.length) { out.innerHTML = '<div class="err-text">لم أجد أسماء في الملف.</div>'; return false; }
              out.innerHTML = `<div class="note-box">قرأت ${rows.length} صفًا — جارٍ إنشاء الحسابات…</div>`;
              var res = await db.addStudents(c.id, rows.map(function (r) { return { name: r[0], phone: r[1] || null }; }));
              var ok = res.filter(function (x) { return !x.error; });
              var bad = res.filter(function (x) { return x.error; });
              out.innerHTML = `<div class="note-box">تم إنشاء ${ok.length} حساب${bad.length ? ' — فشل ' + bad.length : ''}.</div>
                ${ok.length ? `<div class="table-wrap" style="margin-top:10px;max-height:320px;overflow:auto"><table>
                  <thead><tr><th>الاسم</th><th>كود الدخول</th><th>كلمة المرور</th></tr></thead>
                  <tbody>${ok.map(function (r) {
                    return `<tr><td>${E.esc(r.name)}</td><td><span class="code-pill">${E.esc(r.login_code)}</span></td>
                      <td><span class="code-pill">${E.esc(r.password)}</span></td></tr>`;
                  }).join('')}</tbody></table></div>
                  <button class="btn sm ghost" id="copyImp" style="margin-top:10px">نسخ كل بيانات الدخول</button>` : ''}
                ${bad.length ? `<div class="err-text" style="margin-top:8px">${bad.map(function (r) { return E.esc(r.name + ': ' + r.error); }).join('<br>')}</div>` : ''}`;
              var cb = out.querySelector('#copyImp');
              if (cb) cb.onclick = function () {
                E.copy(ok.map(function (r) {
                  return `${r.name}\nكود الدخول: ${r.login_code}\nكلمة المرور: ${r.password}\n${E.links.siteBase()}app.html`;
                }).join('\n\n'), 'تم النسخ');
              };
              E.toast('تم إنشاء ' + ok.length + ' حساب', 'ok');
              var rowsNow = await db.classMembers(c.id);
              renderStudents(document.getElementById('tabBody'), c, rowsNow);
            } catch (e) {
              out.innerHTML = '<div class="err-text">' + E.esc(E.errMsg(e)) + '</div>';
            } finally {
              btn.disabled = false; btn.textContent = 'استيراد';
            }
          }
        },
        { label: 'إغلاق', cls: 'ghost' }
      ]
    });
  }

  function renderLessons(body, c, lessons) {
    body.innerHTML = `<div class="card">
      <div class="card-head"><h3 style="margin:0">حصص الفصل (${lessons.length})</h3>
        <button class="btn sm gold" id="newLesson">+ حصة جديدة</button></div>
      ${lessons.length ? `<div class="table-wrap"><table>
        <thead><tr><th>الحصة</th><th>النوع</th><th>الموعد</th><th>المدة</th><th>كود</th><th>الحالة</th><th>إجراءات</th></tr></thead>
        <tbody>${lessons.map(function (l) {
          return `<tr>
            <td><strong>${E.esc(l.title)}</strong></td>
            <td>${l.kind === 'live' ? 'مباشرة' : 'مسجلة'}</td>
            <td>${l.starts_at ? E.esc(E.fmtDate(l.starts_at, { day: 'numeric', month: 'short' }) + ' — ' + E.fmtTime(l.starts_at)) : '—'}</td>
            <td>${l.duration_min} د</td>
            <td><span class="code-pill">${E.esc(l.join_code)}</span></td>
            <td>${lessonStatusBadge(l)}</td>
            <td><div class="row">
              <a class="btn sm" href="#/lesson/${l.id}">فتح</a>
              <button class="btn sm ghost" data-copy="${E.esc(l.join_code)}">رابط</button>
              <button class="btn sm wa" data-wa="${l.id}">واتساب</button>
            </div></td>
          </tr>`;
        }).join('')}</tbody></table></div>`
        : `<div class="empty"><div class="big">📅</div><div>لا توجد حصص لهذا الفصل.</div></div>`}
    </div>`;

    document.getElementById('newLesson').onclick = function () { newLessonModal(c, lessons); };
    E.$$('[data-copy]', body).forEach(function (b) {
      b.onclick = function () { E.copy(E.links.lessonLink(b.getAttribute('data-copy')), 'تم نسخ رابط الحصة'); };
    });
    E.$$('[data-wa]', body).forEach(function (b) {
      b.onclick = function () {
        var l = lessons.filter(function (x) { return x.id === b.getAttribute('data-wa'); })[0];
        if (l) shareLessonWhatsApp(l, c);
      };
    });
  }

  function newLessonModal(c, lessons) {
    var d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1);
    E.modal({
      title: 'حصة جديدة — ' + c.name,
      body: `<div class="field"><label>عنوان الحصة</label>
          <input class="input" id="lTitle" placeholder="مثال: Present Perfect — شرح وتدريبات" required></div>
        <div class="grid g2" style="gap:12px">
          <div class="field"><label>النوع</label><select class="input" id="lKind">
            <option value="live">حصة مباشرة</option><option value="recorded">درس مسجل</option></select></div>
          <div class="field"><label>المدة (دقيقة)</label><input class="input" id="lDur" type="number" min="5" max="480" value="60"></div>
        </div>
        <div class="field"><label>الموعد</label><input class="input" id="lStart" type="datetime-local" value="${E.toLocalInput(d)}"></div>
        <div class="field"><label>ملاحظات للطلاب (اختياري)</label><textarea class="input" id="lNotes"></textarea></div>
        <div class="err-text" id="lErr"></div>`,
      actions: [
        {
          label: 'إنشاء الحصة', cls: 'gold', keepOpen: true, onClick: async function (close, box) {
            var title = box.querySelector('#lTitle').value.trim();
            var err = box.querySelector('#lErr');
            if (!title) { err.textContent = 'عنوان الحصة مطلوب.'; return false; }
            var startVal = box.querySelector('#lStart').value;
            var btn = box.querySelector('.actions .btn.gold');
            btn.disabled = true; btn.textContent = 'جارٍ الإنشاء…';
            try {
              var l = await db.createLesson({
                class_id: c.id, title: title,
                kind: box.querySelector('#lKind').value,
                starts_at: startVal ? new Date(startVal).toISOString() : null,
                duration_min: parseInt(box.querySelector('#lDur').value, 10) || 60,
                notes: box.querySelector('#lNotes').value
              });
              close();
              E.toast('تم إنشاء الحصة — كود: ' + l.join_code, 'ok', 5000);
              window.EduApp.route();
            } catch (e) {
              err.textContent = E.errMsg(e);
              btn.disabled = false; btn.textContent = 'إنشاء الحصة';
            }
          }
        },
        { label: 'إلغاء', cls: 'ghost' }
      ]
    });
  }

  function renderClassSettings(body, c) {
    body.innerHTML = `<div class="card" style="max-width:720px">
      <h3>إعدادات الفصل</h3>
      <div class="field"><label>اسم الفصل</label><input class="input" id="sName" value="${E.esc(c.name)}"></div>
      <div class="grid g2" style="gap:12px">
        <div class="field"><label>الصف</label><select class="input" id="sGrade">
          <option value="">—</option>${GRADES.map(function (g) { return `<option ${g === c.grade ? 'selected' : ''}>${g}</option>`; }).join('')}
        </select></div>
        <div class="field"><label>المادة</label><input class="input" id="sSubject" value="${E.esc(c.subject || '')}"></div>
      </div>
      <div class="field"><label>المجموعة</label><input class="input" id="sGroup" value="${E.esc(c.group_name || '')}"></div>
      <div class="field"><label>دخول طلاب جدد</label>
        <select class="input" id="sOpen">
          <option value="true" ${c.is_open ? 'selected' : ''}>مفتوح — يمكن للطلاب الانضمام بالكود</option>
          <option value="false" ${!c.is_open ? 'selected' : ''}>مغلق — لا يقبل طلابًا جدد</option>
        </select></div>
      <div class="field"><label>الدردشة داخل الحصة</label>
        <select class="input" id="sChat">
          <option value="all" ${c.chat_mode === 'all' ? 'selected' : ''}>الجميع</option>
          <option value="teacher_only" ${c.chat_mode === 'teacher_only' ? 'selected' : ''}>المعلم فقط</option>
          <option value="off" ${c.chat_mode === 'off' ? 'selected' : ''}>مغلقة</option>
        </select>
        <div class="hint">تُطبَّق عند تشغيل الفصل المباشر (المرحلة ٣).</div></div>
      <div class="field"><label>السماح للطلاب بفتح الميكروفون</label>
        <select class="input" id="sMic">
          <option value="false" ${!c.allow_student_mic ? 'selected' : ''}>بإذن المعلم فقط</option>
          <option value="true" ${c.allow_student_mic ? 'selected' : ''}>مسموح</option>
        </select></div>
      <div class="row" style="margin-top:16px">
        <button class="btn gold" id="saveSettings">حفظ التغييرات</button>
        <button class="btn danger" id="delClass">حذف الفصل</button>
      </div>
      <div class="err-text" id="setErr" style="margin-top:8px"></div>
    </div>`;

    document.getElementById('saveSettings').onclick = async function () {
      var err = document.getElementById('setErr');
      err.textContent = '';
      try {
        await db.updateClass(c.id, {
          name: document.getElementById('sName').value.trim() || c.name,
          grade: document.getElementById('sGrade').value || null,
          subject: document.getElementById('sSubject').value,
          group_name: document.getElementById('sGroup').value || null,
          is_open: document.getElementById('sOpen').value === 'true',
          chat_mode: document.getElementById('sChat').value,
          allow_student_mic: document.getElementById('sMic').value === 'true'
        });
        E.toast('تم حفظ إعدادات الفصل', 'ok');
        window.EduApp.route();
      } catch (e) { err.textContent = E.errMsg(e); }
    };
    document.getElementById('delClass').onclick = async function () {
      var ok = await E.confirm('حذف الفصل', 'سيُحذف الفصل «' + c.name + '» مع حصصه وارتباط الطلاب به. حسابات الطلاب تبقى موجودة.', 'حذف نهائي');
      if (!ok) return;
      try {
        await db.deleteClass(c.id);
        E.toast('تم حذف الفصل', 'ok');
        location.hash = '#/classes';
      } catch (e) { E.toast(E.errMsg(e), 'bad'); }
    };
  }

  /* ==================== ALL LESSONS ==================== */
  async function lessons(view) {
    var list = await db.myLessons();
    var classes = await db.myClasses();
    var byId = {}; classes.forEach(function (c) { byId[c.id] = c; });
    var now = Date.now();
    var upcoming = list.filter(function (l) { return l.starts_at && new Date(l.starts_at).getTime() >= now && l.status !== 'canceled'; });
    var past = list.filter(function (l) { return !(l.starts_at && new Date(l.starts_at).getTime() >= now) || l.status === 'ended'; });

    function row(l) {
      var c = byId[l.class_id] || {};
      return `<tr>
        <td><strong>${E.esc(l.title)}</strong><div class="small muted">${E.esc(c.name || '')}</div></td>
        <td>${E.esc(E.fmtDate(l.starts_at, { day: 'numeric', month: 'short' }))}<div class="small muted">${E.esc(E.fmtTime(l.starts_at))}</div></td>
        <td>${l.duration_min} د</td>
        <td><span class="code-pill">${E.esc(l.join_code)}</span></td>
        <td>${lessonStatusBadge(l)}</td>
        <td><div class="row"><a class="btn sm" href="#/lesson/${l.id}">فتح</a>
          <button class="btn sm ghost" data-copy="${E.esc(l.join_code)}">رابط</button>
          <button class="btn sm wa" data-wa="${l.id}">واتساب</button></div></td></tr>`;
    }

    view.innerHTML = head('الحصص', 'كل حصصك عبر الفصول — دعوة الطلاب بالرابط أو واتساب',
      `<a class="btn ghost" href="#/classes">إدارة الفصول</a>`) +
      `<div class="card" style="margin-bottom:18px">
        <div class="card-head"><h3 style="margin:0">حصص قادمة (${upcoming.length})</h3></div>
        ${upcoming.length ? `<div class="table-wrap"><table><thead><tr><th>الحصة</th><th>الموعد</th><th>المدة</th><th>كود</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${upcoming.map(row).join('')}</tbody></table></div>`
        : `<div class="empty"><div class="big">📅</div><div>لا توجد حصص قادمة. أنشئ حصة من داخل الفصل.</div></div>`}
      </div>
      <div class="card">
        <div class="card-head"><h3 style="margin:0">حصص سابقة (${past.length})</h3></div>
        ${past.length ? `<div class="table-wrap"><table><thead><tr><th>الحصة</th><th>الموعد</th><th>المدة</th><th>كود</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${past.map(row).join('')}</tbody></table></div>`
        : `<div class="empty"><div class="big">🗂️</div><div>لا توجد حصص سابقة.</div></div>`}
      </div>`;

    E.$$('[data-copy]', view).forEach(function (b) {
      b.onclick = function () { E.copy(E.links.lessonLink(b.getAttribute('data-copy')), 'تم نسخ رابط الحصة'); };
    });
    E.$$('[data-wa]', view).forEach(function (b) {
      b.onclick = function () {
        var l = list.filter(function (x) { return x.id === b.getAttribute('data-wa'); })[0];
        if (l) shareLessonWhatsApp(l, byId[l.class_id]);
      };
    });
  }

  /* ==================== ALL STUDENTS ==================== */
  async function students(view) {
    var list = await db.allMyStudents();
    view.innerHTML = head('الطلاب', 'كل طلابك في كل الفصول (' + list.length + (list.length === 1 ? ' طالب)' : ' طالب)')) +
      `<div class="card">
        <div class="field"><input class="input" id="stuSearch" placeholder="ابحث بالاسم أو كود الدخول أو الهاتف…"></div>
        <div id="stuTable"></div>
      </div>`;

    function render(filter) {
      var f = (filter || '').trim();
      var rows = list.filter(function (s) {
        return !f || (s.full_name || '').indexOf(f) > -1 || (s.login_code || '').toLowerCase().indexOf(f.toLowerCase()) > -1 ||
          (s.phone || '').indexOf(f) > -1;
      });
      document.getElementById('stuTable').innerHTML = rows.length ? `<div class="table-wrap"><table>
        <thead><tr><th>الاسم</th><th>الفصل</th><th>كود الدخول</th><th>الهاتف</th><th>الحالة</th><th></th></tr></thead>
        <tbody>${rows.map(function (s) {
          return `<tr><td><strong>${E.esc(s.full_name)}</strong></td>
            <td><a href="#/class/${s.class_id}">${E.esc(s.class_name)}</a></td>
            <td><span class="code-pill">${E.esc(s.login_code || '—')}</span></td>
            <td>${E.esc(s.phone || '—')}</td>
            <td>${s.status === 'active' ? '<span class="badge ok">نشط</span>' : s.status === 'blocked' ? '<span class="badge bad">محظور</span>' : '<span class="badge warn">مُزال</span>'}</td>
            <td class="stu-actions">
              <button class="btn sm ghost" data-dm="${s.id}">💬 رسالة</button>
              ${s.phone ? `<a class="btn sm wa" href="${E.waTo(s.phone, 'السلام عليكم، بيانات دخولك على منصة مستر إسماعيل بيومي: كود الدخول ' + (s.login_code || '') + ' — الرابط: ' + E.links.siteBase() + 'app.html')}" target="_blank" rel="noopener">واتساب</a>` : ''}</td>
          </tr>`;
        }).join('')}</tbody></table></div>` : `<div class="empty"><div class="big">🔎</div><div>لا نتائج.</div></div>`;
    }
    render('');
    document.getElementById('stuSearch').oninput = function (e) { render(e.target.value); };
    document.getElementById('stuTable').addEventListener('click', function (e) {
      var b = e.target.closest('[data-dm]');
      if (b && window.EduMessages) window.EduMessages.openWith(b.getAttribute('data-dm'));
    });
  }

  /* ==================== LESSON DETAIL ==================== */
  function isVideoLink(url) {
    return /youtu\.?be|youtube\.com|vimeo\.com|drive\.google\.com/i.test(String(url || ''));
  }

  function renderRecording(l) {
    var box = document.getElementById('recBody');
    if (!box) return;
    if (l.recording_url) {
      box.innerHTML = `<div class="lib-row">
        <span class="lib-ico">🎥</span>
        <span class="lib-main"><strong>تسجيل متاح للطلاب</strong>
          <span class="small muted" style="word-break:break-all">${E.esc(l.recording_url)}</span></span>
        <span class="lib-actions">
          <a class="btn sm" href="${E.esc(l.recording_url)}" target="_blank" rel="noopener">مشاهدة</a>
          <button class="btn sm ghost" id="recEdit">تغيير</button>
          <button class="btn sm ghost" id="recDel">إزالة</button>
        </span>
      </div>
      <div class="hint">الطلاب في الفصل بيشوفوا الزر ده في صفحة الحصة.</div>`;
    } else {
      box.innerHTML = `<div class="hint">لو سجّلت الحصة (أو رفعتها على يوتيوب/درايف)، ضيف الرابط هنا — الطالب اللي غاب هيلاقيه في صفحة الحصة.</div>
        <button class="btn sm gold" id="recEdit" style="margin-top:10px">+ إضافة رابط التسجيل</button>`;
    }
    var edit = document.getElementById('recEdit');
    if (edit) edit.onclick = function () {
      E.modal({
        title: l.recording_url ? 'تغيير رابط التسجيل' : 'إضافة رابط التسجيل',
        body: `<div class="field"><label>رابط التسجيل</label>
            <input class="input" id="recUrl" dir="ltr" placeholder="https://youtu.be/..." value="${E.esc(l.recording_url || '')}"></div>
          <div class="hint">يوتيوب أو درايف أو أي رابط فيديو.</div>
          <div class="err-text" id="recErr"></div>`,
        actions: [{
          label: 'حفظ', cls: 'gold', keepOpen: true, onClick: async function (close, box2) {
            var url = box2.querySelector('#recUrl').value.trim();
            if (!/^https?:\/\//i.test(url)) { box2.querySelector('#recErr').textContent = 'اكتب رابطًا يبدأ بـ http أو https'; return false; }
            var r = await E.sb.from('edu_lessons').update({ recording_url: url }).eq('id', l.id);
            if (r.error) { box2.querySelector('#recErr').textContent = r.error.message; return false; }
            l.recording_url = url;
            close(); E.toast('تم حفظ رابط التسجيل', 'ok'); renderRecording(l);
          }
        }, { label: 'إلغاء', cls: 'ghost' }]
      });
    };
    var del = document.getElementById('recDel');
    if (del) del.onclick = async function () {
      var ok = await E.confirm('إزالة رابط التسجيل', 'الطلاب مش هيشوفوا التسجيل تاني.', 'إزالة');
      if (!ok) return;
      var r = await E.sb.from('edu_lessons').update({ recording_url: null }).eq('id', l.id);
      if (r.error) { E.toast(r.error.message, 'bad'); return; }
      l.recording_url = null;
      E.toast('تمت الإزالة', 'ok'); renderRecording(l);
    };
  }

  async function lessonDetail(view, id, codeArg) {
    // a student link (#/lesson/code/XYZ) opened by the teacher: use the code part
    if (id === 'code') id = codeArg;
    // the hash may carry a lesson code instead of an id (a link someone typed or shared)
    if (id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      var byCode = await db.getLessonByCode(String(id).toUpperCase());
      if (byCode) { location.replace('#/lesson/' + byCode.id); return; }
      view.innerHTML = '<div class="card"><h3>الحصة غير موجودة</h3><p>الكود غير صحيح أو الحصة مش من حصصك.</p>' +
        '<a class="btn ghost" href="#/lessons">← كل الحصص</a></div>';
      return;
    }
    var l = await db.getLesson(id);
    if (!l) { view.innerHTML = '<div class="card">الحصة غير موجودة.</div>'; return; }
    var c = await db.getClass(l.class_id);
    var members = await db.classMembers(l.class_id);
    var att = await db.lessonAttendance(id);
    var attBy = {}; att.forEach(function (a) { attBy[a.student_id] = a; });

    view.innerHTML = `<div class="page-head">
        <div><h1>${E.esc(l.title)}</h1><div class="sub">${E.esc((c || {}).name || '')} • ${E.esc(E.fmtDateTime(l.starts_at))} • ${l.duration_min} دقيقة</div></div>
        <div class="row">${lessonStatusBadge(l)}</div>
      </div>
      <div class="grid g2">
        <div class="card">
          <div class="card-head"><h3>الدعوة والدخول</h3></div>
          <div class="kv" style="margin-bottom:12px">
            <div class="k">كود الحصة</div><div><span class="code-pill">${E.esc(l.join_code)}</span></div>
            <div class="k">رابط الدخول</div>
            <div>
              <div class="link-short" dir="ltr" title="${E.esc(E.links.lessonLink(l.join_code))}">app.html#/lesson/code/${E.esc(l.join_code)}</div>
              <div class="small muted" style="margin-top:4px">الرابط الكامل بيتنسخ بزر «نسخ الرابط»</div>
            </div>
          </div>
          <div class="row">
            <a class="btn sm gold" href="#/room/${l.id}">بدء الحصة الآن</a>
            <button class="btn sm" id="copyLink">نسخ الرابط</button>
            <button class="btn sm wa" id="waBtn">دعوة عبر واتساب</button>
          </div>
          <div class="note-box" style="margin-top:14px">
            الحصة تعمل مباشرة: صوت ثنائي الاتجاه، دردشة، رفع يد، وتسجيل حضور تلقائي.
            الصوت مجاني عبر WebRTC ومريح حتى ٥–١٠ طلاب في نفس الحصة؛ فوق ذلك يحتاج خدمة صوت مدفوعة.
            يحتاج كل طالب أن يفتح الرابط من متصفح ويسمح بالميكروفون.
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>حضور الحصة</h3>
            <button class="btn sm ghost" id="markAll">تسجيل الجميع حاضرين</button></div>
          ${members.length ? `<div class="table-wrap" style="max-height:420px;overflow:auto"><table>
            <thead><tr><th>الطالب</th><th>الحالة</th></tr></thead>
            <tbody>${members.map(function (s) {
              var a = attBy[s.id];
              var st = a ? a.status : '';
              return `<tr><td>${E.esc(s.full_name)}</td><td>
                <select class="input attSel" data-sid="${s.id}" style="min-height:38px;padding:4px 8px">
                  <option value="" ${!st ? 'selected' : ''}>— لم يُسجل —</option>
                  <option value="present" ${st === 'present' ? 'selected' : ''}>حاضر</option>
                  <option value="late" ${st === 'late' ? 'selected' : ''}>متأخر</option>
                  <option value="absent" ${st === 'absent' ? 'selected' : ''}>غائب</option>
                  <option value="excused" ${st === 'excused' ? 'selected' : ''}>بعذر</option>
                </select></td></tr>`;
            }).join('')}</tbody></table></div>`
        : `<div class="empty">لا يوجد طلاب في هذا الفصل.</div>`}
        </div>
      </div>
      <div class="card" style="margin-top:16px" id="recCard">
        <div class="card-head"><h3 style="margin:0">تسجيل الحصة</h3></div>
        <div id="recBody"></div>
      </div>
      <div id="lessonLib" style="margin-top:16px"></div>
      <div class="row" style="margin-top:18px">
        <a class="btn ghost" href="#/class/${l.class_id}">← رجوع للفصل</a>
        <button class="btn danger" id="delLesson">حذف الحصة</button>
      </div>`;

    renderRecording(l);
    if (window.EduLib) window.EduLib.render(document.getElementById('lessonLib'), l.class_id, true, l.id);
    document.getElementById('copyLink').onclick = function () { E.copy(E.links.lessonLink(l.join_code), 'تم نسخ الرابط'); };
    document.getElementById('waBtn').onclick = function () { shareLessonWhatsApp(l, c); };
    document.getElementById('delLesson').onclick = async function () {
      var ok = await E.confirm('حذف الحصة', 'سيتم حذف الحصة «' + l.title + '» نهائيًا مع سجل حضورها.', 'حذف');
      if (!ok) return;
      await db.deleteLesson(l.id);
      E.toast('تم حذف الحصة', 'ok');
      location.hash = '#/lessons';
    };
    E.$$('.attSel', view).forEach(function (sel) {
      sel.onchange = async function () {
        if (!sel.value) return;
        try {
          await db.setAttendance(l.id, sel.getAttribute('data-sid'), sel.value);
          E.toast('تم تسجيل الحضور', 'ok', 1500);
        } catch (e) { E.toast(E.errMsg(e), 'bad'); }
      };
    });
    var ma = document.getElementById('markAll');
    if (ma) ma.onclick = async function () {
      try {
        for (var i = 0; i < members.length; i++) {
          await db.setAttendance(l.id, members[i].id, 'present');
        }
        E.toast('تم تسجيل الجميع حاضرين', 'ok');
        window.EduApp.route();
      } catch (e) { E.toast(E.errMsg(e), 'bad'); }
    };
  }

  function shareLessonWhatsApp(l, c) {
    var text = E.links.lessonInviteText({
      title: l.title, className: (c || {}).name, startsAt: l.starts_at,
      duration: l.duration_min, link: E.links.lessonLink(l.join_code), code: l.join_code
    });
    E.modal({
      title: 'رسالة دعوة الحصة',
      body: `<p class="hint">عدّل الرسالة لو تحب، ثم افتح واتساب وأرسلها للمجموعة أو لطالب بعينه.</p>
        <textarea class="input" id="waText" style="min-height:220px">${E.esc(text)}</textarea>`,
      actions: [
        { label: 'فتح واتساب', cls: 'wa', onClick: function (close, box) { window.open(E.waShare(box.querySelector('#waText').value), '_blank'); } },
        { label: 'نسخ الرسالة', cls: 'ghost', onClick: function (close, box) { E.copy(box.querySelector('#waText').value, 'تم نسخ الرسالة'); } },
        { label: 'إغلاق', cls: 'ghost' }
      ]
    });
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

  /* ==================== SETTINGS ==================== */
  async function settings(view) {
    var me = E.state.profile;
    view.innerHTML = head('الإعدادات', 'بيانات حسابك') +
      `<div class="grid g2">
        <div class="card">
          <h3>بياناتي</h3>
          <div class="field"><label>الاسم</label><input class="input" id="pName" value="${E.esc(me.full_name || '')}"></div>
          <div class="field"><label>الهاتف</label><input class="input" id="pPhone" value="${E.esc(me.phone || '')}"></div>
          <div class="field"><label>البريد</label><input class="input" value="${E.esc(me.email || '')}" disabled></div>
          <button class="btn gold" id="saveProfile">حفظ</button>
        </div>
        <div class="card">
          <h3>كلمة المرور</h3>
          <div class="field"><label>كلمة المرور الجديدة</label><input class="input" id="pPw" type="password" minlength="6" autocomplete="new-password"></div>
          <button class="btn" id="savePw">تغيير كلمة المرور</button>
          <p class="hint" style="margin-top:10px">6 أحرف على الأقل.</p>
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

  return {
    dashboard: dashboard, classes: classes, classDetail: classDetail, lessons: lessons,
    students: students, lessonDetail: lessonDetail, settings: settings,
    shareLessonWhatsApp: shareLessonWhatsApp
  };
})();
