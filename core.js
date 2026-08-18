/* ============================================================================
   QBR Core — Sales Pipeline Review engine
   Pure JS, zero dependencies. Reads .xlsx in the browser via DecompressionStream.
   ========================================================================== */
(function (root) {
  'use strict';

  /* ---------------------------------------------------------------- ZIP ---- */

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser cannot unzip files. Use Chrome or Edge 103+.');
    }
    const stream = new Blob([bytes]).stream()
      .pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function readZip(buf) {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    let eocd = -1;
    const lowest = Math.max(0, u8.length - 66000);
    for (let i = u8.length - 22; i >= lowest; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a valid .xlsx file (no zip directory found).');

    const count = dv.getUint16(eocd + 10, true);
    const cdOff = dv.getUint32(eocd + 16, true);
    if (cdOff === 0xffffffff) throw new Error('ZIP64 archives are not supported.');

    const entries = {};
    let p = cdOff;
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const cmtLen = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
      entries[name] = { method, compSize, lho };
      p += 46 + nameLen + extraLen + cmtLen;
    }

    const out = {};
    for (const name in entries) {
      const e = entries[name];
      const lnLen = dv.getUint16(e.lho + 26, true);
      const lxLen = dv.getUint16(e.lho + 28, true);
      const start = e.lho + 30 + lnLen + lxLen;
      out[name] = { method: e.method, raw: u8.subarray(start, start + e.compSize) };
    }
    return out;
  }

  async function entryText(entries, name) {
    const e = entries[name];
    if (!e) return null;
    const bytes = e.method === 0 ? e.raw : await inflateRaw(e.raw);
    return new TextDecoder('utf-8').decode(bytes);
  }

  /* -------------------------------------------------------------- XLSX ---- */

  function colIndex(ref) {
    let n = 0;
    for (let i = 0; i < ref.length; i++) {
      const c = ref.charCodeAt(i);
      if (c >= 65 && c <= 90) n = n * 26 + (c - 64);
      else if (c >= 97 && c <= 122) n = n * 26 + (c - 96);
      else break;
    }
    return n - 1;
  }

  function textOf(el) {
    const ts = el.getElementsByTagName('t');
    if (!ts.length) return '';
    let s = '';
    for (let i = 0; i < ts.length; i++) s += ts[i].textContent;
    return s;
  }

  async function readWorkbook(buf) {
    const z = await readZip(buf);
    const parser = new DOMParser();

    const shared = [];
    const ssXml = await entryText(z, 'xl/sharedStrings.xml');
    if (ssXml) {
      const doc = parser.parseFromString(ssXml, 'application/xml');
      const sis = doc.getElementsByTagName('si');
      for (let i = 0; i < sis.length; i++) shared.push(textOf(sis[i]));
    }

    const wbXml = await entryText(z, 'xl/workbook.xml');
    const relXml = await entryText(z, 'xl/_rels/workbook.xml.rels');
    if (!wbXml || !relXml) throw new Error('Malformed workbook (missing workbook.xml).');

    const relDoc = parser.parseFromString(relXml, 'application/xml');
    const relMap = {};
    const rels = relDoc.getElementsByTagName('Relationship');
    for (let i = 0; i < rels.length; i++) {
      relMap[rels[i].getAttribute('Id')] = rels[i].getAttribute('Target');
    }

    const wbDoc = parser.parseFromString(wbXml, 'application/xml');
    const sheetEls = wbDoc.getElementsByTagName('sheet');
    const sheets = [];

    for (let s = 0; s < sheetEls.length; s++) {
      const el = sheetEls[s];
      const name = el.getAttribute('name');
      const rid = el.getAttribute('r:id') || el.getAttributeNS(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      let target = relMap[rid];
      if (!target) continue;
      target = target.replace(/^\/xl\//, '').replace(/^\//, '');
      if (target.indexOf('xl/') !== 0) target = 'xl/' + target;

      const sxml = await entryText(z, target);
      if (!sxml) { sheets.push({ name, rows: [] }); continue; }

      const sdoc = parser.parseFromString(sxml, 'application/xml');
      const rowEls = sdoc.getElementsByTagName('row');
      const rows = [];
      for (let r = 0; r < rowEls.length; r++) {
        const cells = rowEls[r].getElementsByTagName('c');
        const arr = [];
        for (let c = 0; c < cells.length; c++) {
          const cell = cells[c];
          const ref = cell.getAttribute('r') || '';
          const idx = ref ? colIndex(ref) : arr.length;
          const t = cell.getAttribute('t');
          let v = '';
          if (t === 'inlineStr') {
            v = textOf(cell);
          } else if (t === 's') {
            const vEl = cell.getElementsByTagName('v')[0];
            const si = vEl ? parseInt(vEl.textContent, 10) : -1;
            v = (si >= 0 && si < shared.length) ? shared[si] : '';
          } else {
            const vEl = cell.getElementsByTagName('v')[0];
            v = vEl ? vEl.textContent : '';
          }
          while (arr.length < idx) arr.push('');
          arr[idx] = v == null ? '' : String(v);
        }
        rows.push(arr);
      }
      sheets.push({ name, rows });
    }
    return { sheets };
  }

  /* ------------------------------------------------------------- utils ---- */

  function norm(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/[–—]/g, '-')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function num(v) {
    if (v == null || v === '') return 0;
    const n = parseFloat(String(v).replace(/[, ]/g, ''));
    return isFinite(n) ? n : 0;
  }

  function serialToDate(serial) {
    const n = num(serial);
    if (!n) return null;
    return new Date(Date.UTC(1899, 11, 30) + n * 86400000);
  }

  function parseDateCell(v) {
    if (v == null || v === '') return null;
    const s = String(v).trim();
    if (/^\d+(\.\d+)?$/.test(s)) return serialToDate(s);
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function fmtDate(d) {
    if (!d) return '';
    return d.getUTCDate() + '-' + MON[d.getUTCMonth()] + '-' + d.getUTCFullYear();
  }

  function fmtM(v, dp) { return (v / 1e6).toFixed(dp == null ? 2 : dp); }

  function sum(arr, f) {
    let t = 0;
    for (let i = 0; i < arr.length; i++) t += f(arr[i]);
    return t;
  }

  function uniq(a) { return Array.from(new Set(a.filter(Boolean))); }

  function oppKey(r) { return norm(r.account) + '||' + norm(r.opportunity); }

  /* --------------------------------------------- header row detection ---- */

  function findHeaderRow(rows, required) {
    const limit = Math.min(rows.length, 15);
    for (let r = 0; r < limit; r++) {
      const set = rows[r].map(norm);
      let hits = 0;
      for (const req of required) {
        if (set.some(h => h && h.indexOf(norm(req)) === 0)) hits++;
      }
      if (hits >= required.length) return r;
    }
    return -1;
  }

  function indexHeaders(headerRow) {
    const map = {};
    headerRow.forEach((h, i) => {
      const k = norm(h);
      if (k && !(k in map)) map[k] = i;
    });
    return map;
  }

  function col(map, candidates) {
    for (const c of candidates) {
      const k = norm(c);
      if (k in map) return map[k];
    }
    for (const c of candidates) {
      const k = norm(c);
      for (const key in map) {
        if (key.indexOf(k) === 0 || k.indexOf(key) === 0) return map[key];
      }
    }
    return -1;
  }

  function objectRows(rows, headerIdx) {
    return { map: indexHeaders(rows[headerIdx]), body: rows.slice(headerIdx + 1) };
  }

  /* --------------------------------------------- service classification -- */

  const SERVICES = ['ADM', 'EAS', 'Data, AI & IoT', 'Customs', 'Tawasol'];

  function firstLine(s) { return String(s || '').split(/[\r\n]+/)[0].trim(); }

  function classifyService(bu, du) {
    const b1 = firstLine(bu);
    const d1 = firstLine(du);

    if (/^46/.test(b1) || /^46/.test(d1) || /tawasol|customs/i.test(b1)) {
      if (/customs/i.test(b1) || /^4611/.test(d1)) return 'Customs';
      if (/tawasol/i.test(b1) || /^4621/.test(d1)) return 'Tawasol';
      return 'Strategic Programs';
    }
    if (/^41/.test(b1)) return 'ADM';
    if (/^42/.test(b1)) return 'EAS';
    if (/^43/.test(b1)) return 'Data, AI & IoT';
    if (/^41[12]/.test(d1)) return 'ADM';
    if (/^42/.test(d1)) return 'EAS';
    if (/^43/.test(d1)) return 'Data, AI & IoT';
    return 'Other';
  }

  const CATEGORIES = ['Floor', 'Forecast', 'Upside', 'Open'];

  function classifyCategory(v) {
    const s = norm(v);
    if (!s) return 'Open';
    if (s.indexOf('floor') === 0) return 'Floor';
    if (s.indexOf('forecast') === 0) return 'Forecast';
    if (s.indexOf('upside') === 0) return 'Upside';
    if (s.indexOf('open') === 0) return 'Open';
    return 'Open';
  }

  function halfOf(quarter, h1) {
    const q = String(quarter || '').toUpperCase().replace(/[^Q1-4]/g, '');
    if (!q) return '';
    return (h1 || ['Q1', 'Q2']).indexOf(q) >= 0 ? 'H1' : 'H2';
  }

  /* ------------------------------------------------- sheet kind sniffing -- */

  function sniff(sheet) {
    const rows = sheet.rows;
    if (!rows || rows.length < 2) return null;
    let hr;

    hr = findHeaderRow(rows, ['Account Long Name', 'Key', 'Attack']);
    if (hr >= 0) return { kind: 'accounts', headerIdx: hr };

    hr = findHeaderRow(rows, ['Account Name', 'Lost Reason']);
    if (hr >= 0) return { kind: 'lost', headerIdx: hr };
    hr = findHeaderRow(rows, ['Account Name', 'Lost Quarter']);
    if (hr >= 0) return { kind: 'lost', headerIdx: hr };

    hr = findHeaderRow(rows, ['Account Name', 'Award Quarter']);
    if (hr >= 0) return { kind: 'awarded', headerIdx: hr };

    hr = findHeaderRow(rows, ['Account Name', 'Closure Due Quarter']);
    if (hr >= 0) return { kind: 'pipeline', headerIdx: hr };
    hr = findHeaderRow(rows, ['Account Name', 'Floor']);
    if (hr >= 0) return { kind: 'pipeline', headerIdx: hr };

    return null;
  }

  /* ----------------------------------------------------------- parsers ---- */

  function parseAwarded(sheet, headerIdx) {
    const { map, body } = objectRows(sheet.rows, headerIdx);
    const c = {
      acct: col(map, ['Account Name']),
      opp: col(map, ['Opportunity Name', 'Lead/Opp Name']),
      bu: col(map, ['BU']), du: col(map, ['DU']),
      gross: col(map, ['Gross (breakdown)']), net: col(map, ['Net (breakdown)']),
      tg: col(map, ['Total Gross']), tn: col(map, ['Total Net']),
      stage: col(map, ['Stage']), am: col(map, ['Account Manager']),
      q: col(map, ['Award Quarter']), contr: col(map, ['Contracted']),
      year: col(map, ['Year']), nr: col(map, ['New/Renew', 'New/ Renew', 'New/Renewal']),
      dur: col(map, ['Project Duration'])
    };
    const out = [];
    body.forEach((r, i) => {
      const acct = (r[c.acct] || '').trim();
      if (!acct) return;                       // skips totals / pivot artefacts
      out.push({
        _row: headerIdx + 2 + i, src: 'awarded',
        account: acct,
        opportunity: (r[c.opp] || '').trim(),
        bu: (r[c.bu] || '').trim(), du: (r[c.du] || '').trim(),
        service: classifyService(r[c.bu], r[c.du]),
        gross: num(r[c.gross]), net: num(r[c.net]),
        totalGross: num(r[c.tg]), totalNet: num(r[c.tn]),
        stage: (r[c.stage] || '').trim(),
        am: (r[c.am] || '').trim(),
        quarter: (r[c.q] || '').trim().toUpperCase(),
        contracted: (r[c.contr] || '').trim(),
        year: (r[c.year] || '').trim(),
        newRenew: /renew/i.test(r[c.nr] || '') ? 'Renewal' : 'New',
        duration: num(r[c.dur])
      });
    });
    return out;
  }

  function parsePipeline(sheet, headerIdx) {
    const { map, body } = objectRows(sheet.rows, headerIdx);
    const c = {
      acct: col(map, ['Account Name']),
      opp: col(map, ['Lead/Opp Name', 'Opportunity Name']),
      bu: col(map, ['BU']), du: col(map, ['DU']),
      gross: col(map, ['Gross (breakdown)']), net: col(map, ['Net (breakdown)']),
      tg: col(map, ['Total Gross']), tn: col(map, ['Total Net']),
      stage: col(map, ['Stage']), am: col(map, ['Account Manager']),
      sector: col(map, ['Sector']), q: col(map, ['Closure Due Quarter']),
      date: col(map, ['Est. Close Date']),
      cat: col(map, ['Floor - Forecasted- Upside - Open Pipeline', 'Floor']),
      comp: col(map, ['Competitor (Y/N)', 'Competitor']),
      nr: col(map, ['New/ Renewal', 'New/Renewal', 'New/Renew'])
    };
    const out = [];
    body.forEach((r, i) => {
      const acct = (r[c.acct] || '').trim();
      if (!acct) return;
      const d = parseDateCell(r[c.date]);
      const stage = (r[c.stage] || '').trim();
      const sm = /stage\s*([0-9.]+)/i.exec(stage);
      out.push({
        _row: headerIdx + 2 + i, src: 'pipeline',
        account: acct,
        opportunity: (r[c.opp] || '').trim(),
        bu: (r[c.bu] || '').trim(), du: (r[c.du] || '').trim(),
        service: classifyService(r[c.bu], r[c.du]),
        gross: num(r[c.gross]), net: num(r[c.net]),
        totalGross: num(r[c.tg]), totalNet: num(r[c.tn]),
        stage, stageNum: sm ? parseFloat(sm[1]) : 0,
        am: (r[c.am] || '').trim(),
        sector: (r[c.sector] || '').trim(),
        quarter: (r[c.q] || '').trim().toUpperCase(),
        closeDate: d, closeYear: d ? d.getUTCFullYear() : null,
        category: classifyCategory(r[c.cat]),
        competitor: /^y/i.test((r[c.comp] || '').trim()) ? 'Y' : 'N',
        newRenew: /renew/i.test(r[c.nr] || '') ? 'Renewal' : 'New'
      });
    });
    return out;
  }

  function parseAccounts(sheet, headerIdx) {
    const { map, body } = objectRows(sheet.rows, headerIdx);
    const c = {
      long: col(map, ['Account Long Name']), short: col(map, ['Account Short Name']),
      sector: col(map, ['Sector']), am: col(map, ['Account Manager']),
      key: col(map, ['Key']), atk: col(map, ['Attack'])
    };
    const out = [];
    body.forEach(r => {
      const long = (r[c.long] || '').trim();
      if (!long) return;
      const key = (r[c.key] || '').trim();
      const atk = (r[c.atk] || '').trim();
      let tier = 'Emerging';
      if (/^yes/i.test(key)) tier = 'Key';
      else if (/^yes/i.test(atk)) tier = 'Attack';
      else if (/alliance/i.test(key)) tier = 'Alliance';
      out.push({
        long, short: (r[c.short] || '').trim(),
        sector: (r[c.sector] || '').trim(), am: (r[c.am] || '').trim(), tier
      });
    });
    return out;
  }

  function parseLost(sheet, headerIdx) {
    const { map, body } = objectRows(sheet.rows, headerIdx);
    const c = {
      acct: col(map, ['Account Name']), opp: col(map, ['Opportunity Name']),
      tg: col(map, ['Total Gross']), tn: col(map, ['Total Net Sales', 'Total Net']),
      am: col(map, ['Account Manager']), q: col(map, ['Lost Quarter']),
      bu: col(map, ['BU']), du: col(map, ['DU']),
      reason: col(map, ['Lost Reason']), comp: col(map, ['Competitors']),
      winner: col(map, ['Winning Bidder']),
      nr: col(map, ['New/ Renew', 'New/Renew', 'New/Renewal'])
    };
    const out = [];
    body.forEach(r => {
      const acct = (r[c.acct] || '').trim();
      if (!acct) return;                       // drops pivot "Row Labels"/"Grand Total"
      out.push({
        src: 'lost',
        account: acct, opportunity: (r[c.opp] || '').trim(),
        gross: num(r[c.tg]), net: num(r[c.tn]),
        am: (r[c.am] || '').trim(),
        quarter: (r[c.q] || '').trim().toUpperCase(),
        bu: (r[c.bu] || '').trim(), du: (r[c.du] || '').trim(),
        service: classifyService(r[c.bu], r[c.du]),
        reason: (r[c.reason] || '').trim() || 'Not stated',
        competitors: (r[c.comp] || '').trim(),
        winner: (r[c.winner] || '').trim(),
        newRenew: /renew/i.test(r[c.nr] || '') ? 'Renewal' : 'New'
      });
    });
    return out;
  }

  /* ------------------------------------------------------ tier resolver -- */

  const TIER_ORDER = ['Key', 'Attack', 'Emerging', 'Alliance', 'Unassigned'];

  function buildTierResolver(accounts, overrides, foldAlliance, unmatchedTier) {
    const lookup = new Map();
    (accounts || []).forEach(a => {
      const kl = norm(a.long);
      if (kl && !lookup.has(kl)) lookup.set(kl, a);
      const ks = norm(a.short);
      if (ks && !lookup.has(ks)) lookup.set(ks, a);
    });

    const ov = new Map();
    Object.keys(overrides || {}).forEach(k => ov.set(norm(k), overrides[k]));

    const unresolved = new Set();
    const fold = t => (foldAlliance && t === 'Alliance') ? 'Emerging' : t;

    function resolve(name) {
      const k = norm(name);
      if (ov.has(k)) return { tier: fold(ov.get(k)), source: 'override' };
      if (lookup.has(k)) return { tier: fold(lookup.get(k).tier), source: 'master' };

      // Source extracts truncate account names at 50 chars — tolerate that.
      for (const [key, a] of lookup) {
        if (key.length >= 12 && (key.indexOf(k) === 0 || k.indexOf(key) === 0)) {
          return { tier: fold(a.tier), source: 'prefix' };
        }
      }
      unresolved.add(name);
      return { tier: fold(unmatchedTier || 'Emerging'), source: 'default' };
    }
    resolve.unresolved = unresolved;
    return resolve;
  }

  const STOP = new Set(['the', 'of', 'and', 'for', 'company', 'llc', 'qsc', 'wll', 'psc',
                        'ltd', 'limited', 'co', 'authority', 'general', 'bv']);

  function tokenSet(s) {
    return new Set(norm(s).split(' ').filter(t => t.length > 2 && !STOP.has(t)));
  }

  function similarity(a, b) {
    let inter = 0;
    a.forEach(x => { if (b.has(x)) inter++; });
    const uni = a.size + b.size - inter;
    return uni ? inter / uni : 0;
  }

  // Ranked hints for unmatched account names. Never auto-applied.
  function suggestAccounts(name, accounts, limit) {
    const tn = tokenSet(name);
    return (accounts || []).map(a => ({
      account: a,
      score: Math.max(similarity(tn, tokenSet(a.long)), similarity(tn, tokenSet(a.short)))
    })).filter(s => s.score > 0.15)
      .sort((x, y) => y.score - x.score)
      .slice(0, limit || 3);
  }

  /* -------------------------------------------------- opportunity roll --- */

  function rollUp(rows) {
    const groups = new Map();
    rows.forEach(r => {
      const k = oppKey(r);
      let g = groups.get(k);
      if (!g) {
        g = {
          key: k, account: r.account, opportunity: r.opportunity,
          am: r.am, sector: r.sector || '', tier: r.tier,
          stage: r.stage, stageNum: r.stageNum || 0,
          quarter: r.quarter, closeDate: r.closeDate || null,
          category: r.category, newRenew: r.newRenew,
          competitor: r.competitor, half: r.half,
          net: 0, gross: 0, services: {}, rows: [], _maxLine: -1
        };
        groups.set(k, g);
      }
      g.net += r.net;
      g.gross += r.gross;
      g.services[r.service] = (g.services[r.service] || 0) + r.net;
      g.rows.push(r);
      // Opportunity-level labels follow the largest contributing line.
      if (r.net > g._maxLine) {
        g._maxLine = r.net;
        g.category = r.category;
        g.stage = r.stage;
        g.stageNum = r.stageNum || 0;
        g.quarter = r.quarter;
        g.closeDate = r.closeDate || g.closeDate;
      }
    });
    const list = Array.from(groups.values());
    list.forEach(g => {
      g.primaryService = Object.keys(g.services)
        .sort((a, b) => g.services[b] - g.services[a])[0] || 'Other';
      g.serviceList = Object.keys(g.services).filter(s => g.services[s] !== 0).sort();
      delete g._maxLine;
    });
    return list;
  }

  // A deal counts only if it carries value. Zero-net groups are DU placeholder
  // lines, not deals — the source deck excludes them and so do we.
  function realOpps(rows) { return rollUp(rows).filter(o => o.net !== 0); }
  function countOpps(rows) { return realOpps(rows).length; }

  /* ------------------------------------------------------------- model --- */

  // A deployment can preset any of these by defining window.QBR_DEFAULTS before
  // this script runs, which keeps organisation-specific values out of the source.
  const DEFAULT_CONFIG = {
    target: 0,               // set in Settings, or via window.QBR_DEFAULTS
    fyEnd: '2026-12-31',
    h1Quarters: ['Q1', 'Q2'],
    tierOverrides: {},
    foldAlliance: true,      // count alliance/partner accounts as Emerging
    unmatchedTier: 'Emerging',  // an account absent from the Key/Attack master is Emerging
    currency: 'QAR',
    brand: 'Sales Review',   // shown in the header, slide footers and exported deck
    brandLine: 'Pipeline & forecast review'
  };

  function buildModel(data, cfgIn) {
    const cfg = Object.assign({}, DEFAULT_CONFIG, cfgIn || {});
    cfg.tierOverrides = cfg.tierOverrides || {};
    const fyEndDate = new Date(cfg.fyEnd + 'T23:59:59Z');

    const resolveTier = buildTierResolver(data.accounts, cfg.tierOverrides,
      cfg.foldAlliance, cfg.unmatchedTier);

    const awardedAll = (data.awarded || []).map(r => {
      const t = resolveTier(r.account);
      return Object.assign({}, r, {
        tier: t.tier, tierSource: t.source, half: halfOf(r.quarter, cfg.h1Quarters)
      });
    });

    const pipeAll = (data.pipeline || []).map(r => {
      const t = resolveTier(r.account);
      return Object.assign({}, r, {
        tier: t.tier, tierSource: t.source,
        half: halfOf(r.quarter, cfg.h1Quarters),
        inFY: r.closeDate ? r.closeDate <= fyEndDate : true
      });
    });
    const pipe = pipeAll.filter(r => r.inFY);
    const pipeBeyond = pipeAll.filter(r => !r.inFY);

    const lost = (data.lost || []).map(r => {
      const t = resolveTier(r.account);
      return Object.assign({}, r, { tier: t.tier, half: halfOf(r.quarter, cfg.h1Quarters) });
    });

    /* ---- headline ---- */
    const awardedNet = sum(awardedAll, r => r.net);
    const awardedGross = sum(awardedAll, r => r.gross);
    const h1Rows = awardedAll.filter(r => r.half === 'H1');
    const h2Rows = awardedAll.filter(r => r.half === 'H2');
    const h1Awarded = sum(h1Rows, r => r.net);
    const h2Awarded = sum(h2Rows, r => r.net);

    const byCat = {};
    CATEGORIES.forEach(c => {
      const rows = pipe.filter(r => r.category === c);
      byCat[c] = {
        net: sum(rows, r => r.net), gross: sum(rows, r => r.gross), deals: countOpps(rows)
      };
    });

    const pipeNet = sum(pipe, r => r.net);
    const pipeGross = sum(pipe, r => r.gross);
    const committedNet = byCat.Floor.net + byCat.Forecast.net;
    const committedRows = pipe.filter(r => r.category === 'Floor' || r.category === 'Forecast');

    const floorCase = awardedNet + byCat.Floor.net;
    const forecastCase = awardedNet + committedNet;
    const upsideCase = forecastCase + byCat.Upside.net;

    /* ---- service matrix ---- */
    const serviceList = SERVICES.slice();
    [].concat(awardedAll.map(r => r.service), pipe.map(r => r.service))
      .forEach(s => { if (serviceList.indexOf(s) < 0) serviceList.push(s); });

    const serviceMatrix = serviceList.map(s => {
      const pr = pipe.filter(r => r.service === s);
      const ar = awardedAll.filter(r => r.service === s);
      const row = {
        service: s, signed: sum(ar, r => r.net),
        signedDeals: countOpps(ar), deals: countOpps(pr)
      };
      CATEGORIES.forEach(c => { row[c] = sum(pr.filter(r => r.category === c), r => r.net); });
      row.pipeline = row.Floor + row.Forecast + row.Upside + row.Open;
      row.committed = row.signed + row.Floor + row.Forecast;
      return row;
    }).filter(r => r.signed || r.pipeline);

    /* ---- tier breakdowns ---- */
    function tierBreak(rows) {
      const total = sum(rows, r => r.net);
      return TIER_ORDER.map(t => {
        const rr = rows.filter(r => r.tier === t);
        const net = sum(rr, r => r.net);
        const accounts = {};
        rr.forEach(r => { accounts[r.account] = (accounts[r.account] || 0) + r.net; });
        return {
          tier: t, net, deals: countOpps(rr), share: total ? net / total : 0,
          topAccounts: Object.keys(accounts)
            .map(a => ({ account: a, net: accounts[a] }))
            .filter(a => a.net !== 0)
            .sort((x, y) => y.net - x.net).slice(0, 6)
        };
      }).filter(r => r.net || r.deals);
    }

    /* ---- new vs renewal ---- */
    function mixOf(rows) {
      const total = sum(rows, r => r.net);
      const mk = t => {
        const rr = rows.filter(r => r.newRenew === t);
        const opps = realOpps(rr).sort((a, b) => b.net - a.net);
        return {
          type: t, net: sum(rr, r => r.net), deals: opps.length,
          top: opps.slice(0, 10), opps
        };
      };
      const out = [mk('New'), mk('Renewal')];
      out.forEach(o => { o.share = total ? o.net / total : 0; });
      return out;
    }

    /* ---- opportunities ---- */
    const allPipeOpps = rollUp(pipe);
    const pipeOpps = allPipeOpps.filter(o => o.net !== 0).sort((a, b) => b.net - a.net);
    const zeroValueOpps = allPipeOpps.filter(o => o.net === 0);
    const awardedOpps = realOpps(awardedAll).sort((a, b) => b.net - a.net);
    const zeroValueAwarded = rollUp(awardedAll).filter(o => o.net === 0);

    /* ---- committed per service (deck slides 7-11) ---- */
    const committedByService = {};
    serviceList.forEach(s => {
      const rows = committedRows.filter(r => r.service === s);
      const opps = realOpps(rows).sort((a, b) => b.net - a.net);
      if (!opps.length) return;
      committedByService[s] = {
        service: s, total: sum(rows, r => r.net), opps,
        floorCount: opps.filter(o => o.category === 'Floor').length,
        forecastCount: opps.filter(o => o.category === 'Forecast').length
      };
    });

    /* ---- retention ---- */
    const renewAwarded = realOpps(awardedAll.filter(r => r.newRenew === 'Renewal'));
    const renewLostOpps = realOpps(lost.filter(r => r.newRenew === 'Renewal'));
    const den = renewAwarded.length + renewLostOpps.length;
    const renewPipe = pipe.filter(r => r.newRenew === 'Renewal');
    const renewCommitted = renewPipe.filter(r => r.category === 'Floor' || r.category === 'Forecast');

    const retention = {
      retained: renewAwarded.length,
      lost: renewLostOpps.length,
      total: den,
      rate: den ? renewAwarded.length / den : null,
      retainedValue: sum(renewAwarded, o => o.net),
      lostValue: sum(renewLostOpps, o => o.net),
      lostDeals: renewLostOpps.sort((a, b) => b.net - a.net),
      retainedDeals: renewAwarded.sort((a, b) => b.net - a.net),
      h1Value: sum(awardedAll.filter(r => r.half === 'H1' && r.newRenew === 'Renewal'), r => r.net),
      h2Value: sum(awardedAll.filter(r => r.half === 'H2' && r.newRenew === 'Renewal'), r => r.net),
      pipelineValue: sum(renewPipe, r => r.net),
      pipelineCommitted: sum(renewCommitted, r => r.net),
      pipelineDeals: countOpps(renewPipe)
    };

    /* ---- win / loss ---- */
    function groupAgg(rows, keyFn) {
      const m = new Map();
      rows.forEach(r => {
        const k = keyFn(r) || 'Unknown';
        const e = m.get(k) || { key: k, net: 0, count: 0 };
        e.net += r.net; e.count++;
        m.set(k, e);
      });
      return Array.from(m.values()).sort((a, b) => b.net - a.net);
    }

    // The lost-deals extract spans the whole company (Cloud, Cybersecurity,
    // Contact Centre …) while awarded/pipeline cover Digital Services only.
    // Comparing them unscoped would understate the win rate, so split them.
    const inScope = r => SERVICES.indexOf(r.service) >= 0;
    const lostScoped = lost.filter(inScope);
    const lostOutOfScope = lost.filter(r => !inScope(r));

    const lostOpps = realOpps(lostScoped);
    const lostValue = sum(lostScoped, r => r.net);
    const winLoss = {
      won: awardedOpps.length, lost: lostOpps.length,
      wonValue: awardedNet, lostValue,
      winRateCount: (awardedOpps.length + lostOpps.length)
        ? awardedOpps.length / (awardedOpps.length + lostOpps.length) : null,
      winRateValue: (awardedNet + lostValue) ? awardedNet / (awardedNet + lostValue) : null,
      byReason: groupAgg(lostScoped, r => r.reason),
      byWinner: groupAgg(lostScoped.filter(r => r.winner && r.winner !== 'N/A'), r => r.winner),
      byService: groupAgg(lostScoped, r => r.service),
      byTier: groupAgg(lostScoped, r => r.tier),
      rows: lostOpps.sort((a, b) => b.net - a.net),
      outOfScope: {
        deals: countOpps(lostOutOfScope), value: sum(lostOutOfScope, r => r.net),
        rows: realOpps(lostOutOfScope).sort((a, b) => b.net - a.net),
        byService: groupAgg(lostOutOfScope, r => firstLine(r.bu) || 'Other BU')
      },
      allLostValue: sum(lost, r => r.net)
    };

    /* ---- stage funnel ---- */
    const stageFunnel = uniq(pipe.map(r => r.stage)).sort().map(s => {
      const rows = pipe.filter(r => r.stage === s);
      return { stage: s, net: sum(rows, r => r.net), deals: countOpps(rows) };
    });

    /* ---- quarter view ---- */
    const quarterView = ['Q1', 'Q2', 'Q3', 'Q4'].map(q => {
      const pr = pipe.filter(r => r.quarter === q);
      const ar = awardedAll.filter(r => r.quarter === q);
      const o = { quarter: q, awarded: sum(ar, r => r.net), awardedDeals: countOpps(ar) };
      CATEGORIES.forEach(c => { o[c] = sum(pr.filter(r => r.category === c), r => r.net); });
      o.pipeline = o.Floor + o.Forecast + o.Upside + o.Open;
      return o;
    }).filter(o => o.awarded || o.pipeline);

    /* ---- account manager view ---- */
    const amView = uniq([].concat(awardedAll.map(r => r.am), pipe.map(r => r.am))).map(am => {
      const ar = awardedAll.filter(r => r.am === am);
      const pr = pipe.filter(r => r.am === am);
      const cr = committedRows.filter(r => r.am === am);
      const lr = lost.filter(r => r.am === am);
      return {
        am, awarded: sum(ar, r => r.net), awardedDeals: countOpps(ar),
        pipeline: sum(pr, r => r.net), pipelineDeals: countOpps(pr),
        committed: sum(cr, r => r.net),
        lost: sum(lr, r => r.net), lostDeals: countOpps(lr),
        book: sum(ar, r => r.net) + sum(cr, r => r.net)
      };
    }).sort((a, b) => b.book - a.book);

    /* ---- account view ---- */
    const accountView = uniq([].concat(awardedAll.map(r => r.account), pipe.map(r => r.account)))
      .map(acct => {
        const ar = awardedAll.filter(r => r.account === acct);
        const pr = pipe.filter(r => r.account === acct);
        const cr = committedRows.filter(r => r.account === acct);
        const t = resolveTier(acct);
        return {
          account: acct, tier: t.tier, tierSource: t.source,
          am: (ar[0] || pr[0] || {}).am || '',
          sector: (pr.find(r => r.sector) || {}).sector || '',
          awarded: sum(ar, r => r.net), pipeline: sum(pr, r => r.net),
          committed: sum(cr, r => r.net),
          deals: countOpps(ar) + countOpps(pr),
          book: sum(ar, r => r.net) + sum(cr, r => r.net)
        };
      }).sort((a, b) => b.book - a.book);

    /* ---- warnings / hygiene ---- */
    const unresolvedAccounts = Array.from(resolveTier.unresolved).sort();
    const unresolvedDetail = unresolvedAccounts.map(name => {
      const rows = pipe.concat(awardedAll).filter(r => r.account === name);
      return {
        account: name, net: sum(rows, r => r.net),
        suggestions: suggestAccounts(name, data.accounts, 3)
      };
    }).sort((a, b) => b.net - a.net);

    const warnings = [];
    if (unresolvedAccounts.length) {
      warnings.push({
        level: 'info', key: 'tier',
        msg: unresolvedAccounts.length + ' account(s) are not listed in the approved-accounts '
           + 'workbook (' + fmtM(sum(unresolvedDetail, u => u.net)) + 'M). They are neither Key '
           + 'nor Attack there, so they are counted as ' + (cfg.unmatchedTier || 'Emerging')
           + '. Override any of them in Settings.',
        detail: unresolvedDetail.map(u => fmtM(u.net) + 'M — ' + u.account)
      });
    }
    if (pipeBeyond.length) {
      warnings.push({
        level: 'info', key: 'beyondFY',
        msg: pipeBeyond.length + ' pipeline line(s) close after ' + cfg.fyEnd + ' ('
           + fmtM(sum(pipeBeyond, r => r.net)) + 'M net) and are excluded from FY totals.',
        detail: realOpps(pipeBeyond).map(o => fmtM(o.net) + 'M — ' + o.account + ' — ' + o.opportunity)
      });
    }
    if (zeroValueOpps.length || zeroValueAwarded.length) {
      warnings.push({
        level: 'warn', key: 'zeroValue',
        msg: (zeroValueOpps.length + zeroValueAwarded.length) + ' opportunit(y/ies) carry zero '
           + 'value and are excluded from deal counts. Check whether a value is missing.',
        detail: zeroValueAwarded.map(o => 'AWARDED: ' + o.account + ' — ' + o.opportunity)
          .concat(zeroValueOpps.map(o => 'PIPELINE: ' + o.account + ' — ' + o.opportunity))
      });
    }
    if (winLoss.outOfScope.deals) {
      warnings.push({
        level: 'info', key: 'lostScope',
        msg: winLoss.outOfScope.deals + ' lost deal(s) worth ' + fmtM(winLoss.outOfScope.value)
           + 'M sit outside Digital Services (Cloud, Cybersecurity, Contact Centre …). '
           + 'They are excluded from the win rate so like is compared with like.',
        detail: winLoss.outOfScope.rows.map(o => fmtM(o.net) + 'M — ' + o.account + ' — ' + o.opportunity)
      });
    }
    const noDate = pipeAll.filter(r => !r.closeDate);
    if (noDate.length) {
      warnings.push({
        level: 'warn', key: 'noDate',
        msg: noDate.length + ' pipeline line(s) have no estimated close date; they are kept in FY totals.',
        detail: uniq(noDate.map(r => r.account + ' — ' + r.opportunity))
      });
    }

    const dims = {
      ams: uniq([].concat(awardedAll.map(r => r.am), pipe.map(r => r.am))).sort(),
      sectors: uniq(pipe.map(r => r.sector)).sort(),
      services: serviceList,
      stages: uniq(pipe.map(r => r.stage)).sort(),
      quarters: uniq([].concat(pipe.map(r => r.quarter), awardedAll.map(r => r.quarter))).sort(),
      tiers: TIER_ORDER,
      categories: CATEGORIES,
      accounts: uniq([].concat(awardedAll.map(r => r.account), pipe.map(r => r.account))).sort()
    };

    return {
      config: cfg,
      rows: { awarded: awardedAll, pipeline: pipe, pipelineAll: pipeAll, beyondFY: pipeBeyond, lost },
      opps: {
        pipeline: pipeOpps, awarded: awardedOpps,
        zeroValue: zeroValueOpps, zeroValueAwarded,
        committed: realOpps(committedRows)
      },
      headline: {
        target: cfg.target, awardedNet, awardedGross,
        awardedDeals: awardedOpps.length,
        h1Awarded, h2Awarded,
        h1Deals: countOpps(h1Rows), h2Deals: countOpps(h2Rows),
        pipeNet, pipeGross, pipeDeals: pipeOpps.length,
        committedNet, committedDeals: countOpps(committedRows),
        floorCase, forecastCase, upsideCase,
        attainment: cfg.target ? awardedNet / cfg.target : 0,
        floorAttainment: cfg.target ? floorCase / cfg.target : 0,
        forecastAttainment: cfg.target ? forecastCase / cfg.target : 0,
        upsideAttainment: cfg.target ? upsideCase / cfg.target : 0,
        gapToTarget: cfg.target - awardedNet,
        gapToTargetAfterFloor: cfg.target - floorCase,
        coverage: (cfg.target - awardedNet) > 0 ? pipeNet / (cfg.target - awardedNet) : null,
        byCat
      },
      serviceMatrix,
      tiers: {
        awardedH1: tierBreak(h1Rows), awardedH2: tierBreak(h2Rows),
        awardedAll: tierBreak(awardedAll), committed: tierBreak(committedRows),
        pipeline: tierBreak(pipe)
      },
      mix: {
        awardedH1: mixOf(h1Rows), awardedH2: mixOf(h2Rows),
        awardedAll: mixOf(awardedAll), pipeline: mixOf(pipe), committed: mixOf(committedRows)
      },
      committedByService, retention, winLoss, stageFunnel, quarterView, amView, accountView,
      dims, warnings, unresolvedAccounts, unresolvedDetail,
      accounts: data.accounts || [],
      hasAccounts: !!(data.accounts && data.accounts.length),
      hasLost: !!(data.lost && data.lost.length)
    };
  }

  /* ------------------------------------------------- week-over-week diff -- */

  function compare(current, previous) {
    if (!previous) return null;

    function index(opps) {
      const m = new Map();
      opps.forEach(o => m.set(o.key, o));
      return m;
    }
    const cur = index(current.opps.pipeline);
    const prv = index(previous.opps.pipeline);

    const added = [], removed = [], moved = [], revalued = [], unchanged = [];

    cur.forEach((o, k) => {
      const p = prv.get(k);
      if (!p) { added.push(o); return; }
      const dNet = o.net - p.net;
      const catChanged = o.category !== p.category;
      const stageChanged = o.stage !== p.stage;
      if (catChanged || stageChanged) {
        moved.push({
          opp: o, from: p.category, to: o.category,
          fromStage: p.stage, toStage: o.stage, delta: dNet,
          direction: CATEGORIES.indexOf(o.category) < CATEGORIES.indexOf(p.category)
            ? 'up' : (o.category === p.category ? 'flat' : 'down')
        });
      }
      if (Math.abs(dNet) > 1) revalued.push({ opp: o, prev: p.net, delta: dNet });
      if (!catChanged && !stageChanged && Math.abs(dNet) <= 1) unchanged.push(o);
    });
    prv.forEach((p, k) => { if (!cur.has(k)) removed.push(p); });

    // Awarded movement: deals booked since the previous snapshot.
    const curAw = index(current.opps.awarded);
    const prvAw = index(previous.opps.awarded);
    const newlyAwarded = [];
    curAw.forEach((o, k) => { if (!prvAw.has(k)) newlyAwarded.push(o); });

    const h = current.headline, ph = previous.headline;
    return {
      headline: {
        awardedNet: { now: h.awardedNet, was: ph.awardedNet, delta: h.awardedNet - ph.awardedNet },
        pipeNet: { now: h.pipeNet, was: ph.pipeNet, delta: h.pipeNet - ph.pipeNet },
        committedNet: { now: h.committedNet, was: ph.committedNet, delta: h.committedNet - ph.committedNet },
        floorCase: { now: h.floorCase, was: ph.floorCase, delta: h.floorCase - ph.floorCase },
        forecastCase: { now: h.forecastCase, was: ph.forecastCase, delta: h.forecastCase - ph.forecastCase },
        pipeDeals: { now: h.pipeDeals, was: ph.pipeDeals, delta: h.pipeDeals - ph.pipeDeals },
        byCat: CATEGORIES.reduce((acc, c) => {
          acc[c] = {
            now: h.byCat[c].net, was: ph.byCat[c].net,
            delta: h.byCat[c].net - ph.byCat[c].net
          };
          return acc;
        }, {})
      },
      added: added.sort((a, b) => b.net - a.net),
      removed: removed.sort((a, b) => b.net - a.net),
      moved: moved.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)),
      revalued: revalued.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)),
      newlyAwarded: newlyAwarded.sort((a, b) => b.net - a.net),
      unchangedCount: unchanged.length,
      addedValue: sum(added, o => o.net),
      removedValue: sum(removed, o => o.net),
      newlyAwardedValue: sum(newlyAwarded, o => o.net)
    };
  }

  /* --------------------------------------------------------- ingestion --- */

  /* These workbooks routinely hold several sheets of the same kind — a raw
     "Breakdown" dump, a pivot, and the curated view. The curated one is not the
     biggest, so pick on schema quality (critical columns first) and use row
     count only to break ties. Choosing by size silently loses the
     Floor/Forecast/Upside/Open column and reports committed value as zero. */
  const SCHEMA = {
    pipeline: {
      critical: [['Floor - Forecasted- Upside - Open Pipeline', 'Floor']],
      important: [['New/ Renewal', 'New/Renewal'], ['Competitor (Y/N)'], ['Est. Close Date'],
                  ['Sector'], ['Net (breakdown)'], ['Total Net'], ['Closure Due Quarter']]
    },
    awarded: {
      critical: [['New/Renew', 'New/ Renew']],
      important: [['Project Duration'], ['Award Quarter'], ['Contracted'],
                  ['Net (breakdown)'], ['Total Net'], ['Year']]
    },
    accounts: {
      critical: [['Key'], ['Attack']],
      important: [['Account Short Name'], ['Sector'], ['Account Manager']]
    },
    lost: {
      critical: [['Lost Reason']],
      important: [['Winning Bidder'], ['Competitors'], ['Total Net Sales', 'Total Net'],
                  ['New/ Renew', 'New/Renew'], ['Lost Quarter']]
    }
  };

  function scoreSheet(kind, headerRow) {
    const spec = SCHEMA[kind];
    if (!spec) return { score: 0, missingCritical: [] };
    const map = indexHeaders(headerRow);
    let score = 0;
    const missingCritical = [];
    spec.critical.forEach(alts => {
      if (col(map, alts) >= 0) score += 100;
      else missingCritical.push(alts[0]);
    });
    spec.important.forEach(alts => { if (col(map, alts) >= 0) score += 1; });
    return { score, missingCritical };
  }

  async function ingestFiles(fileList) {
    const data = { awarded: null, pipeline: null, accounts: null, lost: null };
    const chosen = {};
    const log = [];

    for (const f of fileList) {
      let wb;
      try {
        wb = await readWorkbook(await f.arrayBuffer());
      } catch (e) {
        log.push({ file: f.name, kind: 'error', msg: e.message });
        continue;
      }
      let claimed = false;
      for (const sheet of wb.sheets) {
        const s = sniff(sheet);
        if (!s) continue;
        let rows = null;
        if (s.kind === 'awarded') rows = parseAwarded(sheet, s.headerIdx);
        else if (s.kind === 'pipeline') rows = parsePipeline(sheet, s.headerIdx);
        else if (s.kind === 'accounts') rows = parseAccounts(sheet, s.headerIdx);
        else if (s.kind === 'lost') rows = parseLost(sheet, s.headerIdx);
        if (!rows || !rows.length) continue;

        const q = scoreSheet(s.kind, sheet.rows[s.headerIdx]);
        const prev = chosen[s.kind];
        const better = !prev || q.score > prev.score
          || (q.score === prev.score && rows.length > prev.rows);

        log.push({
          file: f.name, sheet: sheet.name, kind: s.kind, rows: rows.length,
          score: q.score, used: better,
          missingCritical: q.missingCritical
        });

        if (better) {
          if (prev) {
            const supl = log.find(l => l.file === prev.file && l.sheet === prev.sheet
              && l.kind === s.kind && l.used);
            if (supl) supl.used = false;
          }
          data[s.kind] = rows;
          chosen[s.kind] = { score: q.score, rows: rows.length, file: f.name, sheet: sheet.name };
          claimed = true;
        }
      }
      if (!claimed && !log.some(l => l.file === f.name && l.used)) {
        log.push({
          file: f.name, kind: 'unrecognised',
          msg: 'No sheet matched a known layout (awarded / pipeline / accounts / lost deals).'
        });
      }
    }

    // Surface a chosen sheet that is missing a column the numbers depend on.
    Object.keys(chosen).forEach(kind => {
      const l = log.find(x => x.kind === kind && x.used);
      if (l && l.missingCritical && l.missingCritical.length) {
        l.warn = 'Sheet "' + l.sheet + '" has no "' + l.missingCritical.join('", "')
               + '" column — figures depending on it will be wrong.';
      }
    });

    return { data, log, chosen };
  }

  async function ingest(fileList, cfg) {
    const { data, log, chosen } = await ingestFiles(fileList);
    return { data, log, chosen, model: buildModel(data, cfg) };
  }

  if (root.QBR_DEFAULTS && typeof root.QBR_DEFAULTS === 'object') {
    Object.assign(DEFAULT_CONFIG, root.QBR_DEFAULTS);
  }

  root.QBR = {
    readWorkbook, readZip, entryText, inflateRaw,
    sniff, parseAwarded, parsePipeline, parseAccounts, parseLost,
    classifyService, classifyCategory, buildModel, ingest, ingestFiles, compare,
    rollUp, realOpps, countOpps, suggestAccounts, similarity, tokenSet,
    norm, num, parseDateCell, fmtDate, fmtM, sum, uniq, oppKey,
    SERVICES, CATEGORIES, TIER_ORDER, DEFAULT_CONFIG
  };
})(typeof window !== 'undefined' ? window : this);
