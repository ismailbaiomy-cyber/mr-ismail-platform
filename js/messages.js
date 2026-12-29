/* ============================================================
   messages.js — رسايل خاصة بين المعلم وطالبه (1:1)
   ============================================================ */
window.EduMessages = (function () {
  var E = window.Edu;
  var S = { threadId: null, channel: null, timer: null, lastId: 0, peer: null };

  function sb() { return E.sb; }

  function stop() {
    if (S.timer) { clearInterval(S.timer); S.timer = null; }
    if (S.channel) { try { E.sb.removeChannel(S.channel); } catch (e) {} S.channel = null; }
    S.threadId = null; S.lastId = 0; S.peer = null;
  }

  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso), now = new Date();
    var hm = d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return hm;
    return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }) + ' • ' + hm;
  }

  /* ---------------- صندوق الرسايل ---------------- */
  async function inbox(view) {
    stop();
    var me = E.state.profile;
    var isTeacher = me.role === 'teacher';
    view.innerHTML = '<div class="loading"><span class="spinner"></span> جارٍ التحميل…</div>';
    var r = await sb().rpc('edu_dm_inbox');
    if (r.error) throw r.error;
    var threads = r.data || [];

    view.innerHTML = `<div class="page-head">
        <div><h1>الرسايل</h1><div class="sub">${isTeacher ? 'محادثاتك مع طلابك — رسالة لكل طالب على حدة' : 'محادثاتك مع معلمك'}</div></div>
        ${isTeacher ? '<button class="btn gold" id="dmNew">+ محادثة جديدة</button>' : ''}
      </div>
      ${threads.length ? `<div class="card" style="padding:0;overflow:hidden">
        <div class="dm-list">${threads.map(function (t) {
          return `<a class="dm-row" href="#/messages/${t.thread_id}">
            <span class="dm-avatar">${E.esc((t.peer_name || '؟').slice(0, 1))}</span>
            <span class="dm-main">
              <span class="dm-name">${E.esc(t.peer_name || '—')}</span>
              <span class="dm-last">${t.last_body ? E.esc(String(t.last_body).slice(0, 70)) : 'لا رسايل بعد'}</span>
            </span>
            <span class="dm-side">
              <span class="small muted">${fmtTime(t.last_at)}</span>
              ${t.unread ? '<span class="dm-badge">' + t.unread + '</span>' : ''}
            </span>
          </a>`;
        }).join('')}</div></div>`
      : `<div class="card"><div class="empty"><div class="big">💬</div>
          <div>${isTeacher ? 'مفيش محادثات بعد. اضغط «محادثة جديدة» واختار طالب.' : 'مفيش رسايل لسه — المعلم هو اللي يبدأ المحادثة.'}</div></div></div>`}`;

    if (isTeacher) {
      var btn = document.getElementById('dmNew');
      if (btn) btn.onclick = newConversation;
    }
  }

  async function newConversation() {
    var list = await E.db.allMyStudents();
    if (!list.length) { E.toast('مفيش طلاب في فصولك. ضيف طالب الأول.', 'warn'); return; }
    var box = document.createElement('div');
    box.className = 'modal-back';
    box.innerHTML = `<div class="modal">
      <h3>محادثة جديدة</h3>
      <div class="field"><select class="input" id="dmPick">
        ${list.map(function (s) { return `<option value="${s.id}">${E.esc(s.full_name)} — ${E.esc(s.class_name || '')}</option>`; }).join('')}
      </select></div>
      <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px">
        <button class="btn ghost" id="dmCancel">إلغاء</button>
        <button class="btn gold" id="dmGo">فتح المحادثة</button>
      </div></div>`;
    document.body.appendChild(box);
    box.querySelector('#dmCancel').onclick = function () { box.remove(); };
    box.onclick = function (e) { if (e.target === box) box.remove(); };
    box.querySelector('#dmGo').onclick = async function () {
      var sid = box.querySelector('#dmPick').value;
      try {
        var r = await sb().rpc('edu_dm_open', { p_student: sid });
        if (r.error) throw r.error;
        box.remove();
        location.hash = '#/messages/' + r.data;
      } catch (e) { E.toast(E.errMsg(e), 'bad'); }
    };
  }

  /* ---------------- محادثة واحدة ---------------- */
  async function thread(view, id) {
    stop();
    S.threadId = id;
    var me = E.state.profile;
    view.innerHTML = '<div class="loading"><span class="spinner"></span> جارٍ التحميل…</div>';

    var t = await sb().from('edu_dm_threads').select('id,teacher_id,student_id').eq('id', id).maybeSingle();
    if (t.error) throw t.error;
    if (!t.data) { view.innerHTML = '<div class="card">المحادثة غير موجودة أو مش من محادثاتك.</div>'; return; }
    var peerId = t.data.teacher_id === me.id ? t.data.student_id : t.data.teacher_id;
    var p = await sb().from('edu_profiles').select('id,full_name,role').eq('id', peerId).maybeSingle();
    S.peer = (p.data || {}).full_name || '—';

    view.innerHTML = `<div class="page-head">
        <div><h1>${E.esc(S.peer)}</h1><div class="sub">${(p.data || {}).role === 'teacher' ? 'المعلم' : 'طالب'} • محادثة خاصة</div></div>
        <a class="btn ghost" href="#/messages">← كل الرسايل</a>
      </div>
      <div class="card dm-thread-card">
        <div class="dm-thread" id="dmThread"></div>
        <div class="dm-composer">
          <textarea class="input" id="dmBody" rows="1" placeholder="اكتب رسالتك…"></textarea>
          <button class="btn gold" id="dmSend">إرسال</button>
        </div>
      </div>`;

    var box = document.getElementById('dmThread');
    var body = document.getElementById('dmBody');

    function paint(msgs) {
      var atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
      box.innerHTML = msgs.length ? msgs.map(function (m) {
        var mine = m.sender_id === me.id;
        return `<div class="dm-bubble ${mine ? 'mine' : 'theirs'}">
          <div class="dm-text">${E.esc(m.body)}</div>
          <div class="dm-time">${fmtTime(m.created_at)}${mine ? '' : (m.read_by_teacher || m.read_by_student ? ' ✓' : '')}</div>
        </div>`;
      }).join('') : '<div class="empty small muted">ابدأ المحادثة بأول رسالة.</div>';
      if (atBottom || !msgs.length) box.scrollTop = box.scrollHeight;
      if (msgs.length) S.lastId = Math.max(S.lastId, Number(msgs[msgs.length - 1].id) || 0);
    }

    async function load(markRead) {
      var r = await sb().from('edu_dm_messages').select('*').eq('thread_id', id).order('created_at');
      if (r.error) throw r.error;
      paint(r.data || []);
      if (markRead !== false) { try { await sb().rpc('edu_dm_mark_read', { p_thread: id }); } catch (e) {} }
    }

    async function send() {
      var text = (body.value || '').trim();
      if (!text) return;
      body.value = '';
      try {
        var r = await sb().rpc('edu_dm_send', { p_thread: id, p_body: text });
        if (r.error) throw r.error;
        await load(false);
        refreshBadge();
      } catch (e) { E.toast(E.errMsg(e), 'bad'); body.value = text; }
    }

    document.getElementById('dmSend').onclick = send;
    body.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    body.addEventListener('input', function () {
      body.style.height = 'auto';
      body.style.height = Math.min(120, body.scrollHeight) + 'px';
    });

    await load(true);

    // تحديث لحظي + احتياطي كل ١٢ ثانية لو الاتصال اللحظي وقف
    try {
      var ch = E.sb.channel('edu-dm-' + id);
      ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'edu_dm_messages', filter: 'thread_id=eq.' + id },
        function () { load(true).then(refreshBadge).catch(function () {}); });
      ch.subscribe();
      S.channel = ch;
    } catch (e) {}
    S.timer = setInterval(function () {
      if (document.getElementById('dmThread')) load(true).then(refreshBadge).catch(function () {});
      else stop();
    }, 12000);
  }

  /* ---------------- شارة غير المقروء في القائمة ---------------- */
  async function refreshBadge() {
    try {
      var r = await sb().rpc('edu_dm_inbox');
      if (r.error) return;
      var total = (r.data || []).reduce(function (s, t) { return s + Number(t.unread || 0); }, 0);
      var link = document.querySelector('a[data-nav="#/messages"]');
      if (!link) return;
      var b = link.querySelector('.nav-badge');
      if (!total) { if (b) b.remove(); return; }
      if (!b) { b = document.createElement('span'); b.className = 'nav-badge'; link.appendChild(b); }
      b.textContent = total > 99 ? '99+' : String(total);
    } catch (e) {}
  }

  return { inbox: inbox, thread: thread, refreshBadge: refreshBadge, stop: stop, openWith: async function (studentId) {
    try {
      var r = await sb().rpc('edu_dm_open', { p_student: studentId });
      if (r.error) throw r.error;
      location.hash = '#/messages/' + r.data;
    } catch (e) { E.toast(E.errMsg(e), 'bad'); }
  } };
})();
