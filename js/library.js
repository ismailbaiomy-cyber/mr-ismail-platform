/* library.js — ملفات ومذكرات الفصل (Supabase Storage + edu_materials) */
window.EduLib = (function () {
  var E = window.Edu;
  // app.js loads after this file, so the client is resolved on first use
  var sbCache = null;
  function sb() { if (!sbCache) sbCache = window.Edu.sb; return sbCache; }

  var BUCKET = 'edu-files';
  var ROWS = {};   // classId -> last loaded rows, used by the open/delete handlers
  var MAX_MB = 50;

  function err(e) { return (e && (e.message || e.error_description)) || 'حدث خطأ'; }
  function fmtSize(b) {
    if (!b) return '';
    if (b < 1024) return b + ' بايت';
    if (b < 1048576) return (b / 1024).toFixed(0) + ' كيلوبايت';
    return (b / 1048576).toFixed(1) + ' ميجابايت';
  }
  function icon(mime, name) {
    var n = String(name || '').toLowerCase();
    if (/pdf/.test(mime) || /\.pdf$/.test(n)) return '📕';
    if (/^image\//.test(mime) || /\.(png|jpe?g|webp|gif)$/.test(n)) return '🖼️';
    if (/^video\//.test(mime) || /\.(mp4|mov|webm)$/.test(n)) return '🎬';
    if (/^audio\//.test(mime) || /\.(mp3|m4a|ogg)$/.test(n)) return '🎧';
    if (/\.(xlsx?|csv)$/.test(n) || /spreadsheet|excel/.test(mime)) return '📊';
    if (/\.docx?$/.test(n) || /wordprocessing/.test(mime)) return '📄';
    return '📎';
  }
  function kindOf(mime, name) {
    var n = String(name || '').toLowerCase();
    if (/^image\//.test(mime) || /\.(png|jpe?g|webp|gif)$/.test(n)) return 'image';
    if (/pdf/.test(mime) || /\.pdf$/.test(n)) return 'pdf';
    if (/^video\//.test(mime) || /\.(mp4|mov|webm)$/.test(n)) return 'video';
    if (/^audio\//.test(mime) || /\.(mp3|m4a|ogg)$/.test(n)) return 'audio';
    if (/^text\/|json|csv/.test(mime) || /\.(txt|md|csv|json)$/.test(n)) return 'text';
    return 'other';
  }
  // Supabase Storage rejects non-ASCII object keys, so the stored name is ASCII-only;
  // the original file name lives in edu_materials.title and is what people see.
  function storageKey(name) {
    var m = String(name || '').match(/\.([A-Za-z0-9]{1,8})$/);
    var ext = m ? m[1].toLowerCase() : 'bin';
    return Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
  }

  async function list(classId, lessonId) {
    var q = sb().from('edu_materials').select('*').eq('class_id', classId);
    if (lessonId) q = q.eq('lesson_id', lessonId);
    var r = await q.order('created_at', { ascending: false });
    if (r.error) throw r.error;
    return r.data || [];
  }

  async function signedUrl(path) {
    var r = await sb().storage.from(BUCKET).createSignedUrl(path, 3600);
    if (r.error) throw r.error;
    return r.data.signedUrl;
  }

  /* Upload through XHR so we can show real progress; the JS client's upload()
     gives no progress events. */
  function uploadWithProgress(path, file, onProgress) {
    return new Promise(function (resolve, reject) {
      var session = E.state.session;
      if (!session || !session.access_token) { reject(new Error('انتهت الجلسة — سجّل الدخول من جديد')); return; }
      var url = E.cfg.SUPABASE_URL + '/storage/v1/object/' + BUCKET + '/' + path.split('/').map(encodeURIComponent).join('/');
      var xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.setRequestHeader('Authorization', 'Bearer ' + session.access_token);
      xhr.setRequestHeader('apikey', E.cfg.SUPABASE_ANON_KEY);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.setRequestHeader('x-upsert', 'false');
      xhr.setRequestHeader('cache-control', '3600');
      xhr.upload.onprogress = function (e) { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) {
          if (onProgress) onProgress(1);
          resolve(true);
        } else {
          var msg = '';
          try { msg = JSON.parse(xhr.responseText).message || ''; } catch (e) {}
          reject(new Error(msg || ('فشل الرفع (' + xhr.status + ')')));
        }
      };
      xhr.onerror = function () { reject(new Error('تعذّر الاتصال بالسيرفر — تحقق من النت')); };
      xhr.ontimeout = function () { reject(new Error('انتهت مدة الرفع')); };
      xhr.send(file);
    });
  }

  function previewModal(m) {
    var k = kindOf(m.mime, m.title);
    E.modal({
      title: m.title,
      wide: true,
      body: `<div class="prev-wrap" id="prevBody"><div class="loading"><span class="spinner"></span> جارٍ فتح الملف…</div></div>
             <div class="row" style="margin-top:10px">
               <a class="btn sm ghost" id="prevTab" target="_blank" rel="noopener" style="display:none">فتح في تاب جديد</a>
               <span class="small muted" id="prevMeta">${fmtSize(m.size_bytes)} • ${E.esc(E.fmtDateTime(m.created_at))}</span>
             </div>`,
      actions: [{ label: 'إغلاق', cls: 'ghost' }]
    });
    (async function () {
      var box = document.getElementById('prevBody');
      var tab = document.getElementById('prevTab');
      try {
        var url = await signedUrl(m.path);
        tab.href = url;
        tab.style.display = '';
        if (k === 'image') box.innerHTML = '<img src="' + url + '" alt="" class="prev-img">';
        else if (k === 'pdf') box.innerHTML = '<iframe src="' + url + '" class="prev-frame" title=""></iframe>';
        else if (k === 'video') box.innerHTML = '<video src="' + url + '" controls class="prev-video"></video>';
        else if (k === 'audio') box.innerHTML = '<audio src="' + url + '" controls style="width:100%"></audio>';
        else if (k === 'text') {
          var res = await fetch(url);
          var txt = await res.text();
          box.innerHTML = '<pre class="prev-text">' + E.esc(txt.slice(0, 20000)) + '</pre>';
        } else {
          box.innerHTML = '<div class="note-box">ده نوع ملف مش بيتعرض جوه المنصة. استخدم «فتح في تاب جديد» أو نزّله وافتحه على جهازك.</div>';
        }
      } catch (e) {
        box.innerHTML = '<p class="err-text">تعذّر فتح الملف: ' + E.esc(err(e)) + '</p>';
      }
    })();
  }

  function html(rows, canEdit, lessonMode) {
    return `<div class="card" id="libCard">
      <div class="card-head">
        <h3 style="margin:0">${lessonMode ? 'ملفات هذه الحصة' : 'ملفات ومذكرات الفصل'} (${rows.length})</h3>
        ${canEdit ? `<label class="btn sm gold" style="cursor:pointer">
            + رفع ملفات
            <input type="file" id="libInput" multiple style="display:none">
          </label>` : ''}
      </div>
      ${canEdit ? `<div class="hint" style="margin-bottom:10px">PDF، صور، فيديو، وورد أو إكسل — حتى ${MAX_MB} ميجابايت للملف. الطلاب في الفصل بس هما اللي يشوفوها.</div>` : ''}
      <div id="libProg" style="display:none" class="lib-prog">
        <div class="lib-prog-bar"><span id="libProgFill"></span></div>
        <div class="small muted" id="libProgText">جارٍ الرفع…</div>
      </div>
      <div id="libList">${rows.length ? rows.map(function (m) {
        return `<div class="lib-row">
          <span class="lib-ico">${icon(m.mime, m.title)}</span>
          <span class="lib-main"><strong>${E.esc(m.title)}</strong>
            <span class="small muted">${fmtSize(m.size_bytes)} • ${E.esc(E.fmtDateTime(m.created_at))}</span></span>
          <span class="lib-actions">
            <button class="btn sm" data-open="${m.id}">معاينة</button>
            ${canEdit ? `<button class="btn sm ghost" data-del="${m.id}">حذف</button>` : ''}
          </span>
        </div>`;
      }).join('') : `<div class="empty"><div class="big">📚</div><div>لا ملفات بعد${canEdit ? ' — ارفع أول ملف من الزر فوق.' : '.'}</div></div>`}</div>
      <div class="err-text" id="libErr"></div>
    </div>`;
  }

  function bind(box, classId, canEdit, reload, lessonId) {
    var key = classId + (lessonId ? '|' + lessonId : '');
    var input = document.getElementById('libInput');
    if (input) {
      input.onchange = async function () {
        var files = [].slice.call(input.files || []);
        if (!files.length) return;
        var errEl = document.getElementById('libErr');
        var prog = document.getElementById('libProg');
        var fill = document.getElementById('libProgFill');
        var ptext = document.getElementById('libProgText');
        if (errEl) errEl.textContent = '';
        if (prog) prog.style.display = '';

        var done = 0, failed = [];
        for (var i = 0; i < files.length; i++) {
          var f = files[i];
          var label = files.length > 1 ? '(' + (i + 1) + '/' + files.length + ') ' + f.name : f.name;
          if (f.size > MAX_MB * 1048576) { failed.push(f.name + ' (أكبر من ' + MAX_MB + ' ميجا)'); continue; }
          var path = classId + '/' + storageKey(f.name);
          try {
            if (ptext) ptext.textContent = 'جارٍ رفع ' + label + ' — 0%';
            await uploadWithProgress(path, f, function (p) {
              var pct = Math.round(p * 100);
              if (fill) fill.style.width = pct + '%';
              if (ptext) ptext.textContent = 'جارٍ رفع ' + label + ' — ' + pct + '%';
            });
            var ins = await sb().from('edu_materials').insert({
              class_id: classId, lesson_id: lessonId || null, title: f.name, path: path, mime: f.type || null,
              size_bytes: f.size, uploaded_by: E.state.profile.id
            });
            if (ins.error) {
              await sb().storage.from(BUCKET).remove([path]);
              failed.push(f.name + ' (' + err(ins.error) + ')');
              continue;
            }
            done++;
          } catch (e) {
            failed.push(f.name + ' (' + err(e) + ')');
          }
          if (fill) fill.style.width = '0%';
        }

        if (prog) prog.style.display = 'none';
        if (done) E.toast('تم رفع ' + done + ' ملف', 'ok');
        if (failed.length) {
          if (errEl) errEl.textContent = 'تعذّر رفع: ' + failed.join(' • ');
          E.toast('فشل رفع ' + failed.length + ' ملف', 'bad');
        }
        input.value = '';
        reload();
      };
    }

    E.$$('[data-open]', box).forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-open');
        var m = (ROWS[key] || []).filter(function (x) { return x.id === id; })[0];
        if (m) previewModal(m);
      };
    });

    E.$$('[data-del]', box).forEach(function (b) {
      b.onclick = async function () {
        var id = b.getAttribute('data-del');
        var m = (ROWS[key] || []).filter(function (x) { return x.id === id; })[0];
        if (!m) return;
        var ok = await E.confirm('حذف الملف', 'سيُحذف «' + m.title + '» من الفصل نهائيًا.', 'حذف');
        if (!ok) return;
        await sb().storage.from(BUCKET).remove([m.path]);
        var r = await sb().from('edu_materials').delete().eq('id', id);
        if (r.error) { E.toast(err(r.error), 'bad'); return; }
        E.toast('تم الحذف', 'ok');
        reload();
      };
    });
  }

  async function render(box, classId, canEdit, lessonId) {
    var key = classId + (lessonId ? '|' + lessonId : '');
    box.innerHTML = '<div class="card"><div class="loading"><span class="spinner"></span> جارٍ تحميل الملفات…</div></div>';
    var rows;
    try { rows = await list(classId, lessonId); } catch (e) {
      box.innerHTML = '<div class="card"><p class="err-text">' + E.esc(err(e)) + '</p></div>';
      return;
    }
    ROWS[key] = rows;
    box.innerHTML = html(rows, canEdit, !!lessonId);
    bind(box, classId, canEdit, function () { render(box, classId, canEdit, lessonId); }, lessonId);
  }

  return { render: render, list: list };
})();
