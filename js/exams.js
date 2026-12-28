/* ============================================================
   exams.js — المرحلة ٥ (الاختبارات) + المرحلة ٦ (الدرجات)
   ============================================================ */
window.EduExams = (function () {
  var E = window.Edu;
  var sb = E.sb;
  // a query that fails (offline, permission, timeout) must surface as an error,
  // never as an empty list - an empty list reads to the student as "no results".
  async function qrows(qb) { var r = await qb; if (r && r.error) throw r.error; return (r && r.data) || []; }

  var TYPES = {
    mcq: 'اختيار من متعدد',
    truefalse: 'صح وخطأ',
    short: 'أكمل / قصير',
    ordering: 'ترتيب',
    matching: 'توصيل',
    essay: 'مقالي',
    image: 'صورة إجابة'
  };

  function head(title, sub, actions) {
    return `<div class="page-head"><div><h1>${E.esc(title)}</h1>${sub ? `<div class="sub">${E.esc(sub)}</div>` : ''}</div>
      <div class="row">${actions || ''}</div></div>`;
  }
  function err(e) { return E.errMsg(e); }

  /* ================= TEACHER: exam list ================= */
  async function teacherExams(view, classId) {
    if (!classId) {
      var mine = await E.db.myClasses();
      if (!mine || !mine.length) { view.innerHTML = head('الاختبارات','','') + '<div class="card"><div class="empty"><div class="big">📚</div><div>أنشئ فصلًا أولًا من صفحة الطلاب.</div></div></div>'; return; }
      classId = mine[0].id;
    }
    var cls = await E.db.getClass(classId);
    var r = await sb.from('edu_exams').select('*').eq('class_id', classId).order('created_at', { ascending: false });
    if (r.error) throw r.error;
    var exams = r.data || [];
    view.innerHTML = head('اختبارات: ' + (cls ? cls.name : ''), 'أنشئ اختبارًا أو واجبًا، صحّح، وراجع النتائج',
      `<button class="btn gold" id="newExam">+ اختبار جديد</button>
       <a class="btn ghost" href="#/class/${classId}">← الفصل</a>`) +
      (exams.length ? `<div class="table-wrap"><table>
        <thead><tr><th>الاختبار</th><th>النوع</th><th>المدة</th><th>الأسئلة</th><th>الحالة</th><th></th></tr></thead>
        <tbody>${exams.map(function (x) {
          return `<tr>
            <td><strong>${E.esc(x.title)}</strong><div class="small muted">${x.starts_at ? E.esc(E.fmtDateTime(x.starts_at)) : 'بدون موعد'}</div></td>
            <td>${x.kind === 'exam' ? 'اختبار' : 'واجب'}</td>
            <td>${x.duration_min} د</td>
            <td data-count="${x.id}">…</td>
            <td>${x.status === 'published' ? '<span class="badge ok">منشور</span>' : x.status === 'closed' ? '<span class="badge">مغلق</span>' : '<span class="badge warn">مسودة</span>'}</td>
            <td><div class="row"><a class="btn sm" href="#/exam/${x.id}">تحرير</a>
              <a class="btn sm ghost" href="#/exam-results/${x.id}">النتائج</a></div></td>
          </tr>`;
        }).join('')}</tbody></table></div>`
        : `<div class="card"><div class="empty"><div class="big">📝</div><div>لا توجد اختبارات لهذا الفصل بعد.</div></div></div>`);

    document.getElementById('newExam').onclick = function () { newExamModal(classId); };
    exams.forEach(async function (x) {
      var c = await sb.from('edu_questions').select('id', { count: 'exact', head: true }).eq('exam_id', x.id);
      var el = document.querySelector('[data-count="' + x.id + '"]');
      if (el) el.textContent = (c.count || 0) + ' سؤال';
    });
  }

  function newExamModal(classId) {
    E.modal({
      title: 'اختبار / واجب جديد',
      body: `<div class="field"><label>العنوان</label><input class="input" id="xTitle" placeholder="مثال: اختبار الوحدة الثالثة"></div>
        <div class="grid g2" style="gap:12px">
          <div class="field"><label>النوع</label><select class="input" id="xKind"><option value="exam">اختبار</option><option value="homework">واجب</option></select></div>
          <div class="field"><label>المدة (دقيقة)</label><input class="input" id="xDur" type="number" min="1" max="300" value="30"></div>
        </div>
        <div class="grid g2" style="gap:12px">
          <div class="field"><label>يبدأ</label><input class="input" id="xStart" type="datetime-local"></div>
          <div class="field"><label>ينتهي</label><input class="input" id="xEnd" type="datetime-local"></div>
        </div>
        <div class="grid g2" style="gap:12px">
          <div class="field"><label>عدد المحاولات</label><input class="input" id="xAtt" type="number" min="1" max="10" value="1"></div>
          <div class="field"><label>خلط الأسئلة</label><select class="input" id="xShuffle"><option value="false">لا</option><option value="true">نعم</option></select></div>
        </div>
        <div class="field"><label>إظهار الإجابة الصحيحة بعد التسليم</label>
          <select class="input" id="xShow"><option value="true">نعم</option><option value="false">لا</option></select></div>
        <div class="err-text" id="xErr"></div>`,
      actions: [
        {
          label: 'إنشاء', cls: 'gold', keepOpen: true, onClick: async function (close, box) {
            var title = box.querySelector('#xTitle').value.trim();
            if (!title) { box.querySelector('#xErr').textContent = 'العنوان مطلوب'; return false; }
            var s = box.querySelector('#xStart').value, e2 = box.querySelector('#xEnd').value;
            var res = await sb.from('edu_exams').insert({
              class_id: classId, teacher_id: E.state.profile.id, title: title,
              kind: box.querySelector('#xKind').value,
              duration_min: parseInt(box.querySelector('#xDur').value, 10) || 30,
              starts_at: s ? new Date(s).toISOString() : null,
              ends_at: e2 ? new Date(e2).toISOString() : null,
              attempts_allowed: parseInt(box.querySelector('#xAtt').value, 10) || 1,
              shuffle: box.querySelector('#xShuffle').value === 'true',
              show_answers: box.querySelector('#xShow').value === 'true'
            }).select().maybeSingle();
            if (res.error) { box.querySelector('#xErr').textContent = err(res.error); return false; }
            close();
            location.hash = '#/exam/' + res.data.id;
          }
        },
        { label: 'إلغاء', cls: 'ghost' }
      ]
    });
  }

  /* ================= TEACHER: exam editor ================= */
  async function examEditor(view, examId) {
    var ex = (await sb.from('edu_exams').select('*').eq('id', examId).maybeSingle()).data;
    if (!ex) { view.innerHTML = '<div class="card">الاختبار غير موجود.</div>'; return; }
    var qs = await qrows(sb.from('edu_questions').select('*').eq('exam_id', examId).order('position'));
    var total = qs.reduce(function (a, q) { return a + Number(q.marks); }, 0);

    view.innerHTML = head(ex.title, (ex.kind === 'exam' ? 'اختبار' : 'واجب') + ' • ' + ex.duration_min + ' دقيقة • ' + qs.length + ' سؤال • ' + total + ' درجة',
      `<a class="btn ghost" href="#/exams/${ex.class_id}">← الاختبارات</a>
       <a class="btn ghost" href="#/exam-results/${ex.id}">النتائج</a>
       ${ex.status === 'published'
        ? `<button class="btn" id="unpub">إلغاء النشر</button>`
        : `<button class="btn gold" id="pub">نشر للطلاب</button>`}`) +
      `<div class="grid g2">
        <div class="card">
          <div class="card-head"><h3 style="margin:0">الأسئلة</h3>
            <div class="row"><button class="btn sm gold" id="addQ">+ سؤال</button>
            <button class="btn sm ghost" id="impQ">استيراد Excel/CSV</button></div></div>
          <div class="note-box" style="margin-bottom:12px">الاختبار لا يظهر للطلاب إلا بعد «نشر للطلاب».</div>
          ${qs.length ? qs.map(function (q, i) {
            return `<div class="list-item">
              <span class="badge">${i + 1}</span>
              <div class="grow"><strong>${E.esc(q.text).slice(0, 90)}</strong>
                <div class="small muted">${TYPES[q.type] || q.type} • ${q.marks} درجة${correctSummary(q)}</div></div>
              <button class="btn sm ghost" data-del="${q.id}">حذف</button>
            </div>`;
          }).join('') : `<div class="empty"><div class="big">📝</div><div>لا أسئلة بعد — أضف سؤالًا أو استورد ملفًا.</div></div>`}
        </div>
        <div class="card">
          <h3>إعدادات الاختبار</h3>
          <div class="kv">
            <div class="k">الحالة</div><div>${ex.status === 'published' ? 'منشور' : ex.status === 'closed' ? 'مغلق' : 'مسودة'}</div>
            <div class="k">المدة</div><div>${ex.duration_min} دقيقة</div>
            <div class="k">يبدأ</div><div>${ex.starts_at ? E.esc(E.fmtDateTime(ex.starts_at)) : 'فورًا'}</div>
            <div class="k">ينتهي</div><div>${ex.ends_at ? E.esc(E.fmtDateTime(ex.ends_at)) : 'بدون حد'}</div>
            <div class="k">المحاولات</div><div>${ex.attempts_allowed}</div>
            <div class="k">خلط الأسئلة</div><div>${ex.shuffle ? 'نعم' : 'لا'}</div>
            <div class="k">إظهار الإجابة</div><div>${ex.show_answers ? 'بعد التسليم' : 'لا'}</div>
          </div>
          <div class="row" style="margin-top:14px">
            <button class="btn ghost" id="editExam">تعديل الإعدادات</button>
            <button class="btn danger" id="delExam">حذف الاختبار</button>
          </div>
        </div>
      </div>`;

    document.getElementById('addQ').onclick = function () { addQuestionModal(examId, qs.length + 1); };
    document.getElementById('impQ').onclick = function () { importQuestionsModal(examId, qs.length + 1); };
    var pub = document.getElementById('pub'), unpub = document.getElementById('unpub');
    if (pub) pub.onclick = async function () {
      if (!qs.length) { E.toast('أضف سؤالًا واحدًا على الأقل قبل النشر', 'warn'); return; }
      var r = await sb.from('edu_exams').update({ status: 'published' }).eq('id', examId);
      if (r.error) { E.toast(err(r.error), 'bad'); return; }
      E.toast('تم النشر — الاختبار ظاهر للطلاب الآن', 'ok');
      window.EduApp.route();
    };
    if (unpub) unpub.onclick = async function () {
      await sb.from('edu_exams').update({ status: 'draft' }).eq('id', examId);
      E.toast('تم إلغاء النشر', 'ok');
      window.EduApp.route();
    };
    document.getElementById('delExam').onclick = async function () {
      var ok = await E.confirm('حذف الاختبار', 'سيُحذف الاختبار وأسئلته وكل محاولات الطلاب فيه.', 'حذف');
      if (!ok) return;
      var r = await sb.rpc('edu_delete_exam', { p_id: examId });
      if (r.error) { E.toast(err(r.error), 'bad'); return; }
      location.hash = '#/exams/' + ex.class_id;
    };
    E.$$('[data-del]', view).forEach(function (b) {
      b.onclick = async function () {
        var ok = await E.confirm('حذف سؤال', 'سيُحذف هذا السؤال نهائيًا.', 'حذف');
        if (!ok) return;
        await sb.rpc('edu_delete_question', { p_id: b.getAttribute('data-del') });
        window.EduApp.route();
      };
    });
    document.getElementById('editExam').onclick = function () { editExamModal(ex); };
  }

  function correctSummary(q) {
    try {
      if (q.type === 'mcq') return ' • الإجابة: ' + (q.data.options || [])[q.data.correct];
      if (q.type === 'truefalse') return ' • الإجابة: ' + (q.data.correct ? 'صح' : 'خطأ');
      if (q.type === 'short') return ' • تُقبل: ' + (q.data.accepted || []).join(' / ');
    } catch (e) {}
    return '';
  }

  function editExamModal(ex) {
    E.modal({
      title: 'إعدادات الاختبار',
      body: `<div class="field"><label>العنوان</label><input class="input" id="eTitle" value="${E.esc(ex.title)}"></div>
        <div class="grid g2" style="gap:12px">
          <div class="field"><label>المدة (دقيقة)</label><input class="input" id="eDur" type="number" value="${ex.duration_min}"></div>
          <div class="field"><label>عدد المحاولات</label><input class="input" id="eAtt" type="number" value="${ex.attempts_allowed}"></div>
        </div>
        <div class="grid g2" style="gap:12px">
          <div class="field"><label>يبدأ</label><input class="input" id="eStart" type="datetime-local" value="${ex.starts_at ? E.toLocalInput(ex.starts_at) : ''}"></div>
          <div class="field"><label>ينتهي</label><input class="input" id="eEnd" type="datetime-local" value="${ex.ends_at ? E.toLocalInput(ex.ends_at) : ''}"></div>
        </div>
        <div class="grid g2" style="gap:12px">
          <div class="field"><label>خلط الأسئلة</label><select class="input" id="eShuffle"><option value="false" ${!ex.shuffle ? 'selected' : ''}>لا</option><option value="true" ${ex.shuffle ? 'selected' : ''}>نعم</option></select></div>
          <div class="field"><label>إظهار الإجابة الصحيحة</label><select class="input" id="eShow"><option value="true" ${ex.show_answers ? 'selected' : ''}>نعم</option><option value="false" ${!ex.show_answers ? 'selected' : ''}>لا</option></select></div>
        </div>`,
      actions: [{
        label: 'حفظ', cls: 'gold', keepOpen: true, onClick: async function (close, box) {
          var s = box.querySelector('#eStart').value, e2 = box.querySelector('#eEnd').value;
          var r = await sb.from('edu_exams').update({
            title: box.querySelector('#eTitle').value.trim() || ex.title,
            duration_min: parseInt(box.querySelector('#eDur').value, 10) || ex.duration_min,
            attempts_allowed: parseInt(box.querySelector('#eAtt').value, 10) || 1,
            starts_at: s ? new Date(s).toISOString() : null,
            ends_at: e2 ? new Date(e2).toISOString() : null,
            shuffle: box.querySelector('#eShuffle').value === 'true',
            show_answers: box.querySelector('#eShow').value === 'true'
          }).eq('id', ex.id);
          if (r.error) { E.toast(err(r.error), 'bad'); return false; }
          close(); E.toast('تم الحفظ', 'ok'); window.EduApp.route();
        }
      }, { label: 'إلغاء', cls: 'ghost' }]
    });
  }

  /* ---------- add question ---------- */
  function addQuestionModal(examId, position) {
    E.modal({
      title: 'سؤال جديد',
      wide: true,
      body: `<div class="field"><label>نوع السؤال</label>
          <select class="input" id="qType">${Object.keys(TYPES).map(function (k) { return `<option value="${k}">${TYPES[k]}</option>`; }).join('')}</select></div>
        <div class="field"><label>نص السؤال</label><textarea class="input" id="qText" placeholder="اكتب السؤال…"></textarea></div>
        <div class="field" id="qMarksWrap"><label>الدرجة</label><input class="input" id="qMarks" type="number" min="0.5" step="0.5" value="1"></div>
        <div id="qBody"></div>
        <div class="err-text" id="qErr"></div>`,
      actions: [
        {
          label: 'إضافة', cls: 'gold', keepOpen: true, onClick: async function (close, box) {
            var type = box.querySelector('#qType').value;
            var text = box.querySelector('#qText').value.trim();
            var marks = parseFloat(box.querySelector('#qMarks').value) || 1;
            var errEl = box.querySelector('#qErr');
            if (!text) { errEl.textContent = 'نص السؤال مطلوب'; return false; }
            var data = {};
            try {
              if (type === 'mcq') {
                var opts = box.querySelector('#qOpts').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
                if (opts.length < 2) throw new Error('اكتب اختيارين على الأقل');
                data = { options: opts, correct: parseInt(box.querySelector('#qCorrect').value, 10) || 0 };
              } else if (type === 'truefalse') {
                data = { correct: box.querySelector('#qTF').value === 'true' };
              } else if (type === 'short') {
                data = { accepted: box.querySelector('#qAcc').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean) };
                if (!data.accepted.length) throw new Error('اكتب إجابة مقبولة واحدة على الأقل');
              } else if (type === 'ordering') {
                data = { items: box.querySelector('#qItems').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean) };
                if (data.items.length < 2) throw new Error('اكتب عنصرين على الأقل');
                data.correct_order = data.items.slice();
              } else if (type === 'matching') {
                var pairs = {};
                box.querySelector('#qPairs').value.split('\n').forEach(function (line) {
                  var p = line.split('=');
                  if (p.length === 2 && p[0].trim() && p[1].trim()) pairs[p[0].trim()] = p[1].trim();
                });
                if (Object.keys(pairs).length < 2) throw new Error('اكتب زوجين على الأقل بصيغة: يسار = يمين');
                data = { pairs: pairs, correct_pairs: pairs };
              }
            } catch (e) { errEl.textContent = e.message; return false; }
            var r = await sb.from('edu_questions').insert({
              exam_id: examId, position: position, type: type, text: text, marks: marks, data: data
            });
            if (r.error) { errEl.textContent = err(r.error); return false; }
            close(); E.toast('تمت إضافة السؤال', 'ok'); window.EduApp.route();
          }
        },
        { label: 'إغلاق', cls: 'ghost' }
      ]
    });

    var body = document.getElementById('qBody');
    function renderBody() {
      var t = document.getElementById('qType').value;
      if (t === 'mcq') body.innerHTML = `<div class="field"><label>الاختيارات (كل اختيار في سطر)</label>
          <textarea class="input" id="qOpts" style="min-height:110px"></textarea></div>
        <div class="field"><label>رقم الإجابة الصحيحة (يبدأ من 0)</label><input class="input" id="qCorrect" type="number" min="0" value="0"></div>`;
      else if (t === 'truefalse') body.innerHTML = `<div class="field"><label>الإجابة الصحيحة</label>
          <select class="input" id="qTF"><option value="true">صح</option><option value="false">خطأ</option></select></div>`;
      else if (t === 'short') body.innerHTML = `<div class="field"><label>الإجابات المقبولة (كل واحدة في سطر)</label>
          <textarea class="input" id="qAcc" style="min-height:90px"></textarea>
          <div class="hint">تُقارن بتجاهل التشكيل وعلامات الترقيم وحالة الحروف.</div></div>`;
      else if (t === 'ordering') body.innerHTML = `<div class="field"><label>العناصر بالترتيب الصحيح (كل عنصر في سطر)</label>
          <textarea class="input" id="qItems" style="min-height:110px"></textarea></div>`;
      else if (t === 'matching') body.innerHTML = `<div class="field"><label>الأزواج (سطر لكل زوج: يسار = يمين)</label>
          <textarea class="input" id="qPairs" style="min-height:110px" placeholder="كلمة = معناها"></textarea></div>`;
      else if (t === 'image') body.innerHTML = `<div class="note-box">الطالب يرفع صورة إجابته المكتوبة بخط اليد، وتصححها أنت.</div>`;
      else body.innerHTML = `<div class="note-box">سؤال مقالي — يُصحح يدويًا بدرجات جزئية وملاحظات.</div>`;
    }
    document.getElementById('qType').onchange = renderBody;
    renderBody();
  }

  /* ---------- import questions from Excel/CSV ---------- */
  function importQuestionsModal(examId, startPos) {
    E.modal({
      title: 'استيراد أسئلة من Excel أو CSV',
      wide: true,
      body: `<p class="hint">الأعمدة بهذا الترتيب: <strong>type</strong> (mcq / truefalse / short / essay), <strong>question</strong>, <strong>marks</strong>,
        ثم <strong>a, b, c, d</strong> للاختيارات، و<strong>correct</strong> (رقم الإجابة أو صح/خطأ أو الإجابات المقبولة مفصولة بـ |).</p>
        <div class="field"><input type="file" class="input" id="qiFile" accept=".csv,.xlsx,.xls"></div>
        <div id="qiOut"></div>`,
      actions: [{
        label: 'استيراد', cls: 'gold', keepOpen: true, onClick: async function (close, box) {
          var f = box.querySelector('#qiFile').files[0];
          var out = box.querySelector('#qiOut');
          if (!f) { out.innerHTML = '<div class="err-text">اختر ملفًا</div>'; return false; }
          try {
            var rows;
            if (/\.(xlsx|xls)$/i.test(f.name)) {
              var buf = await f.arrayBuffer();
              var wb = window.XLSX.read(buf, { type: 'array' });
              rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false });
            } else {
              rows = (await f.text()).split(/\r?\n/).filter(Boolean).map(function (l) { return l.split(/[,;،\t]/); });
            }
            rows = rows.filter(function (r) { return r[0] && !/^type$/i.test(String(r[0]).trim()); });
            var pos = startPos, added = 0, failed = 0;
            for (var i = 0; i < rows.length; i++) {
              var r = rows[i];
              var type = String(r[0] || '').trim().toLowerCase();
              var text = String(r[1] || '').trim();
              var marks = parseFloat(r[2]) || 1;
              if (!text) { failed++; continue; }
              var data = {};
              if (type === 'mcq') {
                var opts = [r[3], r[4], r[5], r[6]].map(function (x) { return String(x || '').trim(); }).filter(Boolean);
                var corr = String(r[7] || '0').trim();
                var idx = /^[a-d]$/i.test(corr) ? corr.toLowerCase().charCodeAt(0) - 97 : (parseInt(corr, 10) || 0);
                data = { options: opts, correct: idx };
              } else if (type === 'truefalse') {
                var c = String(r[3] || '').trim().toLowerCase();
                data = { correct: (c === 'صح' || c === 'true' || c === '1') };
              } else if (type === 'short') {
                data = { accepted: String(r[3] || '').split('|').map(function (s) { return s.trim(); }).filter(Boolean) };
              }
              var res = await sb.from('edu_questions').insert({ exam_id: examId, position: pos, type: type, text: text, marks: marks, data: data });
              if (res.error) failed++; else { added++; pos++; }
            }
            out.innerHTML = `<div class="note-box">أُضيف ${added} سؤالًا${failed ? ' وفشل ' + failed : ''}.</div>`;
            E.toast('تم استيراد ' + added + ' سؤالًا', 'ok');
            if (added) { close(); window.EduApp.route(); }
          } catch (e) { out.innerHTML = '<div class="err-text">' + E.esc(e.message) + '</div>'; }
        }
      }, { label: 'إغلاق', cls: 'ghost' }]
    });
  }

  /* ================= TEACHER: results + reports (Phase 6) ================= */
  function pctOf(a) {
    if (a.score == null || !a.max_score) return null;
    return Math.round((a.score / a.max_score) * 100);
  }

  function waPhone(p) {
    var d = String(p || '').replace(/[^0-9]/g, '');
    if (d.indexOf('00') === 0) d = d.slice(2);
    return d.length >= 8 ? d : '';
  }

  async function results(view, examId) {
    var ex = (await sb.from('edu_exams').select('*').eq('id', examId).maybeSingle()).data;
    var qs = await qrows(sb.from('edu_questions').select('*').eq('exam_id', examId).order('position'));
    var at = await qrows(sb.from('edu_attempts').select('*').eq('exam_id', examId).order('started_at'));
    var ids = at.map(function (a) { return a.student_id; });
    var prof = ids.length ? await qrows(sb.from('edu_profiles').select('id,full_name,phone').in('id', ids)) : [];
    var names = {}, phones = {};
    prof.forEach(function (p) { names[p.id] = p.full_name; phones[p.id] = p.phone; });
    var max = qs.reduce(function (a, q) { return a + Number(q.marks); }, 0);
    var ansAll = at.length ? await qrows(sb.from('edu_answers').select('*').in('attempt_id', at.map(function (a) { return a.id; }))) : [];

    // ---- per-attempt percentages
    var done = at.filter(function (a) { return a.score != null; });
    var pcts = done.map(pctOf).filter(function (x) { return x != null; });
    var avg = pcts.length ? Math.round(pcts.reduce(function (s, x) { return s + x; }, 0) / pcts.length) : null;
    var hi = pcts.length ? Math.max.apply(null, pcts) : null;
    var lo = pcts.length ? Math.min.apply(null, pcts) : null;
    var passed = pcts.filter(function (x) { return x >= 50; }).length;
    var needMark = at.filter(function (a) { return a.status === 'submitted'; }).length;

    // ---- per-question difficulty (0 = nobody answered, 1 = everybody got full marks)
    var qStats = qs.map(function (q, i) {
      var got = 0, tried = 0, full = 0;
      ansAll.forEach(function (x) {
        if (x.question_id !== q.id) return;
        var sc = x.manual_score != null ? Number(x.manual_score) : (x.auto_score != null ? Number(x.auto_score) : null);
        if (sc == null) return;
        tried++;
        got += sc;
        if (sc >= Number(q.marks)) full++;
      });
      var marks = Number(q.marks) || 1;
      return {
        q: q, n: i + 1,
        tried: tried,
        ratio: tried ? got / (tried * marks) : null,
        fullPct: tried ? Math.round(full / tried * 100) : null,
        avgScore: tried ? Math.round((got / tried) * 10) / 10 : null
      };
    });
    var hardest = qStats.filter(function (s) { return s.ratio != null; })
      .sort(function (a, b) { return a.ratio - b.ratio; });

    // ---- score distribution in 10-point bands
    var bands = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    pcts.forEach(function (p) { bands[Math.min(9, Math.floor(p / 10))]++; });
    var bandMax = Math.max.apply(null, bands) || 1;

    var stats = at.length ? `<div class="stat-grid">
        ${[['عدد المحاولات', at.length],
           ['متوسط النسبة', avg != null ? avg + '%' : '—'],
           ['أعلى نسبة', hi != null ? hi + '%' : '—'],
           ['أقل نسبة', lo != null ? lo + '%' : '—'],
           ['ناجح (50% أو أكثر)', pcts.length ? passed + ' من ' + pcts.length : '—'],
           ['يحتاج تصحيح يدوي', needMark],
           ['الدرجة الكاملة', max],
           ['الأسئلة', qs.length]
          ].map(function (x) {
            return `<div class="card tight"><div class="small muted">${x[0]}</div><div style="font-size:1.5rem;font-weight:900">${x[1]}</div></div>`;
          }).join('')}
      </div>
      <div class="card" style="margin-bottom:14px">
        <strong>توزيع الدرجات</strong>
        <div style="margin-top:10px;display:flex;align-items:flex-end;gap:8px;height:120px">
          ${bands.map(function (n, i) {
            var h = Math.round(n / bandMax * 100);
            return `<div style="flex:1;text-align:center">
              <div style="font-size:.8rem;font-weight:800">${n || ''}</div>
              <div style="height:${Math.max(n ? 6 : 2, h)}px;background:${n ? 'var(--gold)' : 'var(--line)'};border-radius:6px 6px 0 0;margin-top:4px"></div>
              <div class="small muted" style="margin-top:4px">${i * 10}</div>
            </div>`;
          }).join('')}
        </div>
        <div class="small muted" style="margin-top:6px">المحور الأفقي: النسبة من 0 إلى 100 (كل عمود يبدأ من قيمته).</div>
      </div>
      ${hardest.length ? `<div class="card" style="margin-bottom:14px">
        <div class="row between"><strong>أصعب الأسئلة</strong><span class="small muted">مرتبة من الأصعب</span></div>
        <div style="margin-top:8px">${hardest.map(function (s) {
          var tone = s.fullPct >= 70 ? 'ok' : s.fullPct >= 40 ? 'warn' : 'bad';
          return `<div class="q-row">
            <div class="q-row-main">
              <strong>${s.n}. ${E.esc(String(s.q.text).slice(0, 110))}</strong>
              <div class="small muted">${TYPES[s.q.type] || s.q.type} • متوسط ${s.avgScore} من ${s.q.marks} • ${s.tried} إجابة</div>
            </div>
            <span class="badge ${tone}">${s.fullPct}% إجابة كاملة</span>
          </div>`;
        }).join('')}</div>
      </div>` : ''}` : '';

    view.innerHTML = head('نتائج وتقرير: ' + ex.title, at.length + ' محاولة • الدرجة الكاملة ' + max,
      `<a class="btn ghost" href="#/exam/${examId}">← تحرير الاختبار</a>
       <button class="btn ghost" id="printReport">طباعة / PDF</button>`) +
      stats +
      (at.length ? `<div class="card" style="padding:6px 14px">
        <div class="a-row a-head"><span>الطالب</span><span>الدرجة</span><span>النسبة</span><span>الحالة</span><span></span></div>
        ${at.map(function (a) {
          var pct = pctOf(a);
          var ph = waPhone(phones[a.student_id]);
          var msg = 'نتيجة ' + (names[a.student_id] || '') + ' في «' + ex.title + '»: ' + (a.score != null ? a.score + ' من ' + (a.max_score || max) + ' (' + pct + '%)' : 'لم تُصحح بعد') + ' — منصة مستر إسماعيل بيومي';
          return `<div class="a-row">
            <span class="a-name"><strong>${E.esc(names[a.student_id] || '—')}</strong>
              <span class="small muted">${E.esc(E.fmtDateTime(a.submitted_at || a.started_at))}</span></span>
            <span>${a.score != null ? a.score + ' / ' + (a.max_score || max) : '—'}</span>
            <span>${pct != null ? pct + '%' : '—'}</span>
            <span>${a.status === 'marked' ? '<span class="badge ok">مصحح</span>' : a.status === 'submitted' ? '<span class="badge warn">يحتاج تصحيح</span>' : '<span class="badge">جارٍ</span>'}</span>
            <span class="a-actions">
              <button class="btn sm" data-mark="${a.id}">تصحيح / عرض</button>
              ${ph && a.score != null ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="https://wa.me/${ph}?text=${encodeURIComponent(msg)}">واتساب</a>` : ''}
            </span>
          </div>`;
        }).join('')}
      </div>`
        : `<div class="card"><div class="empty"><div class="big">📊</div><div>لا محاولات بعد — التقرير يظهر تلقائيًا أول ما يسلم طالب.</div></div></div>`);

    var pr = document.getElementById('printReport');
    if (pr) pr.onclick = function () { window.print(); };
    E.$$('[data-mark]', view).forEach(function (b) {
      b.onclick = function () { markAttempt(b.getAttribute('data-mark'), qs, names, ex); };
    });
  }

  async function markAttempt(attemptId, qs, names, ex) {
    var a = (await sb.from('edu_attempts').select('*').eq('id', attemptId).maybeSingle()).data;
    var ans = await qrows(sb.from('edu_answers').select('*').eq('attempt_id', attemptId));
    var byQ = {}; ans.forEach(function (x) { byQ[x.question_id] = x; });
    var body = qs.map(function (q, i) {
      var x = byQ[q.id] || {};
      var shown = renderAnswer(q, x.answer || {});
      var manual = (q.type === 'essay' || q.type === 'image');
      return `<div class="card tight" style="margin-bottom:10px">
        <div class="row between"><strong><span dir="auto">${i + 1}. ${E.esc(q.text)}</span></strong><span class="badge">${TYPES[q.type]} • ${q.marks} د</span></div>
        <div style="margin:8px 0">${shown}</div>
        ${manual ? `<div class="row">
            <input class="input" style="max-width:110px" type="number" step="0.5" min="0" max="${q.marks}" data-score="${q.id}" value="${x.manual_score != null ? x.manual_score : ''}" placeholder="درجة">
            <input class="input" data-note="${q.id}" value="${E.esc(x.feedback || '')}" placeholder="ملاحظة للطالب">
          </div>`
          : `<div class="small muted">آلي: ${x.auto_score != null ? x.auto_score + ' / ' + q.marks : 'لم يُصحح بعد'}${ex.show_answers && q.type !== 'ordering' && q.type !== 'matching' ? ' — الصحيح: ' + correctText(q) : ''}</div>`}
      </div>`;
    }).join('');

    E.modal({
      title: 'تصحيح: ' + (names[a.student_id] || ''),
      wide: true,
      body: body + `<div id="markErr" class="err-text"></div>`,
      actions: [{
        label: 'حفظ التصحيح', cls: 'gold', keepOpen: true, onClick: async function (close, box) {
          try {
            var total = 0;
            for (var i = 0; i < qs.length; i++) {
              var q = qs[i];
              var x = byQ[q.id] || { question_id: q.id };
              var scEl = box.querySelector('[data-score="' + q.id + '"]');
              var ntEl = box.querySelector('[data-note="' + q.id + '"]');
              var manual = scEl ? parseFloat(scEl.value) : null;
              // isNaN(null) is false, so a missing input must be excluded explicitly;
              // otherwise auto-graded questions got manual_score = 0 and their marks were lost
              if (manual != null && isNaN(manual)) manual = null;
              var patch = {
                attempt_id: attemptId, question_id: q.id,
                answer: x.answer || {},
                auto_score: x.auto_score != null ? x.auto_score : null,
                manual_score: manual == null ? null : Math.min(manual, Number(q.marks)),
                feedback: ntEl ? ntEl.value : null,
                updated_at: new Date().toISOString()
              };
              var r = await sb.from('edu_answers').upsert(patch, { onConflict: 'attempt_id,question_id' });
              if (r.error) throw r.error;
              var finalScore = (patch.manual_score != null) ? patch.manual_score : (patch.auto_score || 0);
              total += finalScore;
            }
            var upd = await sb.from('edu_attempts').update({
              score: total, max_score: qs.reduce(function (s, q) { return s + Number(q.marks); }, 0), status: 'marked'
            }).eq('id', attemptId);
            if (upd.error) throw upd.error;
            E.toast('تم حفظ التصحيح — الدرجة ' + total, 'ok');
            close(); window.EduApp.route();
          } catch (e) { box.querySelector('#markErr').textContent = err(e); }
        }
      }, { label: 'إغلاق', cls: 'ghost' }]
    });
  }

  function correctText(q) {
    if (q.type === 'mcq') return (q.data.options || [])[q.data.correct] || '';
    if (q.type === 'truefalse') return q.data.correct ? 'صح' : 'خطأ';
    if (q.type === 'short') return (q.data.accepted || []).join(' / ');
    return '';
  }

  function renderAnswer(q, a) {
    try {
      if (q.type === 'mcq') return E.esc((q.data.options || [])[a.choice] || '— لم يجب —');
      if (q.type === 'truefalse') return a.value == null ? '— لم يجب —' : (a.value ? 'صح' : 'خطأ');
      if (q.type === 'short') return E.esc(a.text || '— لم يجب —');
      if (q.type === 'essay') return '<div style="white-space:pre-wrap">' + E.esc(a.text || '— لم يجب —') + '</div>';
      if (q.type === 'ordering') return E.esc((a.order || []).join(' ← ') || '— لم يجب —');
      if (q.type === 'matching') return E.esc(Object.keys(a.pairs || {}).map(function (k) { return k + ' = ' + a.pairs[k]; }).join(' • ') || '— لم يجب —');
      if (q.type === 'image') return a.image ? '<img src="' + a.image + '" style="max-width:100%;border-radius:10px">' : '— لا صورة —';
    } catch (e) {}
    return '—';
  }

  /* ================= STUDENT: list + take ================= */
  async function studentExams(view) {
    var r = await sb.from('edu_exams').select('*').eq('status', 'published').order('created_at', { ascending: false });
    if (r.error) throw r.error;
    var exams = r.data || [];
    var att = await qrows(sb.from('edu_attempts').select('*').eq('student_id', E.state.profile.id));
    var byExam = {}; att.forEach(function (a) { (byExam[a.exam_id] = byExam[a.exam_id] || []).push(a); });
    var classes = await E.db.myClasses();
    var cname = {}; classes.forEach(function (c) { cname[c.id] = c.name; });

    view.innerHTML = head('اختباراتي وواجباتي', 'الاختبارات المتاحة لك الآن') +
      (exams.length ? `<div class="grid g2">` + exams.map(function (x) {
        var mine = byExam[x.id] || [];
        var done = mine.filter(function (a) { return a.status !== 'in_progress'; });
        var open = mine.filter(function (a) { return a.status === 'in_progress'; })[0];
        var best = done.reduce(function (m, a) { return Math.max(m, a.score || 0); }, -1);
        return `<div class="card">
          <div class="card-head"><h3 style="margin:0">${E.esc(x.title)}</h3>
            <span class="badge ${x.kind === 'exam' ? 'gold' : ''}">${x.kind === 'exam' ? 'اختبار' : 'واجب'}</span></div>
          <div class="small muted">${E.esc(cname[x.class_id] || '')} • ${x.duration_min} دقيقة • ${x.attempts_allowed} محاولة</div>
          ${x.starts_at ? `<div class="small muted">يبدأ: ${E.esc(E.fmtDateTime(x.starts_at))}</div>` : ''}
          ${x.ends_at ? `<div class="small muted">ينتهي: ${E.esc(E.fmtDateTime(x.ends_at))}</div>` : ''}
          <div class="row" style="margin-top:12px">
            ${open ? `<a class="btn sm gold" href="#/take/${x.id}">متابعة المحاولة</a>` : ''}
            ${(!open && done.length < x.attempts_allowed) ? `<a class="btn sm gold" href="#/take/${x.id}">ابدأ</a>` : ''}
            ${best >= 0 ? `<span class="badge ok">أفضل نتيجة: ${best}</span>` : ''}
            ${done.length >= x.attempts_allowed && !open ? `<span class="badge">انتهت المحاولات</span>` : ''}
          </div>
        </div>`;
      }).join('') + `</div>`
        : `<div class="card"><div class="empty"><div class="big">📝</div><div>لا توجد اختبارات متاحة الآن.</div></div></div>`);
  }

  async function take(view, examId) {
    var ex = (await sb.from('edu_exams').select('*').eq('id', examId).maybeSingle()).data;
    if (!ex) { view.innerHTML = '<div class="card">الاختبار غير موجود.</div>'; return; }
    var st = await sb.rpc('edu_exam_start', { p_exam_id: examId });
    if (st.error) { view.innerHTML = '<div class="card"><h3>لا يمكن بدء الاختبار</h3><p class="err-text">' + E.esc(err(st.error)) + '</p><a class="btn ghost" href="#/exams">رجوع</a></div>'; return; }
    var attemptId = st.data.attempt_id;
    var orderIds = st.data.order_ids || [];
    var qsAll = await qrows(sb.from('edu_questions').select('*').eq('exam_id', examId));
    var byId = {}; qsAll.forEach(function (q) { byId[q.id] = q; });
    var qs = orderIds.map(function (id) { return byId[id]; }).filter(Boolean);
    if (!qs.length) qs = qsAll;
    var saved = await qrows(sb.from('edu_answers').select('*').eq('attempt_id', attemptId));
    var ansBy = {}; saved.forEach(function (a) { ansBy[a.question_id] = a.answer; });

    var endsAt = st.data.expires_at ? new Date(st.data.expires_at).getTime() : Date.now() + ex.duration_min * 60000;

    view.innerHTML = `<div class="exam-head">
        <div><strong>${E.esc(ex.title)}</strong><div class="small muted">${qs.length} سؤال • ${ex.duration_min} دقيقة</div></div>
        <div class="exam-timer" id="timer">--:--</div>
      </div>
      <div id="examQs">${qs.map(function (q, i) { return questionCard(q, i, ansBy[q.id]); }).join('')}</div>
      <div class="row" style="margin:16px 0">
        <button class="btn gold" id="submitExam">تسليم الاختبار</button>
        <span class="small muted" id="saveState">الحفظ التلقائي مُفعّل</span>
      </div>`;

    var timers = [];
    function tick() {
      var left = Math.max(0, endsAt - Date.now());
      var el = document.getElementById('timer');
      if (el) {
        var m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
        el.textContent = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
        el.classList.toggle('warn', left < 60000);
      }
      if (left <= 0) { submit(true); }
    }
    timers.push(setInterval(tick, 1000)); tick();

    // Saves are queued one after another: parallel RPCs could land out of order
    // and overwrite a newer answer with an older one.
    var saveChain = Promise.resolve();
    function save(qid, answer) {
      var st2 = document.getElementById('saveState');
      if (st2) st2.textContent = 'جارٍ الحفظ…';
      var copy = JSON.parse(JSON.stringify(answer || {}));
      saveChain = saveChain.then(function () {
        return sb.rpc('edu_exam_save', { p_attempt_id: attemptId, p_question_id: qid, p_answer: copy }).then(function (r) {
          var el = document.getElementById('saveState');
          if (el) el.textContent = r.error ? ('تعذّر الحفظ: ' + err(r.error)) : 'تم الحفظ ✓';
        }, function () {
          var el = document.getElementById('saveState');
          if (el) el.textContent = 'تعذّر الحفظ — تحقق من الاتصال';
        });
      });
      return saveChain;
    }

    qs.forEach(function (q) {
      var card = document.getElementById('q_' + q.id);
      if (!card) return;
      card.addEventListener('input', function () { collect(q, card); });
      card.addEventListener('change', function () { collect(q, card); });
    });

    function collect(q, card) {
      var a = {};
      if (q.type === 'mcq') {
        var sel = card.querySelector('input[name="mcq_' + q.id + '"]:checked');
        a = { choice: sel ? parseInt(sel.value, 10) : null };
      } else if (q.type === 'truefalse') {
        var tf = card.querySelector('input[name="tf_' + q.id + '"]:checked');
        a = { value: tf ? tf.value === 'true' : null };
      } else if (q.type === 'short' || q.type === 'essay') {
        a = { text: card.querySelector('textarea').value };
      } else if (q.type === 'ordering') {
        a = { order: [].slice.call(card.querySelectorAll('[data-ord]')).map(function (x) { return x.getAttribute('data-ord'); }) };
      } else if (q.type === 'matching') {
        var pairs = {};
        card.querySelectorAll('select[data-left]').forEach(function (s) { if (s.value) pairs[s.getAttribute('data-left')] = s.value; });
        a = { pairs: pairs };
      } else if (q.type === 'image') {
        // the upload handler owns this answer; the file input's own change
        // event must not overwrite it with an empty object
        return;
      }
      ansBy[q.id] = a;
      save(q.id, a);
    }

    // ordering: move up/down
    E.$$('[data-move]', view).forEach(function (b) {
      b.onclick = function () {
        var li = b.closest('[data-ord]');
        var list = li.parentElement;
        if (b.getAttribute('data-move') === 'up' && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
        if (b.getAttribute('data-move') === 'down' && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
        var q = qs.filter(function (x) { return x.id === b.getAttribute('data-q'); })[0];
        collect(q, document.getElementById('q_' + q.id));
      };
    });

    // image upload
    E.$$('input[type=file][data-img]', view).forEach(function (inp) {
      inp.onchange = function () {
        var f = inp.files[0];
        if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          var img = new Image();
          img.onload = function () {
            var c = document.createElement('canvas');
            var sc = Math.min(1, 1000 / Math.max(img.width, img.height));
            c.width = img.width * sc; c.height = img.height * sc;
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            var qid = inp.getAttribute('data-img');
            ansBy[qid] = { image: c.toDataURL('image/jpeg', 0.7) };
            save(qid, ansBy[qid]);
            var prev = document.getElementById('prev_' + qid);
            if (prev) prev.innerHTML = '<img src="' + ansBy[qid].image + '" style="max-width:220px;border-radius:10px">';
          };
          img.src = rd.result;
        };
        rd.readAsDataURL(f);
      };
    });

    async function submit(auto) {
      if (auto !== true) {
        var ok = await E.confirm('تسليم الاختبار', 'بعد التسليم لا يمكن تعديل الإجابات.', 'تسليم');
        if (!ok) return;
      }
      timers.forEach(clearInterval);
      try { await saveChain; } catch (e) {}
      var r = await sb.rpc('edu_exam_submit', { p_attempt_id: attemptId });
      if (r.error) { E.toast(err(r.error), 'bad'); return; }
      E.toast('تم التسليم — درجتك ' + r.data.score + ' من ' + r.data.max, 'ok', 6000);
      location.hash = '#/result/' + attemptId;
    }
    document.getElementById('submitExam').onclick = function () { submit(false); };
    window.addEventListener('hashchange', function once() { timers.forEach(clearInterval); window.removeEventListener('hashchange', once); });
  }

  function questionCard(q, i, prev) {
    prev = prev || {};
    var inner = '';
    if (q.type === 'mcq') {
      inner = (q.data.options || []).map(function (o, idx) {
        return `<label class="opt"><input type="radio" name="mcq_${q.id}" value="${idx}" ${prev.choice === idx ? 'checked' : ''}> <span>${E.esc(o)}</span></label>`;
      }).join('');
    } else if (q.type === 'truefalse') {
      inner = `<label class="opt"><input type="radio" name="tf_${q.id}" value="true" ${prev.value === true ? 'checked' : ''}> صح</label>
               <label class="opt"><input type="radio" name="tf_${q.id}" value="false" ${prev.value === false ? 'checked' : ''}> خطأ</label>`;
    } else if (q.type === 'short') {
      inner = `<textarea class="input" rows="2">${E.esc(prev.text || '')}</textarea>`;
    } else if (q.type === 'essay') {
      inner = `<textarea class="input" rows="5">${E.esc(prev.text || '')}</textarea>`;
    } else if (q.type === 'ordering') {
      var items = (prev.order && prev.order.length) ? prev.order : (q.data.items || []);
      inner = `<ul class="ord" style="list-style:none;padding:0">${items.map(function (it) {
        return `<li data-ord="${E.esc(it)}" class="ord-item"><span>${E.esc(it)}</span>
          <span class="row"><button type="button" class="btn sm ghost" data-move="up" data-q="${q.id}">▲</button>
          <button type="button" class="btn sm ghost" data-move="down" data-q="${q.id}">▼</button></span></li>`;
      }).join('')}</ul>`;
    } else if (q.type === 'matching') {
      var rights = Object.values(q.data.pairs || {});
      inner = Object.keys(q.data.pairs || {}).map(function (left) {
        return `<div class="row" style="margin-bottom:6px"><span style="min-width:120px">${E.esc(left)}</span>
          <select class="input" data-left="${E.esc(left)}" style="max-width:220px">
            <option value="">— اختر —</option>
            ${rights.map(function (r) { return `<option value="${E.esc(r)}" ${prev.pairs && prev.pairs[left] === r ? 'selected' : ''}>${E.esc(r)}</option>`; }).join('')}
          </select></div>`;
      }).join('');
    } else if (q.type === 'image') {
      inner = `<input type="file" accept="image/*" capture="environment" data-img="${q.id}" class="input">
               <div id="prev_${q.id}" style="margin-top:8px">${prev.image ? '<img src="' + prev.image + '" style="max-width:220px;border-radius:10px">' : ''}</div>`;
    }
    return `<div class="card qcard" id="q_${q.id}">
      <div class="row between"><strong><span dir="auto">${i + 1}. ${E.esc(q.text)}</span></strong><span class="badge">${q.marks} درجة</span></div>
      <div style="margin-top:10px">${inner}</div>
    </div>`;
  }

  /* ================= STUDENT: result ================= */
  async function result(view, attemptId) {
    var a = (await sb.from('edu_attempts').select('*').eq('id', attemptId).maybeSingle()).data;
    if (!a) { view.innerHTML = '<div class="card">لا نتيجة.</div>'; return; }
    var ex = (await sb.from('edu_exams').select('*').eq('id', a.exam_id).maybeSingle()).data;
    var qs = await qrows(sb.from('edu_questions').select('*').eq('exam_id', a.exam_id).order('position'));
    var ans = await qrows(sb.from('edu_answers').select('*').eq('attempt_id', attemptId));
    var byQ = {}; ans.forEach(function (x) { byQ[x.question_id] = x; });
    var pct = a.max_score ? Math.round((a.score || 0) / a.max_score * 100) : 0;

    view.innerHTML = head('نتيجة: ' + ex.title, 'سلّمت في ' + E.fmtDateTime(a.submitted_at || a.started_at)) +
      `<div class="card" style="margin-bottom:16px">
        <div class="row between">
          <div><div class="muted small">درجتك</div><div style="font-size:2rem;font-weight:900">${a.score != null ? a.score : '—'} / ${a.max_score || '—'}</div></div>
          <div><div class="muted small">النسبة</div><div style="font-size:2rem;font-weight:900">${pct}%</div></div>
          <div>${a.status === 'marked' ? '<span class="badge ok">مصحح</span>' : '<span class="badge warn">بعض الأسئلة تُصحح يدويًا</span>'}</div>
        </div>
      </div>
      ${qs.map(function (q, i) {
        var x = byQ[q.id] || {};
        var got = x.manual_score != null ? x.manual_score : x.auto_score;
        return `<div class="card tight" style="margin-bottom:10px">
          <div class="row between"><strong>${i + 1}. ${E.esc(q.text)}</strong>
            <span class="badge ${got != null && got === Number(q.marks) ? 'ok' : ''}">${got != null ? got + ' / ' + q.marks : 'قيد التصحيح'}</span></div>
          <div class="small" style="margin-top:6px">إجابتك: ${renderAnswer(q, x.answer || {})}</div>
          ${ex.show_answers && (q.type === 'mcq' || q.type === 'truefalse' || q.type === 'short') ? `<div class="small muted">الصحيح: ${E.esc(correctText(q))}</div>` : ''}
          ${x.feedback ? `<div class="note-box" style="margin-top:6px">ملاحظة المعلم: ${E.esc(x.feedback)}</div>` : ''}
        </div>`;
      }).join('')}
      <a class="btn ghost" href="#/exams">← رجوع</a>`;
  }

  /* ================= GRADES (Phase 6) ================= */
  async function grades(view) {
    var isTeacher = E.state.profile.role === 'teacher';
    if (isTeacher) return teacherGrades(view);
    return studentGrades(view);
  }

  async function teacherGrades(view) {
    var classes = await E.db.myClasses();
    var sel = (view.getAttribute('data-class') || (classes[0] && classes[0].id));
    var cid = classes.filter(function (c) { return c.id === sel; })[0] || classes[0];
    if (!cid) { view.innerHTML = '<div class="card">لا توجد فصول.</div>'; return; }
    var students = await E.db.classMembers(cid.id);
    var exams = await qrows(sb.from('edu_exams').select('*').eq('class_id', cid.id).eq('status', 'published'));
    var atts = await qrows(sb.from('edu_attempts').select('*').in('exam_id', exams.map(function (e) { return e.id; }).concat(['00000000-0000-0000-0000-000000000000'])));
    var best = {};
    atts.forEach(function (a) {
      var k = a.student_id + '|' + a.exam_id;
      if (a.score == null) return;
      if (best[k] == null || a.score > best[k]) best[k] = a.score;
    });

    // full marks come from a submitted attempt (the exam row has no max_score column)
    var exMax = {};
    atts.forEach(function (a) {
      if (a.max_score != null && exMax[a.exam_id] == null) exMax[a.exam_id] = Number(a.max_score);
    });
    var rows = students.filter(function (s) { return s.status === 'active'; }).map(function (s) {
      var total = 0, max = 0, count = 0;
      exams.forEach(function (x) {
        var sc = best[s.id + '|' + x.id];
        if (sc != null) { total += sc; max += Number(exMax[x.id] || 0); count++; }
      });
      return { id: s.id, name: s.full_name, phone: s.phone, total: total, max: max, count: count,
               pct: max ? Math.round(total / max * 100) : null };
    }).sort(function (a, b) { return (b.pct || -1) - (a.pct || -1); });

    view.innerHTML = head('الدرجات والتقارير', cid.name + ' • ' + exams.length + ' اختبار منشور',
      `<select class="input" id="gradeClass" style="max-width:240px">${classes.map(function (c) {
        return `<option value="${c.id}" ${c.id === cid.id ? 'selected' : ''}>${E.esc(c.name)}</option>`; }).join('')}</select>
       <button class="btn ghost" id="exportCsv">تصدير Excel/CSV</button>
       <button class="btn ghost" id="printGrades">طباعة / PDF</button>`) +
      `<div class="table-wrap"><table>
        <thead><tr><th>#</th><th>الطالب</th><th>اختبارات مسلّمة</th><th>مجموع الدرجات</th><th>النسبة</th></tr></thead>
        <tbody>${rows.map(function (r, i) {
          return `<tr><td>${i + 1}</td><td><strong>${E.esc(r.name)}</strong></td>
            <td>${r.count} من ${exams.length}</td><td>${r.total} / ${r.max}</td>
            <td><strong>${r.pct != null ? r.pct + '%' : '—'}</strong></td></tr>`;
        }).join('')}</tbody></table></div>
      <div class="note-box" style="margin-top:12px">النسبة محسوبة من درجات الاختبارات المنشورة التي سلّمها الطالب. تفاصيل كل اختبار من زر «النتائج» داخل الاختبار.</div>`;

    document.getElementById('gradeClass').onchange = function (e) {
      view.setAttribute('data-class', e.target.value);
      window.EduApp.route();
    };
    document.getElementById('exportCsv').onclick = function () {
      var lines = ['الطالب,الاختبارات المسلمة,عدد الاختبارات المنشورة,المجموع,من,النسبة%'];
      rows.forEach(function (r) {
        lines.push('"' + r.name.replace(/"/g, '""') + '",' + r.count + ',' + exams.length + ',' + r.total + ',' + r.max + ',' + (r.pct != null ? r.pct : ''));
      });
      var blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'grades-' + cid.join_code + '.csv';
      a.click();
      E.toast('تم تنزيل ملف CSV', 'ok');
    };
    document.getElementById('printGrades').onclick = function () { window.print(); };
  }

  async function studentGrades(view) {
    var att = await qrows(sb.from('edu_attempts').select('*').eq('student_id', E.state.profile.id));
    var exIds = att.map(function (a) { return a.exam_id; });
    var exams = exIds.length ? await qrows(sb.from('edu_exams').select('*').in('id', exIds)) : [];
    var byId = {}; exams.forEach(function (x) { byId[x.id] = x; });
    var done = att.filter(function (a) { return a.score != null; });
    var total = done.reduce(function (s, a) { return s + Number(a.score); }, 0);
    var maxTotal = done.reduce(function (s, a) { return s + Number(a.max_score || 0); }, 0);
    view.innerHTML = head('درجاتي', 'نتائجك في كل الاختبارات') +
      `<div class="grid g3" style="margin-bottom:16px">
        <div class="stat"><div class="k">اختبارات مسلّمة</div><div class="v">${done.length}</div></div>
        <div class="stat"><div class="k">مجموع الدرجات</div><div class="v">${total}</div></div>
        <div class="stat"><div class="k">النسبة</div><div class="v">${maxTotal ? Math.round(total / maxTotal * 100) : 0}%</div></div>
      </div>
      ${done.length ? `<div class="table-wrap"><table>
        <thead><tr><th>الاختبار</th><th>الدرجة</th><th>النسبة</th><th>التاريخ</th><th></th></tr></thead>
        <tbody>${done.map(function (a) {
          var x = byId[a.exam_id] || {};
          var pct = a.max_score ? Math.round((a.score || 0) / a.max_score * 100) : 0;
          return `<tr><td>${E.esc(x.title || '—')}</td><td>${a.score} / ${a.max_score || '—'}</td><td>${pct}%</td>
            <td>${E.esc(E.fmtDate(a.submitted_at || a.started_at))}</td>
            <td><a class="btn sm ghost" href="#/result/${a.id}">التفاصيل</a></td></tr>`;
        }).join('')}</tbody></table></div>` : `<div class="card"><div class="empty"><div class="big">📊</div><div>لا نتائج بعد.</div></div></div>`}`;
  }

  return {
    teacherExams: teacherExams, examEditor: examEditor, results: results,
    studentExams: studentExams, take: take, result: result, grades: grades
  };
})();
