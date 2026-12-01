// ============================================================================
//  KUIS BALAP – logika halaman PEMAIN
// ============================================================================
import { World, COLORS, EMOTES, MODE_INFO, DEFAULT_BUILDING_NAMES, locationName } from './world.js';
import { Net, serverBase } from './net.js';
import { $, $$, esc, toast, modal, fmtTime, confetti, sound, miniMd, youtubeEmbed, deviceQuality } from './ui.js';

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
    case 'race':
      S.meta = m.meta; S.mine = m.mine; S.result = null; S.rank = []; S.curQ = null;
      return applyPhase();
    case 'rank': S.rank = m.d; world.setRank(m.d.filter(r => r[0] !== S.me?.sid)); return updateRaceTop();
    case 'res': return onResult(m);
    case 'q':
      if (S.mine) { S.mine.q = m.q; S.answering = false; renderQ(m.q); }
      return;
    case 'result': S.result = m.result; return showResult();
    case 'learned':
      S.me.learned = m.learned; S.me.coins = m.coins; S.me.poin = m.poin;
      sound.coin(); toast(`🪙 +10 koin! Gedung G${m.b + 1} selesai`, 'ok');
      if (m.learned.every(Boolean)) setTimeout(() => toast('🎉 Semua gedung selesai! Mobil sekarang bisa dipakai keliling kota.', 'big', 4000), 600);
      updateMe(); refreshBuildings();
      return;
    case 'refl-ok': S.reflSent = true; S.me.refl = true; if (S.reflOpen) { S.reflOpen.close(); S.reflOpen = null; } toast('✅ Refleksi terkirim ke guru', 'ok'); return;
    case 'toast': toast(m.msg, m.big ? 'big' : '', m.big ? 5000 : 2600); if (m.big) sound.pop(); return;
    case 'kicked': net && net.close(); fatalScreen('kicked'); return;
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
      world.setRank(S.rank.filter(r => r[0] !== S.me.sid));
      world.camMode = 'self';
      S.finishedShown = 0;
      S.answering = false;
      S.curQ = null;
    }
    if (S.mine) world.setSelfProgress(S.mine.prog, S.mine.fin);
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
  const L = S.lastPos, t = performance.now();
  const rate = S.meta.posrate || 1000;
  const changed = Math.hypot(x - L.x, z - L.z) > 0.4 || Math.abs(r - L.r) > 0.5 || a !== L.a;
  if (!changed) return;
  // bergerak: kirim tiap `rate` ms · baru berhenti: kirim posisi akhir
  if (t - L.t >= rate || (!moving && t - L.t >= 250)) {
    net.send({ t: 'pos', x: +x.toFixed(1), z: +z.toFixed(1), r: +r.toFixed(2), a });
    Object.assign(L, { t, x, z, r, a });
  }
};

// Joystick
(() => {
  const joy = $('#joy'), knob = $('.knob', joy);
  let id = null, cx = 0, cy = 0, R = 50;
  const set = (dx, dy) => {
    const d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
    dx *= k; dy *= k;
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    world.input.x = dx / R; world.input.y = -dy / R;
  };
  joy.addEventListener('pointerdown', e => {
    id = e.pointerId; joy.setPointerCapture(id);
    const b = joy.getBoundingClientRect(); cx = b.left + b.width / 2; cy = b.top + b.height / 2; R = b.width * 0.38;
    set(e.clientX - cx, e.clientY - cy); e.preventDefault();
  });
  joy.addEventListener('pointermove', e => { if (e.pointerId === id) set(e.clientX - cx, e.clientY - cy); });
  const end = e => { if (e.pointerId !== id) return; id = null; set(0, 0); };
  joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end);
  if (matchMedia('(pointer:fine)').matches) $('#joyHint').classList.remove('hidden');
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
    btn.textContent = st === 2 ? `📖 Baca lagi G${b + 1}` : st === 1 ? `📖 Masuk G${b + 1} · ${buildingNames()[b]}` : `🔒 G${b + 1} terkunci – selesaikan gedung sebelumnya`;
    btn.disabled = st === 0;
    if (st === 1) sound.tick();
  }
}, 220);
$('#enterBtn').addEventListener('click', () => openMateri(nearB));
window.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if ((e.code === 'KeyE' || e.code === 'Enter') && nearB >= 0 && !$('#enterBtn').classList.contains('hidden') && !$('#enterBtn').disabled && !document.querySelector('.modal-wrap')) openMateri(nearB);
});

function openMateri(i) {
  if (i < 0 || !S.materi) return;
  const b = S.materi.buildings[i];
  const done = S.me.learned[i];
  const yt = youtubeEmbed(b.video);
  const w = modal(`
    <div class="tag">G${i + 1} · ${esc(b.name)}</div>
    <h2 style="margin-top:10px">${esc(b.title)}</h2>
    <div class="materi-body">
      ${b.img ? `<img src="${esc(b.img)}" alt="">` : ''}
      ${miniMd(b.body)}
      ${yt ? `<div class="video"><iframe src="${yt}" allowfullscreen allow="encrypted-media"></iframe></div>` : b.video ? `<p><a class="btn cyan sm" href="${esc(b.video)}" target="_blank" rel="noopener">▶ Buka video materi</a></p>` : ''}
    </div>
    <div style="display:flex;gap:10px;margin-top:16px">
      <button class="btn ghost" data-close>Tutup</button>
      <button class="btn green" id="doneBtn" style="flex:1" ${done ? 'disabled' : ''}>${done ? '✅ Sudah selesai' : '✅ Saya sudah paham (8)'}</button>
    </div>`);
  if (done) return;
  const btn = $('#doneBtn', w);
  btn.disabled = true;
  let n = 8;
  const iv = setInterval(() => {
    n--;
    if (!document.body.contains(btn)) return clearInterval(iv);
    if (n <= 0) { clearInterval(iv); btn.disabled = false; btn.textContent = '✅ Saya sudah paham'; } else btn.textContent = `✅ Saya sudah paham (${n})`;
  }, 1000);
  btn.addEventListener('click', () => { net.send({ t: 'learn', b: i }); w.close(); });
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
function raceTick() {
  clearInterval(S.raceIv);
  S.raceIv = setInterval(() => {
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
    if (S.mine && S.mine.q && !S.curQ && !S.stalling) renderQ(S.mine.q);
    if (S.mine && !S.mine.q && !S.mine.fin) showWait('Menyiapkan soal…');
  }, 200);
}
function showWait(html) { const w = $('#waitBox'); w.innerHTML = html; w.classList.remove('hidden'); }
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
  $('#qScore').textContent = `Progres ${m.prog || 0}/${R ? R.n : 0} · ✓${m.cor || 0} ✗${m.wr || 0}`;
}
function answer(i) {
  const q = S.curQ;
  if (!q || S.answering || S.stalling) return;
  if (now() < S.meta.race.startAt || now() > S.meta.race.endAt) return;
  if (!net.send({ t: 'ans', q: q.qi, c: i })) return toast('Koneksi terputus, tunggu sebentar…', 'bad');
  S.answering = true;
  S.pendingI = i;
  $$('#opts .opt').forEach(b => { b.disabled = true; if (+b.dataset.i === i) b.classList.add('pend'); });
  clearTimeout(S.ansTo);
  S.ansTo = setTimeout(() => { if (S.answering) { S.answering = false; $$('#opts .opt').forEach(b => { b.disabled = false; b.classList.remove('pend'); }); } }, 7000);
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
  if (btns[m.ans]) btns[m.ans].classList.add('ok');
  Object.assign(S.mine, { prog: m.prog, cor: m.cor, wr: m.wr, round: m.round, fin: m.fin, q: m.next });
  world.setSelfProgress(m.prog, m.fin);
  updateScore();
  updateRaceTop();
  if (m.ok) { sound.ok(); world.boost(); floatText('BENAR! 🚀', '#86efac'); }
  else { sound.bad(); world.stall(); floatText('SALAH ✗', '#fca5a5'); }
  if (m.exp && !m.ok) { $('#qExp').innerHTML = '💡 ' + esc(m.exp); $('#qExp').classList.remove('hidden'); }
  const delay = m.ok ? 800 : Math.max(1400, (S.meta.race.wrongDelay || 0) * 1000);
  S.stalling = true;
  if (!m.ok && (S.meta.race.wrongDelay || 0) > 0) {
    const st = $('#stall');
    st.classList.remove('hidden');
    let left = Math.ceil(delay / 1000);
    const label = { mobil: 'Mesin mogok', perahu: 'Mesin tersendat', pesawat: 'Turbulensi', lari: 'Tersandung' }[S.meta.race.mode] || 'Tunggu';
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
      <div><b>${meRow.fin ? fmtTime(meRow.fin) : meRow.dist + 'm'}</b><span>${meRow.fin ? 'Waktu' : 'Jarak'}</span></div>
      <div><b>${acc}%</b><span>Akurasi</span></div>
      <div><b>${meRow.cor}</b><span>Benar</span></div>
      <div><b>${meRow.wr}</b><span>Salah</span></div>
    </div><div class="small muted" style="text-align:center;margin:-4px 0 12px">Nilai putaran utama: <b style="color:#fff;font-size:16px">${meRow.nilai}</b></div>` : ''}
    <div class="rank-list">${top.map(r => `<div class="rank-row ${r.sid === S.me.sid ? 'me' : ''}"><span class="no">#${r.rank}</span><span>${esc(r.name)}${r.sid === S.me.sid ? ' (Kamu)' : ''}</span><span class="val">${r.fin ? fmtTime(r.fin) : r.dist + ' m'}</span></div>`).join('')}</div>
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
