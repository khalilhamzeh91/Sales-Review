/* ============================================================================
   QBR PPTX — builds a real .pptx from the slide specs in slides.js.
   Writes the OOXML parts and the ZIP container by hand (stored entries),
   because no package installer is available on the target machine.
   ========================================================================== */
(function () {
  'use strict';

  /* ----------------------------------------------------------- ZIP out ---- */

  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  const enc = new TextEncoder();

  // Fixed timestamp keeps exports byte-stable for the same data.
  const DOS_TIME = 0x6000;          // 12:00:00
  const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

  async function deflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const stream = new Blob([bytes]).stream()
        .pipeThrough(new CompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (e) { return null; }
  }

  async function zip(files) {
    const chunks = [];
    const central = [];
    let offset = 0;

    for (const f of files) {
      const nameB = enc.encode(f.name);
      const raw = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(raw);

      // Deflate where it helps; fall back to stored if unavailable or larger.
      const packed = await deflateRaw(raw);
      const useDeflate = packed && packed.length < raw.length;
      const data = useDeflate ? packed : raw;
      const method = useDeflate ? 8 : 0;

      const lh = new Uint8Array(30 + nameB.length);
      const dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);        // version needed
      dv.setUint16(6, 0, true);         // flags
      dv.setUint16(8, method, true);
      dv.setUint16(10, DOS_TIME, true);
      dv.setUint16(12, DOS_DATE, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, raw.length, true);
      dv.setUint16(26, nameB.length, true);
      dv.setUint16(28, 0, true);
      lh.set(nameB, 30);

      chunks.push(lh, data);

      const ch = new Uint8Array(46 + nameB.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true);
      cv.setUint16(10, method, true);
      cv.setUint16(12, DOS_TIME, true);
      cv.setUint16(14, DOS_DATE, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, raw.length, true);
      cv.setUint16(28, nameB.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameB, 46);
      central.push(ch);

      offset += lh.length + data.length;
    }

    let cdSize = 0;
    central.forEach(c => { cdSize += c.length; });

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);

    return new Blob(chunks.concat(central, [eocd]),
      { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
  }

  /* ------------------------------------------------------------ geometry -- */

  const IN = 914400;
  const PT = 12700;
  const W = 12192000, HT = 6858000;          // 13.333in x 7.5in (16:9)
  const MARGIN = Math.round(0.52 * IN);
  const CW = W - MARGIN * 2;
  const BODY_TOP = Math.round(1.72 * IN);
  const BODY_BOTTOM = Math.round(6.92 * IN);
  const GAP = Math.round(0.13 * IN);

  const X = s => String(s == null ? '' : s)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

  const hex = c => String(c || '#000000').replace('#', '').toUpperCase();

  let uid = 1;
  const nextId = () => ++uid;

  /* --------------------------------------------------------- shape parts -- */

  function runs(list) {
    return list.map(r =>
      '<a:r><a:rPr lang="en-US" sz="' + r.sz + '"'
      + (r.b ? ' b="1"' : '')
      + (r.i ? ' i="1"' : '')
      + (r.spc ? ' spc="' + r.spc + '"' : '')
      + ' dirty="0"><a:solidFill><a:srgbClr val="' + hex(r.color) + '"/></a:solidFill>'
      + '<a:latin typeface="' + (r.font || 'Calibri') + '"/></a:rPr>'
      + '<a:t>' + X(r.t) + '</a:t></a:r>').join('');
  }

  function para(o) {
    const al = o.align === 'r' ? 'r' : o.align === 'c' ? 'ctr' : 'l';
    return '<a:p><a:pPr algn="' + al + '"'
      + (o.lnSpc ? '><a:lnSpc><a:spcPct val="' + o.lnSpc + '"/></a:lnSpc></a:pPr' : '/')
      + '>' + runs(o.runs || []) + '</a:p>';
  }

  function textBox(x, y, w, h, paras, opts) {
    opts = opts || {};
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + nextId() + '" name="t' + uid + '"/>'
      + '<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'
      + '<p:spPr><a:xfrm><a:off x="' + Math.round(x) + '" y="' + Math.round(y) + '"/>'
      + '<a:ext cx="' + Math.round(w) + '" cy="' + Math.round(h) + '"/></a:xfrm>'
      + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
      + (opts.fill ? '<a:solidFill><a:srgbClr val="' + hex(opts.fill) + '"/></a:solidFill>' : '<a:noFill/>')
      + (opts.line ? '<a:ln w="' + (opts.lineW || 9525) + '"><a:solidFill><a:srgbClr val="'
          + hex(opts.line) + '"/></a:solidFill></a:ln>' : '<a:ln><a:noFill/></a:ln>')
      + '</p:spPr>'
      + '<p:txBody><a:bodyPr wrap="square" lIns="' + (opts.pad == null ? 0 : opts.pad) + '" tIns="0" rIns="'
      + (opts.pad == null ? 0 : opts.pad) + '" bIns="0" anchor="' + (opts.anchor || 't')
      + '"><a:normAutofit/></a:bodyPr><a:lstStyle/>'
      + paras.join('') + '</p:txBody></p:sp>';
  }

  function rect(x, y, w, h, fill, opts) {
    opts = opts || {};
    if (w <= 0) return '';
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + nextId() + '" name="r' + uid + '"/>'
      + '<p:cNvSpPr/><p:nvPr/></p:nvSpPr>'
      + '<p:spPr><a:xfrm><a:off x="' + Math.round(x) + '" y="' + Math.round(y) + '"/>'
      + '<a:ext cx="' + Math.round(w) + '" cy="' + Math.round(h) + '"/></a:xfrm>'
      + '<a:prstGeom prst="' + (opts.round ? 'roundRect' : 'rect') + '"><a:avLst/></a:prstGeom>'
      + '<a:solidFill><a:srgbClr val="' + hex(fill) + '"/></a:solidFill>'
      + (opts.line ? '<a:ln w="9525"><a:solidFill><a:srgbClr val="' + hex(opts.line)
          + '"/></a:solidFill></a:ln>' : '<a:ln><a:noFill/></a:ln>')
      + '</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>'
      + (opts.paras ? opts.paras.join('') : '<a:p/>') + '</p:txBody></p:sp>';
  }

  function line(x, y, w, color) {
    return rect(x, y, w, 9525, color || '#E5E5E5');
  }

  /* ------------------------------------------------------------- tables -- */

  function tableFrame(x, y, w, cols, rows, foot, opts) {
    opts = opts || {};
    const hdrH = Math.round(0.27 * IN);
    const rowH = opts.rowH || Math.round(0.235 * IN);
    const totalPct = cols.reduce((a, c) => a + (c.width || 0), 0) || 100;
    const widths = cols.map(c => Math.round(w * (c.width || (100 / cols.length)) / totalPct));

    const cell = (cl, isHdr, isFoot) => {
      const al = cl.align === 'r' ? 'r' : cl.align === 'c' ? 'ctr' : 'l';
      const color = cl.color ? cl.color
        : (cl.fill ? '#FFFFFF'
          : (isHdr ? '#8A8A8A' : (cl.muted ? '#8A8A8A' : '#222222')));
      const sz = isHdr ? 900 : (opts.sz || 1000);
      // tcPr children follow a fixed schema order: lnL, lnR, lnT, lnB, then the
      // fill. Horizontal rules only — the default table style would otherwise
      // paint a full grid.
      return '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>'
        + '<a:p><a:pPr algn="' + al + '"/>'
        + '<a:r><a:rPr lang="en-US" sz="' + sz + '"'
        + ((isHdr || cl.b || isFoot) ? ' b="1"' : '')
        + (isHdr ? ' spc="60"' : '') + ' dirty="0">'
        + '<a:solidFill><a:srgbClr val="' + hex(color) + '"/></a:solidFill>'
        + '<a:latin typeface="Calibri"/></a:rPr>'
        + '<a:t>' + X(isHdr ? cl.label : cl.t) + '</a:t></a:r></a:p></a:txBody>'
        + '<a:tcPr marL="45720" marR="45720" marT="18288" marB="18288" anchor="ctr">'
        + '<a:lnL><a:noFill/></a:lnL><a:lnR><a:noFill/></a:lnR>'
        + '<a:lnT><a:noFill/></a:lnT>'
        + '<a:lnB w="9525" cap="flat"><a:solidFill><a:srgbClr val="'
        + (isHdr ? '222222' : 'ECEDEF') + '"/></a:solidFill></a:lnB>'
        + (cl.fill
          ? '<a:solidFill><a:srgbClr val="' + hex(cl.fill) + '"/></a:solidFill>'
          : (isFoot ? '<a:solidFill><a:srgbClr val="F7F7F8"/></a:solidFill>' : '<a:noFill/>'))
        + '</a:tcPr></a:tc>';
    };

    const trs = [];
    trs.push('<a:tr h="' + hdrH + '">' + cols.map(cl => cell(cl, true)).join('') + '</a:tr>');
    rows.forEach(r => {
      trs.push('<a:tr h="' + rowH + '">'
        + cols.map((cl, i) => cell(Object.assign({}, r[i] || { t: '' },
            { align: (r[i] && r[i].align) || cl.align }), false)).join('')
        + '</a:tr>');
    });
    if (foot) {
      trs.push('<a:tr h="' + rowH + '">'
        + cols.map((cl, i) => cell(Object.assign({}, foot[i] || { t: '' },
            { align: (foot[i] && foot[i].align) || cl.align }), false, true)).join('')
        + '</a:tr>');
    }

    const h = hdrH + rowH * (rows.length + (foot ? 1 : 0));
    const xml = '<p:graphicFrame><p:nvGraphicFramePr>'
      + '<p:cNvPr id="' + nextId() + '" name="tbl' + uid + '"/>'
      + '<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>'
      + '<p:nvPr/></p:nvGraphicFramePr>'
      + '<p:xfrm><a:off x="' + Math.round(x) + '" y="' + Math.round(y) + '"/>'
      + '<a:ext cx="' + Math.round(w) + '" cy="' + h + '"/></p:xfrm>'
      + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'
      + '<a:tbl><a:tblPr firstRow="0" bandRow="0"/>'
      + '<a:tblGrid>' + widths.map(w2 => '<a:gridCol w="' + w2 + '"/>').join('') + '</a:tblGrid>'
      + trs.join('') + '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>';
    return { xml, h };
  }

  /* -------------------------------------------------------- block layout -- */

  const M = (v, d) => (v / 1e6).toFixed(d == null ? 2 : d);
  const M1 = v => (v / 1e6).toFixed(1);

  function measure(b, w) {
    if (!b) return 0;
    switch (b.type) {
      case 'tiles': return Math.round(0.86 * IN);
      case 'stack':
        // bar + legend, plus headroom for the target label when one is drawn
        return Math.round(0.42 * IN) + Math.round(0.30 * IN)
             + (b.target ? Math.round(0.44 * IN) : 0);
      case 'stackrows':
        return Math.round(0.24 * IN) + b.rows.length * Math.round(0.30 * IN);
      case 'bars':
        return (b.title ? Math.round(0.22 * IN) : 0) + b.rows.length * Math.round(0.28 * IN);
      case 'table':
        return (b.title ? Math.round(0.24 * IN) : 0) + Math.round(0.27 * IN)
             + (b.rows.length + (b.foot ? 1 : 0)) * Math.round(0.235 * IN);
      case 'note': return Math.round(0.34 * IN);
      case 'cols':
        return Math.max.apply(null, b.of.map(col =>
          col.reduce((a, x) => a + measure(x, w / 2) + GAP, 0) - GAP));
      default: return 0;
    }
  }

  function renderBlock(b, x, y, w) {
    if (!b) return { xml: '', h: 0 };
    let xml = '';
    const INK = '#222222', MUTED = '#8A8A8A', ACCENT = '#C8102E';

    switch (b.type) {
      case 'tiles': {
        const n = b.items.length;
        const gap = Math.round(0.14 * IN);
        const tw = (w - gap * (n - 1)) / n;
        const th = Math.round(0.78 * IN);
        b.items.forEach((it, i) => {
          const tx = x + i * (tw + gap);
          xml += rect(tx, y, tw, th, it.accent ? '#FCF0F2' : '#F7F7F8',
            { round: true, line: it.accent ? '#F0C8CF' : '#ECEDEF' });
          xml += textBox(tx + Math.round(0.13 * IN), y + Math.round(0.09 * IN),
            tw - Math.round(0.26 * IN), Math.round(0.18 * IN),
            [para({ runs: [{ t: it.label, sz: 750, color: MUTED, b: true, spc: 80 }] })]);
          xml += textBox(tx + Math.round(0.13 * IN), y + Math.round(0.26 * IN),
            tw - Math.round(0.26 * IN), Math.round(0.34 * IN),
            [para({ runs: [
              { t: it.value, sz: 2000, b: true, color: it.accent ? ACCENT : INK },
              { t: it.unit ? ' ' + it.unit : '', sz: 1100, b: true, color: MUTED }
            ] })]);
          if (it.sub) {
            xml += textBox(tx + Math.round(0.13 * IN), y + Math.round(0.585 * IN),
              tw - Math.round(0.26 * IN), Math.round(0.18 * IN),
              [para({ runs: [{ t: it.sub, sz: 800, color: MUTED }] })]);
          }
        });
        return { xml, h: measure(b, w) };
      }

      case 'stack': {
        const bh = Math.round(0.34 * IN);
        const max = b.total || 1;
        if (b.target) y += Math.round(0.44 * IN);   // headroom claimed in measure()
        let cx = x;
        b.segments.filter(s => s.value > 0).forEach(s => {
          const sw = w * s.value / max;
          xml += rect(cx, y, sw, bh, s.color);
          if (sw > Math.round(0.5 * IN)) {
            xml += textBox(cx, y + Math.round(0.085 * IN), sw, Math.round(0.2 * IN),
              [para({ align: 'c', runs: [{ t: M1(s.value), sz: 950, b: true,
                color: (s.color === '#F4C4CC' || s.color === '#EB8C99') ? '#5A1020' : '#FFFFFF' }] })]);
          }
          cx += sw;
        });
        if (b.target && b.target <= max) {
          const tx = x + w * b.target / max;
          xml += rect(tx - 6350, y - Math.round(0.22 * IN), 12700, bh + Math.round(0.28 * IN), INK);
          // Label sits above the bar; below it would collide with the legend.
          const lw = Math.round(1.8 * IN);
          const lx = Math.min(Math.max(x, tx - lw / 2), x + w - lw);
          xml += textBox(lx, y - Math.round(0.44 * IN), lw, Math.round(0.18 * IN),
            [para({ align: 'c', runs: [{ t: b.targetLabel || '', sz: 800, b: true, color: INK, spc: 40 }] })]);
        }
        let lx = x;
        const ly = y + bh + Math.round(0.09 * IN);
        b.segments.forEach(s => {
          const label = s.label + '  ' + M(s.value);
          const lw = Math.round((label.length * 0.058 + 0.22) * IN);
          xml += rect(lx, ly + Math.round(0.045 * IN), Math.round(0.11 * IN), Math.round(0.11 * IN), s.color);
          xml += textBox(lx + Math.round(0.16 * IN), ly, lw, Math.round(0.2 * IN),
            [para({ runs: [{ t: label, sz: 850, color: '#3A3A3A' }] })]);
          lx += lw + Math.round(0.1 * IN);
        });
        return { xml, h: measure(b, w) };
      }

      case 'stackrows': {
        const rh = Math.round(0.30 * IN);
        const labelW = Math.round(1.9 * IN);
        const barW = w - labelW;
        let ly = y;
        b.legend.forEach((l, i) => {
          const lx = x + labelW + i * Math.round(1.35 * IN);
          xml += rect(lx, ly + Math.round(0.05 * IN), Math.round(0.11 * IN), Math.round(0.11 * IN), l.color);
          xml += textBox(lx + Math.round(0.16 * IN), ly, Math.round(1.2 * IN), Math.round(0.18 * IN),
            [para({ runs: [{ t: l.label, sz: 800, color: MUTED }] })]);
        });
        ly += Math.round(0.24 * IN);
        b.rows.forEach(r => {
          xml += textBox(x, ly + Math.round(0.05 * IN), labelW - Math.round(0.12 * IN),
            Math.round(0.2 * IN),
            [para({ runs: [{ t: r.label, sz: 950, b: true, color: INK }] })]);
          let cx = x + labelW;
          r.segments.filter(s => s.value > 0).forEach(s => {
            const sw = barW * 0.82 * s.value / (b.max || 1);
            xml += rect(cx, ly + Math.round(0.02 * IN), sw, Math.round(0.2 * IN), s.color);
            cx += sw;
          });
          xml += textBox(cx + Math.round(0.08 * IN), ly + Math.round(0.03 * IN),
            Math.round(0.9 * IN), Math.round(0.2 * IN),
            [para({ runs: [{ t: M(r.total) + 'M', sz: 900, b: true, color: '#3A3A3A' }] })]);
          ly += rh;
        });
        return { xml, h: measure(b, w) };
      }

      case 'bars': {
        let ly = y;
        if (b.title) {
          xml += textBox(x, ly, w, Math.round(0.2 * IN),
            [para({ runs: [{ t: b.title, sz: 850, b: true, color: MUTED, spc: 80 }] })]);
          ly += Math.round(0.22 * IN);
        }
        const max = Math.max.apply(null, b.rows.map(r => Math.abs(r.value)).concat([1]));
        const labelW = Math.min(Math.round(1.9 * IN), w * 0.36);
        const valW = Math.round(0.62 * IN);
        const noteW = Math.round(1.15 * IN);
        const trackW = w - labelW - valW - noteW - Math.round(0.2 * IN);
        b.rows.forEach(r => {
          xml += textBox(x, ly + Math.round(0.035 * IN), labelW - Math.round(0.08 * IN),
            Math.round(0.2 * IN),
            [para({ runs: [{ t: r.label, sz: 900, color: INK }] })]);
          xml += rect(x + labelW, ly + Math.round(0.055 * IN), trackW, Math.round(0.11 * IN), '#F0F1F3');
          xml += rect(x + labelW, ly + Math.round(0.055 * IN),
            trackW * Math.abs(r.value) / max, Math.round(0.11 * IN), r.color || ACCENT);
          xml += textBox(x + labelW + trackW + Math.round(0.08 * IN), ly + Math.round(0.03 * IN),
            valW, Math.round(0.2 * IN),
            [para({ align: 'r', runs: [{ t: M(r.value), sz: 900, b: true, color: INK }] })]);
          if (r.note) {
            xml += textBox(x + labelW + trackW + valW + Math.round(0.16 * IN),
              ly + Math.round(0.035 * IN), noteW, Math.round(0.2 * IN),
              [para({ runs: [{ t: r.note, sz: 800, color: MUTED }] })]);
          }
          ly += Math.round(0.28 * IN);
        });
        return { xml, h: measure(b, w) };
      }

      case 'table': {
        let ly = y;
        if (b.title) {
          xml += textBox(x, ly, w, Math.round(0.2 * IN),
            [para({ runs: [{ t: b.title, sz: 850, b: true, color: MUTED, spc: 80 }] })]);
          ly += Math.round(0.24 * IN);
        }
        // PowerPoint grows table rows to fit their text, so an over-long table
        // would run under the footer. Trim to what the remaining space holds.
        const rowH = Math.round(0.235 * IN);
        const room = BODY_BOTTOM - ly - Math.round(0.27 * IN) - (b.foot ? rowH : 0);
        const maxRows = Math.max(1, Math.floor(room / rowH));
        let rows = b.rows;
        if (rows.length > maxRows) {
          rows = rows.slice(0, maxRows - 1).concat([
            b.cols.map((cl, i) => i === 0
              ? { t: '… ' + (b.rows.length - maxRows + 1) + ' more not shown', muted: true }
              : { t: '' })
          ]);
        }
        const t = tableFrame(x, ly, w, b.cols, rows, b.foot, { sz: b.sz });
        xml += t.xml;
        return { xml, h: measure(b, w) };
      }

      case 'note': {
        xml += line(x, y, w, '#ECEDEF');
        xml += textBox(x, y + Math.round(0.08 * IN), w, Math.round(0.24 * IN),
          [para({ runs: [{ t: b.text, sz: 850, color: MUTED, i: true }] })]);
        return { xml, h: measure(b, w) };
      }

      case 'cols': {
        const gap = Math.round(0.3 * IN);
        const cw = (w - gap * (b.of.length - 1)) / b.of.length;
        b.of.forEach((col, i) => {
          let cy = y;
          col.forEach(blk => {
            const r = renderBlock(blk, x + i * (cw + gap), cy, cw);
            xml += r.xml;
            cy += r.h + GAP;
          });
        });
        return { xml, h: measure(b, w) };
      }

      default: return { xml: '', h: 0 };
    }
  }

  /* -------------------------------------------------------------- slide -- */

  function slideXml(s) {
    uid = 100;
    const INK = '#222222', MUTED = '#8A8A8A', ACCENT = '#C8102E';
    let body = '';

    // header
    body += textBox(MARGIN, Math.round(0.4 * IN), CW * 0.7, Math.round(0.2 * IN),
      [para({ runs: [{ t: s.kicker, sz: 850, b: true, color: ACCENT, spc: 120 }] })]);
    body += textBox(W - MARGIN - Math.round(0.8 * IN), Math.round(0.34 * IN),
      Math.round(0.8 * IN), Math.round(0.36 * IN),
      [para({ align: 'r', runs: [{ t: s.no, sz: 1600, b: true, color: '#E8E9EB' }] })]);
    body += textBox(MARGIN, Math.round(0.66 * IN), CW, Math.round(0.5 * IN),
      [para({ runs: [{ t: s.title, sz: 2600, b: true, color: INK }] })]);
    body += textBox(MARGIN, Math.round(1.24 * IN), CW * 0.86, Math.round(0.34 * IN),
      [para({ runs: [{ t: s.sub, sz: 950, color: MUTED }] })]);
    body += line(MARGIN, Math.round(1.62 * IN), CW, '#E5E5E5');

    // Lay the body out top-down. If it overflows, compress the gaps; if it
    // under-fills, spread the slack across the gaps so the slide does not end
    // in a band of dead white.
    const blocks = s.blocks.filter(Boolean);
    const heights = blocks.map(b => measure(b, CW));
    const content = heights.reduce((a, h) => a + h, 0);
    const avail = BODY_BOTTOM - BODY_TOP;
    const gaps = Math.max(1, blocks.length - 1);
    const slack = avail - content;
    const gap = Math.max(Math.round(0.06 * IN),
                Math.min(Math.round(0.42 * IN), Math.floor(slack / gaps)));

    let y = BODY_TOP;
    blocks.forEach((b, i) => {
      const r = renderBlock(b, MARGIN, y, CW);
      body += r.xml;
      y += heights[i] + gap;
    });

    // footer
    body += line(MARGIN, Math.round(7.0 * IN), CW, '#ECEDEF');
    body += textBox(MARGIN, Math.round(7.08 * IN), CW * 0.5, Math.round(0.2 * IN),
      [para({ runs: [
        { t: s.brand || 'Sales Review', sz: 900, b: true, color: ACCENT },
        { t: s.brandLine ? '   ' + s.brandLine : '', sz: 850, color: MUTED }
      ] })]);

    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
      + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
      + ' xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
      + '<p:cSld><p:spTree>'
      + '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
      + '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>'
      + '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
      + body
      + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
  }

  /* ---------------------------------------------------------- boilerplate -- */

  const THEME = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Review">'
    + '<a:themeElements>'
    + '<a:clrScheme name="Review"><a:dk1><a:srgbClr val="222222"/></a:dk1>'
    + '<a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="3A3A3A"/></a:dk2>'
    + '<a:lt2><a:srgbClr val="F7F7F8"/></a:lt2><a:accent1><a:srgbClr val="C8102E"/></a:accent1>'
    + '<a:accent2><a:srgbClr val="D94257"/></a:accent2><a:accent3><a:srgbClr val="EB8C99"/></a:accent3>'
    + '<a:accent4><a:srgbClr val="F4C4CC"/></a:accent4><a:accent5><a:srgbClr val="8A8A8A"/></a:accent5>'
    + '<a:accent6><a:srgbClr val="C3C7CE"/></a:accent6><a:hlink><a:srgbClr val="C8102E"/></a:hlink>'
    + '<a:folHlink><a:srgbClr val="8A8A8A"/></a:folHlink></a:clrScheme>'
    + '<a:fontScheme name="Review"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/>'
    + '<a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/>'
    + '<a:cs typeface=""/></a:minorFont></a:fontScheme>'
    + '<a:fmtScheme name="Office">'
    + '<a:fillStyleLst>'
    + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    + '</a:fillStyleLst>'
    + '<a:lnStyleLst>'
    + '<a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>'
    + '<a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>'
    + '<a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>'
    + '</a:lnStyleLst>'
    + '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle>'
    + '<a:effectStyle><a:effectLst/></a:effectStyle>'
    + '<a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>'
    + '<a:bgFillStyleLst>'
    + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    + '</a:bgFillStyleLst>'
    + '</a:fmtScheme></a:themeElements></a:theme>';

  const EMPTY_TREE = '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>'
    + '<a:effectLst/></p:bgPr></p:bg><p:spTree>'
    + '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
    + '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>'
    + '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
    + '</p:spTree></p:cSld>';

  const MASTER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
    + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    + ' xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
    + EMPTY_TREE
    + '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2"'
    + ' accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6"'
    + ' hlink="hlink" folHlink="folHlink"/>'
    + '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>'
    + '</p:sldMaster>';

  const LAYOUT = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
    + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    + ' xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
    + ' type="blank" preserve="1">'
    + EMPTY_TREE
    + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';

  const TABLE_STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
    + ' def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>';

  async function build(model, cfg, cmp) {
    const slides = window.QBRSlides.build(model, cfg, cmp);
    const files = [];

    const slideNames = slides.map((s, i) => 'slide' + (i + 1) + '.xml');

    files.push({
      name: '[Content_Types].xml',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        + '<Default Extension="xml" ContentType="application/xml"/>'
        + '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
        + '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
        + '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
        + '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
        + '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>'
        + slideNames.map(n => '<Override PartName="/ppt/slides/' + n
            + '" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join('')
        + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
        + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
        + '</Types>'
    });

    files.push({
      name: '_rels/.rels',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>'
        + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
        + '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>'
        + '</Relationships>'
    });

    // presentation: rId1 = master, rId2..n+1 = slides, then theme, tableStyles
    const themeId = slides.length + 2;
    const tblId = slides.length + 3;
    files.push({
      name: 'ppt/presentation.xml',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
        + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
        + ' xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">'
        + '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
        + '<p:sldIdLst>' + slides.map((s, i) =>
            '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 2) + '"/>').join('') + '</p:sldIdLst>'
        + '<p:sldSz cx="' + W + '" cy="' + HT + '"/>'
        + '<p:notesSz cx="' + HT + '" cy="' + W + '"/>'
        + '</p:presentation>'
    });

    files.push({
      name: 'ppt/_rels/presentation.xml.rels',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>'
        + slides.map((s, i) => '<Relationship Id="rId' + (i + 2)
            + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/'
            + slideNames[i] + '"/>').join('')
        + '<Relationship Id="rId' + themeId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>'
        + '<Relationship Id="rId' + tblId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>'
        + '</Relationships>'
    });

    files.push({ name: 'ppt/slideMasters/slideMaster1.xml', data: MASTER });
    files.push({
      name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
        + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>'
        + '</Relationships>'
    });

    files.push({ name: 'ppt/slideLayouts/slideLayout1.xml', data: LAYOUT });
    files.push({
      name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>'
        + '</Relationships>'
    });

    files.push({ name: 'ppt/theme/theme1.xml', data: THEME });
    files.push({ name: 'ppt/tableStyles.xml', data: TABLE_STYLES });

    slides.forEach((s, i) => {
      files.push({ name: 'ppt/slides/' + slideNames[i], data: slideXml(s) });
      files.push({
        name: 'ppt/slides/_rels/' + slideNames[i] + '.rels',
        data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
          + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
          + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
          + '</Relationships>'
      });
    });

    const stamp = (cfg && cfg._asOf) || new Date().toISOString().slice(0, 19) + 'Z';
    files.push({
      name: 'docProps/core.xml',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
        + ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"'
        + ' xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        + '<dc:title>' + X((cfg && cfg.brand) || 'Sales') + ' — pipeline review</dc:title>'
        + '<dc:creator>' + X((cfg && cfg.brand) || 'Sales Review') + '</dc:creator>'
        + '<cp:lastModifiedBy>' + X((cfg && cfg.brand) || 'Sales Review') + '</cp:lastModifiedBy>'
        + '<dcterms:created xsi:type="dcterms:W3CDTF">' + stamp + '</dcterms:created>'
        + '<dcterms:modified xsi:type="dcterms:W3CDTF">' + stamp + '</dcterms:modified>'
        + '</cp:coreProperties>'
    });

    files.push({
      name: 'docProps/app.xml',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"'
        + ' xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
        + '<Application>Sales Pipeline Review</Application>'
        + '<Slides>' + slides.length + '</Slides>'
        + '<Paragraphs>0</Paragraphs><Words>0</Words>'
        + '<PresentationFormat>Widescreen</PresentationFormat>'
        + '<TitlesOfParts><vt:vector size="' + slides.length + '" baseType="lpstr">'
        + slides.map(s => '<vt:lpstr>' + X(s.title) + '</vt:lpstr>').join('')
        + '</vt:vector></TitlesOfParts>'
        + '</Properties>'
    });

    return zip(files);
  }

  window.QBRPptx = { build, _zip: zip, _slideXml: slideXml };
})();
