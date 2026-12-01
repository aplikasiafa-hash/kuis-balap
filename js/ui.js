// Utilitas UI bersama: toast, modal, suara, konfeti, format
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function toast(msg, cls = '', ms = 2600) {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const d = document.createElement('div');
  d.className = 'toast ' + cls;
  d.textContent = msg;
  box.appendChild(d);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => { d.style.transition = 'opacity .3s'; d.style.opacity = '0'; setTimeout(() => d.remove(), 320); }, ms);
}

export function modal(html, { onClose, cls = '', closable = true } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${cls}">${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => { wrap.remove(); onClose && onClose(); };
  if (closable) wrap.addEventListener('pointerdown', e => { if (e.target === wrap) close(); });
  wrap.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  wrap.close = close;
  return wrap;
}

export function fmtTime(ms, tenth = true) {
  if (!ms || ms < 0) ms = 0;
  const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), d = Math.floor((ms % 1000) / 100);
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + (tenth ? '.' + d : '');
}

export function confetti(n = 120) {
  const box = document.createElement('div');
  box.className = 'confetti';
  const cols = ['#ffc83d', '#ff4d6d', '#19c3f5', '#22c55e', '#9b5cff', '#ff8a3d', '#ffffff'];
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = cols[i % cols.length];
    p.style.animationDuration = 2.2 + Math.random() * 2.4 + 's';
    p.style.animationDelay = Math.random() * 0.8 + 's';
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 5500);
}

// ---------------------------------------------------------------- suara ----
let AC = null;
export const sound = {
  on: (() => { try { return localStorage.getItem('kb_sound') !== '0'; } catch { return true; } })(),
  unlock() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch {} } if (AC && AC.state === 'suspended') AC.resume(); },
  toggle() { this.on = !this.on; try { localStorage.setItem('kb_sound', this.on ? '1' : '0'); } catch {} return this.on; },
  tone(f, dur = 0.12, type = 'sine', vol = 0.15, at = 0) {
    if (!this.on || !AC) return;
    const t = AC.currentTime + at;
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
  },
  ok() { this.tone(660, 0.1, 'triangle', 0.18); this.tone(990, 0.16, 'triangle', 0.18, 0.09); },
  bad() { this.tone(180, 0.25, 'sawtooth', 0.12); this.tone(140, 0.3, 'sawtooth', 0.1, 0.12); },
  tick() { this.tone(520, 0.09, 'square', 0.08); },
  go() { this.tone(880, 0.35, 'square', 0.12); },
  pop() { this.tone(740, 0.07, 'sine', 0.12); },
  coin() { this.tone(988, 0.08, 'square', 0.1); this.tone(1319, 0.18, 'square', 0.1, 0.08); },
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.16, i * 0.12)); },
};
['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, () => sound.unlock(), { once: false, passive: true }));

/** Markdown sederhana: **tebal**, *miring*, baris "- " jadi poin, baris kosong = paragraf */
export function miniMd(src) {
  const lines = esc(src).split(/\r?\n/);
  let out = '', list = false;
  for (const raw of lines) {
    const l = raw.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>');
    if (/^\s*[-•]\s+/.test(raw)) { if (!list) { out += '<ul>'; list = true; } out += '<li>' + l.replace(/^\s*[-•]\s+/, '') + '</li>'; continue; }
    if (list) { out += '</ul>'; list = false; }
    if (/^#{1,3}\s/.test(raw)) out += '<h4>' + l.replace(/^#{1,3}\s/, '') + '</h4>';
    else if (raw.trim()) out += '<p>' + l + '</p>';
  }
  if (list) out += '</ul>';
  return out;
}

export function youtubeEmbed(url) {
  const m = String(url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{11})/);
  return m ? 'https://www.youtube-nocookie.com/embed/' + m[1] : '';
}

/** Kompres gambar → data URL JPEG kecil (hemat bandwidth sekolah) */
export function compressImage(file, maxW = 720, quality = 0.72) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = rej;
    fr.onload = () => {
      const img = new Image();
      img.onerror = rej;
      img.onload = () => {
        const s = Math.min(1, maxW / img.width);
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', quality));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

export function deviceQuality() {
  try { const q = localStorage.getItem('kb_quality'); if (q) return q; } catch {}
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  return mem <= 2 || cores <= 2 ? 'low' : 'mid';
}
