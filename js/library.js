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
  // Supabase Storage rejects non-ASCII object keys, so the stored name is ASCII-only;
  // the original file name lives in edu_materials.title and is what people see.
  function storageKey(name) {
    var m = String(name || '').match(/\.([A-Za-z0-9]{1,8})$/);
    var ext = m ? m[1].toLowerCase() : 'bin';
    return Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
  }

  async function list(classId) {
    var r = await sb().from('edu_materials').select('*').eq('class_id', classId).order('created_at', { ascending: false });
    if (r.error) throw r.error;
    return r.data || [];
  }

  async function signedUrl(path) {
    var r = await sb().storage.from(BUCKET).createSignedUrl(path, 3600);
    if (r.error) throw r.error;
    return r.data.signedUrl;
  }

  function html(rows, canEdit) {
    return `<div class="card" id="libCard">
      <div class="card-head">
        <h3 style="margin:0">ملفات ومذكرات الفصل (${rows.length})</h3>
        ${canEdit ? `<label class="btn sm gold" style="cursor:pointer">
            + رفع ملفات
            <input type="file" id="libInput" multiple style="display:none">
          </label>` : ''}
      </div>
      ${canEdit ? `<div class="hint" style="margin-bottom:10px">PDF، صور، فيديو، وورد أو إكسل — حتى ${MAX_MB} ميجابايت للملف. الطلاب في الفصل بس هما اللي يشوفوها.</div>` : ''}
      <div id="libList">${rows.length ? rows.map(function (m) {
        return `<div class="lib-row">
          <span class="lib-ico">${icon(m.mime, m.title)}</span>
          <span class="lib-main"><strong>${E.esc(m.title)}</strong>
            <span class="small muted">${fmtSize(m.size_bytes)} • ${E.esc(E.fmtDateTime(m.created_at))}</span></span>
          <span class="lib-actions">
            <button class="btn sm" data-open="${m.id}">فتح</button>
            ${canEdit ? `<button class="btn sm ghost" data-del="${m.id}">حذف</button>` : ''}
          </span>
        </div>`;
      }).join('') : `<div class="empty"><div class="big">📚</div><div>لا ملفات بعد${canEdit ? ' — ارفع أول ملف من الزر فوق.' : '.'}</div></div>`}</div>
      <div class="err-text" id="libErr"></div>
    </div>`;
  }

  function bind(box, classId, canEdit, reload) {
    var rows = null;
    function find(id) {
      return (rows || []).filter(function (m) { return m.id === id; })[0];
    }
    var input = document.getElementById('libInput');
    if (input) {
      input.onchange = async function () {
        var files = [].slice.call(input.files || []);
        if (!files.length) return;
        var errEl = document.getElementById('libErr');
        if (errEl) errEl.textContent = '';
        var done = 0, failed = [];
        for (var i = 0; i < files.length; i++) {
          var f = files[i];
          if (f.size > MAX_MB * 1048576) { failed.push(f.name + ' (أكبر من ' + MAX_MB + ' ميجا)'); continue; }
          var path = classId + '/' + storageKey(f.name);
          var up = await sb().storage.from(BUCKET).upload(path, f, { cacheControl: '3600', upsert: false, contentType: f.type || 'application/octet-stream' });
          if (up.error) { failed.push(f.name + ' (' + err(up.error) + ')'); continue; }
          var ins = await sb().from('edu_materials').insert({
            class_id: classId, title: f.name, path: path, mime: f.type || null,
            size_bytes: f.size, uploaded_by: E.state.profile.id
          });
          if (ins.error) {
            await sb().storage.from(BUCKET).remove([path]);
            failed.push(f.name + ' (' + err(ins.error) + ')');
            continue;
          }
          done++;
        }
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
      b.onclick = async function () {
        var id = b.getAttribute('data-open');
        var m = (ROWS[classId] || []).filter(function (x) { return x.id === id; })[0];
        if (!m) return;
        b.disabled = true;
        try {
          var url = await signedUrl(m.path);
          window.open(url, '_blank', 'noopener');
        } catch (e) {
          E.toast('تعذّر فتح الملف: ' + err(e), 'bad');
        }
        b.disabled = false;
      };
    });

    E.$$('[data-del]', box).forEach(function (b) {
      b.onclick = async function () {
        var id = b.getAttribute('data-del');
        var m = (ROWS[classId] || []).filter(function (x) { return x.id === id; })[0];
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

  async function render(box, classId, canEdit) {
    box.innerHTML = '<div class="card"><div class="loading"><span class="spinner"></span> جارٍ تحميل الملفات…</div></div>';
    var rows;
    try { rows = await list(classId); } catch (e) {
      box.innerHTML = '<div class="card"><p class="err-text">' + E.esc(err(e)) + '</p></div>';
      return;
    }
    ROWS[classId] = rows;
    box.innerHTML = html(rows, canEdit);
    bind(box, classId, canEdit, function () { render(box, classId, canEdit); });
  }

  return { render: render, list: list };
})();
