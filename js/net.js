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
    this.connect();
  }
  url() { return (this.base || serverBase()).replace(/^http/, 'ws') + '/ws/' + encodeURIComponent(this.code); }
  connect() {
    clearTimeout(this._rt);
    this.onState(this.tries ? 'reconnecting' : 'connecting');
    let ws;
    try { ws = new WebSocket(this.url()); } catch (e) { this.onState('fatal', 'Alamat server tidak valid. Periksa js/config.js'); return; }
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0;
      ws.send(JSON.stringify(this.hello()));
      this.onState('open');
      clearInterval(this._ka);
      // keep-alive: dibalas otomatis oleh server tanpa membangunkan objek
      this._ka = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); }, 40000);
    };
    ws.onmessage = ev => {
      if (ev.data === 'pong') return;
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'err' && m.code && ['noroom', 'auth', 'lock', 'full', 'dup', 'name'].includes(m.code)) this.fatal = m;
      this.onMsg(m);
    };
    ws.onclose = ev => {
      clearInterval(this._ka);
      if (this.ws !== ws) return;
      if (this.closedByUser) return;
      if (FATAL[ev.code] || this.fatal) { this.onState('fatal', (this.fatal && this.fatal.msg) || FATAL[ev.code]); return; }
      this.tries++;
      const wait = Math.min(10000, 800 * Math.pow(1.7, this.tries)) + Math.random() * 600;
      this.onState('reconnecting');
      this._rt = setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => {};
  }
  send(obj) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(obj));
    return true;
  }
  get open() { return this.ws && this.ws.readyState === 1; }
  close() { this.closedByUser = true; clearInterval(this._ka); clearTimeout(this._rt); try { this.ws && this.ws.close(1000); } catch {} }
}
