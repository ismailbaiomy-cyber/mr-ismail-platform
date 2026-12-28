/* ============================================================
   whiteboard.js — السبورة التفاعلية (المرحلة ٤)
   طبقتان: خلفية (PDF/صورة) + حبر. كل الإحداثيات نسبية 0..1.
   ============================================================ */
window.EduWB = (function () {
  var E = window.Edu;
  var S = null;
  var W = 1280, H = 720;

  function init(opts) {
    S = {
      root: opts.root, isTeacher: !!opts.isTeacher, send: opts.send || function () {},
      pages: [{ objs: [], bg: null }], cur: 0,
      tool: 'pen', color: '#0e2344', size: 4,
      canDraw: !!opts.isTeacher,
      drawing: null, sel: null, drag: null,
      imgCache: {}, lastLive: 0, pdf: null
    };
    build();
    bind();
    draw();
    if (!S.isTeacher) {
      S.send({ op: 'sync-request' });
      setStatus('وضع المشاهدة — المعلم يفتح لك الكتابة عند الحاجة.');
    } else {
      setStatus('');
    }
  }

  function setStatus(t) {
    var el = S && S.root ? S.root.querySelector('#wbStatus') : null;
    if (el) { el.textContent = t || ''; el.style.display = t ? 'block' : 'none'; }
  }

  /* ---------------- markup ---------------- */
  function build() {
    S.root.innerHTML = `
      <div class="wb">
        <div class="wb-bar">
          <div class="wb-group" id="wbTools">
            <button class="wb-btn active" data-tool="pen" title="قلم">✏️</button>
            <button class="wb-btn" data-tool="eraser" title="ممحاة">🧽</button>
            <button class="wb-btn" data-tool="line" title="خط">／</button>
            <button class="wb-btn" data-tool="arrow" title="سهم">↗</button>
            <button class="wb-btn" data-tool="rect" title="مستطيل">▭</button>
            <button class="wb-btn" data-tool="ellipse" title="دائرة">◯</button>
            <button class="wb-btn" data-tool="text" title="نص">🅰</button>
            <button class="wb-btn" data-tool="select" title="تحديد/تحريك">✥</button>
          </div>
          <div class="wb-group" id="wbColors">
            ${['#0e2344', '#c0392b', '#1f9d63', '#2b6cb0', '#c9a227', '#111111'].map(function (c, i) {
              return `<button class="wb-dot ${i === 0 ? 'active' : ''}" data-color="${c}" style="background:${c}"></button>`;
            }).join('')}
          </div>
          <div class="wb-group">
            <input type="range" id="wbSize" min="1" max="16" value="4" class="wb-size" title="حجم القلم">
          </div>
          <div class="wb-group">
            <button class="wb-btn" id="wbUndo" title="تراجع">↶</button>
            <button class="wb-btn" id="wbClear" title="مسح الصفحة">🗑</button>
            <button class="wb-btn" id="wbImg" title="إدراج صورة">🖼</button>
            <button class="wb-btn" id="wbCam" title="التقاط بالكاميرا">📷</button>
            <button class="wb-btn" id="wbPdf" title="فتح PDF">📄</button>
          </div>
          <div class="wb-group">
            <button class="wb-btn" id="wbPrev" title="الصفحة السابقة">▶</button>
            <span class="wb-pages" id="wbPages">1 / 1</span>
            <button class="wb-btn" id="wbNext" title="الصفحة التالية">◀</button>
            <button class="wb-btn" id="wbAddPage" title="صفحة جديدة">＋</button>
            <button class="wb-btn" id="wbDelPage" title="حذف الصفحة">－</button>
          </div>
          <div class="wb-group">
            <button class="wb-btn" id="wbPng" title="حفظ كصورة">PNG</button>
            <button class="wb-btn" id="wbPdfSave" title="حفظ PDF">PDF</button>
          </div>
          <div class="wb-group" id="wbTeacherOnly" style="${S.isTeacher ? '' : 'display:none'}">
            <label class="wb-toggle"><input type="checkbox" id="wbGrant"> السماح للطلاب بالكتابة</label>
          </div>
        </div>
        <div class="wb-status" id="wbStatus"></div>
        <div class="wb-stage" id="wbStage">
          <canvas id="wbBg" width="${W}" height="${H}"></canvas>
          <canvas id="wbInk" width="${W}" height="${H}"></canvas>
        </div>
        <input type="file" id="wbFile" accept="image/*" style="display:none">
        <input type="file" id="wbCamFile" accept="image/*" capture="environment" style="display:none">
        <input type="file" id="wbPdfFile" accept="application/pdf" style="display:none">
      </div>`;

    S.cvBg = S.root.querySelector('#wbBg');
    S.cv = S.root.querySelector('#wbInk');
    S.ctxBg = S.cvBg.getContext('2d');
    S.ctx = S.cv.getContext('2d');
    if (!S.isTeacher) S.root.querySelector('#wbTools').style.opacity = '.45';
  }

  /* ---------------- events ---------------- */
  function bind() {
    S.root.querySelectorAll('[data-tool]').forEach(function (b) {
      b.onclick = function () {
        if (!S.canDraw) { E.toast('الكتابة مغلقة — اطلب من المعلم السماح لك', 'warn'); return; }
        S.root.querySelectorAll('[data-tool]').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        S.tool = b.getAttribute('data-tool');
        S.sel = null;
        draw();
      };
    });
    S.root.querySelectorAll('[data-color]').forEach(function (b) {
      b.onclick = function () {
        S.root.querySelectorAll('[data-color]').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        S.color = b.getAttribute('data-color');
        if (S.sel) { S.sel.color = S.color; commit(null); }
      };
    });
    S.root.querySelector('#wbSize').oninput = function (e) { S.size = parseInt(e.target.value, 10) || 4; };

    S.root.querySelector('#wbUndo').onclick = function () { undo(); };
    S.root.querySelector('#wbClear').onclick = function () { clearPage(); };
    S.root.querySelector('#wbPrev').onclick = function () { goPage(-1); };
    S.root.querySelector('#wbNext').onclick = function () { goPage(1); };
    S.root.querySelector('#wbAddPage').onclick = function () { addPage(); };
    S.root.querySelector('#wbDelPage').onclick = function () { delPage(); };
    S.root.querySelector('#wbImg').onclick = function () { S.root.querySelector('#wbFile').click(); };
    S.root.querySelector('#wbCam').onclick = function () { S.root.querySelector('#wbCamFile').click(); };
    S.root.querySelector('#wbPdf').onclick = function () { S.root.querySelector('#wbPdfFile').click(); };
    S.root.querySelector('#wbFile').onchange = function (e) { insertImage(e.target.files[0]); e.target.value = ''; };
    S.root.querySelector('#wbCamFile').onchange = function (e) { insertImage(e.target.files[0]); e.target.value = ''; };
    S.root.querySelector('#wbPdfFile').onchange = function (e) { openPdf(e.target.files[0]); e.target.value = ''; };
    S.root.querySelector('#wbPng').onclick = function () { savePng(); };
    S.root.querySelector('#wbPdfSave').onclick = function () { savePdf(); };
    var grant = S.root.querySelector('#wbGrant');
    if (grant) grant.onchange = function () {
      S.send({ op: 'grant', value: grant.checked });
      E.toast(grant.checked ? 'الطلاب يمكنهم الكتابة الآن' : 'الكتابة مقصورة عليك', 'ok');
    };

    S.cv.addEventListener('pointerdown', onDown);
    S.cv.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    S.cv.addEventListener('touchstart', function (e) { e.preventDefault(); }, { passive: false });
  }

  function pos(e) {
    var r = S.cv.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    };
  }

  function onDown(e) {
    if (e.pointerType === 'touch' && e.isPrimary === false) return;
    if (!S.canDraw) { E.toast('الكتابة مغلقة — اطلب من المعلم السماح لك', 'warn', 2500); return; }
    try { if (S.cv.setPointerCapture) S.cv.setPointerCapture(e.pointerId); } catch (err) {}
    var p = pos(e);
    var page = S.pages[S.cur];

    if (S.tool === 'select') {
      var hit = null;
      for (var i = page.objs.length - 1; i >= 0; i--) {
        var o = page.objs[i];
        if (o.t === 'image' && p.x >= o.x && p.x <= o.x + o.w && p.y >= o.y && p.y <= o.y + o.h) { hit = o; break; }
      }
      S.sel = hit;
      if (hit) {
        var corner = (p.x > hit.x + hit.w - 0.05) && (p.y > hit.y + hit.h - 0.05);
        S.drag = { mode: corner ? 'resize' : 'move', ox: p.x - hit.x, oy: p.y - hit.y, w0: hit.w, h0: hit.h };
      }
      draw();
      return;
    }

    if (S.tool === 'text') {
      var txt = window.prompt('اكتب النص (عربي أو إنجليزي):');
      if (txt) {
        var obj = { t: 'text', x: p.x, y: p.y, text: txt, color: S.color, size: (S.size * 6) / H };
        page.objs.push(obj);
        commit({ op: 'add', page: S.cur, obj: obj });
      }
      return;
    }

    if (S.tool === 'pen' || S.tool === 'eraser') {
      S.drawing = { t: S.tool === 'pen' ? 'path' : 'erase', color: S.color, w: S.size / W, pts: [[p.x, p.y]] };
    } else {
      S.drawing = { t: 'shape', shape: S.tool, color: S.color, w: S.size / W, x1: p.x, y1: p.y, x2: p.x, y2: p.y };
    }
    draw();
  }

  function onMove(e) {
    if (!S.drawing && !S.drag) return;
    var p = pos(e);
    if (S.drag && S.sel) {
      if (S.drag.mode === 'move') {
        S.sel.x = Math.min(1 - S.sel.w, Math.max(0, p.x - S.drag.ox));
        S.sel.y = Math.min(1 - S.sel.h, Math.max(0, p.y - S.drag.oy));
      } else {
        S.sel.w = Math.max(0.05, Math.min(1 - S.sel.x, p.x - S.sel.x));
        S.sel.h = S.sel.w * (S.drag.h0 / S.drag.w0);
      }
      draw();
      return;
    }
    if (S.drawing.t === 'path' || S.drawing.t === 'erase') {
      S.drawing.pts.push([p.x, p.y]);
    } else {
      S.drawing.x2 = p.x; S.drawing.y2 = p.y;
    }
    draw();
    var now = Date.now();
    if (now - S.lastLive > 120) {
      S.lastLive = now;
      S.send({ op: 'live', page: S.cur, obj: S.drawing });
    }
  }

  function onUp() {
    if (S.drag && S.sel) {
      S.drag = null;
      var sel = S.sel;
      commit({ op: 'update', page: S.cur, index: S.pages[S.cur].objs.indexOf(sel), obj: sel });
      return;
    }
    if (!S.drawing) return;
    var d = S.drawing;
    S.drawing = null;
    if (d.t === 'shape') {
      var dx = Math.abs(d.x2 - d.x1), dy = Math.abs(d.y2 - d.y1);
      if (dx < 0.005 && dy < 0.005) { draw(); return; }
    }
    if ((d.t === 'path' || d.t === 'erase') && d.pts.length < 2) { draw(); return; }
    S.pages[S.cur].objs.push(d);
    commit({ op: 'add', page: S.cur, obj: d });
  }

  function commit(change) {
    draw();
    if (change) S.send(change);
    updatePagesLabel();
  }

  /* ---------------- operations ---------------- */
  function undo() {
    if (!S.canDraw) return;
    var p = S.pages[S.cur];
    if (!p.objs.length) return;
    p.objs.pop();
    commit({ op: 'undo', page: S.cur });
  }
  function clearPage() {
    if (!S.canDraw) return;
    S.pages[S.cur].objs = [];
    commit({ op: 'clear', page: S.cur });
  }
  function addPage() {
    if (!S.canDraw) return;
    S.pages.push({ objs: [], bg: null });
    S.cur = S.pages.length - 1;
    commit({ op: 'addpage', index: S.cur });
    draw();
  }
  function delPage() {
    if (!S.canDraw) return;
    if (S.pages.length === 1) { E.toast('لا يمكن حذف الصفحة الأخيرة', 'warn'); return; }
    var i = S.cur;
    S.pages.splice(i, 1);
    S.cur = Math.max(0, i - 1);
    commit({ op: 'delpage', index: i });
    draw();
  }
  function goPage(delta) {
    var n = S.cur + delta;
    if (n < 0 || n >= S.pages.length) return;
    S.cur = n;
    draw();
  }
  function updatePagesLabel() {
    var el = S.root.querySelector('#wbPages');
    if (el) el.textContent = (Math.min(S.cur, S.pages.length - 1) + 1) + ' / ' + S.pages.length;
  }

  /* ---------------- images ---------------- */
  function downscale(img, max, cb) {
    var scale = Math.min(1, max / Math.max(img.width, img.height));
    var c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    cb(c.toDataURL('image/jpeg', 0.72));
  }

  function insertImage(file) {
    if (!S.canDraw) { E.toast('الكتابة مغلقة — اطلب من المعلم السماح لك', 'warn'); return; }
    if (!file) return;
    var rd = new FileReader();
    rd.onload = function () {
      var img = new Image();
      img.onload = function () {
        downscale(img, 1000, function (src) {
          var ratio = img.height / img.width;
          var w = 0.42, h = Math.min(0.8, w * ratio * (W / H));
          var obj = { t: 'image', src: src, x: 0.29, y: 0.12, w: w, h: h };
          S.pages[S.cur].objs.push(obj);
          commit({ op: 'add', page: S.cur, obj: obj });
        });
      };
      img.onerror = function () { E.toast('تعذّر قراءة الصورة', 'bad'); };
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  }

  /* ---------------- pdf ---------------- */
  function openPdf(file) {
    if (!S.canDraw) { E.toast('الكتابة مغلقة — اطلب من المعلم السماح لك', 'warn'); return; }
    if (!file) return;
    if (!window.pdfjsLib) { E.toast('قارئ PDF غير محمّل', 'bad'); return; }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    setStatus('جارٍ فتح الملف…');
    var url = URL.createObjectURL(file);
    window.pdfjsLib.getDocument(url).promise.then(function (pdf) {
      var n = Math.min(pdf.numPages, 20);
      setStatus('جارٍ تحويل ' + n + ' صفحة…');
      var chain = Promise.resolve();
      var firstIndex = S.pages.length;
      for (var i = 1; i <= n; i++) {
        (function (num) {
          chain = chain.then(function () {
            return pdf.getPage(num).then(function (page) {
              var vp = page.getViewport({ scale: 1 });
              var scale = W / vp.width;
              var v = page.getViewport({ scale: scale });
              var c = document.createElement('canvas');
              c.width = W; c.height = Math.round(v.height);
              var ctx = c.getContext('2d');
              ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
              return page.render({ canvasContext: ctx, viewport: v }).promise.then(function () {
                var src = c.toDataURL('image/jpeg', 0.72);
                var pageObj = { objs: [], bg: src };
                if (num === 1) {
                  S.pages.push(pageObj);
                } else {
                  S.pages.push(pageObj);
                }
                S.send({ op: 'addpage-bg', index: S.pages.length - 1, bg: src });
              });
            });
          });
        })(i);
      }
      return chain.then(function () {
        // remove the initial empty page if it was unused
        if (firstIndex === 1 && S.pages[0].objs.length === 0 && !S.pages[0].bg) {
          S.pages.shift();
          S.send({ op: 'delpage', index: 0 });
        }
        S.cur = Math.max(0, S.pages.length - n);
        setStatus('');
        draw();
        E.toast('تم فتح ' + n + ' صفحة من الملف', 'ok');
      });
    }).catch(function (e) {
      setStatus('');
      E.toast('تعذّر فتح PDF: ' + (e && e.message ? e.message : ''), 'bad');
    });
  }

  /* ---------------- save ---------------- */
  function composePage(i) {
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    var p = S.pages[i];
    if (p.bg) {
      var img = getImg(p.bg);
      if (img.complete) ctx.drawImage(img, 0, 0, W, H);
    }
    p.objs.forEach(function (o) { drawObj(ctx, o); });
    return c;
  }
  function savePng() {
    try {
      var c = composePage(S.cur);
      var a = document.createElement('a');
      a.download = 'board-page-' + (S.cur + 1) + '.png';
      a.href = c.toDataURL('image/png');
      a.click();
      E.toast('تم تنزيل الصورة', 'ok');
    } catch (e) { E.toast('تعذّر الحفظ: ' + e.message, 'bad'); }
  }
  function savePdf() {
    if (!window.jspdf || !window.jspdf.jsPDF) { E.toast('مولّد PDF غير محمّل', 'bad'); return; }
    try {
      var doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'px', format: [W, H] });
      for (var i = 0; i < S.pages.length; i++) {
        if (i > 0) doc.addPage([W, H], 'landscape');
        var c = composePage(i);
        doc.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, W, H);
      }
      doc.save('board.pdf');
      E.toast('تم تنزيل ملف PDF', 'ok');
    } catch (e) { E.toast('تعذّر الحفظ: ' + e.message, 'bad'); }
  }

  /* ---------------- drawing ---------------- */
  function getImg(src) {
    if (!S.imgCache[src]) {
      var im = new Image();
      im.src = src;
      im.onload = function () { draw(); };
      S.imgCache[src] = im;
    }
    return S.imgCache[src];
  }

  function drawObj(ctx, o) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = o.color || '#000';
    ctx.fillStyle = o.color || '#000';
    ctx.lineWidth = Math.max(1, (o.w || 0.003) * W);
    if (o.t === 'path' || o.t === 'erase') {
      if (o.t === 'erase') ctx.globalCompositeOperation = 'destination-out';
      if (o.t === 'erase') ctx.lineWidth = Math.max(10, (o.w || 0.01) * W * 3);
      var pts = o.pts || [];
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0][0] * W, pts[0][1] * H, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fillStyle = o.color; ctx.fill();
      } else if (pts.length) {
        ctx.beginPath();
        ctx.moveTo(pts[0][0] * W, pts[0][1] * H);
        for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * W, pts[i][1] * H);
        ctx.stroke();
      }
    } else if (o.t === 'shape') {
      var x1 = o.x1 * W, y1 = o.y1 * H, x2 = o.x2 * W, y2 = o.y2 * H;
      ctx.beginPath();
      if (o.shape === 'line' || o.shape === 'arrow') {
        ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        if (o.shape === 'arrow') {
          var ang = Math.atan2(y2 - y1, x2 - x1);
          var len = 18;
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - len * Math.cos(ang - 0.4), y2 - len * Math.sin(ang - 0.4));
          ctx.lineTo(x2 - len * Math.cos(ang + 0.4), y2 - len * Math.sin(ang + 0.4));
          ctx.closePath(); ctx.fill();
        }
      } else if (o.shape === 'rect') {
        ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      } else if (o.shape === 'ellipse') {
        ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (o.t === 'text') {
      var size = Math.max(14, (o.size || 0.03) * H);
      ctx.font = '700 ' + size + 'px Cairo, "Segoe UI", Tahoma, sans-serif';
      ctx.textAlign = 'right';
      ctx.direction = 'rtl';
      var lines = String(o.text).split('\n');
      lines.forEach(function (ln, idx) {
        ctx.fillText(ln, o.x * W, o.y * H + idx * size * 1.25);
      });
    } else if (o.t === 'image') {
      var im = getImg(o.src);
      if (im.complete && im.naturalWidth) ctx.drawImage(im, o.x * W, o.y * H, o.w * W, o.h * H);
    }
    ctx.restore();
  }

  function draw() {
    if (!S) return;
    if (S.cur >= S.pages.length) S.cur = S.pages.length - 1;
    if (S.cur < 0) S.cur = 0;
    var p = S.pages[S.cur] || { objs: [], bg: null };
    S.ctxBg.setTransform(1, 0, 0, 1, 0, 0);
    S.ctxBg.clearRect(0, 0, W, H);
    S.ctxBg.fillStyle = '#ffffff';
    S.ctxBg.fillRect(0, 0, W, H);
    if (p.bg) {
      var im = getImg(p.bg);
      if (im.complete && im.naturalWidth) S.ctxBg.drawImage(im, 0, 0, W, H);
    }
    S.ctx.setTransform(1, 0, 0, 1, 0, 0);
    S.ctx.clearRect(0, 0, W, H);
    p.objs.forEach(function (o) { drawObj(S.ctx, o); });
    if (S.drawing) drawObj(S.ctx, S.drawing);
    if (S.sel) {
      S.ctx.save();
      S.ctx.strokeStyle = '#c9a227';
      S.ctx.lineWidth = 3;
      S.ctx.setLineDash([8, 6]);
      S.ctx.strokeRect(S.sel.x * W, S.sel.y * H, S.sel.w * W, S.sel.h * H);
      S.ctx.restore();
    }
    updatePagesLabel();
  }

  /* ---------------- remote events ---------------- */
  function handle(p) {
    if (!S || !p) return;
    if (p.op === 'live') {
      if (p.page !== S.cur) return;
      S.remote = p.obj;
      draw();
      S.ctx.save();
      drawObj(S.ctx, p.obj);
      S.ctx.restore();
      return;
    }
    if (p.op === 'add') {
      while (S.pages.length <= p.page) S.pages.push({ objs: [], bg: null });
      S.pages[p.page].objs.push(p.obj);
      if (p.page === S.cur) draw();
      return;
    }
    if (p.op === 'undo') { if (S.pages[p.page]) { S.pages[p.page].objs.pop(); if (p.page === S.cur) draw(); } return; }
    if (p.op === 'update') { if (S.pages[p.page] && S.pages[p.page].objs[p.index]) { S.pages[p.page].objs[p.index] = p.obj; if (p.page === S.cur) draw(); } return; }
    if (p.op === 'clear') { if (S.pages[p.page]) { S.pages[p.page].objs = []; if (p.page === S.cur) draw(); } return; }
    if (p.op === 'addpage') { S.pages.push({ objs: [], bg: null }); if (S.pages.length === 1) S.cur = 0; draw(); return; }
    if (p.op === 'addpage-bg') {
      while (S.pages.length <= p.index) S.pages.push({ objs: [], bg: null });
      S.pages[p.index].bg = p.bg;
      draw();
      return;
    }
    if (p.op === 'delpage') { if (S.pages.length > 1) { S.pages.splice(p.index, 1); S.cur = Math.min(S.cur, S.pages.length - 1); draw(); } return; }
    if (p.op === 'grant') { setCanDraw(!!p.value); return; }
    if (p.op === 'sync-request') { if (S.isTeacher) sendSnapshot(); return; }
    if (p.op === 'snapshot-page') {
      while (S.pages.length <= p.index) S.pages.push({ objs: [], bg: null });
      S.pages[p.index] = { objs: (p.page && p.page.objs) || [], bg: (p.page && p.page.bg) || null };
      draw();
      return;
    }
    if (p.op === 'snapshot') {
      S.pages = (p.pages || []).map(function (pg) { return { objs: pg.objs || [], bg: pg.bg || null }; });
      if (!S.pages.length) S.pages = [{ objs: [], bg: null }];
      S.cur = Math.min(S.cur, S.pages.length - 1);
      draw();
      return;
    }
    if (p.op === 'page-change') { S.cur = Math.min(p.index, S.pages.length - 1); draw(); return; }
  }

  function sendSnapshot() {
    if (!S) return;
    var payload = { op: 'snapshot', pages: S.pages };
    var size = 0;
    try { size = JSON.stringify(payload).length; } catch (e) {}
    if (size < 400000) { S.send(payload); return; }
    // كبير جدًا: صفحة صفحة
    S.send({ op: 'snapshot', pages: [] });
    S.pages.forEach(function (pg, i) {
      S.send({ op: 'snapshot-page', index: i, page: pg });
    });
  }

  function setCanDraw(v) {
    if (!S) return;
    S.canDraw = v;
    var t = S.root.querySelector('#wbTools');
    if (t) t.style.opacity = v ? '1' : '.45';
    setStatus(v ? (S.isTeacher ? '' : 'يمكنك الكتابة الآن — المعلم سمح لك.') : (S.isTeacher ? '' : 'وضع المشاهدة — المعلم يفتح لك الكتابة عند الحاجة.'));
  }

  function destroy() {
    if (!S) return;
    try { window.removeEventListener('pointerup', onUp); } catch (e) {}
    S = null;
  }

  return { init: init, handle: handle, setCanDraw: setCanDraw, destroy: destroy, state: function () { return S; } };
})();
