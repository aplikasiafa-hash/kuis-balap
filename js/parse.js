// ============================================================================
//  Pembaca soal: teks tempel massal (Word/Docs), tabel Excel (TSV), CSV.
//  Baris "[[IMG:n]]" = gambar ke-n dari file Word (lihat docx.js).
// ============================================================================
export function parseBulk(text) {
  text = String(text || '').replace(/\r/g, '').replace(/ /g, ' ');
  const lines = text.split('\n');
  const filled = lines.filter(l => l.trim() && !/^\[\[IMG:\d+\]\]$/.test(l.trim()));
  if (filled.length && filled.filter(l => l.includes('\t')).length >= filled.length * 0.6) return parseTable(filled.map(l => l.split('\t')));
  const qs = [];
  let cur = null, pendingImg = null;
  const optRe = /^\(?([A-Ea-e])[\.\)]\s*(.*)$/;
  const keyRe = /^(kunci(\s+jawaban)?|jawaban|jawab|key|answer)\s*[:=]\s*\(?([A-Ea-e])\)?/i;
  const expRe = /^(pembahasan|penjelasan|alasan)\s*[:=]\s*(.*)$/i;
  const numRe = /^(?:soal\s*)?(\d{1,3})\s*[\.\)]\s*(.*)$/i;
  const imgRe = /^\[\[IMG:(\d+)\]\]$/;
  const urlRe = /^(gambar|image|img|foto)\s*[:=]\s*(https?:\/\/\S+)$/i;
  const start = t => { if (cur) qs.push(cur); cur = { text: t, img: '', opts: [], key: -1, exp: '' }; if (pendingImg !== null) { cur.imgRef = pendingImg; pendingImg = null; } };
  for (const raw of lines) {
    let line = raw.trim();
    if (!line) continue;
    let m;
    if ((m = line.match(imgRe))) {
      const n = +m[1];
      if (cur && !cur.opts.length && cur.imgRef === undefined) cur.imgRef = n; else pendingImg = n;
      continue;
    }
    if ((m = line.match(urlRe))) { if (cur && !cur.img) cur.img = m[2]; continue; }
    if (line.split('\t').length >= 4) { // baris tabel di tengah dokumen
      const t = parseTable([line.split('\t')]);
      if (t.length) { if (cur) qs.push(cur); cur = null; qs.push(...t); }
      continue;
    }
    if ((m = line.match(keyRe))) { if (cur) cur.key = 'ABCDE'.indexOf(m[3].toUpperCase()); continue; }
    if ((m = line.match(expRe))) { if (cur) cur.exp = m[2]; continue; }
    let star = false;
    if (line.startsWith('*')) { star = true; line = line.slice(1).trim(); }
    m = line.match(optRe);
    if (cur && m && 'ABCDE'.indexOf(m[1].toUpperCase()) === cur.opts.length) {
      let t = m[2].trim();
      if (/\(benar\)$|\*$|✓$/i.test(t)) { star = true; t = t.replace(/\s*(\(benar\)|\*|✓)$/i, '').trim(); }
      if (star) cur.key = cur.opts.length;
      cur.opts.push(t);
      continue;
    }
    const nm = line.match(numRe);
    if (nm || !cur || cur.opts.length > 0) { start(nm ? nm[2] : line); continue; }
    cur.text += (cur.text ? '\n' : '') + line;
  }
  if (cur) qs.push(cur);
  return qs.filter(q => q.text.trim() && q.opts.length >= 2);
}
export function parseTable(rows) {
  const out = [];
  for (const cells0 of rows) {
    const cells = cells0.map(c => String(c ?? '').trim());
    if (!cells[0] || /^(no|soal|pertanyaan|question)$/i.test(cells[0]) || (/^(no)$/i.test(cells[0]) && /soal|pertanyaan/i.test(cells[1] || ''))) continue;
    let c = cells.slice();
    if (/^\d{1,3}$/.test(c[0]) && c.length > 3) c = c.slice(1);
    const text = c[0];
    const opts = [];
    let key = -1, i = 1;
    for (; i < c.length && opts.length < 5; i++) {
      if (/^[A-Ea-e]$/.test(c[i]) && opts.length >= 2) { key = 'ABCDE'.indexOf(c[i].toUpperCase()); i++; break; }
      if (c[i] === '' && opts.length >= 2) continue;
      opts.push(c[i]);
    }
    if (key < 0 && i < c.length && /^[A-Ea-e]$/.test(c[i])) { key = 'ABCDE'.indexOf(c[i].toUpperCase()); i++; }
    const exp = c.slice(i).filter(Boolean).join(' ');
    const o = opts.filter(x => x !== '');
    if (text && o.length >= 2) out.push({ text, img: '', opts: o, key, exp });
  }
  return out;
}
export function parseCSV(text) {
  text = String(text || '').replace(/^﻿/, '');
  const head = text.split('\n')[0];
  const delim = (head.match(/;/g) || []).length > (head.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(f); f = ''; }
    else if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (ch !== '\r') f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return parseTable(rows.filter(r => r.some(c => c.trim())));
}
