// ============================================================================
//  Word (.docx) – buat & baca langsung di browser, tanpa pustaka tambahan.
//  .docx = file ZIP berisi XML + gambar (folder word/media).
// ============================================================================

// ------------------------------------------------------------------ ZIP ----
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const enc = new TextEncoder();

/** ZIP tanpa kompresi (metode "store") – cukup untuk .docx */
export function zipStore(files) {
  const parts = [], central = [];
  let offset = 0;
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

async function inflateRaw(u8) {
  const ds = new DecompressionStream('deflate-raw');
  const buf = await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(buf);
}
/** Baca ZIP → Map(nama → isi) */
export async function unzip(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let e = u8.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Bukan file .docx yang valid');
  const count = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder();
  const out = new Map();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    const lnl = dv.getUint16(lo + 26, true), lxl = dv.getUint16(lo + 28, true);
    const data = u8.subarray(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + csize);
    out.set(name, method === 8 ? await inflateRaw(data) : data.slice());
    p += 46 + nl + xl + cl;
  }
  return out;
}

// ------------------------------------------------------------- BUAT DOCX --
const xesc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
function run(r) {
  const pr = (r.b ? '<w:b/>' : '') + (r.i ? '<w:i/>' : '') + (r.color ? `<w:color w:val="${r.color}"/>` : '') + (r.size ? `<w:sz w:val="${r.size}"/><w:szCs w:val="${r.size}"/>` : '');
  const lines = String(r.t ?? '').split('\n');
  return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${lines.map((l, i) => (i ? '<w:br/>' : '') + `<w:t xml:space="preserve">${xesc(l)}</w:t>`).join('')}</w:r>`;
}
function para(runs, { indent = 0, after = 80, keep = false } = {}) {
  return `<w:p><w:pPr>${keep ? '<w:keepNext/>' : ''}<w:spacing w:after="${after}"/>${indent ? `<w:ind w:left="${indent}"/>` : ''}</w:pPr>${runs.map(run).join('')}</w:p>`;
}
function picture(id, rid, wPx, hPx) {
  const maxW = 5400000, maxH = 3600000; // 15 cm × 10 cm
  let cx = Math.round(wPx * 9525), cy = Math.round(hPx * 9525);
  const k = Math.min(1, maxW / cx, maxH / cy);
  cx = Math.round(cx * k); cy = Math.round(cy * k);
  return `<w:p><w:pPr><w:spacing w:after="80"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Gambar ${id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="gambar${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

/**
 * blocks: [{p: [runs], indent, after}] atau [{img: {data: Uint8Array, ext: 'jpeg'|'png', w, h}}]
 * hasil: Uint8Array (.docx)
 */
export function buildDocx(blocks) {
  const media = [];
  const body = blocks.map(b => {
    if (b.img) {
      const n = media.length + 1;
      media.push({ name: `word/media/gambar${n}.${b.img.ext}`, data: b.img.data, rid: 'rIdG' + n });
      return picture(n, 'rIdG' + n, b.img.w, b.img.h);
    }
    return para(b.p, b);
  }).join('');
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="23"/><w:szCs w:val="23"/><w:lang w:val="id-ID"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${media.map(m => `<Relationship Id="${m.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.name.replace('word/', '')}"/>`).join('')}</Relationships>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
  const root = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return zipStore([
    { name: '[Content_Types].xml', data: types },
    { name: '_rels/.rels', data: root },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/_rels/document.xml.rels', data: rels },
    ...media,
  ]);
}

// ------------------------------------------------------------- BACA DOCX --
/**
 * Ubah .docx menjadi baris teks (format tempel massal) + gambar.
 * Gambar ditandai dengan baris "[[IMG:n]]". Nomor & huruf otomatis Word (1. / a.) ikut dibaca.
 */
export async function parseDocx(u8) {
  const files = await unzip(u8);
  const dec = new TextDecoder();
  const xml = name => files.has(name) ? new DOMParser().parseFromString(dec.decode(files.get(name)), 'application/xml') : null;
  const doc = xml('word/document.xml');
  if (!doc) throw new Error('Isi dokumen tidak ditemukan (pastikan file .docx, bukan .doc)');
  const rels = new Map();
  const relDoc = xml('word/_rels/document.xml.rels');
  if (relDoc) for (const r of relDoc.getElementsByTagName('Relationship')) rels.set(r.getAttribute('Id'), r.getAttribute('Target'));
  // format penomoran
  const fmt = new Map();
  const num = xml('word/numbering.xml');
  if (num) {
    const abs = new Map();
    for (const a of all(num, 'abstractNum')) {
      const lv = {};
      for (const l of all(a, 'lvl')) { const f = first(l, 'numFmt'); lv[attr(l, 'ilvl')] = f ? attr(f, 'val') : 'decimal'; }
      abs.set(attr(a, 'abstractNumId'), lv);
    }
    for (const n of all(num, 'num')) { const an = first(n, 'abstractNumId'); if (an) fmt.set(attr(n, 'numId'), abs.get(attr(an, 'val')) || {}); }
  }
  // penomoran yang berasal dari gaya paragraf (mis. "List Number")
  const styleNum = new Map();
  const sty = xml('word/styles.xml');
  if (sty) for (const st of all(sty, 'style')) { const np = first(st, 'numPr'); if (np) { const id = first(np, 'numId'), lv = first(np, 'ilvl'); styleNum.set(attr(st, 'styleId'), { numId: id ? attr(id, 'val') : '', ilvl: lv ? attr(lv, 'val') : '0' }); } }
  const images = [];
  const lines = [];
  const counters = {};
  let letter = 0;
  const imgOf = el => {
    const out = [];
    for (const b of all(el, 'blip')) {
      const id = b.getAttribute('r:embed') || b.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
      const target = rels.get(id);
      if (!target) continue;
      const path = target.startsWith('/') ? target.slice(1) : 'word/' + target.replace(/^\.\//, '');
      const data = files.get(path);
      if (!data) continue;
      images.push({ data, ext: (path.split('.').pop() || 'png').toLowerCase(), name: path });
      out.push(`[[IMG:${images.length - 1}]]`);
    }
    return out;
  };
  const textOf = el => {
    let t = '';
    const walk = n => {
      for (const c of n.childNodes) {
        if (c.nodeType !== 1) continue;
        const ln = c.localName;
        if (ln === 't') t += c.textContent;
        else if (ln === 'tab') t += ' ';
        else if (ln === 'br' || ln === 'cr') t += '\n';
        else if (ln === 'drawing' || ln === 'pict' || ln === 'object') continue;
        else walk(c);
      }
    };
    walk(el);
    return t;
  };
  const body = first(doc, 'body');
  for (const el of body ? body.childNodes : []) {
    if (el.nodeType !== 1) continue;
    if (el.localName === 'p') {
      let prefix = '';
      const np = first(el, 'numPr');
      const ps = first(el, 'pStyle');
      const sn = !np && ps ? styleNum.get(attr(ps, 'val')) : null;
      if (np || sn) {
        const id = np && first(np, 'numId'), lv = np && first(np, 'ilvl');
        const numId = np ? (id ? attr(id, 'val') : '') : sn.numId, ilvl = np ? (lv ? attr(lv, 'val') : '0') : sn.ilvl;
        const f = (fmt.get(numId) || {})[ilvl] || 'decimal';
        if (/letter/i.test(f)) { prefix = 'ABCDE'[letter] ? 'ABCDE'[letter] + '. ' : ''; letter++; }
        else if (f === 'decimal' && numId !== '0') { const k = numId + ':' + ilvl; counters[k] = (counters[k] || 0) + 1; prefix = counters[k] + '. '; letter = 0; }
      }
      const txt = textOf(el);
      if (!np && !sn && /^\s*\d{1,3}\s*[.)]/.test(txt)) letter = 0;
      if (txt.trim()) lines.push(...(prefix + txt).split('\n'));
      lines.push(...imgOf(el));
    } else if (el.localName === 'tbl') {
      for (const tr of all(el, 'tr')) {
        const cells = all(tr, 'tc').map(tc => textOf(tc).replace(/\s+/g, ' ').trim());
        if (cells.some(Boolean)) lines.push(cells.join('\t'));
        for (const tc of all(tr, 'tc')) lines.push(...imgOf(tc));
      }
    }
  }
  return { lines, images };
}
function all(el, name) { return [...el.getElementsByTagNameNS('*', name)]; }
function first(el, name) { return el.getElementsByTagNameNS('*', name)[0] || null; }
function attr(el, name) { return el.getAttribute('w:' + name) ?? el.getAttribute(name) ?? ''; }
