// Koneksi WebSocket dengan sambung-ulang otomatis + keep-alive hemat kuota
const FATAL = { 4001: 'auth', 4003: 'kicked', 4004: 'noroom', 4005: 'lock', 4006: 'full', 4009: 'dup' };

export function serverBase() {
  const q = new URLSearchParams(location.search).get('server');
  if (q) { try { localStorage.setItem('kb_server', q); } catch {} }
  let s = q || (window.KB_CONFIG && window.KB_CONFIG.SERVER) || '';
  if (!s || /NAMA-AKUN/.test(s)) { try { s = localStorage.getItem('kb_server') || s; } catch {} }
  return String(s).replace(/\/+$/, '');
}

export class Net {
  constructor({ code, hello, onMsg, onState, base }) {
    this.base = base || '';
    this.code = code;
    this.hello = hello;
    this.onMsg = onMsg;
    this.onState = onState || (() => {});
    this.tries = 0;
    this.closedByUser = false;
    this.ws = null;
    // HP sering "tidur" / pindah jaringan → koneksi mati diam-diam. Cek ulang saat layar aktif lagi
    // (hanya jika layar sempat mati > 20 dtk, agar pindah tab sebentar tidak memakai kuota).
    this._hidAt = 0;
    this._vis = () => {
      if (document.visibilityState === 'hidden') { this._hidAt = Date.now(); return; }
      if (!this.open || Date.now() - this._hidAt > 20000) this.check(4000);
    };
    this._online = () => this.check(3000);
    document.addEventListener('visibilitychange', this._vis);
    window.addEventListener('online', this._online);
    this.connect();
  }
  url() { return (this.base || serverBase()).replace(/^http/, 'ws') + '/ws/' + encodeURIComponent(this.code); }
  connect() {
    clearTimeout(this._rt);
    if (this.closedByUser || this.fatal) return;
    this.onState(this.tries ? 'reconnecting' : 'connecting');
    let ws;
    try { ws = new WebSocket(this.url()); } catch (e) { this.onState('fatal', 'Alamat server tidak valid. Periksa js/config.js'); return; }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.tries = 0;
      ws.send(JSON.stringify(this.hello()));
      this.onState('open');
      clearInterval(this._ka);
      // ping tiap 45 dtk (dijawab otomatis oleh server tanpa membangunkan room = hemat kuota);
      // jika "pong" tidak datang dalam 10 dtk → koneksi dianggap mati & disambung ulang
      this._ka = setInterval(() => this.check(10000), 45000);
    };
    ws.onmessage = ev => {
      if (this.ws !== ws) return; // pesan dari koneksi lama diabaikan
      clearTimeout(this._pongTo);
      if (ev.data === 'pong') return;
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'err' && m.code && ['noroom', 'auth', 'lock', 'full', 'dup', 'name'].includes(m.code)) this.fatal = m;
      this.onMsg(m);
    };
    ws.onclose = ev => {
      if (this.ws !== ws) return;
      clearInterval(this._ka); clearTimeout(this._pongTo);
      if (this.closedByUser) return;
      if (FATAL[ev.code] || this.fatal) { this.onState('fatal', (this.fatal && this.fatal.msg) || FATAL[ev.code]); return; }
      this.tries++;
      const wait = Math.min(8000, 600 * Math.pow(1.6, this.tries)) + Math.random() * 500;
      this.onState('reconnecting');
      this._rt = setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => {};
  }
  /** Pastikan koneksi hidup: kirim ping, sambung ulang jika tidak dijawab. */
  check(timeout = 6000) {
    if (this.closedByUser || this.fatal) return;
    const ws = this.ws;
    if (!ws || ws.readyState === 2 || ws.readyState === 3) { this.tries = Math.max(1, this.tries); this.connect(); return; }
    if (ws.readyState !== 1) return;
    try { ws.send('ping'); } catch { return this._kill(); }
    clearTimeout(this._pongTo);
    this._pongTo = setTimeout(() => { if (this.ws === ws) this._kill(); }, timeout);
  }
  _kill() {
    const ws = this.ws;
    this.ws = null;
    clearInterval(this._ka); clearTimeout(this._pongTo);
    try { ws && ws.close(); } catch {}
    this.tries = Math.max(1, this.tries);
    this.onState('reconnecting');
    clearTimeout(this._rt);
    this._rt = setTimeout(() => this.connect(), 300);
  }
  send(obj) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try { this.ws.send(JSON.stringify(obj)); } catch { return false; }
    return true;
  }
  get open() { return this.ws && this.ws.readyState === 1; }
  close() {
    this.closedByUser = true;
    clearInterval(this._ka); clearTimeout(this._rt); clearTimeout(this._pongTo);
    document.removeEventListener('visibilitychange', this._vis);
    window.removeEventListener('online', this._online);
    try { this.ws && this.ws.close(1000); } catch {}
  }
}
