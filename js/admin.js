// ============================================================================
//  KUIS BALAP – logika PANEL GURU (admin)
// ============================================================================
import { World, COLORS, MODE_INFO, DEFAULT_BUILDING_NAMES, locationName } from './world.js?v=3';
import { Net, serverBase } from './net.js?v=3';
import { $, $$, esc, toast, modal, fmtTime, sound, compressImage, confetti } from './ui.js?v=3';
import qrcode from '../vendor/qrcode.mjs';
import { SAMPLE_PKG, SAMPLE_MATERI } from './sample.js?v=3';
import { parseBulk, parseCSV } from './parse.js?v=3';
import { buildDocx, parseDocx } from './docx.js?v=3';

const CFG = window.KB_CONFIG || {};
const MODE_METERS = Object.fromEntries(Object.entries(MODE_INFO).map(([k, v]) => [k, v.meters || 1500]));
const A = {
  key: '', server: '', code: '', net: null, meta: null, materi: null, roster: [], rank: [], result: null,
  sel: null, world: null, offset: 0, bank: [], cur: null, dirty: false, msgIn: 0, conns: 0, players: new Map(), tab: 'live', mat: null,
  matDirty: false, gh: null, ghErr: '', bankAt: 0, rooms: null, roomsAt: 0,
};
const now = () => Date.now() + A.offset;
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => (b % 36).toString(36)).join('');

async function api(path, method = 'GET', body) {
  let r;
  try {
    r = await fetch(A.server + path, { method, headers: { 'X-Admin-Key': A.key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw new Error('Tidak bisa menghubungi server. Periksa alamat server & internet.'); }
  const j = await r.json().catch(() => ({ error: 'Respon server tidak valid (HTTP ' + r.status + ')' }));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}
function download(name, data, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function downloadCSV(name, rows) {
  const csv = '﻿' + rows.map(r => r.map(c => { c = String(c ?? ''); return /[;"\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(';')).join('\r\n');
  download(name, csv, 'text/csv;charset=utf-8');
}
// ------------------------------------------------------------ gambar -------
function loadImg(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    if (/^https?:/.test(src)) im.crossOrigin = 'anonymous';
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('Gambar tidak bisa dimuat'));
    im.src = src;
  });
}
function toCanvas(im, maxW, maxH = maxW) {
  const k = Math.min(1, maxW / im.naturalWidth, maxH / im.naturalHeight);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(im, 0, 0, c.width, c.height);
  return c;
}
/** gambar (link / data URL) → byte JPEG untuk file Word. null jika gagal (mis. server gambar menolak CORS) */
async function imgToJpegBytes(src, maxW = 1100) {
  try {
    const c = toCanvas(await loadImg(src), maxW);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86));
    return blob ? { data: new Uint8Array(await blob.arrayBuffer()), ext: 'jpeg', w: c.width, h: c.height } : null;
  } catch { return null; }
}
/** byte gambar dari file Word → data URL JPEG terkompres */
async function bytesToDataUrl(u8, ext, maxW = 900, q = 0.75) {
  const mime = { png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' }[String(ext).toLowerCase()] || 'image/jpeg';
  const url = URL.createObjectURL(new Blob([u8], { type: mime }));
  try { return toCanvas(await loadImg(url), maxW).toDataURL('image/jpeg', q); } catch { return null; } finally { URL.revokeObjectURL(url); }
}
/** unggah beberapa data URL ke GitHub (4 per request agar hemat kuota). Hasil: array link / null */
async function ghUpload(dataUrls, onProg) {
  const out = [];
  for (let i = 0; i < dataUrls.length; i += 4) {
    const part = dataUrls.slice(i, i + 4);
    try {
      const r = await api('/api/upload', 'POST', { files: part.map(d => ({ data: d, type: /^data:image\/png/.test(d) ? 'png' : 'jpg' })) });
      r.files.forEach(f => { out.push(f.url || null); if (f.error) A.ghErr = f.error; });
    } catch (e) { part.forEach(() => out.push(null)); A.ghErr = e.message; }
    onProg && onProg(Math.min(dataUrls.length, i + 4), dataUrls.length);
  }
  return out;
}
/** gambar dari tombol 📷: ke GitHub jika sudah diatur, selain itu disimpan di paket (data URL) */
async function storeImage(file, maxW = 900, q = 0.72) {
  const d = await compressImage(file, maxW, q);
  if (!(A.gh && A.gh.ready)) { toast('Gambar dikompres (' + Math.round(d.length / 1024) + ' KB) · atur ⚙️ GitHub agar paket lebih ringan'); return d; }
  toast('Mengunggah gambar ke GitHub…');
  const [u] = await ghUpload([d]);
  if (u) { toast('☁️ Gambar tersimpan di GitHub', 'ok'); return u; }
  toast('Gagal unggah ke GitHub (' + A.ghErr + '). Gambar disimpan di paket.', 'bad', 6000);
  return d;
}
function progressModal(title) {
  const w = modal(`<h2 style="margin-top:0;text-align:center">${title}</h2><div class="spinner" style="margin:10px auto"></div><div class="small muted" data-pg style="text-align:center;min-height:18px"></div>`, { closable: false });
  return { set: t => { const e = w.querySelector('[data-pg]'); if (e) e.textContent = t; }, close: () => w.close() };
}
const slug = s => String(s || 'data').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'data';
const fmtDate = t => t ? new Date(t).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';

// ============================================================ LOGIN =========
$('#brand').textContent = '🏁 ' + (CFG.APP_NAME || 'Kuis Balap') + (CFG.SEKOLAH ? ' · ' + CFG.SEKOLAH : '');
$('#adminTitle').textContent = 'Panel Guru · ' + (CFG.APP_NAME || 'Kuis Balap');
$('#srvInp').value = serverBase();
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const key = $('#pwInp').value, server = ($('#srvInp').value || serverBase()).trim().replace(/\/+$/, '');
  $('#loginBtn').disabled = true; $('#loginErr').textContent = '';
  try { await login(key, server); } catch (err) { $('#loginErr').textContent = err.message; }
  $('#loginBtn').disabled = false;
});
async function login(key, server) {
  if (!server || /NAMA-AKUN/.test(server)) throw new Error('Isi alamat server (lihat panduan / js/config.js).');
  A.key = key; A.server = server;
  await api('/api/login');
  try { sessionStorage.setItem('kb_admin', JSON.stringify({ key, server })); localStorage.setItem('kb_server', server); } catch {}
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  loadRooms();
  loadBank();
  loadGh();
  const last = sessionStorage.getItem('kb_room');
  if (last) openRoom(last);
}
(() => { try { const s = JSON.parse(sessionStorage.getItem('kb_admin') || 'null'); if (s) login(s.key, s.server).catch(() => sessionStorage.removeItem('kb_admin')); } catch {} })();
$('#logoutBtn').addEventListener('click', () => { if (A.dirty && !confirm('Ada perubahan bank soal yang belum disimpan. Tetap keluar?')) return; sessionStorage.clear(); location.reload(); });

// ============================================================ TAB ===========
$$('.tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
function setTab(t) {
  A.tab = t;
  $$('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $$('.page').forEach(p => p.classList.toggle('hidden', p.id !== 'tab-' + t));
  if (A.world) A.world.paused = t !== 'live' || !A.code;
  if (t === 'materi' && !A.mat) loadMateri();
  if (t === 'nilai') loadNilaiRooms();
  if (t === 'karya') loadKaryaRooms();
  if (t === 'bank' && Date.now() - A.bankAt > 60000) loadBank();
}
async function roomsList(force) {
  if (!force && A.rooms && Date.now() - A.roomsAt < 60000) return A.rooms;
  const { rooms } = await api('/api/rooms');
  A.rooms = rooms; A.roomsAt = Date.now();
  return rooms;
}
function fillRoomSelect(sel, rooms) {
  const cur = sel.value || A.code;
  sel.innerHTML = rooms.map(r => `<option value="${esc(r.code)}">${esc(r.code)} · ${esc(r.title || 'Tanpa nama')} · ${fmtDate(r.created)}</option>`).join('') || '<option value="">(belum ada room)</option>';
  if (cur && rooms.some(r => r.code === cur)) sel.value = cur;
}

// ============================================================ ROOM ==========
async function loadRooms() {
  try {
    const rooms = await roomsList(true);
    $('#roomList').innerHTML = rooms.length ? rooms.map(r => `
      <div class="room-item">
        <div class="c">${esc(r.code)}</div>
        <div style="font-weight:700;margin:2px 0">${esc(r.title || 'Tanpa nama')}</div>
        <div class="small muted">${fmtDate(r.created)}</div>
        <div class="row" style="margin-top:8px">
          <button class="btn sm" data-open="${esc(r.code)}" style="flex:1">Buka</button>
          <button class="btn ghost sm" data-hasil="${esc(r.code)}">📊</button>
          <button class="btn ghost sm" data-del="${esc(r.code)}" title="Hapus room & datanya">🗑</button>
        </div>
      </div>`).join('') : '<div class="muted">Belum ada room. Buat room baru di atas.</div>';
    $$('[data-open]').forEach(b => b.addEventListener('click', () => openRoom(b.dataset.open)));
    $$('[data-hasil]').forEach(b => b.addEventListener('click', () => { setTab('nilai'); setTimeout(() => { $('#nRoom').value = b.dataset.hasil; loadNilai(); }, 50); }));
    $$('[data-del]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm(`Hapus room ${b.dataset.del} beserta semua nilai & refleksinya? Tindakan ini tidak bisa dibatalkan.`)) return;
      try { await api('/api/room/' + b.dataset.del + '/hapus', 'DELETE'); toast('Room dihapus', 'ok'); if (A.code === b.dataset.del) closeRoom(); else loadRooms(); } catch (e) { toast(e.message, 'bad'); }
    }));
  } catch (e) { $('#roomList').innerHTML = `<div class="muted">${esc(e.message)}</div>`; }
}
$('#newRoomBtn').addEventListener('click', async () => {
  $('#newRoomBtn').disabled = true;
  try {
    const r = await api('/api/room', 'POST', { title: $('#roomTitle').value.trim() });
    toast('Room dibuat: ' + r.code, 'ok');
    openRoom(r.code);
    loadRooms();
  } catch (e) { toast(e.message, 'bad'); }
  $('#newRoomBtn').disabled = false;
});

function playerUrl() {
  const u = new URL('index.html', location.href);
  u.searchParams.set('room', A.code);
  return u.toString();
}
function openRoom(code) {
  if (A.net) A.net.close();
  A.code = code;
  try { sessionStorage.setItem('kb_room', code); } catch {}
  $('#noRoom').classList.add('hidden');
  $('#roomBadge').textContent = '🔑 ' + code;
  $('#roomBadge').classList.remove('hidden');
  $('#codeBig').textContent = code;
  $('#joinUrl').textContent = playerUrl().replace(/^https?:\/\//, '');
  try {
    const qr = qrcode(0, 'M'); qr.addData(playerUrl()); qr.make();
    $('#qrBox').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch { $('#qrBox').innerHTML = ''; }
  if (!A.world) {
    A.world = new World($('#stage'), { quality: 'high', admin: true });
    window.__world = A.world;
    A.world.loadPlaza();
    A.world.camMode = 'overview';
  }
  A.world.paused = A.tab !== 'live';
  for (const sid of [...A.world.ents.keys()]) A.world.remove(sid);
  A.players.clear();
  A.roster = []; A.rank = []; A.result = null; A.meta = null;
  A.net = new Net({
    base: A.server, code,
    hello: () => ({ t: 'hello', role: 'admin', key: A.key }),
    onMsg,
    onState: (st, msg) => {
      if (st === 'fatal') { toast('Room: ' + (msg === 'noroom' ? 'tidak ditemukan' : msg), 'bad', 5000); closeRoom(); }
      $('#statusLine').dataset.conn = st;
      if (st === 'reconnecting') $('#statusLine').textContent = '🔄 Menyambungkan ulang ke server…';
    },
  });
}
function closeRoom() {
  if (A.net) A.net.close();
  A.net = null; A.code = '';
  try { sessionStorage.removeItem('kb_room'); } catch {}
  $('#noRoom').classList.remove('hidden');
  $('#roomBadge').classList.add('hidden');
  $('#podium').classList.add('hidden');
  if (A.world) A.world.paused = true;
  loadRooms();
}
$('#closeRoomBtn').addEventListener('click', () => { if (confirm('Tinggalkan tampilan room ini? (Room tetap berjalan, siswa tidak dikeluarkan)')) closeRoom(); });
$('#roomBadge').addEventListener('click', bigCode);
$('#codeBig').addEventListener('click', bigCode);
function bigCode() {
  let svg = '';
  try { const qr = qrcode(0, 'M'); qr.addData(playerUrl()); qr.make(); svg = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true }); } catch {}
  modal(`<div style="text-align:center">
    <div class="muted">Buka halaman pemain & masukkan kode:</div>
    <div style="font-size:72px;font-weight:900;letter-spacing:.16em;color:var(--yellow);line-height:1.1;margin:8px 0">${esc(A.code)}</div>
    <div style="background:#fff;border-radius:16px;padding:10px;width:min(320px,80%);margin:10px auto">${svg}</div>
    <div class="small" style="word-break:break-all">${esc(playerUrl())}</div>
    <div class="row" style="justify-content:center;margin-top:12px"><button class="btn" id="cpy">📋 Salin link</button><button class="btn ghost" data-close>Tutup</button></div></div>`, { cls: '' });
  $('#cpy').addEventListener('click', () => { navigator.clipboard?.writeText(playerUrl()); toast('Link disalin', 'ok'); });
}

// ------------------------------------------------------------ pesan --------
function onMsg(m) {
  const W = A.world;
  switch (m.t) {
    case 'welcome':
      A.offset = m.now - Date.now();
      A.meta = m.meta; A.materi = m.materi; A.rank = m.rank || []; A.roster = m.roster || [];
      setPlayers(m.players);
      for (const [sid, x, z, r, a] of m.pos || []) W.setPos(sid, x, z, r, a);
      W.setRank(A.rank);
      applyPhase(); renderSide(); renderStats();
      return;
    case 'join': { const [sid, name, ci, on, kelas] = m.p; A.players.set(sid, { name, ci, on, kelas }); W.upsert(sid, name, ci, on, kelas); return; }
    case 'leave': { const p = A.players.get(m.sid); if (p) p.on = 0; if (m.gone) { A.players.delete(m.sid); W.remove(m.sid); } else W.setOnline(m.sid, 0); return; }
    case 'players': setPlayers(m.players); return;
    case 'pos': for (const [sid, x, z, r, a] of m.d) W.setPos(sid, x, z, r, a); return;
    case 'emo': W.emote(m.sid, m.e); return;
    case 'meta': A.meta = m.meta; if ('materi' in m) A.materi = m.materi; applyPhase(); return;
    case 'rank': A.rank = m.d; W.setRank(m.d); renderRaceBoard(); return;
    case 'roster': A.roster = m.list; A.msgIn = m.msgIn || A.msgIn; A.conns = m.conns || A.conns; renderSide(); renderStats(); return;
    case 'result': A.result = m.result; showPodium(); return;
    case 'toast': toast(m.msg, m.big ? 'big' : ''); return;
    case 'admres': toast((m.ok ? '✅ ' : '⚠️ ') + m.msg, m.ok ? 'ok' : 'bad'); return;
    case 'err': if (m.code === 'auth') { toast('Sesi admin tidak valid, silakan masuk lagi', 'bad'); sessionStorage.clear(); setTimeout(() => location.reload(), 1500); } else toast(m.msg, 'bad'); return;
  }
}
function setPlayers(list) {
  const keep = new Set();
  for (const [sid, name, ci, on, kelas] of list) { keep.add(sid); A.players.set(sid, { name, ci, on, kelas }); A.world.upsert(sid, name, ci, on, kelas); }
  for (const sid of [...A.players.keys()]) if (!keep.has(sid)) { A.players.delete(sid); A.world.remove(sid); }
}
const adm = (a, extra = {}) => { if (!A.net || !A.net.send({ t: 'adm', a, ...extra })) toast('Belum tersambung ke room', 'bad'); };

function applyPhase() {
  const M = A.meta, W = A.world;
  if (!M) return;
  const racing = M.phase === 'race';
  const showRace = (racing || (M.phase === 'result' && W.view === 'race')) && M.race;
  if (showRace) {
    if (racing && (W.view !== 'race' || A.raceNo !== M.race.no)) {
      A.raceNo = M.race.no;
      W.loadRace(M.race.mode, M.race.n, M.race.len);
      W.setRaceStart(M.race.startAt - now());
      W.setRank(A.rank);
      if (W.camMode === 'overview') setCam('leader');
      $('#podium').classList.add('hidden');
    }
  } else if (W.view !== 'plaza') { W.loadPlaza(); setCam('overview'); $('#podium').classList.add('hidden'); }
  if (W.view === 'plaza') {
    const names = A.materi ? A.materi.buildings.map(b => b.name) : DEFAULT_BUILDING_NAMES;
    W.setBuildings(names, !!M.learn, [1, 1, 1, 1, 1]);
  }
  $('#raceBoard').classList.toggle('hidden', !showRace);
  $('#qrBox').classList.toggle('hidden', !!showRace);
  $('#joinUrl').classList.toggle('hidden', !!showRace);
  $('#mini').classList.toggle('hidden', W.view !== 'plaza');
  $('#endBtn').classList.toggle('hidden', !racing);
  $('#raceBtn').classList.toggle('hidden', racing);
  $('#plusBtn').disabled = $('#minusBtn').disabled = !racing;
  $('#learnBtn').textContent = M.learn ? '■ Tutup Belajar' : '▶ Mulai Belajar';
  $('#learnBtn').className = 'btn sm ' + (M.learn ? 'ghost' : 'green');
  $('#lockBtn').textContent = M.lock ? '🔒 Room Dikunci' : '🔓 Room Terbuka';
  $('#reflBtn').textContent = M.reflect && M.reflect.on ? '📝 Tutup Refleksi' : '📝 Panggil Refleksi';
  $('#posRate').value = String(M.posrate ?? 2000);
  $('#orbitHint').classList.toggle('hidden', !showRace);
  if (M.phase === 'result' && A.result) showPodium();
  if (showRace) { const info = MODE_INFO[M.race.mode]; $('#raceInfo').textContent = `${info.icon} ${info.label} · ${M.race.title} · ${M.race.n} soal${M.race.maxWrong ? ' · maks salah ' + M.race.maxWrong + '×' : ''}${M.race.showKey === false ? ' · kunci disembunyikan' : ''}`; }
  renderRaceBoard();
}
setInterval(() => {
  const M = A.meta;
  if (!M || !A.code || $('#statusLine').dataset.conn === 'reconnecting') return;
  let s;
  if (M.phase === 'race' && M.race) {
    const t = now();
    if (t < M.race.startAt) s = `🚦 Hitung mundur… ${Math.ceil((M.race.startAt - t) / 1000)}`;
    else s = `🏁 LOMBA BERJALAN · sisa ${fmtTime(Math.max(0, M.race.endAt - t), false)}`;
    $('#bigTimer').textContent = t < M.race.startAt ? 'SIAP' : fmtTime(Math.max(0, M.race.endAt - t), false);
  } else if (M.phase === 'result') s = '🏆 Lomba selesai · lihat hasil';
  else s = '📍 Lokasi: Plaza Metropolis' + (M.learn ? ' · 📖 Mode belajar AKTIF' : ' · bebas berkeliling');
  if (M.reflect && M.reflect.on) s += ' · 📝 refleksi dibuka';
  $('#statusLine').textContent = s;
}, 250);

// ------------------------------------------------------------ kamera -------
$$('[data-cam]').forEach(b => b.addEventListener('click', () => {
  if (b.dataset.cam === 'follow' && !A.sel) return toast('Klik nama siswa di panel kanan untuk diikuti');
  setCam(b.dataset.cam);
}));
function setCam(c) {
  const W = A.world;
  if (!W) return;
  W.camMode = c;
  if (W.raceOrbit) W.raceOrbit.active = false;
  if (c === 'follow') W.followSid = A.sel;
  if (c === 'overview') { W.orbit.auto = true; W.camDist = 13; }
  $$('[data-cam]').forEach(b => b.classList.toggle('on', b.dataset.cam === c));
}
$('#sndBtn').addEventListener('click', () => { $('#sndBtn').textContent = sound.toggle() ? '🔊' : '🔇'; });
$('#fsBtn').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); });
$('#cleanBtn').addEventListener('click', () => { $('#tab-live').classList.add('clean'); $('#showPanels').classList.remove('hidden'); });
$('#showPanels').addEventListener('click', () => { $('#tab-live').classList.remove('clean'); $('#showPanels').classList.add('hidden'); });

// ------------------------------------------------------------ panel kanan --
$('#stuSearch').addEventListener('input', renderSide);
function rankOrder(a, b) {
  if (a.fin && b.fin) return a.fin - b.fin;
  if (a.fin) return -1; if (b.fin) return 1;
  return b.prog - a.prog || (a.out || 0) - (b.out || 0) || b.on - a.on || a.name.localeCompare(b.name);
}
function renderSide() {
  const M = A.meta;
  const q = $('#stuSearch').value.trim().toLowerCase();
  const racing = M && (M.phase === 'race' || M.phase === 'result');
  const names = A.materi ? A.materi.buildings.map(b => b.name) : DEFAULT_BUILDING_NAMES;
  let list = A.roster.filter(r => !q || r.name.toLowerCase().includes(q) || (r.kelas || '').toLowerCase().includes(q));
  list.sort(racing ? rankOrder : (a, b) => b.on - a.on || a.name.localeCompare(b.name));
  $('#sideCount').textContent = A.roster.filter(r => r.on).length + '/' + A.roster.length;
  const n = M && M.race ? M.race.n : 1;
  $('#stuList').innerHTML = list.map((r, i) => {
    const e = A.world.ents.get(r.sid);
    const loc = racing ? (r.fin ? '🏁 finis ' + fmtTime(r.fin) : `${r.out ? '⛔ berhenti (salah ' + r.miss + '×) ·' : (MODE_INFO[M.race?.mode] || {}).icon || '🏁'} ${Math.round((r.prog / n) * (M.race?.len || 0))} m`) : e && e.hasPos ? '📍 ' + locationName(e.x, e.z, names) : '📍 —';
    const learned = (r.learned || []).filter(Boolean).length;
    return `<div class="stu ${r.on ? '' : 'off'} ${A.sel === r.sid ? 'sel' : ''}" data-sid="${r.sid}">
      <div class="stu-top">${racing ? `<b style="color:var(--yellow);width:22px">#${i + 1}</b>` : ''}<span class="sd" style="background:${COLORS[r.color % COLORS.length]}"></span><span class="nm">${esc(r.name)}${r.kelas ? ` <span class="muted small">· ${esc(r.kelas)}</span>` : ''}</span><span title="${r.on ? 'online' : 'offline'}">${r.on ? '🟢' : '⚪'}</span><button class="kick" data-kick="${r.sid}" title="Keluarkan">✖</button></div>
      <div class="meta"><span class="ok">✓${r.cor}</span><span class="bad">✗${r.wr}</span><span>(${r.poin} poin)</span><span>🪙${r.coins}</span><span>🏛️${learned}/5</span>${r.refl ? '<span>📝</span>' : ''}</div>
      <div class="meta"><span>${loc}</span></div>
      ${racing ? `<div class="pbar"><i style="width:${Math.min(100, (r.prog / n) * 100)}%"></i></div>` : ''}
    </div>`;
  }).join('') || '<div class="muted small" style="padding:10px">Belum ada siswa. Tampilkan kode room di layar agar siswa masuk.</div>';
}
$('#stuList').addEventListener('click', e => {
  const k = e.target.closest('[data-kick]');
  if (k) {
    e.stopPropagation();
    const r = A.roster.find(x => x.sid === +k.dataset.kick);
    if (r && confirm(`Keluarkan ${r.name} dari room?`)) adm('kick', { sid: r.sid });
    return;
  }
  const row = e.target.closest('[data-sid]');
  if (!row) return;
  A.sel = +row.dataset.sid;
  setCam('follow');
  renderSide();
});
function renderStats() {
  const on = A.roster.filter(r => r.on).length;
  $('#kOnline').textContent = on;
  $('#kTotal').textContent = A.roster.length;
  $('#kLearn').textContent = A.roster.filter(r => (r.learned || []).every(Boolean)).length;
  $('#kRefl').textContent = A.roster.filter(r => r.refl).length;
  $('#kMsg').textContent = A.conns.toLocaleString('id-ID') + ' · ' + A.msgIn.toLocaleString('id-ID');
  $('#kReq').textContent = '≈ ' + (A.conns + Math.ceil(A.msgIn / 20)).toLocaleString('id-ID');
}
setInterval(() => {
  if (!A.world || !A.code || A.world.view !== 'plaza' || A.tab !== 'live') return;
  const c = $('#mini');
  A.world.drawMinimap(c.getContext('2d'), c.width, c.height, A.sel);
}, 500);
setInterval(() => { if (A.code && A.tab === 'live' && A.world?.view === 'plaza') renderSide(); }, 3000);

function renderRaceBoard() {
  const M = A.meta;
  if (!M || !M.race) return;
  const rows = A.rank.map(([sid, prog, fin, , , out]) => ({ sid, prog, fin, out: out || 0, name: A.players.get(sid)?.name || '?' })).sort(rankOrder).slice(0, 10);
  $('#rbList').innerHTML = rows.map((r, i) => `<div class="rb-row"><span class="no">#${i + 1}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.name)}</span><span style="text-align:right">${r.fin ? '🏁 ' + fmtTime(r.fin, false) : (r.out ? '⛔ ' : '') + r.prog + '/' + M.race.n}</span></div>`).join('') || '<div class="muted small">Menunggu jawaban pertama…</div>';
}

// ------------------------------------------------------------ kontrol ------
$('#learnBtn').addEventListener('click', () => adm('learn', { on: !(A.meta && A.meta.learn) }));
$('#plusBtn').addEventListener('click', () => adm('time', { delta: 60000 }));
$('#minusBtn').addEventListener('click', () => adm('time', { delta: -60000 }));
$('#cityBtn').addEventListener('click', () => { if (A.meta?.phase !== 'race' || confirm('Lomba masih berjalan. Akhiri lomba & kembali ke kota?')) adm('plaza'); });
$('#endBtn').addEventListener('click', () => { if (confirm('Akhiri lomba sekarang? Nilai dihitung dari jawaban yang sudah masuk.')) adm('end'); });
$('#lockBtn').addEventListener('click', () => adm('lock', { on: !(A.meta && A.meta.lock) }));
$('#posRate').addEventListener('change', () => adm('posrate', { ms: +$('#posRate').value }));
$('#clearOffBtn').addEventListener('click', () => { if (confirm('Hapus semua siswa yang sedang offline dari daftar room? (nilai lomba yang sudah tersimpan di riwayat tetap ada)')) adm('clearoff'); });
$('#annBtn').addEventListener('click', () => {
  const w = modal(`<h2>📢 Pengumuman</h2><p class="muted small">Muncul besar di layar semua siswa.</p><input class="inp" id="annTxt" maxlength="200" placeholder="mis. 5 menit lagi kita mulai lomba!"><div class="row" style="margin-top:12px"><button class="btn ghost" data-close>Batal</button><button class="btn yellow" id="annGo" style="flex:1">Kirim</button></div>`);
  $('#annTxt', w).focus();
  $('#annGo', w).addEventListener('click', () => { adm('announce', { text: $('#annTxt', w).value }); w.close(); });
});
$('#reflBtn').addEventListener('click', () => {
  if (A.meta?.reflect?.on) return adm('reflect', { on: false });
  const w = modal(`<h2>📝 Panggil Refleksi</h2><p class="muted small">Pertanyaan muncul di layar setiap siswa (saat tidak sedang lomba). Jawaban masuk ke Tabel Nilai & Refleksi.</p>
    <textarea class="inp" id="rfP" rows="3">${esc(A.meta?.reflect?.prompt || 'Apa yang kamu pelajari hari ini? Bagian mana yang masih sulit?')}</textarea>
    <div class="row" style="margin-top:12px"><button class="btn ghost" data-close>Batal</button><button class="btn purple" id="rfGo" style="flex:1">Panggil Refleksi</button></div>`);
  $('#rfGo', w).addEventListener('click', () => { adm('reflect', { on: true, prompt: $('#rfP', w).value }); w.close(); });
});
$('#tableBtn').addEventListener('click', async () => {
  const w = modal('<div class="empty"><div class="spinner" style="margin:auto"></div></div>');
  w.querySelector('.modal').style.width = 'min(1100px, 100%)';
  try {
    const data = await api('/api/room/' + A.code + '/hasil');
    w.querySelector('.modal').innerHTML = `<div class="row"><h2 style="flex:1;margin:0">📊 Tabel Nilai & Refleksi · ${esc(A.code)}</h2><button class="btn ghost sm" data-close>Tutup</button></div><div id="mBody"></div>`;
    w.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', w.close));
    renderNilai(data, $('#mBody', w), A.code, () => w.close());
  } catch (e) { w.querySelector('.modal').innerHTML = `<p>${esc(e.message)}</p><button class="btn" data-close>Tutup</button>`; w.querySelector('[data-close]').onclick = w.close; }
});

// ---- Mulai lomba ----
$('#raceBtn').addEventListener('click', async () => {
  if (!A.bank.length) await loadBank();
  if (!A.bank.length) {
    if (confirm('Bank soal masih kosong. Buat paket contoh (10 soal Informatika) sekarang?')) { await saveSample(); }
    else return;
  }
  let mode = 'mobil';
  const last = (() => { try { return JSON.parse(localStorage.getItem('kb_race') || '{}'); } catch { return {}; } })();
  if (last.mode) mode = last.mode;
  const w = modal(`
    <h2>🏁 Mulai Lomba</h2>
    <p class="muted small" style="margin-top:0">Siswa menjawab soal; tiap jawaban benar membuat kendaraan maju. Putaran utama = nilai, soal yang salah diulang (tanpa nilai) sampai finis.</p>
    <div class="mode-scroll">${[...new Set(Object.values(MODE_INFO).map(v => v.cat))].map(cat => `
      <div class="mode-cat">${esc(cat)}</div>
      <div class="mode-grid">${Object.entries(MODE_INFO).filter(([, v]) => v.cat === cat).map(([k, v]) => `<button class="mode-card" data-mode="${k}"><span class="ic">${v.icon}</span>${v.label}</button>`).join('')}</div>`).join('')}</div>
    <div class="field" style="margin-top:14px"><label>Paket soal</label><select class="inp" id="rPkg">${A.bank.map(p => `<option value="${p.id}">${esc(p.title)} · ${p.count} soal${p.mapel ? ' · ' + esc(p.mapel) : ''}</option>`).join('')}</select></div>
    <div class="grid2">
      <div class="field"><label>Jumlah soal (0 = semua)</label><input class="inp" type="number" id="rN" min="0" value="${last.n ?? 0}"></div>
      <div class="field"><label>Durasi (menit)</label><input class="inp" type="number" id="rDur" min="1" max="120" value="${last.dur || 10}"></div>
      <div class="field"><label>Panjang lintasan (meter)</label><input class="inp" type="number" id="rLen" min="100" max="20000" value="${MODE_METERS[mode]}"></div>
      <div class="field"><label>Jeda jika salah</label><select class="inp" id="rWd"><option value="0">Tanpa jeda</option><option value="1">1 detik</option><option value="2">2 detik</option><option value="3">3 detik</option><option value="5">5 detik</option></select></div>
      <div class="field"><label>Batas jawaban salah (0 = tanpa batas)</label><input class="inp" type="number" id="rMw" min="0" max="99" value="${last.maxWrong ?? 0}">
        <span class="small muted" id="rMwHint"></span></div>
    </div>
    <label class="chk"><input type="checkbox" id="rSq" ${last.shuffleQ !== false ? 'checked' : ''}> Acak urutan soal tiap siswa</label>
    <label class="chk"><input type="checkbox" id="rSo" ${last.shuffleOpt !== false ? 'checked' : ''}> Acak urutan pilihan jawaban</label>
    <label class="chk"><input type="checkbox" id="rSk" ${last.showKey !== false ? 'checked' : ''}> Tampilkan jawaban yang benar saat siswa salah</label>
    <div class="small muted" style="margin:-2px 0 0 26px" id="rSkHint"></div>
    <div class="row" style="margin-top:14px"><button class="btn ghost" data-close>Batal</button><button class="btn red" id="rGo" style="flex:1;font-size:16px">🏁 MULAI LOMBA!</button></div>`);
  w.querySelector('.modal').style.width = 'min(760px, 100%)';
  if (!MODE_INFO[mode]) mode = 'mobil';
  const pick = m => { mode = m; $$('.mode-card', w).forEach(c => c.classList.toggle('on', c.dataset.mode === m)); $('#rLen', w).value = MODE_METERS[m]; };
  $$('.mode-card', w).forEach(c => c.addEventListener('click', () => pick(c.dataset.mode)));
  pick(mode);
  if (last.pkg && A.bank.some(p => p.id === last.pkg)) $('#rPkg', w).value = last.pkg;
  $('#rWd', w).value = String(last.wrongDelay ?? 2);
  const hints = () => {
    const mw = Math.max(0, Math.min(99, +$('#rMw', w).value || 0));
    $('#rMwHint', w).textContent = mw ? `Salah ke-${mw + 1} → siswa berhenti paksa (nilai dari jawaban benar yang sudah masuk).` : 'Siswa terus menjawab sampai finis (soal salah diulang).';
    $('#rSkHint', w).textContent = $('#rSk', w).checked ? 'Jawaban siswa merah, jawaban benar hijau + pembahasan, lalu lanjut.' : 'Jawaban siswa hanya berwarna merah, lalu langsung pindah ke soal berikutnya (kunci tidak dikirim ke HP siswa).';
  };
  $('#rMw', w).addEventListener('input', hints);
  $('#rSk', w).addEventListener('change', hints);
  hints();
  $('#rGo', w).addEventListener('click', () => {
    const opts = { mode, pkg: $('#rPkg', w).value, n: +$('#rN', w).value || 0, dur: +$('#rDur', w).value || 10, len: +$('#rLen', w).value || MODE_METERS[mode], wrongDelay: +$('#rWd', w).value, shuffleQ: $('#rSq', w).checked, shuffleOpt: $('#rSo', w).checked, showKey: $('#rSk', w).checked, maxWrong: Math.max(0, Math.min(99, +$('#rMw', w).value || 0)) };
    try { localStorage.setItem('kb_race', JSON.stringify(opts)); } catch {}
    adm('race', opts);
    w.close();
  });
});

function showPodium() {
  const R = A.result;
  if (!R) return;
  const box = $('#podium');
  const L = R.list;
  const p = i => L[i] ? `<div class="pod"><div class="nm">${esc(L[i].name)}</div><div class="small muted">${L[i].fin ? fmtTime(L[i].fin) : (L[i].out ? '⛔ ' : '') + L[i].dist + ' m'} · nilai ${L[i].nilai}</div><div class="blk" style="height:${[150, 110, 80][i]}px;background:${['#ffc83d', '#cbd5e1', '#f59e0b'][i]};color:#2a1d00">${i + 1}</div></div>` : '<div class="pod"></div>';
  box.innerHTML = `<div class="podium-box glass">
    <div style="text-align:center"><div style="font-size:40px">🏆</div><h2 style="margin:4px 0;font-size:28px;color:var(--yellow)">HASIL LOMBA</h2><div class="muted">${esc(R.title)} · ${R.n} soal · ${L.length} peserta</div></div>
    <div class="pods">${p(1)}${p(0)}${p(2)}</div>
    <div class="rank-list" style="max-height:30vh;overflow:auto">${L.slice(3, 15).map(r => `<div class="rank-row"><span class="no">#${r.rank}</span><span>${esc(r.name)}</span><span class="val">${r.fin ? fmtTime(r.fin) : (r.out ? '⛔ ' : '') + r.dist + ' m'} · ${r.nilai}</span></div>`).join('')}</div>
    <div class="row" style="justify-content:center;margin-top:14px">
      <button class="btn" id="pdTable">📊 Tabel Nilai Lengkap</button>
      <button class="btn yellow" id="pdCity">🏙️ Kembali ke Kota</button>
      <button class="btn red" id="pdAgain">🏁 Lomba Lagi</button>
      <button class="btn ghost" id="pdHide">Tutup</button>
    </div></div>`;
  box.classList.remove('hidden');
  confetti(160); sound.win();
  $('#pdTable').onclick = () => $('#tableBtn').click();
  $('#pdCity').onclick = () => { adm('plaza'); box.classList.add('hidden'); };
  $('#pdAgain').onclick = () => { box.classList.add('hidden'); $('#raceBtn').click(); };
  $('#pdHide').onclick = () => box.classList.add('hidden');
}

// ============================================================ BANK SOAL =====
async function loadBank() {
  if (!A.key) return;
  try {
    const { list } = await api('/api/bank');
    A.bank = list; A.bankAt = Date.now();
    renderPkgList();
    if (!A.cur) renderEditor();
  } catch (e) { $('#pkgList').innerHTML = `<div class="muted small">${esc(e.message)}</div>`; }
}
$('#pkgSearch').addEventListener('input', renderPkgList);
function renderPkgList() {
  const q = $('#pkgSearch').value.trim().toLowerCase();
  const list = A.bank.filter(p => !q || (p.title + ' ' + p.mapel + ' ' + p.kelas).toLowerCase().includes(q));
  $('#pkgList').innerHTML = list.map(p => `<div class="pkg ${A.cur && A.cur.id === p.id ? 'on' : ''}" data-id="${p.id}"><b>${esc(p.title)}</b><span class="small muted">${p.count} soal${p.mapel ? ' · ' + esc(p.mapel) : ''}${p.kelas ? ' · ' + esc(p.kelas) : ''}<br>${fmtDate(p.updated)}</span></div>`).join('')
    || `<div class="empty small">Belum ada paket soal.<br><button class="btn sm yellow" id="sampleBtn" style="margin-top:10px">✨ Buat paket contoh</button></div>`;
  $$('#pkgList .pkg').forEach(d => d.addEventListener('click', () => openPkg(d.dataset.id)));
  const sb = $('#sampleBtn'); if (sb) sb.addEventListener('click', saveSample);
}
async function saveSample() {
  try { await api('/api/bank/' + 'contoh' + rid().slice(0, 4), 'PUT', SAMPLE_PKG); toast('Paket contoh dibuat', 'ok'); await loadBank(); } catch (e) { toast(e.message, 'bad'); }
}
async function openPkg(id) {
  if (A.dirty && !confirm('Perubahan paket saat ini belum disimpan. Buang perubahan?')) return;
  try {
    const { pkg } = await api('/api/bank/' + id);
    A.cur = pkg; A.dirty = false;
    renderEditor(); renderPkgList();
  } catch (e) { toast(e.message, 'bad'); }
}
const blankQ = () => ({ text: '', img: '', opts: ['', '', '', ''], key: 0, exp: '' });
$('#newPkgBtn').addEventListener('click', () => {
  if (A.dirty && !confirm('Perubahan paket saat ini belum disimpan. Buang perubahan?')) return;
  A.cur = { id: rid(), title: 'Paket Baru', mapel: '', kelas: '', questions: [blankQ()], _new: true };
  A.dirty = true; renderEditor(); renderPkgList();
});
function markDirty() {
  A.dirty = true;
  const s = $('#edState'); if (s) { s.textContent = '● belum disimpan'; s.style.color = '#ffc83d'; }
  $('#editor [data-act="save"]')?.classList.remove('hidden');
  clearTimeout(A._draftT);
  A._draftT = setTimeout(() => { try { localStorage.setItem('kb_draft', JSON.stringify(A.cur)); } catch {} }, 800);
}
function renderEditor() {
  const ed = $('#editor');
  const P = A.cur;
  if (!P) {
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem('kb_draft') || 'null'); } catch {}
    ed.innerHTML = `<div class="empty"><div style="font-size:46px">📝</div><h3>Bank Soal</h3><p>Pilih paket di kiri, atau buat paket baru.<br>Soal bisa diketik satu per satu, ditempel massal dari Word/Excel, atau diimpor dari file.</p>
      ${draft && draft.questions ? `<div class="glass" style="padding:12px;display:inline-block;margin-top:10px">Ada draf belum disimpan: <b>${esc(draft.title)}</b> (${draft.questions.length} soal) <button class="btn sm yellow" id="restoreDraft">Pulihkan</button> <button class="btn sm ghost" id="dropDraft">Buang</button></div>` : ''}</div>`;
    const rd = $('#restoreDraft'); if (rd) rd.onclick = () => { A.cur = draft; A.dirty = true; renderEditor(); };
    const dd = $('#dropDraft'); if (dd) dd.onclick = () => { localStorage.removeItem('kb_draft'); renderEditor(); };
    return;
  }
  const embedded = P.questions.filter(q => q.img && q.img.startsWith('data:')).length;
  ed.innerHTML = `
    <div class="ed-head">
      <div class="field"><label>Judul paket</label><input class="inp" data-p="title" value="${esc(P.title)}" maxlength="80"></div>
      <div class="field"><label>Mapel</label><input class="inp" data-p="mapel" value="${esc(P.mapel)}" maxlength="40" placeholder="mis. Informatika"></div>
      <div class="field"><label>Kelas</label><input class="inp" data-p="kelas" value="${esc(P.kelas)}" maxlength="20" placeholder="mis. X"></div>
    </div>
    <div class="ed-tools">
      <button class="btn yellow sm ${A.dirty ? '' : 'hidden'}" data-act="save">💾 Simpan ke Server</button>
      <button class="btn sm" data-act="add">＋ Soal</button>
      <button class="btn purple sm" data-act="bulk">📋 Tempel Massal</button>
      <button class="btn ghost sm" data-act="export" title="Unduh paket sebagai file Word (.docx) lengkap dengan gambar. Bisa diedit lalu diimpor kembali.">📄 Ekspor Word</button>
      ${embedded ? `<button class="btn ghost sm" data-act="toGh" title="Pindahkan gambar yang tertanam di paket ke GitHub agar paket ringan">☁️ ${embedded} gambar → GitHub</button>` : ''}
      <button class="btn ghost sm" data-act="dup">⧉ Duplikat Paket</button>
      <button class="btn ghost sm" data-act="delpkg" style="color:#fca5a5">🗑 Hapus Paket</button>
      <span class="grow"></span>
      <span class="small" id="edState" style="color:${A.dirty ? '#ffc83d' : '#86efac'}">${A.dirty ? '● belum disimpan' : '✓ tersimpan'}</span>
      <span class="pill">${P.questions.length} soal</span>
    </div>
    <div id="qlist">${P.questions.map((q, i) => qCard(q, i)).join('')}</div>
    <button class="btn sm" data-act="add" style="margin-top:4px">＋ Tambah Soal</button>`;
}
function qCard(q, i) {
  const bad = !q.text.trim() || q.opts.length < 2 || q.opts.some(o => !String(o).trim()) || !(q.key >= 0 && q.key < q.opts.length);
  return `<div class="qcard ${q._warn || (A._showWarn && bad) ? 'warn' : ''}" data-q="${i}">
    <div class="qc-head"><b>Soal ${i + 1}</b><span class="grow"></span>
      <button class="btn ghost xs" data-act="up" title="Naik">↑</button><button class="btn ghost xs" data-act="down" title="Turun">↓</button>
      <button class="btn ghost xs" data-act="copy" title="Duplikat">⧉</button><button class="btn ghost xs" data-act="del" title="Hapus" style="color:#fca5a5">🗑</button></div>
    <textarea class="inp" data-f="text" rows="2" placeholder="Tulis pertanyaan…">${esc(q.text)}</textarea>
    <div class="img-row">${q.img ? `<img src="${esc(q.img)}" alt="">` : ''}
      <input class="inp" data-f="img" value="${q.img && !q.img.startsWith('data:') ? esc(q.img) : ''}" placeholder="${q.img && q.img.startsWith('data:') ? 'Gambar terunggah (dikompres)' : 'Link gambar (opsional) atau unggah →'}" style="flex:1;padding:7px 10px">
      <label class="btn ghost xs" style="cursor:pointer">📷 Unggah<input type="file" accept="image/*" data-f="upload" class="hidden"></label>
      ${q.img ? '<button class="btn ghost xs" data-act="noimg">✖</button>' : ''}</div>
    ${q.opts.map((o, k) => `<div class="optrow ${q.key === k ? 'key' : ''}">
      <input type="radio" name="key${i}" data-f="key" value="${k}" ${q.key === k ? 'checked' : ''} title="Tandai kunci jawaban">
      <span class="lt">${'ABCDE'[k]}</span>
      <input class="inp" data-f="opt" data-o="${k}" value="${esc(o)}" placeholder="Pilihan ${'ABCDE'[k]}" style="padding:7px 10px">
      ${q.opts.length > 2 ? `<button class="kick" data-act="delopt" data-o="${k}" title="Hapus pilihan">✖</button>` : '<span></span>'}</div>`).join('')}
    <div class="row" style="margin-top:8px">${q.opts.length < 5 ? '<button class="btn ghost xs" data-act="addopt">＋ Pilihan</button>' : ''}
      <input class="inp" data-f="exp" value="${esc(q.exp || '')}" placeholder="Pembahasan (opsional, muncul jika siswa salah)" style="flex:1;padding:7px 10px"></div>
  </div>`;
}
$('#editor').addEventListener('input', e => {
  const P = A.cur; if (!P) return;
  const t = e.target;
  if (t.dataset.p) { P[t.dataset.p] = t.value; return markDirty(); }
  const card = t.closest('[data-q]'); if (!card) return;
  const q = P.questions[+card.dataset.q];
  if (t.dataset.f === 'text') q.text = t.value;
  else if (t.dataset.f === 'opt') q.opts[+t.dataset.o] = t.value;
  else if (t.dataset.f === 'exp') q.exp = t.value;
  else if (t.dataset.f === 'img') q.img = t.value.trim();
  else return;
  markDirty();
});
$('#editor').addEventListener('change', async e => {
  const P = A.cur; if (!P) return;
  const t = e.target, card = t.closest('[data-q]'); if (!card) return;
  const i = +card.dataset.q, q = P.questions[i];
  if (t.dataset.f === 'key') { q.key = +t.value; q._warn = false; markDirty(); rerenderCard(i); }
  if (t.dataset.f === 'img') rerenderCard(i);
  if (t.dataset.f === 'upload' && t.files[0]) {
    try { q.img = await storeImage(t.files[0], 720, 0.7); markDirty(); rerenderCard(i); }
    catch { toast('Gagal membaca gambar', 'bad'); }
  }
});
function rerenderCard(i) {
  const old = $(`#qlist [data-q="${i}"]`);
  if (!old) return renderEditor();
  const d = document.createElement('div'); d.innerHTML = qCard(A.cur.questions[i], i);
  old.replaceWith(d.firstElementChild);
}
$('#editor').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const P = A.cur; if (!P) return;
  const card = b.closest('[data-q]'); const i = card ? +card.dataset.q : -1;
  const Q = P.questions;
  switch (b.dataset.act) {
    case 'add': Q.push(blankQ()); markDirty(); renderEditor(); setTimeout(() => { const l = $$('#qlist .qcard'); l[l.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'center' }); l[l.length - 1]?.querySelector('textarea')?.focus(); }, 30); return;
    case 'up': if (i > 0) { [Q[i - 1], Q[i]] = [Q[i], Q[i - 1]]; markDirty(); renderEditor(); } return;
    case 'down': if (i < Q.length - 1) { [Q[i + 1], Q[i]] = [Q[i], Q[i + 1]]; markDirty(); renderEditor(); } return;
    case 'copy': Q.splice(i + 1, 0, JSON.parse(JSON.stringify(Q[i]))); markDirty(); renderEditor(); return;
    case 'del': if (Q.length === 1 || confirm(`Hapus soal ${i + 1}?`)) { Q.splice(i, 1); if (!Q.length) Q.push(blankQ()); markDirty(); renderEditor(); } return;
    case 'addopt': Q[i].opts.push(''); markDirty(); rerenderCard(i); return;
    case 'delopt': { const k = +b.dataset.o; Q[i].opts.splice(k, 1); if (Q[i].key >= Q[i].opts.length) Q[i].key = 0; else if (Q[i].key > k) Q[i].key--; markDirty(); rerenderCard(i); return; }
    case 'noimg': Q[i].img = ''; markDirty(); rerenderCard(i); return;
    case 'save': return savePkg();
    case 'bulk': return bulkModal();
    case 'export': return exportWord(P);
    case 'toGh': return migrateToGh(P);
    case 'dup': A.cur = { ...JSON.parse(JSON.stringify(P)), id: rid(), title: P.title + ' (salinan)', _new: true }; markDirty(); renderEditor(); toast('Salinan dibuat — simpan untuk menyimpan ke server'); return;
    case 'delpkg':
      if (!confirm(`Hapus paket "${P.title}" dari server?`)) return;
      try { if (!P._new) await api('/api/bank/' + P.id, 'DELETE'); A.cur = null; A.dirty = false; localStorage.removeItem('kb_draft'); toast('Paket dihapus', 'ok'); loadBank(); renderEditor(); } catch (err) { toast(err.message, 'bad'); }
      return;
  }
});
async function savePkg() {
  const P = A.cur;
  const errs = [];
  P.questions.forEach((q, i) => {
    q.opts = q.opts.map(o => String(o));
    const bad = !q.text.trim() ? 'pertanyaan kosong' : q.opts.length < 2 ? 'minimal 2 pilihan' : q.opts.some(o => !o.trim()) ? 'ada pilihan kosong' : !(q.key >= 0 && q.key < q.opts.length) ? 'kunci belum dipilih' : '';
    q._warn = !!bad;
    if (bad) errs.push(`Soal ${i + 1}: ${bad}`);
  });
  if (errs.length) { renderEditor(); return toast('Periksa dulu: ' + errs.slice(0, 3).join(' · ') + (errs.length > 3 ? ` (+${errs.length - 3} lagi)` : ''), 'bad', 6000); }
  const btn = $('[data-act="save"]'); if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan…'; }
  try {
    const body = { title: P.title, mapel: P.mapel, kelas: P.kelas, questions: P.questions.map(({ text, img, opts, key, exp }) => ({ text, img, opts, key, exp })) };
    const size = JSON.stringify(body).length;
    if (size > 3_800_000) throw new Error('Paket terlalu besar (' + Math.round(size / 1024) + ' KB). Kurangi/kecilkan gambar atau pakai link gambar.');
    const r = await api('/api/bank/' + P.id, 'PUT', body);
    delete P._new; A.dirty = false;
    localStorage.removeItem('kb_draft');
    toast(`✅ Tersimpan: ${r.count} soal`, 'ok');
    await loadBank(); renderEditor();
  } catch (e) { toast(e.message, 'bad', 5000); if (btn) { btn.disabled = false; btn.textContent = '💾 Simpan ke Server'; } }
}

// ---- ekspor Word (beserta gambar) ----
async function exportWord(P) {
  const pg = progressModal('📄 Membuat file Word…');
  try {
    const blocks = [
      { p: [{ t: P.title || 'Paket Soal', b: true, size: 34, color: '1E3A8A' }], after: 40 },
      { p: [{ t: [P.mapel && 'Mapel: ' + P.mapel, P.kelas && 'Kelas: ' + P.kelas, P.questions.length + ' soal'].filter(Boolean).join('  ·  '), color: '555555', size: 20 }], after: 60 },
      { p: [{ t: 'File ini bisa diedit di Word lalu diimpor kembali lewat Bank Soal → ⬆ Impor. Tandai jawaban benar pada baris "Kunci:".', i: true, color: '888888', size: 18 }], after: 300 },
    ];
    let fail = 0;
    for (let i = 0; i < P.questions.length; i++) {
      const q = P.questions[i];
      pg.set(`Soal ${i + 1} dari ${P.questions.length}`);
      blocks.push({ p: [{ t: (i + 1) + '. ', b: true }, { t: q.text }], after: 60, keep: true });
      if (q.img) {
        const im = await imgToJpegBytes(q.img);
        if (im) blocks.push({ img: im });
        else { fail++; if (!q.img.startsWith('data:')) blocks.push({ p: [{ t: 'Gambar: ' + q.img, color: '2563EB', size: 18 }], indent: 360, keep: true }); }
      }
      q.opts.forEach((o, k) => blocks.push({ p: [{ t: 'ABCDE'[k] + '. ' + o }], indent: 360, after: 20, keep: true }));
      blocks.push({ p: [{ t: 'Kunci: ' + ('ABCDE'[q.key] || '-'), b: true, color: '15803D' }], indent: 360, after: q.exp ? 20 : 280, keep: !!q.exp });
      if (q.exp) blocks.push({ p: [{ t: 'Pembahasan: ' + q.exp, i: true, color: '555555' }], indent: 360, after: 280 });
    }
    download(`paket-${slug(P.title)}.docx`, buildDocx(blocks), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    toast(fail ? `File Word dibuat. ${fail} gambar tidak bisa disertakan (link gambar diblokir situs asalnya) — ditulis sebagai link.` : '📄 File Word berhasil dibuat', fail ? '' : 'ok', 6000);
  } catch (e) { toast('Gagal membuat Word: ' + e.message, 'bad'); } finally { pg.close(); }
}
async function migrateToGh(P) {
  if (!(A.gh && A.gh.ready)) { toast('Atur penyimpanan GitHub dulu', 'bad'); return ghModal(); }
  const list = P.questions.filter(q => q.img && q.img.startsWith('data:'));
  if (!list.length) return;
  const pg = progressModal('☁️ Memindahkan gambar ke GitHub…');
  try {
    const urls = await ghUpload(list.map(q => q.img), (a, n) => pg.set(`${a} dari ${n} gambar`));
    let ok = 0;
    urls.forEach((u, k) => { if (u) { list[k].img = u; ok++; } });
    markDirty(); renderEditor();
    toast(ok === list.length ? `☁️ ${ok} gambar dipindah ke GitHub. Klik Simpan ke Server.` : `${ok}/${list.length} gambar dipindah. Gagal: ${A.ghErr}`, ok === list.length ? 'ok' : 'bad', 6000);
  } finally { pg.close(); }
}
/** impor .docx: teks soal + gambar (gambar diunggah ke GitHub jika sudah diatur) */
async function importDocx(f) {
  const pg = progressModal('📄 Membaca file Word…');
  try {
    const { lines, images } = await parseDocx(new Uint8Array(await f.arrayBuffer()));
    const qs = parseBulk(lines.join('\n'));
    let title = f.name.replace(/\.docx$/i, ''), mapel = '', kelas = '';
    const L = lines.map(l => l.trim()).filter(Boolean);
    if (L[1] && /\d+ soal$/.test(L[1])) { // file hasil Ekspor Word
      title = L[0];
      mapel = (L[1].match(/Mapel:\s*([^·]+)/) || [])[1]?.trim() || '';
      kelas = (L[1].match(/Kelas:\s*([^·]+)/) || [])[1]?.trim() || '';
    }
    const refs = [...new Set(qs.filter(q => q.imgRef != null && images[q.imgRef]).map(q => q.imgRef))];
    const got = new Map();
    let bad = 0, up = 0;
    for (let k = 0; k < refs.length; k++) {
      pg.set(`Mengompres gambar ${k + 1} dari ${refs.length}`);
      const im = images[refs[k]];
      const d = await bytesToDataUrl(im.data, im.ext);
      if (d) got.set(refs[k], d); else bad++;
    }
    if (got.size && A.gh && A.gh.ready) {
      const keys = [...got.keys()];
      const urls = await ghUpload(keys.map(k => got.get(k)), (a, n) => pg.set(`Mengunggah gambar ke GitHub ${a} dari ${n}`));
      urls.forEach((u, i) => { if (u) { got.set(keys[i], u); up++; } });
    }
    qs.forEach(q => { if (q.imgRef != null) q.img = got.get(q.imgRef) || q.img || ''; delete q.imgRef; });
    return { title, mapel, kelas, questions: qs, imgInfo: { total: refs.length, up, bad, local: got.size - up } };
  } finally { pg.close(); }
}

// ---- tempel massal & impor ----
function bulkModal() {
  const w = modal(`
    <h2>📋 Tempel Soal Massal</h2>
    <p class="small muted" style="margin-top:0">Salin dari Word/Google Docs dengan format di bawah, <b>atau</b> blok tabel dari Excel/Google Sheets (kolom: Soal | A | B | C | D | (E) | Kunci | (Pembahasan)).</p>
    <pre class="small" style="background:rgba(0,0,0,.25);padding:10px;border-radius:10px;white-space:pre-wrap;margin:0 0 10px">1. Memecah masalah besar menjadi bagian kecil disebut...
A. Abstraksi
B. Dekomposisi
C. Pengenalan pola
D. Algoritma
Kunci: B
Pembahasan: (opsional)

2. Soal berikutnya... (atau tandai jawaban benar dengan * di depan opsi)</pre>
    <textarea class="inp" id="bulkTxt" rows="10" placeholder="Tempel di sini…"></textarea>
    <div class="small" id="bulkInfo" style="margin:8px 0;min-height:18px"></div>
    <div class="row"><label class="chk"><input type="radio" name="bm" value="add" checked> Tambahkan ke paket</label><label class="chk"><input type="radio" name="bm" value="replace"> Ganti semua soal</label></div>
    <div class="row" style="margin-top:10px"><button class="btn ghost" data-close>Batal</button><button class="btn yellow" id="bulkGo" style="flex:1">Masukkan Soal</button></div>`);
  w.querySelector('.modal').style.width = 'min(700px,100%)';
  const info = () => {
    const qs = parseBulk($('#bulkTxt', w).value);
    const nokey = qs.filter(q => q.key < 0).length;
    $('#bulkInfo', w).innerHTML = qs.length ? `✅ Terbaca <b>${qs.length}</b> soal${nokey ? ` · <span style="color:#fca5a5">${nokey} soal belum ada kunci (akan ditandai merah)</span>` : ''}` : '<span class="muted">Belum ada soal terbaca.</span>';
    return qs;
  };
  $('#bulkTxt', w).addEventListener('input', info);
  $('#bulkGo', w).addEventListener('click', () => {
    const qs = info();
    if (!qs.length) return toast('Tidak ada soal yang terbaca. Periksa format.', 'bad');
    qs.forEach(q => { if (q.key < 0) { q.key = -1; q._warn = true; } });
    const replace = $('input[name=bm]:checked', w).value === 'replace';
    const P = A.cur;
    const keep = P.questions.filter(q => q.text.trim());
    P.questions = replace ? qs : keep.concat(qs);
    markDirty(); renderEditor(); w.close();
    toast(`${qs.length} soal dimasukkan. Periksa lalu klik Simpan.`, 'ok', 4000);
  });
}
$('#importBtn').addEventListener('click', () => $('#importFile').click());
$('#importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (A.dirty && !confirm('Perubahan paket saat ini belum disimpan. Buang perubahan?')) return;
  let pkg = null;
  try {
    if (/\.docx$/i.test(f.name)) pkg = await importDocx(f);
    else if (/\.doc$/i.test(f.name)) throw new Error('format .doc lama tidak didukung. Buka di Word lalu Simpan Sebagai .docx');
    else if (/\.json$/i.test(f.name)) {
      const text = await f.text();
      const j = JSON.parse(text);
      const qs = Array.isArray(j) ? j : j.questions || [];
      pkg = { title: j.title || f.name.replace(/\.\w+$/, ''), mapel: j.mapel || '', kelas: j.kelas || '', questions: qs.map(q => ({ text: String(q.text || q.soal || ''), img: q.img || '', opts: (q.opts || q.pilihan || []).map(String), key: typeof q.key === 'number' ? q.key : 'ABCDE'.indexOf(String(q.key || q.kunci || '').toUpperCase()), exp: q.exp || '' })) };
    } else {
      const text = await f.text();
      const qs = /\.csv$/i.test(f.name) ? parseCSV(text) : parseBulk(text);
      pkg = { title: f.name.replace(/\.\w+$/, ''), mapel: '', kelas: '', questions: qs };
    }
  } catch (err) { return toast('File tidak bisa dibaca: ' + err.message, 'bad'); }
  if (!pkg.questions.length) return toast('Tidak ada soal yang terbaca. Pastikan format: nomor soal, pilihan A./B./C./D., lalu baris "Kunci: B".', 'bad', 7000);
  pkg.questions.forEach(q => { if (!(q.key >= 0 && q.key < q.opts.length)) q._warn = true; });
  const info = pkg.imgInfo; delete pkg.imgInfo;
  A.cur = { ...pkg, id: rid(), _new: true };
  markDirty(); setTab('bank'); renderEditor(); renderPkgList();
  let msg = `${pkg.questions.length} soal diimpor`;
  if (info && info.total) msg += ` · ${info.total} gambar` + (info.up ? ` (${info.up} tersimpan di GitHub)` : '') + (info.local ? ` (${info.local} tertanam di paket${A.gh && A.gh.ready ? ': ' + A.ghErr : ' — atur ⚙️ GitHub agar lebih ringan'})` : '') + (info.bad ? ` · ${info.bad} gambar tidak terbaca` : '');
  const nokey = pkg.questions.filter(q => q._warn).length;
  toast(msg + (nokey ? ` · ${nokey} soal belum ada kunci (merah)` : '') + '. Periksa lalu Simpan.', 'ok', 7000);
});
window.addEventListener('beforeunload', e => { if (A.dirty || A.matDirty) { e.preventDefault(); e.returnValue = ''; } });

// ============================================================ MATERI / LMS ==
async function loadMateri() {
  try {
    if (!A.bank.length) await loadBank();
    const { materi } = await api('/api/materi');
    A.mat = materi; renderMateri(); setMatDirty(false);
  } catch (e) { $('#mGrid').innerHTML = `<div class="muted">${esc(e.message)}</div>`; }
}
function setMatDirty(v) {
  A.matDirty = v;
  $('#mSave').classList.toggle('hidden', !v);
  const st = $('#mState');
  st.textContent = v ? '● ada perubahan — klik Simpan Materi' : '✓ tersimpan';
  st.style.color = v ? '#ffc83d' : '#86efac';
}
const pkgOptions = sel => '<option value="">— pilih paket soal —</option>' + A.bank.map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.title)} · ${p.count} soal</option>`).join('') + (sel && !A.bank.some(p => p.id === sel) ? `<option value="${esc(sel)}" selected>(paket terhapus)</option>` : '');
function renderMateri() {
  const M = A.mat;
  $('#mOrder').checked = M.order !== false;
  $('#mGrid').innerHTML = M.buildings.map((b, i) => {
    const Q = b.quiz || {}, T = b.tugas || {};
    const steps = ['📖 Materi', Q.on ? '📝 Kuis' : '', T.on ? '📤 Tugas' : ''].filter(Boolean).join(' → ');
    return `
    <div class="card glass" data-b="${i}">
      <div class="row" style="margin-bottom:10px"><span class="tag">G${i + 1}</span><b style="flex:1">${esc(b.name)}</b><span class="small muted">${steps}</span></div>
      <div class="field"><label>Nama gedung</label><input class="inp" data-m="name" value="${esc(b.name)}" maxlength="40"></div>
      <div class="field"><label>Judul materi</label><input class="inp" data-m="title" value="${esc(b.title)}" maxlength="120"></div>
      <div class="field"><label>Isi materi</label><textarea class="inp" data-m="body" rows="7">${esc(b.body)}</textarea></div>
      <div class="field"><label>Gambar (link atau unggah)</label><div class="img-row">${b.img ? `<img src="${esc(b.img)}" alt="">` : ''}<input class="inp" data-m="img" value="${b.img && !b.img.startsWith('data:') ? esc(b.img) : ''}" placeholder="${b.img && b.img.startsWith('data:') ? 'Gambar terunggah' : 'https://…'}" style="flex:1;padding:7px 10px"><label class="btn ghost xs" style="cursor:pointer">📷<input type="file" accept="image/*" data-m="upload" class="hidden"></label>${b.img ? '<button class="btn ghost xs" data-mimg>✖</button>' : ''}</div></div>
      <div class="field"><label>Link video (YouTube, opsional)</label><input class="inp" data-m="video" value="${esc(b.video)}" placeholder="https://youtu.be/…"></div>
      <div class="lms-box">
        <div class="lms-h">🎓 Kelas LMS gedung ini</div>
        <label class="chk"><input type="checkbox" data-lq="on" ${Q.on ? 'checked' : ''}> 📝 Kuis setelah membaca materi</label>
        <div class="lms-sub ${Q.on ? '' : 'hidden'}">
          <div class="field"><label>Paket soal (dari Bank Soal)</label><select class="inp" data-lq="pkg">${pkgOptions(Q.pkg)}</select></div>
          <div class="grid2">
            <div class="field"><label>Jumlah soal (0 = semua)</label><input class="inp" type="number" min="0" max="50" data-lq="n" value="${Q.n ?? 5}"></div>
            <div class="field"><label>KKM / nilai lulus</label><input class="inp" type="number" min="0" max="100" data-lq="kkm" value="${Q.kkm ?? 70}"></div>
          </div>
          ${!Q.pkg ? '<div class="small" style="color:#fca5a5;margin-top:-4px">⚠️ Pilih paket soal agar kuis muncul.</div>' : ''}
        </div>
        <label class="chk"><input type="checkbox" data-lt="on" ${T.on ? 'checked' : ''}> 📤 Tugas / unggah hasil kerja</label>
        <div class="lms-sub ${T.on ? '' : 'hidden'}">
          <div class="field"><label>Perintah tugas</label><textarea class="inp" data-lt="prompt" rows="3" placeholder="mis. Tuliskan 3 contoh dekomposisi dalam kehidupan sehari-hari, lalu foto catatanmu.">${esc(T.prompt || '')}</textarea></div>
          <label class="chk" style="margin:0"><input type="checkbox" data-lt="photo" ${T.photo !== false ? 'checked' : ''}> Siswa boleh melampirkan foto</label>
        </div>
      </div>
    </div>`;
  }).join('') + `<div class="card glass" style="display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:10px"><div style="font-size:40px">✨</div><b>Butuh contoh?</b><span class="small muted">Isi kelima gedung dengan materi contoh Berpikir Komputasional.</span><button class="btn purple sm" id="mSample">Isi Materi Contoh</button></div>`;
  $('#mSample').addEventListener('click', () => {
    if (!confirm('Ganti isi materi dengan contoh? (pengaturan kuis & tugas tetap)')) return;
    const keep = A.mat.buildings.map(b => ({ quiz: b.quiz, tugas: b.tugas }));
    A.mat = JSON.parse(JSON.stringify(SAMPLE_MATERI));
    A.mat.buildings.forEach((b, i) => Object.assign(b, keep[i] || {}));
    renderMateri(); setMatDirty(true); toast('Contoh dimuat — klik Simpan Materi', 'ok');
  });
}
$('#mGrid').addEventListener('input', e => {
  const t = e.target, card = t.closest('[data-b]'); if (!card) return;
  const b = A.mat.buildings[+card.dataset.b];
  if (t.dataset.m && t.dataset.m !== 'upload') b[t.dataset.m] = t.value;
  else if (t.dataset.lq && t.type !== 'checkbox') { b.quiz = { on: true, n: 5, kkm: 70, pkg: '', ...(b.quiz || {}) }; b.quiz[t.dataset.lq] = t.dataset.lq === 'pkg' ? t.value : +t.value || 0; }
  else if (t.dataset.lt === 'prompt') { b.tugas = { on: true, photo: true, ...(b.tugas || {}) }; b.tugas.prompt = t.value; }
  else return;
  setMatDirty(true);
});
$('#mGrid').addEventListener('change', async e => {
  const t = e.target, card = t.closest('[data-b]'); if (!card) return;
  const b = A.mat.buildings[+card.dataset.b];
  if (t.dataset.m === 'upload' && t.files[0]) { try { b.img = await storeImage(t.files[0], 900, 0.72); setMatDirty(true); renderMateri(); } catch { toast('Gagal membaca gambar', 'bad'); } }
  else if (t.dataset.m === 'img') renderMateri();
  else if (t.dataset.lq === 'on') { b.quiz = { n: 5, kkm: 70, pkg: '', ...(b.quiz || {}), on: t.checked }; setMatDirty(true); renderMateri(); }
  else if (t.dataset.lq === 'pkg') renderMateri();
  else if (t.dataset.lt === 'on' || t.dataset.lt === 'photo') { b.tugas = { prompt: '', photo: true, ...(b.tugas || {}), [t.dataset.lt]: t.checked }; setMatDirty(true); if (t.dataset.lt === 'on') renderMateri(); }
});
$('#mGrid').addEventListener('click', e => { const x = e.target.closest('[data-mimg]'); if (x) { A.mat.buildings[+x.closest('[data-b]').dataset.b].img = ''; setMatDirty(true); renderMateri(); } });
$('#mOrder').addEventListener('change', () => { if (A.mat) { A.mat.order = $('#mOrder').checked; setMatDirty(true); } });
$('#mAllQuiz').addEventListener('click', async () => {
  if (!A.mat) return;
  if (!A.bank.length) await loadBank();
  if (!A.bank.length) return toast('Bank soal masih kosong. Buat paket soal dulu di tab Bank Soal.', 'bad');
  const B = A.mat.buildings;
  const w = modal(`<h2>⚡ Kuis & Tugas di Semua Gedung</h2>
    <p class="small muted" style="margin-top:0">Pilih paket soal untuk tiap gedung (boleh sama). Siswa harus membaca materi → mengerjakan kuis sampai mencapai KKM → mengirim tugas (jika aktif), baru gedung dianggap selesai & dapat 10 koin.</p>
    <div class="field"><label>Isi semua gedung dengan paket:</label><select class="inp" id="aqAll">${pkgOptions('')}</select></div>
    ${B.map((b, i) => `<div class="row" style="margin:6px 0"><span class="tag">G${i + 1}</span><span style="flex:1;font-weight:700;min-width:120px">${esc(b.name)}</span><select class="inp" data-aq="${i}" style="width:auto;min-width:220px;flex:1">${pkgOptions((b.quiz && b.quiz.pkg) || '')}</select></div>`).join('')}
    <div class="grid2" style="margin-top:10px">
      <div class="field"><label>Jumlah soal per gedung (0 = semua)</label><input class="inp" type="number" id="aqN" min="0" max="50" value="5"></div>
      <div class="field"><label>KKM</label><input class="inp" type="number" id="aqK" min="0" max="100" value="70"></div>
    </div>
    <label class="chk"><input type="checkbox" id="aqT"> Aktifkan juga tugas / unggah hasil kerja di semua gedung</label>
    <div class="row" style="margin-top:12px"><button class="btn ghost" id="aqOff" style="color:#fca5a5">Matikan semua kuis</button><span class="grow"></span><button class="btn ghost" data-close>Batal</button><button class="btn yellow" id="aqGo">Terapkan ke G1–G5</button></div>`);
  w.querySelector('.modal').style.width = 'min(640px,100%)';
  $('#aqAll', w).addEventListener('change', () => { if ($('#aqAll', w).value) $$('[data-aq]', w).forEach(s => (s.value = $('#aqAll', w).value)); });
  $('#aqOff', w).addEventListener('click', () => { B.forEach(b => { b.quiz = { ...(b.quiz || {}), on: false }; }); setMatDirty(true); renderMateri(); w.close(); toast('Semua kuis dimatikan — klik Simpan Materi'); });
  $('#aqGo', w).addEventListener('click', () => {
    const n = Math.max(0, Math.min(50, +$('#aqN', w).value || 0)), kkm = Math.max(0, Math.min(100, +$('#aqK', w).value || 0));
    let on = 0;
    $$('[data-aq]', w).forEach(s => { const b = B[+s.dataset.aq]; if (s.value) { b.quiz = { on: true, pkg: s.value, n, kkm }; on++; } });
    if ($('#aqT', w).checked) B.forEach(b => { b.tugas = { prompt: (b.tugas && b.tugas.prompt) || 'Tuliskan rangkuman materi gedung ini dengan kata-katamu sendiri (boleh lampirkan foto catatan).', photo: true, ...(b.tugas || {}), on: true }; });
    setMatDirty(true); renderMateri(); w.close();
    toast(`Kuis aktif di ${on} gedung — klik Simpan Materi`, 'ok');
  });
});
$('#mSave').addEventListener('click', async () => {
  const miss = A.mat.buildings.map((b, i) => (b.quiz && b.quiz.on && !b.quiz.pkg ? 'G' + (i + 1) : '')).filter(Boolean);
  if (miss.length) return toast('Pilih paket soal kuis untuk ' + miss.join(', ') + ' (atau matikan kuisnya).', 'bad', 5000);
  const btn = $('#mSave'); btn.disabled = true; btn.textContent = 'Menyimpan…';
  try {
    await api('/api/materi', 'PUT', A.mat);
    setMatDirty(false);
    toast('✅ Materi tersimpan', 'ok');
    if (A.code && A.meta && A.meta.learn) { adm('learn', { on: true }); toast('Materi terbaru dikirim ke room ' + A.code); }
  } catch (e) { toast(e.message, 'bad'); }
  btn.disabled = false; btn.textContent = '💾 Simpan Materi';
});

// ============================================================ HASIL KERJA ===
async function loadKaryaRooms() {
  try { fillRoomSelect($('#kRoom'), await roomsList()); if ($('#kRoom').value) loadKarya(); } catch (e) { toast(e.message, 'bad'); }
}
$('#kLoad').addEventListener('click', () => loadKarya());
$('#kRoom').addEventListener('change', () => loadKarya());
async function loadKarya() {
  const code = $('#kRoom').value;
  if (!code) return;
  const el = $('#kBody');
  if (!el.firstElementChild || !el.querySelector('table')) el.innerHTML = '<div class="empty"><div class="spinner" style="margin:auto"></div></div>';
  try { renderKarya(await api('/api/room/' + code + '/karya'), code); } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
const kKey = s => (s.kelas || '') + '\u0000' + s.name;
function karyaCell(s, i, D) {
  const L = (s.lms && s.lms[i]) || {}, bi = D.buildings[i] || {};
  const p = [L.read ? '<span title="Materi sudah dibaca">📖</span>' : '<span class="muted" title="Belum membaca">·</span>'];
  if (bi.quiz) p.push(L.quiz && L.quiz.tries ? `<span class="sc ${L.quiz.best >= bi.quiz.kkm ? 'ok' : 'bad'}" title="Nilai kuis terbaik · ${L.quiz.tries}× mencoba">${L.quiz.best}</span>` : '<span class="muted" title="Belum mengerjakan kuis">–</span>');
  if (bi.tugas) p.push(L.tugas && L.tugas.at ? (L.tugas.nilai != null ? `<span class="sc ok" title="Nilai tugas">✍️${L.tugas.nilai}</span>` : '<span class="sc new" title="Tugas terkirim, belum dinilai">📤</span>') : '<span class="muted" title="Belum mengirim tugas">○</span>');
  return `<td class="kc ${s.learned[i] ? 'done' : ''}" data-pid="${esc(s.pid)}" data-b="${i}" title="Klik untuk melihat detail">${p.join(' ')}${s.learned[i] ? ' <span title="Gedung selesai">✅</span>' : ''}</td>`;
}
function karyaTable(D, S, print = false) {
  return `<table class="tbl ktbl"><thead><tr><th>No</th><th>Nama</th><th>Kelas</th>${D.buildings.map((b, i) => `<th title="${esc(b.name)}">G${i + 1}${print ? ' ' + esc(b.name) : ''}</th>`).join('')}<th>Selesai</th><th>Koin</th></tr></thead><tbody>
    ${S.map((s, k) => `<tr><td class="n">${k + 1}</td><td>${esc(s.name)}</td><td>${esc(s.kelas || '')}</td>${D.buildings.map((b, i) => karyaCell(s, i, D)).join('')}<td class="n"><b>${s.learned.filter(Boolean).length}/5</b></td><td class="n">${s.coins}</td></tr>`).join('') || `<tr><td colspan="${D.buildings.length + 5}" class="muted">Belum ada siswa di room ini.</td></tr>`}</tbody></table>`;
}
function renderKarya(D, code) {
  const el = $('#kBody');
  if (!D.buildings.length) D.buildings = (A.mat ? A.mat.buildings : DEFAULT_BUILDING_NAMES.map(name => ({ name }))).map(b => ({ name: b.name, title: b.title || '', quiz: null, tugas: null }));
  const q = (A.kSearch || '').toLowerCase();
  const all = D.students.slice().sort((a, b) => kKey(a).localeCompare(kKey(b)));
  const S = all.filter(s => !q || (s.name + ' ' + (s.kelas || '')).toLowerCase().includes(q));
  const pend = all.reduce((n, s) => n + Object.values(s.lms || {}).filter(L => L.tugas && L.tugas.at && L.tugas.nilai == null).length, 0);
  const anyLms = D.buildings.some(b => b.quiz || b.tugas);
  el.innerHTML = `
    ${!D.learnOn ? '<div class="glass card small" style="margin-bottom:10px">ℹ️ Mode belajar room ini sedang ditutup. Kuis & tugas gedung mengikuti pengaturan terakhir saat <b>▶ Mulai Belajar</b> ditekan.</div>' : ''}
    ${!anyLms ? '<div class="glass card small" style="margin-bottom:10px">💡 Belum ada kuis/tugas di gedung. Atur di tab <b>🏛️ Materi Gedung</b> → centang Kuis / Tugas → Simpan Materi → tekan <b>▶ Mulai Belajar</b> di Kelas Live.</div>' : ''}
    <div class="row" style="margin-bottom:10px">
      <input class="inp" id="kSearch" placeholder="Cari nama / kelas…" value="${esc(A.kSearch || '')}" style="width:220px;padding:7px 10px">
      <span class="pill">${all.length} siswa</span>${pend ? `<span class="pill" style="background:rgba(255,200,61,.2);color:var(--yellow)">📤 ${pend} tugas belum dinilai</span>` : ''}
      <span class="grow"></span>
      <button class="btn sm green" id="kCsv">⬇ Unduh Excel (CSV)</button>
      <button class="btn sm ghost" id="kPrint">🖨 Cetak</button>
      <select class="inp" id="kWb" style="width:auto;padding:7px 10px">${D.buildings.map((b, i) => `<option value="${i}" ${b.tugas ? '' : 'disabled'}>G${i + 1} · ${esc(b.name)}${b.tugas ? '' : ' (tanpa tugas)'}</option>`).join('')}</select>
      <button class="btn sm purple" id="kWord" ${D.buildings.some(b => b.tugas) ? '' : 'disabled'}>📄 Unduh Tugas (Word)</button>
    </div>
    <div class="legend" style="margin:0 0 8px">📖 sudah baca · <b>angka</b> nilai kuis terbaik (hijau = ≥ KKM) · 📤 tugas masuk, belum dinilai · ✍️ nilai tugas · ✅ gedung selesai · klik sel untuk detail & menilai</div>
    <div class="glass card" style="padding:8px;max-height:64vh;overflow:auto">${karyaTable(D, S)}</div>`;
  const firstT = D.buildings.findIndex(b => b.tugas); if (firstT >= 0) $('#kWb').value = String(firstT);
  $('#kSearch').addEventListener('input', e => { A.kSearch = e.target.value; const pos = e.target.selectionStart; renderKarya(D, code); const n = $('#kSearch'); n.focus(); n.setSelectionRange(pos, pos); });
  el.querySelector('tbody').addEventListener('click', e => {
    const td = e.target.closest('td[data-pid]'); if (!td) return;
    openKarya(code, td.dataset.pid, +td.dataset.b, S.map(s => s.pid), D);
  });
  $('#kCsv').addEventListener('click', () => {
    const head = ['No', 'Nama', 'Kelas'];
    D.buildings.forEach((b, i) => { const g = 'G' + (i + 1); head.push(g + ' baca'); if (b.quiz) head.push(g + ' kuis terbaik', g + ' kuis pertama', g + ' percobaan'); if (b.tugas) head.push(g + ' tugas dikirim', g + ' nilai tugas', g + ' catatan guru'); head.push(g + ' selesai'); });
    head.push('Gedung selesai', 'Koin');
    const rows = all.map((s, k) => {
      const r = [k + 1, s.name, s.kelas];
      D.buildings.forEach((b, i) => {
        const L = (s.lms && s.lms[i]) || {};
        r.push(L.read ? 'ya' : '');
        if (b.quiz) r.push(L.quiz ? L.quiz.best : '', L.quiz ? L.quiz.first : '', L.quiz ? L.quiz.tries : '');
        if (b.tugas) r.push(L.tugas && L.tugas.at ? fmtDate(L.tugas.at) : '', L.tugas && L.tugas.nilai != null ? L.tugas.nilai : '', (L.tugas && L.tugas.cat) || '');
        r.push(s.learned[i] ? 'ya' : '');
      });
      r.push(s.learned.filter(Boolean).length, s.coins);
      return r;
    });
    downloadCSV(`hasil-kerja-${code}.csv`, [head, ...rows]);
  });
  $('#kPrint').addEventListener('click', () => {
    const pa = $('#printArea');
    pa.innerHTML = `<h2>Hasil Kerja Siswa · Room ${esc(code)}</h2><p>📖 = sudah membaca · angka = nilai kuis terbaik · ✍️ = nilai tugas · 📤 = tugas belum dinilai · ✅ = gedung selesai</p>` + karyaTable(D, all, true);
    pa.classList.remove('hidden'); window.print(); pa.classList.add('hidden');
  });
  $('#kWord').addEventListener('click', () => tugasWord(code, +$('#kWb').value, D));
}
async function openKarya(code, pid, b, order, D) {
  const w = modal('<div class="empty"><div class="spinner" style="margin:auto"></div></div>');
  w.querySelector('.modal').style.width = 'min(860px, 100%)';
  const box = w.querySelector('.modal');
  let d;
  try { d = await api(`/api/room/${code}/karya-detail?pid=${encodeURIComponent(pid)}&b=${b}`); }
  catch (e) { box.innerHTML = `<p>${esc(e.message)}</p><button class="btn" data-x>Tutup</button>`; box.querySelector('[data-x]').onclick = w.close; return; }
  const L = d.lms || {}, Q = L.quiz, T = d.tugas, bi = D.buildings[b] || {};
  const idx = order.indexOf(pid);
  const go = k => { w.close(); openKarya(code, order[k], b, order, D); };
  const ans = (Q && Q.ans) || [];
  box.innerHTML = `
    <div class="row"><h2 style="margin:0;flex:1">${esc(d.name)} <span class="muted small">${esc(d.kelas || '')}</span></h2>
      <select class="inp" id="kdB" style="width:auto;padding:6px 10px">${D.buildings.map((x, i) => `<option value="${i}" ${i === b ? 'selected' : ''}>G${i + 1} · ${esc(x.name)}</option>`).join('')}</select>
      <button class="btn ghost sm" id="kdPrev" ${idx > 0 ? '' : 'disabled'}>◀</button><button class="btn ghost sm" id="kdNext" ${idx >= 0 && idx < order.length - 1 ? '' : 'disabled'}>▶</button><button class="btn ghost sm" data-x>Tutup</button></div>
    <div class="kd-sec"><b>📖 Materi</b> · ${L.read ? 'dibaca ' + fmtDate(L.read) : '<span class="muted">belum dibaca</span>'}</div>
    ${bi.quiz || d.qs.length ? `<div class="kd-sec"><b>📝 Kuis</b> · ${Q && Q.tries ? `nilai terbaik <b class="${Q.best >= (bi.quiz ? bi.quiz.kkm : 0) ? 'okc' : 'badc'}">${Q.best}</b> · pertama ${Q.first} · terakhir ${Q.last} · ${Q.tries}× mencoba${bi.quiz ? ' · KKM ' + bi.quiz.kkm : ''}` : '<span class="muted">belum mengerjakan</span>'}
      ${Q && Q.tries && d.qs.length ? `<details style="margin-top:6px"><summary class="small">Lihat jawaban percobaan terakhir</summary><table class="tbl" style="margin-top:6px"><thead><tr><th>No</th><th>Soal</th><th>Jawaban</th><th>Kunci</th><th></th></tr></thead><tbody>${d.qs.map((q, i) => `<tr><td class="n">${i + 1}</td><td>${esc(q.text.length > 140 ? q.text.slice(0, 140) + '…' : q.text)}</td><td>${ans[i] >= 0 ? 'ABCDE'[ans[i]] + '. ' + esc(q.opts[ans[i]] || '') : '<span class="muted">—</span>'}</td><td>${'ABCDE'[q.key]}</td><td>${ans[i] === q.key ? '✅' : '❌'}</td></tr>`).join('')}</tbody></table></details>` : ''}</div>` : ''}
    <div class="kd-sec"><b>📤 Tugas</b>${bi.tugas && bi.tugas.prompt ? `<div class="small muted" style="white-space:pre-wrap;margin:4px 0">${esc(bi.tugas.prompt)}</div>` : ''}
      ${T ? `<div class="small muted">Dikirim ${fmtDate(T.at)}</div>
        ${T.text ? `<div class="kd-text">${esc(T.text)}</div>` : ''}
        ${T.img ? `<a href="${esc(T.img)}" download="tugas-${slug(d.name)}-G${b + 1}.jpg" title="Unduh foto"><img src="${esc(T.img)}" class="kd-img" alt="foto tugas"></a>` : ''}
        <div class="grid2" style="grid-template-columns:140px 1fr;margin-top:10px">
          <div class="field"><label>Nilai (0–100)</label><input class="inp" type="number" min="0" max="100" id="kdN" value="${T.nilai ?? ''}"></div>
          <div class="field"><label>Catatan untuk siswa</label><input class="inp" id="kdC" maxlength="1500" value="${esc(T.cat || '')}" placeholder="mis. Bagus! Tambahkan satu contoh lagi."></div>
        </div>
        <div class="row"><span class="small muted" style="flex:1">Nilai & catatan langsung muncul di layar siswa.</span><button class="btn yellow" id="kdSave">💾 Simpan Nilai</button>${idx >= 0 && idx < order.length - 1 ? '<button class="btn" id="kdSaveNext">Simpan & Berikutnya ▶</button>' : ''}</div>`
      : '<div class="muted small" style="margin-top:4px">Belum mengirim tugas.</div>'}</div>`;
  box.querySelector('[data-x]').onclick = w.close;
  $('#kdPrev', box).onclick = () => go(idx - 1);
  $('#kdNext', box).onclick = () => go(idx + 1);
  $('#kdB', box).onchange = () => { w.close(); openKarya(code, pid, +$('#kdB', box).value, order, D); };
  const save = async next => {
    const v = $('#kdN', box).value.trim();
    if (v !== '' && !(+v >= 0 && +v <= 100)) return toast('Nilai harus 0–100', 'bad');
    try {
      await api(`/api/room/${code}/nilai-karya`, 'POST', { pid, b, nilai: v === '' ? null : +v, cat: $('#kdC', box).value });
      toast('✅ Nilai tersimpan', 'ok');
      loadKarya();
      if (next) go(idx + 1); else w.close();
    } catch (e) { toast(e.message, 'bad'); }
  };
  if ($('#kdSave', box)) $('#kdSave', box).onclick = () => save(false);
  if ($('#kdSaveNext', box)) $('#kdSaveNext', box).onclick = () => save(true);
}
async function tugasWord(code, b, D) {
  const pg = progressModal('📄 Menyiapkan file Word tugas…');
  try {
    const { list } = await api(`/api/room/${code}/karya-tugas?b=${b}`);
    if (!list.length) return toast('Belum ada tugas yang masuk di gedung ini.', 'bad');
    const B = D.buildings[b] || {};
    const blocks = [
      { p: [{ t: `Hasil Tugas G${b + 1} · ${B.name || ''}`, b: true, size: 32, color: '1E3A8A' }], after: 40 },
      { p: [{ t: `Room ${code} · ${list.length} siswa · diunduh ${fmtDate(Date.now())}`, color: '555555', size: 20 }], after: 80 },
    ];
    if (B.tugas && B.tugas.prompt) blocks.push({ p: [{ t: 'Perintah: ', b: true }, { t: B.tugas.prompt, i: true }], after: 300 });
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      pg.set(`${i + 1} dari ${list.length} siswa`);
      blocks.push({ p: [{ t: `${i + 1}. ${t.name}`, b: true, size: 26 }, { t: t.kelas ? '  (' + t.kelas + ')' : '', color: '555555' }], after: 20, keep: true });
      blocks.push({ p: [{ t: `Dikirim ${fmtDate(t.at)} · Nilai: ${t.nilai ?? 'belum dinilai'}`, color: '666666', size: 18 }], after: 80, keep: true });
      if (t.text) blocks.push({ p: [{ t: t.text }], after: 80 });
      if (t.img) { const im = await imgToJpegBytes(t.img, 1000); if (im) blocks.push({ img: im }); }
      if (t.cat) blocks.push({ p: [{ t: 'Catatan guru: ', b: true, color: '15803D' }, { t: t.cat, i: true }], after: 80 });
      blocks.push({ p: [{ t: ' ' }], after: 200 });
    }
    download(`tugas-${code}-G${b + 1}.docx`, buildDocx(blocks), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    toast('📄 File Word tugas diunduh', 'ok');
  } catch (e) { toast(e.message, 'bad'); } finally { pg.close(); }
}

// ============================================================ NILAI =========
async function loadNilaiRooms(force) {
  try { fillRoomSelect($('#nRoom'), await roomsList(force)); if ($('#nRoom').value) loadNilai(); else $('#nBody').innerHTML = '<div class="empty">Belum ada room.</div>'; } catch (e) { toast(e.message, 'bad'); }
}
$('#nLoad').addEventListener('click', () => loadNilai());
$('#nRoom').addEventListener('change', () => loadNilai());
async function loadNilai() {
  const code = $('#nRoom').value;
  if (!code) return;
  $('#nBody').innerHTML = '<div class="empty"><div class="spinner" style="margin:auto"></div></div>';
  try { renderNilai(await api('/api/room/' + code + '/hasil'), $('#nBody'), code, () => { loadRooms(); loadNilaiRooms(true); }); } catch (e) { $('#nBody').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function renderNilai(data, el, code, onRoomGone) {
  const races = data.races || [];
  let sel = races.length ? races[races.length - 1].no : 0;
  const reload = async () => { try { const d = await api('/api/room/' + code + '/hasil'); data.races = d.races; data.players = d.players; data.msgIn = d.msgIn; data.conns = d.conns; const rs = data.races || []; if (!rs.some(r => r.no === sel)) sel = rs.length ? rs[rs.length - 1].no : 0; draw(); } catch (e) { toast(e.message, 'bad'); } };
  const draw = () => {
    const races = data.races || [];
    const R = races.find(r => r.no === sel);
    const players = data.players || [];
    el.innerHTML = `
      <div class="row" style="margin:6px 0"><span class="small muted" style="flex:1">${esc(data.meta?.title || '')} · ${players.length} siswa terdaftar · ${races.length} lomba · ${data.conns || 0} sambungan · ${data.msgIn || 0} pesan masuk (≈${(data.conns || 0) + Math.ceil((data.msgIn || 0) / 20)} request)</span>
        <button class="btn sm ghost" data-delroom style="color:#fca5a5" title="Hapus room ini beserta semua nilai, refleksi & tugas">🗑 Hapus Room Ini</button></div>
      <div class="race-tabs">${races.map(r => `<button class="btn sm ${r.no === sel ? 'yellow' : 'ghost'}" data-rno="${r.no}">${MODE_INFO[r.mode]?.icon || '🏁'} Lomba #${r.no}</button>`).join('') || '<span class="muted">Belum ada lomba di room ini.</span>'}</div>
      ${R ? `<div class="glass card" style="margin-bottom:14px">
        <div class="row" style="margin-bottom:8px"><b style="flex:1">${MODE_INFO[R.mode]?.label || R.mode} · ${esc(R.title)} · ${R.n} soal · ${fmtDate(R.startAt)}${R.maxWrong ? ` <span class="pill">maks salah ${R.maxWrong}×</span>` : ''}${R.showKey === false ? ' <span class="pill">kunci disembunyikan</span>' : ''}</b>
          <button class="btn sm green" data-csv="race">⬇ Unduh Excel (CSV)</button><button class="btn sm ghost" data-print="race">🖨 Cetak</button><button class="btn sm ghost" data-delrace style="color:#fca5a5">🗑 Hapus Lomba #${R.no}</button></div>
        <div style="max-height:52vh;overflow:auto" id="raceTbl">${raceTable(R)}</div></div>` : ''}
      <div class="glass card">
        <div class="row" style="margin-bottom:8px"><b style="flex:1">📝 Refleksi & Aktivitas Belajar</b><button class="btn sm green" data-csv="refl">⬇ Unduh Excel (CSV)</button><button class="btn sm ghost" data-print="refl">🖨 Cetak</button></div>
        <div style="max-height:52vh;overflow:auto" id="reflTbl">${reflTable(players, true)}</div></div>`;
    $$('[data-rno]', el).forEach(b => b.addEventListener('click', () => { sel = +b.dataset.rno; draw(); }));
    $$('[data-csv]', el).forEach(b => b.addEventListener('click', () => {
      if (b.dataset.csv === 'race' && R) downloadCSV(`nilai-${code}-lomba${R.no}.csv`, [['Peringkat', 'Nama', 'Kelas', 'Benar', 'Salah', 'Tidak dijawab', 'Nilai', 'Waktu finis', 'Jarak (m)'], ...R.results.map(r => [r.rank, r.name, r.kelas, r.cor, r.wr, r.kosong, r.nilai, r.fin ? fmtTime(r.fin) : r.out ? 'berhenti (salah ' + r.miss + 'x)' : '-', r.dist])]);
      else downloadCSV(`refleksi-${code}.csv`, [['Nama', 'Kelas', 'Gedung selesai', 'Koin', 'Poin', 'Refleksi', 'Waktu refleksi'], ...players.map(p => [p.name, p.kelas, p.learned, p.coins, p.poin, p.refl, p.reflAt ? fmtDate(p.reflAt) : ''])]);
    }));
    $$('[data-print]', el).forEach(b => b.addEventListener('click', () => {
      const pa = $('#printArea');
      pa.innerHTML = `<h2>${b.dataset.print === 'race' ? `Nilai Lomba #${R.no} – ${esc(R.title)}` : 'Refleksi Siswa'} · Room ${esc(code)}</h2>` + (b.dataset.print === 'race' ? raceTable(R) : reflTable(players));
      pa.classList.remove('hidden'); window.print(); pa.classList.add('hidden');
    }));
    $('[data-delroom]', el).addEventListener('click', async () => {
      if (!confirm(`Hapus room ${code} beserta SEMUA nilai lomba, refleksi, progres gedung & tugas siswa?\nTindakan ini tidak bisa dibatalkan.`)) return;
      try {
        await api('/api/room/' + code + '/hapus', 'DELETE');
        toast('Room ' + code + ' dihapus', 'ok');
        A.rooms = null;
        if (A.code === code) closeRoom();
        onRoomGone && onRoomGone();
      } catch (e) { toast(e.message, 'bad'); }
    });
    const dr = $('[data-delrace]', el);
    if (dr) dr.addEventListener('click', async () => {
      if (!confirm(`Hapus data Lomba #${R.no} (${R.title}) dari room ${code}?`)) return;
      try { await api('/api/room/' + code + '/hapus-lomba', 'POST', { no: R.no }); toast('Lomba #' + R.no + ' dihapus', 'ok'); reload(); } catch (e) { toast(e.message, 'bad'); }
    });
    $$('[data-delsid]', el).forEach(b => b.addEventListener('click', async () => {
      const p = players.find(x => x.sid === +b.dataset.delsid);
      if (!p || !confirm(`Hapus data ${p.name}${p.kelas ? ' (' + p.kelas + ')' : ''}?\nProgres gedung, tugas, koin & refleksinya ikut terhapus. Jika masih online, siswa dikeluarkan.\n(Nilai di riwayat lomba yang sudah selesai tetap ada — hapus lombanya jika perlu.)`)) return;
      try { await api('/api/room/' + code + '/hapus-siswa', 'POST', { sid: p.sid }); toast(p.name + ' dihapus', 'ok'); reload(); } catch (e) { toast(e.message, 'bad'); }
    }));
  };
  draw();
}
function raceTable(R) {
  return `<table class="tbl"><thead><tr><th>#</th><th>Nama</th><th>Kelas</th><th>Benar</th><th>Salah</th><th>Kosong</th><th>Nilai</th><th>Waktu</th><th>Jarak</th></tr></thead><tbody>
    ${R.results.map(r => `<tr><td class="n">${r.rank}</td><td>${esc(r.name)}</td><td>${esc(r.kelas || '')}</td><td class="n">${r.cor}</td><td class="n">${r.wr}</td><td class="n">${r.kosong}</td><td class="n"><b>${r.nilai}</b></td><td class="n">${r.fin ? fmtTime(r.fin) : r.out ? '⛔ berhenti' : '-'}</td><td class="n">${r.dist} m</td></tr>`).join('')}</tbody></table>`;
}
function reflTable(players, del = false) {
  return `<table class="tbl"><thead><tr><th>Nama</th><th>Kelas</th><th>Gedung</th><th>Koin</th><th>Poin</th><th>Refleksi</th>${del ? '<th></th>' : ''}</tr></thead><tbody>
    ${players.slice().sort((a, b) => a.name.localeCompare(b.name)).map(p => `<tr><td>${esc(p.name)}${p.on ? ' 🟢' : ''}</td><td>${esc(p.kelas || '')}</td><td class="n">${p.learned}/5</td><td class="n">${p.coins}</td><td class="n">${p.poin}</td><td style="white-space:pre-wrap;max-width:460px">${esc(p.refl) || '<span class="muted">—</span>'}</td>${del ? `<td><button class="kick" data-delsid="${p.sid}" title="Hapus data siswa ini">🗑</button></td>` : ''}</tr>`).join('') || `<tr><td colspan="7" class="muted">Belum ada siswa.</td></tr>`}</tbody></table>`;
}

// ============================================================ PENGATURAN ====
async function loadGh() { try { A.gh = (await api('/api/settings')).gh; } catch { A.gh = null; } }
$('#setBtn').addEventListener('click', ghModal);
function ghModal() {
  const g = A.gh || {};
  const w = modal(`<h2 style="margin-top:0">⚙️ Penyimpanan Gambar di GitHub</h2>
    <p class="small muted" style="margin-top:0">Gambar soal & materi (termasuk dari impor Word) diunggah sebagai file ke repo GitHub Anda. Paket soal jadi ringan dan gambar dimuat siswa langsung dari GitHub — <b>tidak memakai kuota Cloudflare</b>. Status: ${g.ready ? '<b style="color:#86efac">✓ aktif</b>' : '<b style="color:#fca5a5">belum diatur</b> (gambar disimpan di dalam paket)'}</p>
    <div class="field"><label>Repo GitHub (pemilik/nama-repo) — harus <b>Public</b></label><input class="inp" id="gRepo" value="${esc(g.repo || '')}" placeholder="namaakun/kuis-balap"></div>
    <div class="grid2">
      <div class="field"><label>Branch</label><input class="inp" id="gBr" value="${esc(g.branch || 'main')}"></div>
      <div class="field"><label>Folder gambar</label><input class="inp" id="gDir" value="${esc(g.dir || 'gambar-soal')}" placeholder="gambar-soal"></div>
    </div>
    <div class="field"><label>Alamat dasar gambar (opsional)</label><input class="inp" id="gBase" value="${esc(g.base || '')}" placeholder="kosongkan = https://raw.githubusercontent.com/…">
      <div class="small muted" style="margin-top:4px">Lebih cepat untuk 100 siswa (CDN): <code>https://cdn.jsdelivr.net/gh/namaakun/kuis-balap@main</code></div></div>
    <div class="field"><label>Token GitHub ${g.envToken ? '— <span style="color:#86efac">sudah diatur lewat secret server</span>' : g.hasToken ? '— <span style="color:#86efac">tersimpan</span> (kosongkan jika tidak diganti)' : ''}</label>
      <input class="inp" type="password" id="gTok" autocomplete="new-password" placeholder="github_pat_…" ${g.envToken ? 'disabled' : ''}>
      <div class="small muted" style="margin-top:4px">GitHub → Settings → Developer settings → <b>Fine-grained tokens</b> → Generate. Repository access: <b>hanya repo ini</b>. Permissions → Repository → <b>Contents: Read and write</b>. Token hanya disimpan di server, tidak pernah dikirim ke siswa.</div></div>
    ${g.hasToken && !g.envToken ? '<label class="chk"><input type="checkbox" id="gDel"> Hapus token yang tersimpan</label>' : ''}
    <div id="gRes" class="small" style="min-height:20px;margin:8px 0"></div>
    <div class="row"><button class="btn ghost" data-close>Tutup</button><span class="grow"></span><button class="btn" id="gTest">🔌 Tes Koneksi</button><button class="btn yellow" id="gSave">💾 Simpan</button></div>`);
  w.querySelector('.modal').style.width = 'min(620px,100%)';
  const res = (t, ok) => { $('#gRes', w).innerHTML = t; $('#gRes', w).style.color = ok ? '#86efac' : '#fca5a5'; };
  const save = async () => {
    const tok = $('#gTok', w).value.trim();
    const body = { gh: { repo: $('#gRepo', w).value.trim(), branch: $('#gBr', w).value.trim(), dir: $('#gDir', w).value.trim(), base: $('#gBase', w).value.trim(), token: $('#gDel', w)?.checked ? '-' : tok } };
    const r = await api('/api/settings', 'PUT', body);
    A.gh = r.gh; $('#gTok', w).value = '';
    return r.gh;
  };
  $('#gSave', w).addEventListener('click', async () => {
    try { const g2 = await save(); res(g2.ready ? '✅ Tersimpan. Klik Tes Koneksi untuk memastikan.' : 'Tersimpan, tetapi repo/token belum lengkap.', g2.ready); } catch (e) { res(esc(e.message)); }
  });
  $('#gTest', w).addEventListener('click', async () => {
    res('Menghubungi GitHub…', true);
    try {
      if ($('#gTok', w).value.trim() || $('#gRepo', w).value.trim() !== (A.gh?.repo || '')) await save();
      const t = await api('/api/settings/test', 'POST');
      if (!t.push) res(`⚠️ Repo ${esc(t.name)} ditemukan, tetapi token tidak punya izin menulis (Contents: Read and write).`);
      else if (t.private) res(`⚠️ Terhubung ke ${esc(t.name)}, tetapi repo <b>Private</b> — gambar tidak akan tampil di HP siswa. Ubah repo menjadi Public.`);
      else res(`✅ Terhubung ke ${esc(t.name)} — gambar baru akan disimpan di GitHub.`, true);
    } catch (e) { res(esc(e.message)); }
  });
}
