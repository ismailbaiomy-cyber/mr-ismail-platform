/* ============================================================
   room.js — الفصل المباشر (المرحلة ٣)
   WebRTC audio (star topology: المعلم هو المحور) + Supabase Realtime
   ============================================================ */
window.EduRoom = (function () {
  var E = window.Edu;
  var db = E.db;
  var ICE = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ];
  var TEST_AUDIO = /[?&]testaudio=1/.test(location.search) || (function () {
    try { return localStorage.getItem('edu_testaudio') === '1'; } catch (e) { return false; }
  })();

  var R = null; // active room state

  function log() { try { console.log.apply(console, ['[room]'].concat([].slice.call(arguments))); } catch (e) {} }

  /* ---------------- mic ---------------- */
  function withTimeout(promise, ms, label) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () {
        if (done) return;
        done = true;
        var err = new Error(label || 'انتهت مهلة طلب الميكروفون');
        err.name = 'TimeoutError';
        reject(err);
      }, ms);
      promise.then(function (v) { if (!done) { done = true; clearTimeout(t); resolve(v); } },
                   function (e) { if (!done) { done = true; clearTimeout(t); reject(e); } });
    });
  }

  async function getMic() {
    var constraints = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        var e0 = new Error('no media devices');
        e0.name = 'NotFoundError';
        throw e0;
      }
      return await withTimeout(navigator.mediaDevices.getUserMedia(constraints), 8000, 'mic timeout');
    } catch (e) {
      if (TEST_AUDIO) {
        // مسار اختبار فقط: نغمة صامتة لاختبار مرور الصوت في متصفح بلا ميكروفون
        var ctx = new (window.AudioContext || window.webkitAudioContext)();
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        gain.gain.value = 0.02;
        var dest = ctx.createMediaStreamDestination();
        osc.frequency.value = 440;
        osc.connect(gain); gain.connect(dest); osc.start();
        log('test audio fallback in use');
        return dest.stream;
      }
      throw e;
    }
  }

  function micErrorText(e) {
    var n = (e && e.name) || '';
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'المتصفح رفض إذن الميكروفون. افتح إعدادات الموقع واسمح بالميكروفون ثم أعد المحاولة.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'لا يوجد ميكروفون متاح على هذا الجهاز.';
    if (n === 'NotReadableError') return 'الميكروفون مشغول بتطبيق آخر.';
    if (n === 'TimeoutError') return 'لم يستجب المتصفح لطلب الميكروفون. اضغط زر الميكروفون وحاول مرة أخرى، وتأكد من السماح للموقع بالميكروفون.';
    return 'تعذّر تشغيل الميكروفون: ' + (e && e.message ? e.message : 'خطأ غير معروف');
  }

  /* ---------------- main ---------------- */
  async function open(view, lessonId) {
    if (R) { try { teardown(); } catch (e) {} }
    R = null;
    var me = E.state.profile;
    if (lessonId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(lessonId)) {
      var byCode = await db.getLessonByCode(String(lessonId).toUpperCase());
      if (byCode) { location.replace('#/room/' + byCode.id); return; }
      view.innerHTML = '<div class="card">الحصة غير موجودة. راجع رابط الحصة مع المعلم.</div>'; return;
    }
    var lesson = await db.getLesson(lessonId);
    if (!lesson) { view.innerHTML = '<div class="card">الحصة غير موجودة.</div>'; return; }
    var cls = await db.getClass(lesson.class_id);
    var isTeacher = me.role === 'teacher' && lesson.teacher_id === me.id;

    R = {
      lesson: lesson, cls: cls, me: me, isTeacher: isTeacher,
      channel: null, peers: {}, presence: {}, prevIds: {},
      micStream: null, micTrack: null, micOn: false, hand: false,
      chatMode: (cls || {}).chat_mode || 'all', ended: false, startedAt: Date.now()
    };
    window.__eduRoom = R;

    view.innerHTML = shell(lesson, cls, me, isTeacher);
    bindUi(view);
    paintTiles();

    // attendance / lesson state
    try {
      var j = await E.sb.rpc('edu_lesson_join', { p_lesson_id: lessonId });
      if (j.error) throw j.error;
      R.joinInfo = j.data;
    } catch (e) {
      E.toast(E.errMsg(e), 'bad', 6000);
      view.innerHTML = '<div class="card"><h3>لا يمكن دخول الحصة</h3><p class="err-text">' + E.esc(E.errMsg(e)) + '</p>' +
        '<a class="btn ghost" href="#/home">رجوع</a></div>';
      return;
    }

    await connectChannel();
    await loadChat();

    if (isTeacher) {
      try {
        R.micStream = await getMic();
        R.micTrack = R.micStream.getAudioTracks()[0];
        R.micOn = true;
        R.micTrack.enabled = true;
        updateMicUi();
      } catch (e) {
        E.toast(micErrorText(e), 'warn', 8000);
        setStatus('لم يتم تشغيل الميكروفون — يمكنك السماع والكتابة. اضغط زر الميكروفون للمحاولة مرة أخرى.');
      }
    }

    window.addEventListener('pagehide', leaveQuiet);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', function () { setStatus('انقطع الاتصال بالإنترنت… جارٍ المحاولة'); });
  }

  /* ---------------- shell ---------------- */
  function shell(lesson, cls, me, isTeacher) {
    return `<div class="room">
      <div class="room-top">
        <div class="room-title">
          <span class="live-dot"></span>
          <div><strong>${E.esc(lesson.title)}</strong>
            <div class="small muted">${E.esc((cls || {}).name || '')} • <span id="roomTimer">00:00</span></div></div>
        </div>
        <div class="row">
          ${isTeacher
            ? `<button class="btn sm" id="micBtn">🎙 إيقاف الميكروفون</button>
               <button class="btn sm ghost" id="endBtn">إنهاء الحصة</button>`
            : `<button class="btn sm gold" id="handBtn">✋ رفع اليد</button>
               <button class="btn sm" id="micBtn">🎙 تشغيل الميكروفون</button>`}
          <button class="btn sm danger" id="leaveBtn">خروج</button>
        </div>
      </div>
      <div class="room-status" id="roomStatus"></div>
      <div class="room-body">
        <div class="room-stage">
          <div class="stage-tabs">
            <button class="stage-tab active" data-stage="people">المشاركون</button>
            <button class="stage-tab" data-stage="board">السبورة</button>
          </div>
          <div class="tiles" id="tiles"></div>
          <div id="wbPanel" class="wb-panel hide"></div>
        </div>
        <aside class="room-side">
          <div class="room-side-head">
            <strong>الدردشة</strong>
            ${isTeacher ? `<select id="chatMode" class="input" style="min-height:34px;padding:4px 8px;width:auto">
              <option value="all">الجميع</option>
              <option value="teacher_only">المعلم فقط</option>
              <option value="off">مغلقة</option>
            </select>` : `<span class="badge" id="chatBadge">مفتوحة</span>`}
          </div>
          <div class="chat-list" id="chatList"></div>
          <form class="chat-form" id="chatForm">
            <input class="input" id="chatInput" placeholder="اكتب رسالة…" autocomplete="off">
            <button class="btn sm gold" type="submit">إرسال</button>
          </form>
        </aside>
      </div>
    </div>`;
  }

  function bindUi(view) {
    var chatModeSel = document.getElementById('chatMode');
    if (chatModeSel) {
      chatModeSel.value = R.chatMode;
      chatModeSel.onchange = async function () {
        R.chatMode = chatModeSel.value;
        try { await db.updateClass(R.cls.id, { chat_mode: R.chatMode }); } catch (e) { E.toast(E.errMsg(e), 'bad'); }
        sendCtrl({ type: 'chat-mode', mode: R.chatMode });
        applyChatMode();
        E.toast('تم تغيير وضع الدردشة', 'ok');
      };
    }
    applyChatMode();

    document.getElementById('leaveBtn').onclick = function () { leave(); };
    E.$$('[data-stage]', view).forEach(function (b) {
      b.onclick = function () {
        var s = b.getAttribute('data-stage');
        E.$$('[data-stage]', view).forEach(function (x) { x.classList.toggle('active', x === b); });
        document.getElementById('tiles').classList.toggle('hide', s !== 'people');
        var panel = document.getElementById('wbPanel');
        panel.classList.toggle('hide', s !== 'board');
        if (s === 'board') mountBoard();
      };
    });
    var endBtn = document.getElementById('endBtn');
    if (endBtn) endBtn.onclick = async function () {
      var ok = await E.confirm('إنهاء الحصة', 'سيتم إنهاء الحصة لكل الطلاب وتسجيل خروجهم.', 'إنهاء');
      if (!ok) return;
      try { await E.sb.rpc('edu_lesson_end', { p_lesson_id: R.lesson.id }); } catch (e) {}
      sendCtrl({ type: 'end' });
      E.toast('تم إنهاء الحصة', 'ok');
      teardown();
      location.hash = '#/lesson/' + R.lesson.id;
    };

    document.getElementById('micBtn').onclick = function () { toggleMic(); };
    var handBtn = document.getElementById('handBtn');
    if (handBtn) handBtn.onclick = function () { toggleHand(); };

    document.getElementById('chatForm').onsubmit = function (ev) {
      ev.preventDefault();
      sendChat();
    };

    setInterval(function () {
      if (!R) return;
      var s = Math.floor((Date.now() - R.startedAt) / 1000);
      var el = document.getElementById('roomTimer');
      if (el) el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }, 1000);
  }

  function setStatus(text) {
    var el = document.getElementById('roomStatus');
    if (!el) return;
    if (!text) { el.textContent = ''; el.style.display = 'none'; return; }
    el.textContent = text; el.style.display = 'block';
  }

  /* ---------------- realtime channel ---------------- */
  async function connectChannel() {
    var topic = 'realtime:edu-lesson-' + R.lesson.id;
    try {
      E.sb.getChannels().forEach(function (c) {
        if (c && c.topic === topic) { try { E.sb.removeChannel(c); } catch (e) {} }
      });
    } catch (e) {}
    var ch = E.sb.channel('edu-lesson-' + R.lesson.id, {
      config: { presence: { key: R.me.id }, broadcast: { self: false } }
    });
    R.channel = ch;

    ch.on('presence', { event: 'sync' }, function () {
      R.presence = ch.presenceState();
      onPresence();
    });
    ch.on('broadcast', { event: 'signal' }, function (m) { onSignal(m.payload); });
    ch.on('broadcast', { event: 'chat' }, function (m) { appendChat(m.payload); });
    ch.on('broadcast', { event: 'ctrl' }, function (m) { onCtrl(m.payload); });
    ch.on('broadcast', { event: 'hand' }, function (m) { onHand(m.payload); });
    ch.on('broadcast', { event: 'wb' }, function (m) { if (window.EduWB) window.EduWB.handle(m.payload); });

    await new Promise(function (resolve) {
      ch.subscribe(async function (status) {
        if (status === 'SUBSCRIBED') {
          await ch.track({ name: R.me.full_name || '', role: R.isTeacher ? 'teacher' : 'student', mic: R.micOn, hand: R.hand, at: Date.now() });
          setStatus('');
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setStatus('تعذّر الاتصال بغرفة الحصة… جارٍ إعادة المحاولة');
        } else if (status === 'CLOSED') {
          setStatus('انتهى الاتصال بالغرفة.');
        }
      });
    });
  }

  function presenceList() {
    var out = [];
    var st = R.channel ? R.channel.presenceState() : {};
    Object.keys(st).forEach(function (id) {
      var metas = st[id] || [];
      var meta = metas[metas.length - 1] || {};
      out.push({ id: id, name: meta.name || '—', role: meta.role || 'student', mic: !!meta.mic, hand: !!meta.hand, at: meta.at || 0 });
    });
    return out;
  }

  function onPresence() {
    var list = presenceList();
    var ids = {};
    list.forEach(function (p) { ids[p.id] = p; });

    // joins / leaves
    Object.keys(ids).forEach(function (id) {
      if (!R.prevIds[id] && id !== R.me.id) {
        var p = ids[id];
        if (R.isTeacher) {
          E.toast('دخل ' + p.name, 'ok', 3000);
          systemLine('دخل ' + p.name + ' إلى الحصة');
        }
      }
    });
    Object.keys(R.prevIds).forEach(function (id) {
      if (!ids[id]) {
        if (R.isTeacher) {
          E.toast('خرج ' + R.prevIds[id].name, 'warn', 3000);
          systemLine('خرج ' + R.prevIds[id].name + ' من الحصة');
        }
        closePeer(id);
      }
    });
    R.prevIds = ids;

    // teacher: open a connection to every student present
    if (R.isTeacher) {
      list.forEach(function (p) {
        if (p.role === 'student' && !R.peers[p.id]) offerTo(p.id);
      });
    }
    paintTiles();
  }

  function send(payload) {
    if (!R || !R.channel) return;
    R.channel.send({ type: 'broadcast', event: 'signal', payload: payload });
  }
  function sendCtrl(payload) {
    if (!R || !R.channel) return;
    R.channel.send({ type: 'broadcast', event: 'ctrl', payload: payload });
  }

  function onSignal(p) {
    if (!p || (p.to && p.to !== R.me.id)) return;
    if (p.type === 'offer') return handleOffer(p);
    if (p.type === 'answer') return handleAnswer(p);
    if (p.type === 'ice') return handleIce(p);
  }

  /* ---------------- peer connections ---------------- */
  function newPeer(id) {
    var pc = new RTCPeerConnection({ iceServers: ICE });
    var entry = { pc: pc, stream: new MediaStream(), el: null, remoteId: id, pendingIce: [] };
    R.peers[id] = entry;

    pc.onicecandidate = function (ev) {
      if (ev.candidate) send({ type: 'ice', to: id, candidate: ev.candidate });
    };
    pc.ontrack = function (ev) {
      entry.stream.addTrack(ev.track);
      attachAudio(id, entry.stream);
      paintTiles();
    };
    pc.onconnectionstatechange = function () {
      log('pc', id, pc.connectionState);
      if (pc.connectionState === 'connected') setStatus('');
      if (pc.connectionState === 'failed') {
        setStatus('تعذّر توصيل الصوت مع أحد المشاركين — جارٍ إعادة المحاولة');
        if (R.isTeacher) restartPeer(id);
      }
      paintTiles();
    };
    return entry;
  }

  function attachAudio(id, stream) {
    var el = document.getElementById('audio-' + id);
    if (!el) {
      el = document.createElement('audio');
      el.id = 'audio-' + id;
      el.autoplay = true;
      el.setAttribute('playsinline', '');
      el.style.display = 'none';
      document.body.appendChild(el);
    }
    el.srcObject = stream;
    var p = el.play();
    if (p && p.catch) p.catch(function () {
      setStatus('اضغط في أي مكان بالصفحة لتشغيل صوت الحصة (المتصفح منع التشغيل التلقائي).');
      document.body.addEventListener('click', function once() {
        el.play().catch(function () {});
        document.body.removeEventListener('click', once);
      });
    });
  }

  async function offerTo(id) {
    try {
      var entry = newPeer(id);
      var pc = entry.pc;
      var tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
      entry.sender = tr.sender;
      if (R.micTrack) await tr.sender.replaceTrack(R.micTrack);
      var offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      send({ type: 'offer', to: id, from: R.me.id, sdp: pc.localDescription });
    } catch (e) {
      log('offerTo failed', e && e.message);
      setStatus('تعذّر بدء الاتصال الصوتي: ' + (e && e.message ? e.message : ''));
    }
  }

  async function restartPeer(id) {
    var entry = R.peers[id];
    if (!entry) return;
    try {
      closePeer(id);
      await offerTo(id);
    } catch (e) { log('restart failed', e && e.message); }
  }

  async function handleOffer(p) {
    try {
      var entry = R.peers[p.from] || newPeer(p.from);
      var pc = entry.pc;
      if (!entry.sender) {
        var tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
        entry.sender = tr.sender;
        if (R.micTrack) await tr.sender.replaceTrack(R.micTrack);
      }
      await pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
      for (var i = 0; i < entry.pendingIce.length; i++) {
        try { await pc.addIceCandidate(entry.pendingIce[i]); } catch (e) {}
      }
      entry.pendingIce = [];
      var ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      send({ type: 'answer', to: p.from, from: R.me.id, sdp: pc.localDescription });
    } catch (e) {
      log('handleOffer failed', e && e.message);
    }
  }

  async function handleAnswer(p) {
    var entry = R.peers[p.from];
    if (!entry) return;
    try {
      await entry.pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
      for (var i = 0; i < entry.pendingIce.length; i++) {
        try { await entry.pc.addIceCandidate(entry.pendingIce[i]); } catch (e) {}
      }
      entry.pendingIce = [];
    } catch (e) { log('handleAnswer failed', e && e.message); }
  }

  async function handleIce(p) {
    var entry = R.peers[p.from];
    if (!entry) return;
    var cand = p.candidate;
    if (!cand) return;
    try {
      if (entry.pc.remoteDescription && entry.pc.remoteDescription.type) await entry.pc.addIceCandidate(cand);
      else entry.pendingIce.push(cand);
    } catch (e) { log('ice failed', e && e.message); }
  }

  function closePeer(id) {
    var e = R.peers[id];
    if (!e) return;
    try { e.pc.close(); } catch (err) {}
    var el = document.getElementById('audio-' + id);
    if (el) { el.srcObject = null; el.remove(); }
    delete R.peers[id];
    paintTiles();
  }

  var boardMounted = false;
  function mountBoard() {
    if (boardMounted || !window.EduWB) return;
    boardMounted = true;
    window.EduWB.init({
      root: document.getElementById('wbPanel'),
      isTeacher: R.isTeacher,
      send: function (payload) { if (R.channel) R.channel.send({ type: 'broadcast', event: 'wb', payload: payload }); }
    });
  }

  /* ---------------- controls ---------------- */
  async function toggleMic() {
    if (R.isTeacher) {
      if (!R.micTrack) {
        try {
          R.micStream = await getMic();
          R.micTrack = R.micStream.getAudioTracks()[0];
          R.micOn = true;
          for (var id in R.peers) {
            var e = R.peers[id];
            if (e.sender) await e.sender.replaceTrack(R.micTrack);
          }
        } catch (err) { E.toast(micErrorText(err), 'warn', 7000); return; }
      } else {
        R.micOn = !R.micOn;
        R.micTrack.enabled = R.micOn;
      }
      updateMicUi();
      trackPresence();
      return;
    }
    // student: mic only when the teacher granted it
    if (R.granted) {
      R.micOn = !R.micOn;
      if (R.micTrack) R.micTrack.enabled = R.micOn;
      updateMicUi();
      trackPresence();
    } else {
      E.toast('الميكروفون يُفتح بإذن المعلم — اضغط «رفع اليد» لطلب الكلام.', 'warn', 4500);
    }
  }

  function updateMicUi() {
    var b = document.getElementById('micBtn');
    if (!b) return;
    if (R.isTeacher) b.textContent = R.micOn ? '🎙 إيقاف الميكروفون' : '🎙 تشغيل الميكروفون';
    else b.textContent = (R.granted && R.micOn) ? '🎙 إيقاف الميكروفون' : '🎙 تشغيل الميكروفون';
    b.classList.toggle('gold', !!(R.micOn));
    var hb = document.getElementById('handBtn');
    if (hb) hb.textContent = R.hand ? '✋ خفض اليد' : '✋ رفع اليد';
  }

  function toggleHand() {
    R.hand = !R.hand;
    R.channel.send({ type: 'broadcast', event: 'hand', payload: { from: R.me.id, name: R.me.full_name, hand: R.hand } });
    trackPresence();
    updateMicUi();
    E.toast(R.hand ? 'تم رفع اليد — المعلم سيراك' : 'تم خفض اليد', 'ok', 2500);
  }

  function onHand(p) {
    if (!p) return;
    if (R.isTeacher) {
      if (p.hand) { E.toast(p.name + ' يطلب الكلام', 'warn', 5000); systemLine(p.name + ' رفع يده'); }
      paintTiles();
    }
  }

  function trackPresence() {
    if (R && R.channel) R.channel.track({ name: R.me.full_name || '', role: R.isTeacher ? 'teacher' : 'student', mic: R.micOn, hand: R.hand, at: Date.now() });
  }

  async function grantMic(studentId) {
    var p = R.prevIds[studentId] || {};
    sendCtrl({ type: 'grant-mic', to: studentId });
    E.toast('تم السماح لـ ' + (p.name || 'الطالب') + ' بالكلام', 'ok');
    systemLine('سمح المعلم لـ ' + (p.name || 'طالب') + ' بالكلام');
  }
  function revokeMic(studentId) {
    var p = R.prevIds[studentId] || {};
    sendCtrl({ type: 'revoke-mic', to: studentId });
    E.toast('تم إغلاق ميكروفون ' + (p.name || 'الطالب'), 'warn');
    systemLine('أغلق المعلم ميكروفون ' + (p.name || 'طالب'));
  }
  async function kickStudent(studentId) {
    var p = R.prevIds[studentId] || {};
    var ok = await E.confirm('إخراج طالب', 'سيُخرج ' + (p.name || 'الطالب') + ' من الحصة ويُمنع من الدخول مرة أخرى.', 'إخراج');
    if (!ok) return;
    try { await E.sb.rpc('edu_lesson_kick', { p_lesson_id: R.lesson.id, p_student_id: studentId }); } catch (e) { E.toast(E.errMsg(e), 'bad'); }
    sendCtrl({ type: 'kick', to: studentId });
    systemLine('تم إخراج ' + (p.name || 'طالب'));
    setTimeout(function () { onPresence(); }, 1200);
  }

  function onCtrl(p) {
    if (!p) return;
    if (p.to && p.to !== R.me.id) {
      if (p.type === 'chat-mode') { R.chatMode = p.mode; applyChatMode(); }
      return;
    }
    if (p.type === 'grant-mic') {
      grantMicLocal();
    } else if (p.type === 'revoke-mic') {
      if (R.micTrack) R.micTrack.enabled = false;
      R.micOn = false; R.granted = false;
      updateMicUi(); trackPresence();
      E.toast('أغلق المعلم ميكروفونك', 'warn', 4000);
    } else if (p.type === 'kick') {
      E.toast('تم إخراجك من الحصة بواسطة المعلم', 'bad', 8000);
      teardown();
      location.hash = '#/home';
    } else if (p.type === 'end') {
      E.toast('أنهى المعلم الحصة', 'warn', 6000);
      teardown();
      location.hash = '#/lesson/' + R.lesson.id;
    } else if (p.type === 'chat-mode') {
      R.chatMode = p.mode; applyChatMode();
    }
  }

  async function grantMicLocal() {
    try {
      if (!R.micStream) {
        R.micStream = await getMic();
        R.micTrack = R.micStream.getAudioTracks()[0];
      }
      R.micTrack.enabled = true;
      R.micOn = true;
      R.granted = true;
      for (var id in R.peers) {
        var e = R.peers[id];
        if (e.sender) await e.sender.replaceTrack(R.micTrack);
      }
      if (R.hand) { R.hand = false; }
      updateMicUi(); trackPresence();
      E.toast('سمح لك المعلم بالكلام — الميكروفون مفتوح الآن', 'ok', 5000);
      systemLine('تم السماح لك بالكلام');
    } catch (e) {
      E.toast(micErrorText(e), 'warn', 8000);
    }
  }

  /* ---------------- chat ---------------- */
  function applyChatMode() {
    var form = document.getElementById('chatForm');
    var input = document.getElementById('chatInput');
    var badge = document.getElementById('chatBadge');
    var canWrite = R.isTeacher ? R.chatMode !== 'off' : R.chatMode === 'all';
    if (form) form.style.display = canWrite ? '' : 'none';
    if (input) input.disabled = !canWrite;
    if (badge) {
      badge.textContent = R.chatMode === 'off' ? 'مغلقة' : R.chatMode === 'teacher_only' ? 'للمعلم فقط' : 'مفتوحة';
      badge.className = 'badge ' + (R.chatMode === 'off' ? 'bad' : R.chatMode === 'teacher_only' ? 'warn' : 'ok');
    }
  }

  async function loadChat() {
    var r = await E.sb.from('edu_messages').select('*').eq('lesson_id', R.lesson.id).order('created_at', { ascending: true }).limit(100);
    if (r.error) return;
    (r.data || []).forEach(function (m) {
      appendChat({ id: m.id, from: m.sender_id, name: m.sender_name, body: m.body, at: m.created_at, kind: m.kind }, true);
    });
  }

  async function sendChat() {
    var input = document.getElementById('chatInput');
    var body = (input.value || '').trim();
    if (!body) return;
    if (!R.isTeacher && R.chatMode !== 'all') { E.toast('الدردشة مغلقة حاليًا', 'warn'); return; }
    input.value = '';
    var payload = { from: R.me.id, name: R.me.full_name, body: body, at: new Date().toISOString(), kind: 'text' };
    appendChat(payload);
    R.channel.send({ type: 'broadcast', event: 'chat', payload: payload });
    try {
      await E.sb.from('edu_messages').insert({
        lesson_id: R.lesson.id, sender_id: R.me.id, sender_name: R.me.full_name, body: body, kind: 'text'
      });
    } catch (e) { E.toast('لم تُحفظ الرسالة في السجل (لكنها وصلت للحاضرين)', 'warn'); }
  }

  function appendChat(m, history) {
    var list = document.getElementById('chatList');
    if (!list || !m) return;
    var mine = m.from === R.me.id || m.sender_id === R.me.id;
    var div = document.createElement('div');
    div.className = 'chat-msg' + (mine ? ' mine' : '') + (m.kind === 'system' ? ' sys' : '');
    var t = m.at ? new Date(m.at) : new Date();
    div.innerHTML = (m.kind === 'system'
      ? '<div class="chat-body">' + E.esc(m.body) + '</div>'
      : '<div class="chat-name">' + E.esc(m.name || '') + ' <span class="small muted">' + E.esc(t.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })) + '</span></div>' +
        '<div class="chat-body">' + E.esc(m.body) + '</div>');
    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
  }

  function systemLine(text) {
    appendChat({ kind: 'system', body: text, at: new Date().toISOString() });
  }

  /* ---------------- tiles ---------------- */
  function paintTiles() {
    var box = document.getElementById('tiles');
    if (!box) return;
    var list = presenceList();
    var self = { id: R.me.id, name: R.me.full_name || 'أنا', role: R.isTeacher ? 'teacher' : 'student', mic: R.micOn, hand: R.hand };
    var others = list.filter(function (p) { return p.id !== R.me.id; });
    var all = [self].concat(others);
    if (!all.some(function (p) { return p.id === R.me.id; })) all.unshift(self);

    box.innerHTML = all.map(function (p) {
      var peer = R.peers[p.id];
      var conn = peer ? peer.pc.connectionState : (p.id === R.me.id ? 'self' : 'idle');
      var connTxt = conn === 'connected' ? 'متصل' : conn === 'self' ? (R.micOn ? 'ميكروفونك مفتوح' : 'ميكروفونك مغلق')
        : conn === 'connecting' ? 'جارٍ الاتصال…' : conn === 'failed' ? 'تعذّر الاتصال' : 'بانتظار الاتصال';
      var isStudentTile = p.role === 'student';
      var controls = '';
      if (R.isTeacher && isStudentTile) {
        controls = `<div class="tile-actions">
          <button class="btn xs" data-grant="${p.id}">السماح بالكلام</button>
          <button class="btn xs ghost" data-revoke="${p.id}">إغلاق الميكروفون</button>
          <button class="btn xs danger" data-kick="${p.id}">إخراج</button>
        </div>`;
      }
      return `<div class="tile ${p.mic ? 'speaking' : ''}">
        <div class="tile-avatar">${E.esc((p.name || '؟').slice(0, 1))}</div>
        <div class="tile-name">${E.esc(p.name)}${p.id === R.me.id ? ' (أنت)' : ''}</div>
        <div class="tile-sub">${p.role === 'teacher' ? 'المعلم' : 'طالب'} • ${E.esc(connTxt)}</div>
        <div class="tile-badges">
          <span class="badge ${p.mic ? 'ok' : ''}">${p.mic ? '🎙 يتحدث' : '🔇 صامت'}</span>
          ${p.hand ? '<span class="badge warn">✋ يطلب الكلام</span>' : ''}
        </div>
        ${controls}
      </div>`;
    }).join('');

    E.$$('[data-grant]', box).forEach(function (b) { b.onclick = function () { grantMic(b.getAttribute('data-grant')); }; });
    E.$$('[data-revoke]', box).forEach(function (b) { b.onclick = function () { revokeMic(b.getAttribute('data-revoke')); }; });
    E.$$('[data-kick]', box).forEach(function (b) { b.onclick = function () { kickStudent(b.getAttribute('data-kick')); }; });
  }

  /* ---------------- reconnection ---------------- */
  function onOnline() {
    setStatus('عاد الاتصال… جارٍ استعادة الحصة');
    if (R.channel) {
      trackPresence();
      setTimeout(function () {
        if (!R) return;
        Object.keys(R.peers).forEach(function (id) {
          var st = R.peers[id].pc.connectionState;
          if (st !== 'connected') { if (R.isTeacher) restartPeer(id); }
        });
        if (R.isTeacher) {
          presenceList().forEach(function (p) {
            if (p.role === 'student' && !R.peers[p.id]) offerTo(p.id);
          });
        }
        setStatus('');
      }, 1500);
    }
  }

  /* ---------------- leave ---------------- */
  async function leaveQuiet() {
    if (!R || R.ended) return;
    R.ended = true;
    try {
      var sess = await E.sb.auth.getSession();
      var token = sess && sess.data && sess.data.session ? sess.data.session.access_token : null;
      if (token && !R.isTeacher) {
        fetch(E.cfg.SUPABASE_URL + '/rest/v1/rpc/edu_lesson_leave', {
          method: 'POST', keepalive: true,
          headers: { 'Content-Type': 'application/json', apikey: E.cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token },
          body: JSON.stringify({ p_lesson_id: R.lesson.id })
        });
      }
    } catch (e) {}
    teardown();
  }

  async function leave() {
    if (!R) return;
    try { if (!R.isTeacher) await E.sb.rpc('edu_lesson_leave', { p_lesson_id: R.lesson.id }); } catch (e) {}
    teardown();
    location.hash = R.isTeacher ? '#/lesson/' + R.lesson.id : '#/home';
  }

  function teardown() {
    if (!R) return;
    if (window.EduWB) { try { window.EduWB.destroy(); } catch (e) {} }
    Object.keys(R.peers).forEach(function (id) { closePeer(id); });
    try { if (R.channel) E.sb.removeChannel(R.channel); } catch (e) {}
    if (R.micStream) { try { R.micStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} }
    R.channel = null;
  }

  return { open: open, state: function () { return R; } };
})();
