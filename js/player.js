// ============================================================================
//  KUIS BALAP – logika halaman PEMAIN
// ============================================================================
import { World, COLORS, EMOTES, MODE_INFO, DEFAULT_BUILDING_NAMES, locationName } from './world.js?v=3';
import { Net, serverBase } from './net.js?v=3';
import { $, $$, esc, toast, modal, fmtTime, confetti, sound, miniMd, youtubeEmbed, deviceQuality, compressImage } from './ui.js?v=3';

const CFG = window.KB_CONFIG || {};
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

const S = {
  code: '', me: null, meta: null, materi: null, players: new Map(), mine: null, rank: [], result: null,
  offset: 0, answering: false, curQ: null, raceNo: 0, shownResult: 0, reflOpen: null, reflSent: false,
  drive: false, lastPos: { t: 0, x: 0, z: 0, r: 0, a: 0, moving: false }, finishedShown: 0,
};
const now = () => Date.now() + S.offset;

// ------------------------------------------------------------ dunia 3D -----
const world = new World($('#stage'), { quality: deviceQuality(), admin: false });
world.loadPlaza();
window.__world = world;

// ------------------------------------------------------------ layar masuk --
$('#appName').textContent = CFG.APP_NAME || 'Kuis Balap';
document.title = (CFG.APP_NAME || 'Kuis Balap') + ' – Pemain';
const last = LS.get('kb_last', {});
const urlRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
$('#codeInp').value = urlRoom || last.code || '';
$('#nameInp').value = last.name || '';
$('#kelasInp').value = last.kelas || '';
let color = Number.isInteger(last.color) ? last.color : Math.floor(Math.random() * COLORS.length);
$('#swatches').innerHTML = COLORS.map((c, i) => `<button type="button" class="sw" data-i="${i}" style="background:${c}"></button>`).join('');
const paintSw = () => $$('.sw').forEach(b => b.classList.toggle('on', +b.dataset.i === color));
$$('.sw').forEach(b => b.addEventListener('click', () => { color = +b.dataset.i; paintSw(); sound.pop(); }));
paintSw();
if (urlRoom) setTimeout(() => $(last.name ? '#joinBtn' : '#nameInp').focus(), 50);

let net = null;
$('#joinForm').addEventListener('submit', e => {
  e.preventDefault();
  sound.unlock();
  const code = $('#codeInp').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const name = $('#nameInp').value.trim().replace(/\s+/g, ' ');
  const kelas = $('#kelasInp').value.trim();
  if (code.length < 4) return joinErr('Kode room minimal 4 huruf/angka.');
  if (name.length < 2) return joinErr('Tulis nama lengkap kamu.');
  if (!serverBase() || /NAMA-AKUN/.test(serverBase())) return joinErr('Alamat server belum diatur (js/config.js).');
  LS.set('kb_last', { code, name, kelas, color });
  S.code = code;
  const sess = LS.get('kb_sess_' + code, null);
  const useSess = sess && sess.name === name ? sess : null;
  $('#joinBtn').disabled = true;
  $('#joinBtn').textContent = 'Menghubungkan…';
  joinErr('');
  if (net) net.close();
  net = new Net({
    code,
    hello: () => ({ t: 'hello', role: 'player', name, kelas, color, pid: S.me?.pid || useSess?.pid, tok: S.me?.tok || useSess?.tok }),
    onMsg,
    onState: (st, msg) => {
      $('#conn').classList.toggle('hidden', !(st === 'reconnecting' && S.me));
      const dot = document.getElementById('connDot');
      if (dot) { dot.className = 'conn-dot ' + (st === 'open' ? 'ok' : 'bad'); dot.title = st === 'open' ? 'Tersambung ke server' : 'Menyambungkan…'; }
      if (st === 'fatal') {
        if (!S.me) { joinErr(msg === 'noroom' ? 'Kode room tidak ditemukan.' : msg || 'Gagal masuk.'); resetJoinBtn(); }
        else fatalScreen(msg);
      }
      if (st === 'reconnecting' && !S.me) { joinErr('Server belum bisa dihubungi, mencoba lagi…'); }
    },
  });
});
function joinErr(t) { $('#joinErr').textContent = t; }
function resetJoinBtn() { $('#joinBtn').disabled = false; $('#joinBtn').textContent = 'Masuk Kota 🚀'; }
function fatalScreen(msg) {
  const txt = msg === 'kicked' ? 'Kamu dikeluarkan dari room oleh guru.' : msg === 'dup' ? 'Akun ini sedang dibuka di tab/perangkat lain.' : msg === 'noroom' ? 'Room sudah ditutup guru.' : msg || 'Koneksi berakhir.';
  modal(`<h2>⚠️ Sesi berakhir</h2><p>${esc(txt)}</p><button class="btn yellow block" onclick="location.reload()">Kembali ke layar masuk</button>`, { closable: false });
}

// ------------------------------------------------------------ pesan --------
function onMsg(m) {
  switch (m.t) {
    case 'welcome': return onWelcome(m);
    case 'join': {
      const [sid, name, ci, on, kelas] = m.p;
      const isNew = !S.players.has(sid);
      S.players.set(sid, { name, ci, on, kelas });
      world.upsert(sid, name, ci, on, kelas);
      if (isNew && sid !== S.me?.sid && S.players.size < 40) toast(`👋 ${name} bergabung`, '', 1600);
      return updateOnline();
    }
    case 'leave': {
      const p = S.players.get(m.sid);
      if (p) p.on = 0;
      if (m.gone) { S.players.delete(m.sid); world.remove(m.sid); } else world.setOnline(m.sid, 0);
      return updateOnline();
    }
    case 'players': setPlayers(m.players); return;
    case 'pos': for (const [sid, x, z, r, a] of m.d) world.setPos(sid, x, z, r, a); return;
    case 'emo': world.emote(m.sid, m.e); return;
    case 'meta':
      S.meta = m.meta;
      if ('materi' in m) S.materi = m.materi;
      return applyPhase();
    case 'race': {
      const fresh = !m.meta.race || m.meta.race.no !== S.raceNo;
      S.meta = m.meta; S.mine = m.mine; S.result = null; S.curQ = null; S.answering = false;
      if (fresh) S.rank = [];
      return applyPhase();
    }
    case 'rank': S.rank = m.d; world.setRank(m.d.filter(r => r[0] !== S.me?.sid)); return updateRaceTop();
    case 'res': return onResult(m);
    case 'q':
      if (S.mine) { S.mine.q = m.q; S.answering = false; renderQ(m.q); }
      return;
    case 'result': S.result = m.result; return showResult();
    case 'learned': // server versi lama
      S.me.learned = m.learned; S.me.coins = m.coins; S.me.poin = m.poin;
      sound.coin(); toast(`🪙 +10 koin! Gedung G${m.b + 1} selesai`, 'ok');
      if (m.learned.every(Boolean)) setTimeout(() => toast('🎉 Semua gedung selesai! Mobil sekarang bisa dipakai keliling kota.', 'big', 4000), 600);
      updateMe(); refreshBuildings();
      return;
    case 'lms': return onLms(m);
    case 'bq':
      if (LMS.w && LMS.b === m.b) { LMS.qs = m.qs || []; LMS.kkm = m.kkm; LMS.ans = LMS.qs.map(() => -1); LMS.res = null; LMS.sending = false; if (!LMS.qs.length) toast('Kuis gedung ini belum tersedia.', 'bad'); renderLms(); }
      return;
    case 'bqr':
      if (LMS.w && LMS.b === m.b) { LMS.res = m; LMS.sending = false; renderLms(); const md = LMS.w.querySelector('.modal'); if (md) md.scrollTop = 0; }
      if (m.pass) sound.win(); else sound.bad();
      return;
    case 'tugas-ok':
      toast('✅ Tugas terkirim ke guru', 'ok');
      if (LMS.w && LMS.b === m.b) { LMS.mine = { text: LMS.draft || '', img: LMS.img || '' }; LMS.sending = false; LMS.edit = false; LMS.draft = ''; LMS.img = ''; renderLms(); }
      return;
    case 'karyaku':
      if (LMS.w && LMS.b === m.b) { LMS.mine = m.w || { text: '', img: '' }; renderLms(); }
      return;
    case 'nilai':
      S.me.lms ||= {};
      if (m.st) S.me.lms[m.b] = m.st;
      sound.coin();
      toast(`✍️ Tugas G${m.b + 1} dinilai guru: ${m.nilai ?? '-'}${m.cat ? ' — "' + m.cat.slice(0, 80) + '"' : ''}`, 'ok', 6000);
      if (LMS.w && LMS.b === m.b && LMS.step === 'tugas' && !LMS.edit) renderLms();
      return;
    case 'refl-ok': S.reflSent = true; S.me.refl = true; if (S.reflOpen) { S.reflOpen.close(); S.reflOpen = null; } toast('✅ Refleksi terkirim ke guru', 'ok'); return;
    case 'toast': toast(m.msg, m.big ? 'big' : '', m.big ? 5000 : 2600); if (m.big) sound.pop(); else if (LMS.sending) { LMS.sending = false; renderLms(); } return;
    case 'kicked': net && net.close(); if (LMS.w) LMS.w.close(); fatalScreen(m.msg || 'kicked'); return;
    case 'err': if (!['noroom', 'auth', 'lock', 'full', 'dup', 'name'].includes(m.code)) toast(m.msg, 'bad'); return;
  }
}

function setPlayers(list) {
  const keep = new Set();
  for (const [sid, name, ci, on, kelas] of list) {
    keep.add(sid);
    S.players.set(sid, { name, ci, on, kelas });
    world.upsert(sid, name, ci, on, kelas);
  }
  for (const sid of [...S.players.keys()]) if (!keep.has(sid)) { S.players.delete(sid); world.remove(sid); }
  updateOnline();
}

function onWelcome(m) {
  S.offset = m.now - Date.now();
  S.me = m.you;
  S.me.lms ||= {};
  S.meta = m.meta;
  S.materi = m.materi;
  S.mine = m.mine;
  S.result = m.result;
  S.curQ = null;
  LS.set('kb_sess_' + S.code, { pid: m.you.pid, tok: m.you.tok, name: m.you.name });
  world.selfSid = m.you.sid;
  setPlayers(m.players);
  world.upsert(m.you.sid, m.you.name, m.you.color, 1, m.you.kelas);
  for (const [sid, x, z, r, a] of m.pos || []) world.setPos(sid, x, z, r, a);
  if (m.rank) { S.rank = m.rank; world.setRank(m.rank.filter(r => r[0] !== m.you.sid)); }
  world.camMode = 'self';
  $('#join').classList.add('hidden');
  $('#hud').classList.remove('hidden');
  resetJoinBtn();
  updateMe();
  applyPhase();
  if (!S.welcomed) { S.welcomed = true; toast(`Selamat datang, ${m.you.name}! 👋`, 'big', 2600); }
}

function updateOnline() {
  let n = 0;
  for (const p of S.players.values()) if (p.on) n++;
  $('#onlineTxt').textContent = '👥 ' + n + ' online';
}
function updateMe() {
  if (!S.me) return;
  $('#meDot').style.background = COLORS[S.me.color % COLORS.length];
  $('#meName').textContent = S.me.name;
  $('#meSub').textContent = (S.me.kelas ? 'Kelas ' + S.me.kelas + ' · ' : '') + 'Room ' + S.code;
  $('#meCoins').textContent = S.me.coins || 0;
  $('#mePoin').textContent = S.me.poin || 0;
  const allDone = (S.me.learned || []).every(Boolean);
  $('#driveBtn').classList.toggle('hidden', !allDone || S.meta?.phase === 'race');
}

// ------------------------------------------------------------ fase ---------
function applyPhase() {
  const M = S.meta;
  if (!M || !S.me) return;
  document.body.classList.toggle('racing', M.phase === 'race');
  const inRaceScene = (M.phase === 'race' || (M.phase === 'result' && world.view === 'race')) && M.race;
  if (inRaceScene) {
    if (M.phase === 'race' && (world.view !== 'race' || S.raceNo !== M.race.no)) {
      S.raceNo = M.race.no;
      world.loadRace(M.race.mode, M.race.n, M.race.len);
      if (M.race.maxWrong > 0 && M.phase === 'race' && !(S.mine && (S.mine.fin || S.mine.out))) toast(`❤️ Lomba ini: boleh salah paling banyak ${M.race.maxWrong}×. Lebih dari itu kamu berhenti.`, '', 6000);
      world.setRank(S.rank.filter(r => r[0] !== S.me.sid));
      world.camMode = 'self';
      S.finishedShown = 0;
      S.answering = false;
      S.curQ = null;
    }
    if (S.mine) world.setSelfProgress(S.mine.prog, S.mine.fin, S.mine.out);
    world.setRaceStart(M.race.startAt - now());
    $('#plazaUI').classList.add('hidden');
    $('#raceUI').classList.remove('hidden');
    $('#meCard').classList.add('hidden');
    $('#topPill').classList.add('hidden');
    const info = MODE_INFO[M.race.mode] || MODE_INFO.mobil;
    $('#rtMode').textContent = info.icon + ' ' + info.label;
    updateRaceTop();
    if (M.phase === 'race') raceTick();
    else {
      clearInterval(S.raceIv);
      S.curQ = null;
      $('#qPanel').classList.add('hidden');
      $('#bigMsg').classList.add('hidden');
      $('#timer').textContent = '⏱ selesai';
      showWait('🏁 Lomba selesai! <span class="muted small">Tunggu guru membawa kembali ke kota.</span> <button class="btn sm yellow" id="seeRes" style="margin-left:8px">Lihat Hasil</button>');
      const b = document.getElementById('seeRes');
      if (b) b.onclick = () => { S.shownResult = 0; showResult(); };
      if (S.result) showResult();
    }
  } else {
    clearInterval(S.raceIv);
    world.setViewShift(0);
    if (world.view !== 'plaza') { world.loadPlaza(); world.camMode = 'self'; }
    $('#plazaUI').classList.remove('hidden');
    $('#raceUI').classList.add('hidden');
    $('#qPanel').classList.add('hidden');
    $('#waitBox').classList.add('hidden');
    $('#meCard').classList.remove('hidden');
    $('#topPill').classList.remove('hidden');
    $('#bigMsg').classList.add('hidden');
    refreshBuildings();
    if (M.phase === 'result' && S.result) showResult();
  }
  updateMe();
  if (LMS.w && (!M.learn || M.phase === 'race' || !S.materi)) { LMS.w.close(); if (!M.learn) toast('Mode belajar ditutup guru.'); }
  // refleksi
  if (M.reflect && M.reflect.on && !S.me.refl && !S.reflSent && !S.reflOpen && M.phase !== 'race') openReflect(M.reflect.prompt);
  if ((!M.reflect || !M.reflect.on) && S.reflOpen) { S.reflOpen.close(); S.reflOpen = null; }
}

function buildingNames() { return S.materi ? S.materi.buildings.map(b => b.name) : DEFAULT_BUILDING_NAMES; }
function buildingStates() {
  const L = S.me.learned || [0, 0, 0, 0, 0];
  const order = S.materi ? S.materi.order : true;
  return L.map((d, i) => d ? 2 : (!order || L.slice(0, i).every(Boolean)) ? 1 : 0);
}
function refreshBuildings() {
  const on = !!(S.meta && S.meta.learn && S.materi);
  world.setBuildings(buildingNames(), on, on ? buildingStates() : [0, 0, 0, 0, 0]);
  $('#learnBox').classList.toggle('hidden', !on);
  if (!on) return;
  const st = buildingStates();
  const names = buildingNames();
  $('#chips').innerHTML = st.map((s, i) => `<span class="chip ${s === 2 ? 'done' : s === 1 ? 'cur' : ''}">${s === 2 ? '✓' : 'G' + (i + 1)}</span>`).join('');
  const nx = st.findIndex(s => s === 1);
  const done = st.filter(s => s === 2).length;
  $('#nextHint').innerHTML = done === 5 ? '✅ Semua gedung selesai! 🚗 Mobil terbuka.' : nx >= 0 ? `🎯 Berikutnya: <b>G${nx + 1} ${esc(names[nx])}</b> (ikuti cincin kuning)` : '';
}

// ------------------------------------------------------------ gerak --------
world.onSelfMove = (x, z, r, a, moving) => {
  if (!net || !net.open || !S.meta || S.meta.phase === 'race') return;
  const rate = S.meta.posrate ?? 2000;
  if (rate === 0) return; // guru mematikan posisi teman → tidak mengirim apa pun (paling hemat kuota)
  const L = S.lastPos, t = performance.now();
  const changed = Math.hypot(x - L.x, z - L.z) > 1.0 || Math.abs(r - L.r) > 0.8 || a !== L.a;
  if (!changed) return;
  // bergerak: kirim tiap `rate` ms · baru berhenti: kirim posisi akhir
  if (t - L.t >= rate || (!moving && t - L.t >= 250)) {
    net.send({ t: 'pos', x: +x.toFixed(1), z: +z.toFixed(1), r: +r.toFixed(2), a });
    Object.assign(L, { t, x, z, r, a });
  }
};

// Joystick: tombol bulat di kiri bawah, ATAU sentuh di mana saja pada setengah layar kiri (HP)
(() => {
  const joy = $('#joy'), knob = $('.knob', joy);
  let id = null, cx = 0, cy = 0, R = 50, floating = false;
  const set = (dx, dy) => {
    const d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
    dx *= k; dy *= k;
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    world.input.x = dx / R; world.input.y = -dy / R;
  };
  const start = (pid, x, y, float) => {
    id = pid; floating = float;
    if (float) { joy.classList.add('float'); joy.style.left = x - joy.offsetWidth / 2 + 'px'; joy.style.top = y - joy.offsetHeight / 2 + 'px'; joy.style.bottom = 'auto'; }
    const b = joy.getBoundingClientRect(); cx = b.left + b.width / 2; cy = b.top + b.height / 2; R = b.width * 0.38;
    set(x - cx, y - cy);
    $('#joyHint').classList.add('hidden');
  };
  const end = e => {
    if (e.pointerId !== id) return;
    id = null; set(0, 0);
    if (floating) { joy.classList.remove('float'); joy.style.left = joy.style.top = joy.style.bottom = ''; floating = false; }
  };
  joy.addEventListener('pointerdown', e => { try { joy.setPointerCapture(e.pointerId); } catch {} start(e.pointerId, e.clientX, e.clientY, false); e.preventDefault(); });
  window.addEventListener('pointermove', e => { if (e.pointerId === id) set(e.clientX - cx, e.clientY - cy); });
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  world.onTouchStart = e => {
    if (e.pointerType === 'mouse' || world.view !== 'plaza' || id !== null || !S.me) return false;
    if (e.clientX > window.innerWidth * 0.5) return false; // sisi kanan = putar kamera
    start(e.pointerId, e.clientX, e.clientY, true);
    return true;
  };
  const touch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
  const hint = $('#joyHint');
  hint.textContent = touch ? '👆 Sentuh & geser di layar kiri untuk berjalan · geser layar kanan untuk memutar kamera' : 'Geser bulatan / tombol panah · WASD';
  hint.classList.remove('hidden');
  if (touch) setTimeout(() => hint.classList.add('hidden'), 12000);
})();

// Sapaan
$('#emotes').innerHTML = EMOTES.map((e, i) => `<button data-e="${i}" title="Sapa">${e}</button>`).join('');
let emoAt = 0;
$$('#emotes button').forEach(b => b.addEventListener('click', () => {
  if (Date.now() - emoAt < 1600) return;
  emoAt = Date.now();
  const e = +b.dataset.e;
  world.emote(S.me.sid, e);
  net && net.send({ t: 'emo', e });
  sound.pop();
}));

$('#driveBtn').addEventListener('click', () => {
  const self = world.ents.get(S.me.sid);
  S.drive = !S.drive;
  if (self) self.a = S.drive ? 2 : 0;
  $('#driveBtn').textContent = S.drive ? '🚶 Turun dari Mobil' : '🚗 Naik Mobil';
  sound.pop();
});

// Masuk gedung
let nearB = -1;
setInterval(() => {
  if (!S.me || !S.meta || S.meta.phase === 'race') { $('#enterBtn').classList.add('hidden'); return; }
  const self = world.ents.get(S.me.sid);
  if (self) $('#locTxt').textContent = '📍 ' + locationName(self.x, self.z, buildingNames());
  const b = world.nearBuilding();
  if (b !== nearB) {
    nearB = b;
    const btn = $('#enterBtn');
    if (b < 0 || !S.meta.learn || !S.materi) { btn.classList.add('hidden'); return; }
    const st = buildingStates()[b];
    btn.classList.remove('hidden');
    btn.textContent = st === 2 ? `✅ G${b + 1} selesai · buka lagi` : st === 1 ? `🏛️ Masuk G${b + 1} · ${buildingNames()[b]}` : `🔒 G${b + 1} terkunci – selesaikan gedung sebelumnya`;
    btn.disabled = st === 0;
    if (st === 1) sound.tick();
  }
}, 220);
$('#enterBtn').addEventListener('click', () => openBuilding(nearB));
window.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if ((e.code === 'KeyE' || e.code === 'Enter') && nearB >= 0 && !$('#enterBtn').classList.contains('hidden') && !$('#enterBtn').disabled && !document.querySelector('.modal-wrap')) openBuilding(nearB);
});

// ------------------------------------------------------------ gedung LMS ---
// Alur tiap gedung: 📖 Materi → 📝 Kuis (KKM) → 📤 Tugas. Soal & kunci kuis tetap di server.
const LMS = { w: null, b: -1, step: 'materi', qs: null, kkm: 0, ans: [], res: null, mine: null, edit: false, draft: '', img: '', sending: false, readT0: 0 };
const lmsSt = b => (S.me.lms && S.me.lms[b]) || {};
const fmtWhen = t => t ? new Date(t).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
function lmsSteps(b) {
  const B = S.materi.buildings[b], st = lmsSt(b);
  const steps = [{ k: 'materi', ic: '📖', t: 'Materi', ok: !!st.read, sub: st.read ? 'sudah dibaca' : 'baca dulu' }];
  if (B.quiz) steps.push({ k: 'kuis', ic: '📝', t: 'Kuis', ok: !!(st.quiz && st.quiz.tries && st.quiz.best >= B.quiz.kkm), lock: !st.read, sub: st.quiz && st.quiz.tries ? 'nilai ' + st.quiz.best + ' · KKM ' + B.quiz.kkm : B.quiz.n + ' soal · KKM ' + B.quiz.kkm });
  if (B.tugas) steps.push({ k: 'tugas', ic: '📤', t: 'Tugas', ok: !!(st.tugas && st.tugas.at), lock: !st.read, sub: st.tugas && st.tugas.at ? (st.tugas.nilai != null ? 'nilai ' + st.tugas.nilai : 'terkirim') : 'belum dikirim' });
  return steps;
}
function openBuilding(i) {
  if (i < 0 || !S.materi || !S.materi.buildings[i]) return;
  if (LMS.w) LMS.w.close();
  const steps = lmsSteps(i);
  const first = steps.find(x => !x.ok && !x.lock) || steps[0];
  Object.assign(LMS, { b: i, step: first.k, qs: null, ans: [], res: null, mine: null, edit: false, draft: '', img: '', sending: false, readT0: Date.now() });
  LMS.w = modal('<div id="lmsBox"></div>', { onClose: () => { LMS.w = null; LMS.b = -1; clearInterval(LMS.readIv); } });
  LMS.w.querySelector('.modal').style.width = 'min(780px, 100%)';
  LMS.w.addEventListener('click', onLmsClick);
  LMS.w.addEventListener('change', onLmsChange);
  LMS.w.addEventListener('input', e => { if (e.target.id === 'tgText') LMS.draft = e.target.value; });
  renderLms();
}
function renderLms() {
  const box = LMS.w && LMS.w.querySelector('#lmsBox');
  if (!box || !S.materi) return;
  const i = LMS.b, B = S.materi.buildings[i], st = lmsSt(i), steps = lmsSteps(i);
  if (!steps.some(x => x.k === LMS.step)) LMS.step = 'materi';
  const body = LMS.step === 'kuis' ? lmsKuis(B, st) : LMS.step === 'tugas' ? lmsTugas(B, st) : lmsMateri(B, st);
  box.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px"><span class="tag">G${i + 1} · ${esc(B.name)}</span><span style="flex:1"></span>${S.me.learned[i] ? '<span class="tag" style="background:#22c55e;color:#032312">✅ Gedung selesai</span>' : ''}<button class="btn ghost xs" data-x>✖</button></div>
    ${steps.length > 1 ? `<div class="lms-steps">${steps.map((x, k) => `<button class="lms-step ${x.k === LMS.step ? 'on' : ''} ${x.ok ? 'ok' : ''}" data-step="${x.k}" ${x.lock ? 'disabled' : ''}>${x.ok ? '✅' : x.ic} ${k + 1}. ${x.t}<small>${x.lock ? '🔒 baca materi dulu' : esc(x.sub)}</small></button>`).join('')}</div>` : ''}
    <div>${body}</div>`;
  if (LMS.step === 'materi' && !st.read) readTimer();
}
function readTimer() {
  clearInterval(LMS.readIv);
  const tick = () => {
    const btn = LMS.w && LMS.w.querySelector('#readBtn');
    if (!btn) return clearInterval(LMS.readIv);
    if (LMS.sending) return;
    const n = 8 - Math.floor((Date.now() - LMS.readT0) / 1000);
    if (n <= 0) { clearInterval(LMS.readIv); btn.disabled = false; btn.textContent = '✅ Saya sudah paham'; }
    else { btn.disabled = true; btn.textContent = `✅ Saya sudah paham (${n})`; }
  };
  tick();
  LMS.readIv = setInterval(tick, 500);
}
function lmsMateri(B, st) {
  const yt = youtubeEmbed(B.video);
  const next = B.quiz ? 'kuis' : B.tugas ? 'tugas' : '';
  return `<h2 style="margin:${LMS.w && lmsSteps(LMS.b).length > 1 ? '0' : '10px'} 0 10px">${esc(B.title)}</h2>
    <div class="materi-body">
      ${B.img ? `<img src="${esc(B.img)}" alt="">` : ''}
      ${miniMd(B.body)}
      ${yt ? `<div class="video"><iframe src="${yt}" allowfullscreen allow="encrypted-media"></iframe></div>` : B.video ? `<p><a class="btn cyan sm" href="${esc(B.video)}" target="_blank" rel="noopener">▶ Buka video materi</a></p>` : ''}
    </div>
    <div style="display:flex;gap:10px;margin-top:16px">
      <button class="btn ghost" data-x>Tutup</button>
      ${st.read ? (next ? `<button class="btn yellow" data-step="${next}" style="flex:1">Lanjut ke ${next === 'kuis' ? '📝 Kuis' : '📤 Tugas'} ▶</button>` : '<button class="btn green" style="flex:1" disabled>✅ Materi sudah selesai</button>')
        : `<button class="btn green" id="readBtn" data-act="read" style="flex:1" disabled>${LMS.sending ? 'Menyimpan…' : '✅ Saya sudah paham (8)'}</button>`}
    </div>`;
}
function quizCard(x, k, r) {
  const a = LMS.ans[k];
  return `<div class="lq ${r ? (r.ok ? 'ok' : 'bad') : ''}" data-qk="${k}">
    <div class="lq-t">${r ? (r.ok ? '✅ ' : '❌ ') : ''}${k + 1}. ${esc(x.text)}</div>
    ${x.img ? `<img src="${esc(x.img)}" alt="" loading="lazy">` : ''}
    ${x.opts.map((o, j) => `<button class="lq-o ${a === j ? 'sel' : ''} ${r && r.key === j ? 'key' : ''} ${r && !r.ok && a === j ? 'no' : ''}" data-o="${j}" ${r ? 'disabled' : ''}><b>${'ABCDE'[j]}</b><span>${esc(o)}</span></button>`).join('')}
    ${r && r.exp ? `<div class="q-exp">💡 ${esc(r.exp)}</div>` : ''}
  </div>`;
}
function lmsKuis(B, st) {
  const Q = B.quiz, q = st.quiz;
  if (LMS.res && LMS.qs) {
    const R = LMS.res;
    return `<div class="lms-score"><div class="big" style="color:${R.pass ? '#86efac' : '#fca5a5'}">${R.score}</div>
        <div class="muted">${R.cor} dari ${R.n} benar · KKM ${R.kkm} · percobaan ke-${R.tries} · terbaik ${R.best}</div>
        <div style="margin-top:6px;font-weight:900">${R.pass ? '🎉 Kamu sudah mencapai KKM!' : '💪 Belum mencapai KKM — pelajari lagi materinya lalu coba lagi.'}</div></div>
      ${!R.pass && R.tries < 3 ? '<div class="small muted" style="text-align:center;margin-bottom:8px">Kunci jawaban ditampilkan setelah lulus atau setelah 3× mencoba.</div>' : ''}
      ${LMS.qs.map((x, k) => quizCard(x, k, R.res[k])).join('')}
      <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap"><button class="btn ghost" data-step="materi">📖 Baca materi</button><button class="btn" data-act="retry">🔁 Kerjakan lagi</button><span style="flex:1"></span>${B.tugas ? '<button class="btn yellow" data-step="tugas">Lanjut ke 📤 Tugas ▶</button>' : '<button class="btn green" data-x>Selesai</button>'}</div>`;
  }
  if (LMS.qs) {
    const n = LMS.ans.filter(a => a >= 0).length;
    return `<div class="small muted" style="margin-bottom:8px">Pilih jawaban untuk setiap soal, lalu tekan <b>Kirim Jawaban</b>. KKM: <b>${LMS.kkm}</b></div>
      ${LMS.qs.map((x, k) => quizCard(x, k)).join('')}
      <div style="display:flex;gap:10px;align-items:center;margin-top:12px"><span class="muted small" id="lqCount">${n}/${LMS.qs.length} terjawab</span><span style="flex:1"></span><button class="btn yellow" data-act="submit" ${LMS.sending ? 'disabled' : ''}>${LMS.sending ? 'Memeriksa…' : '📨 Kirim Jawaban'}</button></div>`;
  }
  return `<div class="lms-score">${q && q.tries
      ? `<div class="big" style="color:${q.best >= Q.kkm ? '#86efac' : '#fca5a5'}">${q.best}</div><div class="muted">nilai terbaik · ${q.tries}× mencoba · KKM ${Q.kkm}</div><div style="margin-top:6px;font-weight:900">${q.best >= Q.kkm ? '✅ Sudah mencapai KKM' : 'Belum mencapai KKM'}</div>`
      : `<div style="font-size:42px">📝</div><div style="font-weight:900;font-size:18px">Kuis ${esc(B.name)}</div><div class="muted">${Q.n} soal pilihan ganda · KKM ${Q.kkm}</div>`}</div>
    <div style="display:flex;gap:10px"><button class="btn yellow" data-act="startq" style="flex:1" ${LMS.sending ? 'disabled' : ''}>${LMS.sending ? 'Memuat soal…' : q && q.tries ? '🔁 Kerjakan lagi' : '▶ Mulai Kuis'}</button>${q && q.tries && B.tugas ? '<button class="btn" data-step="tugas">📤 Tugas ▶</button>' : ''}</div>`;
}
function lmsTugas(B, st) {
  const T = B.tugas, t = st.tugas, sent = !!(t && t.at);
  let h = `<div class="lms-note warn" style="white-space:pre-wrap"><b>📌 Tugas:</b> ${esc(T.prompt || 'Kerjakan tugas sesuai arahan guru.')}</div>`;
  if (sent && !LMS.edit) {
    h += `<div class="lms-note">✅ Tugas terkirim ${fmtWhen(t.at)}${t.img ? ' · dengan foto' : ''}.</div>`;
    h += t.nilai != null
      ? `<div class="lms-score"><div class="big" style="color:#86efac">${t.nilai}</div><div class="muted">nilai dari guru</div>${t.cat ? `<div style="margin-top:8px">💬 ${esc(t.cat)}</div>` : ''}</div>`
      : '<div class="small muted">⏳ Menunggu dinilai guru. Nilai & catatan guru akan muncul di sini.</div>';
    if (LMS.mine) h += `<div class="lq" style="margin-top:10px"><div class="small muted">Kirimanmu:</div>${LMS.mine.text ? `<div style="white-space:pre-wrap;margin-top:6px">${esc(LMS.mine.text)}</div>` : ''}${LMS.mine.img ? `<img class="lms-prev" src="${esc(LMS.mine.img)}" alt="">` : ''}</div>`;
    h += `<div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">${LMS.mine ? '' : '<button class="btn ghost" data-act="mine">👀 Lihat kirimanku</button>'}<button class="btn ghost" data-act="edit">✏️ Kirim ulang</button><span style="flex:1"></span><button class="btn green" data-x>Tutup</button></div>`;
    return h;
  }
  h += `<div class="field" style="margin-top:10px"><label>Jawaban / hasil kerjamu</label><textarea class="inp" id="tgText" rows="6" maxlength="5000" placeholder="Tulis jawabanmu di sini…">${esc(LMS.draft)}</textarea></div>
    ${T.photo ? `<div class="field"><label>Foto hasil kerja (opsional)</label><label class="btn ghost sm" style="cursor:pointer;align-self:flex-start">📷 Ambil / pilih foto<input type="file" accept="image/*" id="tgFile" class="hidden"></label>${LMS.img ? `<img class="lms-prev" src="${LMS.img}" alt=""><button class="btn ghost xs" data-act="noimg" style="align-self:flex-start">✖ Hapus foto</button>` : ''}</div>` : ''}
    ${sent && t.nilai != null ? '<div class="small" style="color:#ffc83d">⚠️ Mengirim ulang akan menghapus nilai sebelumnya; guru akan menilai lagi.</div>' : ''}
    <div style="display:flex;gap:10px;margin-top:10px">${sent ? '<button class="btn ghost" data-act="canceledit">Batal</button>' : '<button class="btn ghost" data-x>Nanti saja</button>'}<span style="flex:1"></span><button class="btn yellow" data-act="sendtugas" ${LMS.sending ? 'disabled' : ''}>${LMS.sending ? 'Mengirim…' : '📨 Kirim Tugas'}</button></div>`;
  return h;
}
function lmsSend(obj) {
  if (!net || !net.send(obj)) { toast('Koneksi terputus, coba lagi sebentar.', 'bad'); return false; }
  LMS.sending = true;
  clearTimeout(LMS.sendTo);
  LMS.sendTo = setTimeout(() => { if (LMS.sending) { LMS.sending = false; renderLms(); toast('Belum ada balasan server, coba lagi.', 'bad'); } }, 15000);
  return true;
}
function onLmsClick(e) {
  if (e.target.closest('[data-x]')) return LMS.w.close();
  const stp = e.target.closest('[data-step]');
  if (stp && !stp.disabled) { LMS.step = stp.dataset.step; if (LMS.step === 'materi') LMS.readT0 = Math.min(LMS.readT0, Date.now()); renderLms(); const md = LMS.w.querySelector('.modal'); if (md) md.scrollTop = 0; return; }
  const o = e.target.closest('.lq-o');
  if (o && !o.disabled && !LMS.res) {
    const card = o.closest('[data-qk]'), k = +card.dataset.qk;
    LMS.ans[k] = +o.dataset.o;
    card.querySelectorAll('.lq-o').forEach(x => x.classList.toggle('sel', x === o));
    const c = LMS.w.querySelector('#lqCount'); if (c) c.textContent = LMS.ans.filter(a => a >= 0).length + '/' + LMS.qs.length + ' terjawab';
    sound.tick();
    return;
  }
  const a = e.target.closest('[data-act]');
  if (!a || a.disabled) return;
  const b = LMS.b;
  switch (a.dataset.act) {
    case 'read': if (lmsSend({ t: 'learn', b })) { LMS.reading = true; renderLms(); } return;
    case 'startq':
      if (LMS.qs) { LMS.res = null; LMS.ans = LMS.qs.map(() => -1); return renderLms(); }
      if (lmsSend({ t: 'bq', b })) renderLms();
      return;
    case 'retry': LMS.res = null; LMS.ans = LMS.qs.map(() => -1); renderLms(); { const md = LMS.w.querySelector('.modal'); if (md) md.scrollTop = 0; } return;
    case 'submit': {
      const empty = LMS.ans.filter(x => x < 0).length;
      if (empty && !confirm(`Masih ada ${empty} soal belum dijawab. Tetap kirim?`)) return;
      if (lmsSend({ t: 'bqa', b, ans: LMS.ans })) renderLms();
      return;
    }
    case 'mine': net && net.send({ t: 'karyaku', b }); return;
    case 'edit': LMS.edit = true; LMS.draft = (LMS.mine && LMS.mine.text) || LMS.draft; renderLms(); return;
    case 'canceledit': LMS.edit = false; renderLms(); return;
    case 'noimg': LMS.img = ''; renderLms(); return;
    case 'sendtugas': {
      const text = (LMS.draft || '').trim();
      if (!text && !LMS.img) return toast('Tulis jawaban atau lampirkan foto dulu.', 'bad');
      if (lmsSend({ t: 'tugas', b, text, img: LMS.img || '' })) renderLms();
      return;
    }
  }
}
async function onLmsChange(e) {
  if (e.target.id !== 'tgFile' || !e.target.files[0]) return;
  const f = e.target.files[0];
  toast('Memproses foto…');
  try {
    let d = '';
    for (const [w, q] of [[1280, 0.72], [1024, 0.62], [820, 0.55], [640, 0.5]]) { d = await compressImage(f, w, q); if (d.length < 680000) break; }
    if (d.length >= 680000) return toast('Foto terlalu besar, coba foto lain.', 'bad');
    LMS.img = d;
    const ta = LMS.w && LMS.w.querySelector('#tgText'); if (ta) LMS.draft = ta.value;
    renderLms();
  } catch { toast('Foto tidak bisa dibaca.', 'bad'); }
}
function onLms(m) {
  S.me.lms ||= {};
  S.me.lms[m.b] = m.st || {};
  S.me.learned = m.learned; S.me.coins = m.coins; S.me.poin = m.poin;
  if (m.done) {
    sound.coin(); toast(`🪙 +10 koin! Gedung G${m.b + 1} selesai`, 'ok');
    if (m.learned.every(Boolean)) setTimeout(() => toast('🎉 Semua gedung selesai! Mobil sekarang bisa dipakai keliling kota.', 'big', 4000), 600);
  }
  updateMe(); refreshBuildings(); nearB = -2;
  if (LMS.w && LMS.b === m.b) {
    if (LMS.reading && m.st && m.st.read) {
      LMS.reading = false; LMS.sending = false;
      const B = S.materi.buildings[m.b];
      LMS.step = B.quiz ? 'kuis' : B.tugas ? 'tugas' : 'materi';
      if (LMS.step !== 'materi') { const md = LMS.w.querySelector('.modal'); if (md) md.scrollTop = 0; }
    }
    if (LMS.step !== 'kuis' || !LMS.qs || LMS.res) renderLms();
  }
}

function openReflect(prompt) {
  S.reflOpen = modal(`
    <div class="tag">📝 Refleksi</div>
    <h2 style="margin-top:10px">${esc(prompt || 'Apa yang kamu pelajari hari ini?')}</h2>
    <p class="muted small">Jawabanmu langsung diterima guru.</p>
    <textarea class="inp" id="reflTxt" rows="5" maxlength="1500" placeholder="Tulis refleksimu di sini…"></textarea>
    <div style="display:flex;gap:10px;margin-top:12px"><button class="btn ghost" data-close>Nanti</button><button class="btn yellow" id="reflSend" style="flex:1">Kirim Refleksi</button></div>`,
    { onClose: () => { S.reflOpen = null; } });
  $('#reflSend', S.reflOpen).addEventListener('click', () => {
    const t = $('#reflTxt', S.reflOpen).value.trim();
    if (t.length < 5) return toast('Tulis minimal satu kalimat ya.', 'bad');
    net.send({ t: 'refl', text: t });
  });
}

// ------------------------------------------------------------ lomba --------
function updateViewShift() {
  const portrait = window.innerHeight > window.innerWidth;
  const panel = $('#qPanel');
  const racing = world.view === 'race';
  let f = 0;
  if (racing && portrait) f = panel.classList.contains('hidden') ? 0.06 : Math.min(0.3, (panel.offsetHeight / window.innerHeight) * 0.6);
  world.setViewShift(f);
}
window.addEventListener('resize', updateViewShift);
function raceTick() {
  clearInterval(S.raceIv);
  S.raceIv = setInterval(() => {
    updateViewShift();
    const M = S.meta;
    if (!M || M.phase !== 'race' || !M.race) { clearInterval(S.raceIv); return; }
    const t = now();
    const R = M.race;
    const left = R.endAt - t;
    $('#timer').textContent = '⏱ ' + fmtTime(Math.max(0, left), false);
    $('#timer').classList.toggle('warn', left < 60000);
    const big = $('#bigMsg');
    if (t < R.startAt) {
      const n = Math.ceil((R.startAt - t) / 1000);
      if (big.dataset.n !== String(n)) {
        big.dataset.n = String(n);
        big.textContent = n > 3 ? 'SIAP…' : String(n);
        big.classList.remove('hidden', 'pop'); void big.offsetWidth; big.classList.add('pop');
        if (n <= 3) sound.tick();
      }
      $('#qPanel').classList.add('hidden');
      return;
    }
    if (big.dataset.n !== 'go' && t - R.startAt < 1300) {
      big.dataset.n = 'go'; big.textContent = 'GO!'; big.classList.remove('hidden', 'pop'); void big.offsetWidth; big.classList.add('pop'); sound.go();
    } else if (t - R.startAt >= 1300 && big.dataset.n === 'go') { big.classList.add('hidden'); big.dataset.n = 'done'; }
    else if (big.dataset.n !== 'go' && big.dataset.n !== 'done') { big.classList.add('hidden'); big.dataset.n = 'done'; }
    if (left <= 0) { showWait('⏰ Waktu habis! Menunggu hasil…'); $('#qPanel').classList.add('hidden'); return; }
    if (S.mine && S.mine.fin) { showWait(finishWaitText()); $('#qPanel').classList.add('hidden'); return; }
    if (S.mine && S.mine.out) { showWait(outWaitText()); $('#qPanel').classList.add('hidden'); return; }
    if (S.mine && S.mine.q && !S.curQ && !S.stalling) renderQ(S.mine.q);
    // soal belum datang (koneksi sempat putus / pesan hilang) → minta ulang ke server
    if (!S.curQ && !S.stalling && !S.answering && !(S.mine && (S.mine.fin || S.mine.out)) && t - R.startAt > 2000) {
      showWait('⏳ Mengambil soal dari server…');
      if (Date.now() - (S.syncAt || 0) > 4000) { S.syncAt = Date.now(); if (!(net && net.send({ t: 'sync' }))) net && net.check(3000); }
    }
  }, 200);
}
function showWait(html) { const w = $('#waitBox'); w.innerHTML = html; w.classList.remove('hidden'); }
function outWaitText() {
  const R = S.meta.race;
  return `⛔ <b>Kesempatan salah habis</b> (lebih dari ${R.maxWrong}× salah). Kamu berhenti di ${Math.round(((S.mine.prog || 0) / R.n) * R.len)} m.<br><span class="muted small">Nilaimu tetap dihitung dari jawaban yang sudah benar. Tunggu lomba selesai…</span>`;
}
function finishWaitText() {
  const fins = S.rank.filter(r => r[2] > 0).length;
  const pos = myPosition();
  return `🏁 <b>FINISH!</b> Posisi kamu <b>#${pos.pos}</b> · waktu ${fmtTime(S.mine.fin)}<br><span class="muted small">Menunggu pemain lain… (${fins}/${S.rank.length} sudah finis)</span>`;
}

function renderQ(q) {
  S.curQ = q;
  $('#waitBox').classList.add('hidden');
  const panel = $('#qPanel');
  if (!q) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');
  const tag = $('#qTag');
  tag.textContent = q.round === 1 ? 'Putaran Utama (Berpoin Nilai)' : 'Putaran Latihan (ulang soal salah)';
  tag.classList.toggle('r2', q.round !== 1);
  $('#qNo').textContent = q.round === 1 ? `Soal ke-${q.no} dari ${q.total}` : `Sisa ${q.left} soal untuk finis`;
  updateScore();
  $('#qText').textContent = q.text;
  const img = $('#qImg');
  if (q.img) { img.src = q.img; img.classList.remove('hidden'); } else img.classList.add('hidden');
  $('#qExp').classList.add('hidden');
  $('#stall').classList.add('hidden');
  $('#opts').innerHTML = q.opts.map((o, i) => `<button class="opt" data-i="${i}"><span class="lt">${'ABCDE'[i]}</span><span>${esc(o)}</span></button>`).join('');
  $$('#opts .opt').forEach(b => b.addEventListener('click', () => answer(+b.dataset.i)));
  S.answering = false;
}
function updateScore() {
  const m = S.mine || {}, R = S.meta?.race;
  const life = R && R.maxWrong > 0 ? ` · ❤️ sisa salah ${Math.max(0, R.maxWrong - (m.miss || 0))}` : '';
  $('#qScore').textContent = `Progres ${m.prog || 0}/${R ? R.n : 0} · ✓${m.cor || 0} ✗${m.wr || 0}${life}`;
}
function answer(i) {
  const q = S.curQ;
  if (!q || S.answering || S.stalling) return;
  if (now() < S.meta.race.startAt || now() > S.meta.race.endAt) return;
  if (!net.send({ t: 'ans', q: q.qi, c: i })) { net.check(3000); return toast('Koneksi terputus, menyambung ulang…', 'bad'); }
  S.answering = true;
  S.pendingI = i;
  $$('#opts .opt').forEach(b => { b.disabled = true; if (+b.dataset.i === i) b.classList.add('pend'); });
  clearTimeout(S.ansTo);
  S.ansTo = setTimeout(() => {
    if (!S.answering) return;
    S.answering = false;
    $$('#opts .opt').forEach(b => { b.disabled = false; b.classList.remove('pend'); });
    net.check(4000); // jawaban tidak berbalas → periksa koneksi
    S.syncAt = 0; S.curQ = null; // minta soal terbaru dari server
  }, 7000);
}
window.addEventListener('keydown', e => {
  if (world.view !== 'race' || /INPUT|TEXTAREA/.test(e.target.tagName) || !S.curQ) return;
  const map = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, KeyA: 0, KeyB: 1, KeyC: 2, KeyD: 3, KeyE: 4, Numpad1: 0, Numpad2: 1, Numpad3: 2, Numpad4: 3 };
  if (e.code in map && map[e.code] < S.curQ.opts.length) answer(map[e.code]);
});
$('#qMini').addEventListener('click', () => { const p = $('#qPanel'); p.classList.toggle('mini'); $('#qMini').textContent = p.classList.contains('mini') ? 'Besarkan' : 'Kecilkan'; });

function floatText(txt, color) {
  const f = $('#floatTxt');
  f.textContent = txt; f.style.color = color;
  f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
}

function onResult(m) {
  clearTimeout(S.ansTo);
  S.answering = false;
  const btns = $$('#opts .opt');
  btns.forEach(b => { b.disabled = true; b.classList.remove('pend'); });
  if (btns[S.pendingI]) btns[S.pendingI].classList.add(m.ok ? 'ok' : 'bad');
  if (m.ans >= 0 && btns[m.ans]) btns[m.ans].classList.add('ok'); // kunci hanya terlihat jika guru mengizinkan
  Object.assign(S.mine, { prog: m.prog, cor: m.cor, wr: m.wr, miss: m.miss || 0, round: m.round, fin: m.fin, out: m.out || 0, q: m.next });
  world.setSelfProgress(m.prog, m.fin, m.out);
  updateScore();
  updateRaceTop();
  if (m.ok) { sound.ok(); world.boost(); floatText('BENAR! 🚀', '#86efac'); }
  else {
    sound.bad(); world.stall();
    const R = S.meta.race, left = R.maxWrong > 0 ? R.maxWrong - (m.miss || 0) : -1;
    floatText(m.out ? 'KESEMPATAN HABIS ⛔' : left === 0 ? 'SALAH ✗ · kesempatan terakhir!' : left > 0 ? `SALAH ✗ · sisa ${left}` : 'SALAH ✗', '#fca5a5');
  }
  if (m.exp && !m.ok) { $('#qExp').innerHTML = '💡 ' + esc(m.exp); $('#qExp').classList.remove('hidden'); }
  const delay = m.ok ? 800 : m.out ? 1600 : Math.max(1400, (S.meta.race.wrongDelay || 0) * 1000);
  S.stalling = true;
  if (!m.ok && !m.out && (S.meta.race.wrongDelay || 0) > 0) {
    const st = $('#stall');
    st.classList.remove('hidden');
    let left = Math.ceil(delay / 1000);
    const label = (MODE_INFO[S.meta.race.mode] && MODE_INFO[S.meta.race.mode].stall) || 'Tunggu';
    st.textContent = `💥 ${label}! Lanjut dalam ${left} detik…`;
    const iv = setInterval(() => { left--; if (left <= 0) clearInterval(iv); else st.textContent = `💥 ${label}! Lanjut dalam ${left} detik…`; }, 1000);
  }
  setTimeout(() => {
    S.stalling = false;
    if (m.fin) {
      S.curQ = null;
      $('#qPanel').classList.add('hidden');
      if (S.finishedShown !== S.raceNo) {
        S.finishedShown = S.raceNo;
        sound.win(); confetti(140);
        const big = $('#bigMsg');
        big.textContent = '🏁 FINISH!'; big.classList.remove('hidden', 'pop'); void big.offsetWidth; big.classList.add('pop');
        setTimeout(() => big.classList.add('hidden'), 2200);
      }
      showWait(finishWaitText());
    } else if (m.out) {
      S.curQ = null;
      $('#qPanel').classList.add('hidden');
      const big = $('#bigMsg');
      big.textContent = '⛔ BERHENTI'; big.classList.remove('hidden', 'pop'); void big.offsetWidth; big.classList.add('pop');
      setTimeout(() => big.classList.add('hidden'), 2200);
      showWait(outWaitText());
    } else if (m.next) renderQ(m.next);
    else { S.curQ = null; $('#qPanel').classList.add('hidden'); }
  }, delay);
}

function myPosition() {
  const me = S.me?.sid;
  const list = S.rank.slice();
  if (S.mine && !list.some(r => r[0] === me)) list.push([me, S.mine.prog, S.mine.fin]);
  const mine = list.find(r => r[0] === me);
  if (mine && S.mine) { mine[1] = Math.max(mine[1], S.mine.prog); mine[2] = mine[2] || S.mine.fin; }
  list.sort((a, b) => (a[2] && b[2]) ? a[2] - b[2] : a[2] ? -1 : b[2] ? 1 : b[1] - a[1]);
  return { pos: list.findIndex(r => r[0] === me) + 1, total: list.length, list };
}
function updateRaceTop() {
  const M = S.meta;
  if (!M || M.phase !== 'race' || !M.race) return;
  const R = M.race;
  const prog = S.mine ? S.mine.prog : 0;
  $('#rtDist').textContent = `${Math.round((prog / R.n) * R.len)} / ${R.len} m`;
  const { pos, total, list } = myPosition();
  $('#rtPos').textContent = `Posisi ${pos || '-'}/${total}`;
  $('#trackFill').style.width = (prog / R.n) * 100 + '%';
  const track = $('#track');
  $$('.mk', track).forEach(x => x.remove());
  const shown = list.slice(0, 24);
  if (!shown.some(r => r[0] === S.me.sid)) shown.push(list.find(r => r[0] === S.me.sid));
  for (const r of shown) {
    if (!r) continue;
    const p = S.players.get(r[0]) || {};
    const d = document.createElement('span');
    const me = r[0] === S.me.sid;
    d.className = 'mk' + (me ? ' me' : '');
    d.style.left = Math.min(100, (r[1] / R.n) * 100) + '%';
    d.style.background = COLORS[(me ? S.me.color : p.ci || 0) % COLORS.length];
    d.title = me ? 'Kamu' : p.name || '';
    track.appendChild(d);
  }
}

function showResult() {
  const R = S.result;
  if (!R || S.shownResult === R.no) return;
  S.shownResult = R.no;
  $('#qPanel').classList.add('hidden');
  const meRow = R.list.find(r => r.sid === S.me.sid);
  const rank = meRow ? meRow.rank : 0;
  const top = R.list.slice(0, 10);
  if (meRow && rank > 10) top.push(meRow);
  const acc = meRow && meRow.cor + meRow.wr ? Math.round((meRow.cor / (meRow.cor + meRow.wr)) * 100) : 0;
  const head = !meRow ? '<div class="crown">🏁</div><h2>Hasil Lomba</h2>' : rank === 1 ? '<div class="crown">👑</div><h2>JUARA 1!</h2>' : rank <= 3 ? `<div class="crown">${rank === 2 ? '🥈' : '🥉'}</div><h2>JUARA ${rank}!</h2>` : `<div class="crown">🎖️</div><h2>Peringkat ${rank}</h2>`;
  if (rank && rank <= 3) { confetti(160); sound.win(); }
  modal(`
    <div class="podium-head">${head}<div class="muted small">${esc(R.title)} · ${R.n} soal · ${R.len} m</div></div>
    ${meRow ? `<div class="stats4">
      <div><b>${meRow.fin ? fmtTime(meRow.fin) : meRow.dist + 'm'}</b><span>${meRow.fin ? 'Waktu' : meRow.out ? '⛔ Berhenti' : 'Jarak'}</span></div>
      <div><b>${acc}%</b><span>Akurasi</span></div>
      <div><b>${meRow.cor}</b><span>Benar</span></div>
      <div><b>${meRow.wr}</b><span>Salah</span></div>
    </div><div class="small muted" style="text-align:center;margin:-4px 0 12px">Nilai putaran utama: <b style="color:#fff;font-size:16px">${meRow.nilai}</b></div>` : ''}
    <div class="rank-list">${top.map(r => `<div class="rank-row ${r.sid === S.me.sid ? 'me' : ''}"><span class="no">#${r.rank}</span><span>${esc(r.name)}${r.sid === S.me.sid ? ' (Kamu)' : ''}</span><span class="val">${r.fin ? fmtTime(r.fin) : (r.out ? '⛔ ' : '') + r.dist + ' m'}</span></div>`).join('')}</div>
    <button class="btn block" style="margin-top:14px" data-close>Tutup</button>`);
}

// ------------------------------------------------------------ tombol alat --
$('#sndBtn').textContent = sound.on ? '🔊' : '🔇';
$('#sndBtn').addEventListener('click', () => { $('#sndBtn').textContent = sound.toggle() ? '🔊' : '🔇'; });
$('#fsBtn').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {});
});
$('#setBtn').addEventListener('click', () => {
  const q = deviceQuality();
  const w = modal(`
    <h2>⚙️ Pengaturan</h2>
    <div class="field"><label>Kualitas grafis (laptop lambat → Rendah)</label>
      <select class="inp" id="qSel"><option value="low">Rendah (paling ringan)</option><option value="mid">Sedang</option><option value="high">Tinggi</option></select></div>
    <p class="small muted">Perubahan kualitas berlaku setelah halaman dimuat ulang. Progres kamu tetap tersimpan.</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <button class="btn" id="qApply">Simpan & muat ulang</button>
      <button class="btn red" id="leaveBtn">Keluar room</button>
      <button class="btn ghost" data-close>Tutup</button>
    </div>`);
  $('#qSel', w).value = q;
  $('#qApply', w).addEventListener('click', () => { try { localStorage.setItem('kb_quality', $('#qSel', w).value); } catch {} location.reload(); });
  $('#leaveBtn', w).addEventListener('click', () => { if (confirm('Keluar dari room? Kamu bisa masuk lagi dengan nama yang sama.')) { net && net.close(); location.href = location.pathname; } });
});
