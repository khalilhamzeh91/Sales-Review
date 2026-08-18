/* ============================================================================
   QBR UI — views, presentation mode, settings
   ========================================================================== */
(function () {
  'use strict';

  const CAT_COLOR = {
    Floor: '#C8102E', Forecast: '#D94257', Upside: '#EB8C99', Open: '#F4C4CC'
  };
  const TIER_COLOR = {
    Key: '#C8102E', Attack: '#D94257', Emerging: '#EB8C99',
    Alliance: '#F4C4CC', Unassigned: '#B9BDC6'
  };
  const SVC_COLOR = {
    'ADM': '#C8102E', 'EAS': '#D94257', 'Data, AI & IoT': '#EB8C99',
    'Customs': '#8A8A8A', 'Tawasol': '#C3C7CE', 'Other': '#D9D9D9',
    'Strategic Programs': '#A9AEB6'
  };

  const LS_KEY = 'qbr.config.v1';

  const state = {
    model: null, prevModel: null, cmp: null,
    data: null, prevData: null, log: [], prevLog: [],
    config: Object.assign({}, QBR.DEFAULT_CONFIG),
    tab: 'overview',
    slide: 0,
    presenting: false,
    filters: {},
    serviceTab: null,
    slots: {},
    asOf: ''
  };

  /* ------------------------------------------------------------- helpers -- */

  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const M = (v, d) => (v / 1e6).toFixed(d == null ? 2 : d);
  const M1 = v => (v / 1e6).toFixed(1);
  const pct = (v, d) => (v * 100).toFixed(d == null ? 0 : d) + '%';
  const sgn = v => (v >= 0 ? '+' : '−') + M(Math.abs(v));

  function loadConfig() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) state.config = Object.assign({}, QBR.DEFAULT_CONFIG, JSON.parse(raw));
    } catch (e) { /* file:// with storage disabled — keep defaults */ }
  }
  function saveConfig() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state.config)); }
    catch (e) { /* non-fatal */ }
  }

  function rebuild() {
    if (!state.data) return;
    state.model = QBR.buildModel(state.data, state.config);
    if (state.prevData) {
      state.prevModel = QBR.buildModel(state.prevData, state.config);
      state.cmp = QBR.compare(state.model, state.prevModel);
    } else {
      state.prevModel = null; state.cmp = null;
    }
  }

  /* -------------------------------------------------------- components --- */

  function tile(o) {
    return '<div class="tile' + (o.accent ? ' accent' : '') + '">'
      + '<div class="tile-label">' + esc(o.label) + '</div>'
      + '<div class="tile-value">' + o.value + (o.unit ? '<span class="unit">' + esc(o.unit) + '</span>' : '') + '</div>'
      + (o.sub ? '<div class="tile-sub">' + o.sub + '</div>' : '')
      + '</div>';
  }

  // Horizontal stacked bar with an optional target marker.
  function stackBar(segments, total, opts) {
    opts = opts || {};
    const max = opts.max || total;
    if (!max) return '';
    let x = 0;
    const parts = segments.filter(s => s.value > 0).map(s => {
      const w = (s.value / max) * 100;
      const seg = '<div class="seg" style="width:' + w + '%;background:' + s.color + '"'
        + ' title="' + esc(s.label) + ': ' + M(s.value) + 'M">'
        + (w > 7 ? '<span>' + M1(s.value) + '</span>' : '') + '</div>';
      x += w;
      return seg;
    }).join('');
    let marker = '';
    if (opts.target) {
      const tp = (opts.target / max) * 100;
      if (tp <= 100) {
        marker = '<div class="target-line" style="left:' + tp + '%">'
          + '<span>' + esc(opts.targetLabel || ('TARGET ' + M1(opts.target) + 'M')) + '</span></div>';
      }
    }
    return '<div class="stack">' + parts + marker + '</div>';
  }

  function legend(items) {
    return '<div class="legend">' + items.map(i =>
      '<span class="lg"><i style="background:' + i.color + '"></i>' + esc(i.label)
      + (i.value != null ? ' <b>' + M(i.value) + '</b>' : '') + '</span>').join('') + '</div>';
  }

  // Proportional horizontal bars.
  function barList(rows, opts) {
    opts = opts || {};
    const max = Math.max.apply(null, rows.map(r => Math.abs(r.value)).concat([1]));
    return '<div class="barlist">' + rows.map(r =>
      '<div class="brow">'
      + '<div class="blabel">' + esc(r.label) + '</div>'
      + '<div class="btrack"><div class="bfill" style="width:'
      + (Math.abs(r.value) / max * 100) + '%;background:' + (r.color || '#C8102E') + '"></div></div>'
      + '<div class="bval">' + (opts.fmt ? opts.fmt(r.value) : M(r.value)) + '</div>'
      + (r.note ? '<div class="bnote">' + esc(r.note) + '</div>' : '')
      + '</div>').join('') + '</div>';
  }

  function table(cols, rows, opts) {
    opts = opts || {};
    const head = '<tr>' + cols.map(c =>
      '<th' + (c.align ? ' class="' + c.align + '"' : '') + '>' + esc(c.label) + '</th>').join('') + '</tr>';
    const body = rows.map(r => '<tr' + (r._cls ? ' class="' + r._cls + '"' : '') + '>'
      + cols.map(c => '<td' + (c.align ? ' class="' + c.align + '"' : '') + '>'
        + (c.html ? c.html(r) : esc(r[c.key])) + '</td>').join('') + '</tr>').join('');
    // Footer cells are positional — most columns render via html() and have no
    // key to look up, so an object-keyed footer silently rendered blank.
    const foot = opts.foot ? '<tfoot><tr>' + cols.map((c, i) =>
      '<td' + (c.align ? ' class="' + c.align + '"' : '') + '>'
      + (opts.foot[i] != null ? opts.foot[i] : '') + '</td>').join('') + '</tr></tfoot>' : '';
    return '<div class="twrap"><table class="grid"><thead>' + head + '</thead><tbody>'
      + body + '</tbody>' + foot + '</table></div>';
  }

  function catPill(c) {
    return '<span class="pill" style="background:' + (CAT_COLOR[c] || '#ccc') + ';color:'
      + (c === 'Upside' || c === 'Open' ? '#5a1020' : '#fff') + '">' + esc(c) + '</span>';
  }
  function tierPill(t) {
    return '<span class="pill" style="background:' + (TIER_COLOR[t] || '#ccc') + ';color:'
      + (t === 'Emerging' || t === 'Alliance' || t === 'Unassigned' ? '#4a1018' : '#fff') + '">'
      + esc(t) + '</span>';
  }
  function deltaSpan(v, unit) {
    if (Math.abs(v) < 1) return '<span class="d flat">—</span>';
    return '<span class="d ' + (v > 0 ? 'up' : 'down') + '">'
      + (v > 0 ? '▲' : '▼') + ' ' + M(Math.abs(v)) + (unit || 'M') + '</span>';
  }
  function shortStage(s) { return String(s || '').replace(/^Stage\s*/i, 'S').replace(/:.*$/, ''); }

  /* ------------------------------------------------------------- views --- */

  const views = {};

  views.overview = function (m) {
    const H = m.headline;
    const segs = [
      { label: 'Awarded', value: H.awardedNet, color: '#222222' },
      { label: 'Floor', value: H.byCat.Floor.net, color: CAT_COLOR.Floor },
      { label: 'Forecast', value: H.byCat.Forecast.net, color: CAT_COLOR.Forecast },
      { label: 'Upside', value: H.byCat.Upside.net, color: CAT_COLOR.Upside },
      { label: 'Open', value: H.byCat.Open.net, color: CAT_COLOR.Open }
    ];
    const total = H.awardedNet + H.pipeNet;
    const C = state.cmp ? state.cmp.headline : null;

    return '<section class="view">'
      + (H.target ? '' : '<div class="nudge">No annual target set yet — add one in '
        + '<b>Settings</b> to see attainment and gap-to-target.</div>')
      + '<div class="vhead"><h2>Year-end forecast</h2>'
      + '<p>Full-year book — awarded to date plus remaining pipeline — against the '
      + M1(H.target) + 'M ' + esc(state.config.currency) + ' target.</p></div>'

      + '<div class="tiles">'
      + tile({ label: 'Annual target', value: M1(H.target), unit: 'M' })
      + tile({
        label: 'Awarded YTD', value: M(H.awardedNet), unit: 'M', accent: true,
        sub: pct(H.attainment, 1) + ' of target · ' + H.awardedDeals + ' deals'
           + (C ? ' &nbsp;' + deltaSpan(C.awardedNet.delta) : '')
      })
      + tile({
        label: 'Committed book', value: M(H.forecastCase), unit: 'M',
        sub: pct(H.forecastAttainment) + ' of target · awarded + floor + forecast'
           + (C ? ' &nbsp;' + deltaSpan(C.forecastCase.delta) : '')
      })
      + tile({
        label: 'Floor case', value: M(H.floorCase), unit: 'M',
        sub: pct(H.floorAttainment) + ' of target · awarded + floor only'
           + (C ? ' &nbsp;' + deltaSpan(C.floorCase.delta) : '')
      })
      + tile({
        label: 'Total pipeline', value: M(H.pipeNet), unit: 'M',
        sub: M(H.pipeGross) + 'M gross · ' + H.pipeDeals + ' deals'
           + (C ? ' &nbsp;' + deltaSpan(C.pipeNet.delta) : '')
      })
      + '</div>'

      + '<div class="panel">'
      + '<div class="ptitle">Full-year book against target</div>'
      + stackBar(segs, total, { target: H.target })
      + legend(segs.map(s => ({ label: s.label, color: s.color, value: s.value })))
      + '<p class="cap">Bar spans ' + M(total) + 'M (awarded + full pipeline). '
      + 'The marker sits at the ' + M1(H.target) + 'M target — reached at the '
      + (H.floorAttainment >= 1 ? 'floor' : (H.forecastAttainment >= 1 ? 'forecast' : 'upside'))
      + ' case.</p>'
      + '</div>'

      + '<div class="cols2">'
      + '<div class="panel"><div class="ptitle">Halves</div>'
      + barList([
        { label: 'H1 awarded', value: H.h1Awarded, note: H.h1Deals + ' deals', color: '#222222' },
        { label: 'H2 awarded', value: H.h2Awarded, note: H.h2Deals + ' deals', color: '#555555' },
        { label: 'H2 committed pipeline', value: H.committedNet, note: H.committedDeals + ' deals', color: CAT_COLOR.Floor }
      ]) + '</div>'
      + '<div class="panel"><div class="ptitle">Gap analysis</div>'
      + '<table class="kv">'
      + '<tr><td>Target</td><td>' + M(H.target) + 'M</td></tr>'
      + '<tr><td>Awarded</td><td>' + M(H.awardedNet) + 'M</td></tr>'
      + '<tr class="hl"><td>Gap to target</td><td>' + M(H.gapToTarget) + 'M</td></tr>'
      + '<tr><td>Gap after floor lands</td><td>' + M(H.gapToTargetAfterFloor) + 'M</td></tr>'
      + '<tr><td>Pipeline coverage of gap</td><td>'
      + (H.coverage == null ? '—' : (H.coverage).toFixed(2) + '×') + '</td></tr>'
      + '</table>'
      + '<p class="cap">Coverage is total pipeline divided by the remaining gap.</p>'
      + '</div></div>'

      + '<div class="panel"><div class="ptitle">Pipeline by quarter</div>'
      + table([
        { label: 'Quarter', key: 'quarter' },
        { label: 'Awarded', align: 'r', html: r => M(r.awarded) },
        { label: 'Floor', align: 'r', html: r => M(r.Floor) },
        { label: 'Forecast', align: 'r', html: r => M(r.Forecast) },
        { label: 'Upside', align: 'r', html: r => M(r.Upside) },
        { label: 'Open', align: 'r', html: r => M(r.Open) },
        { label: 'Pipeline', align: 'r', html: r => '<b>' + M(r.pipeline) + '</b>' }
      ], m.quarterView)
      + '</div></section>';
  };

  views.awarded = function (m) {
    const H = m.headline;
    const R = m.retention;
    const tiers = m.tiers.awardedAll;
    const svc = {};
    m.rows.awarded.forEach(r => { svc[r.service] = (svc[r.service] || 0) + r.net; });
    const svcRows = Object.keys(svc).filter(k => svc[k])
      .map(k => ({ label: k, value: svc[k], color: SVC_COLOR[k] || '#999',
                   note: pct(svc[k] / H.awardedNet) }))
      .sort((a, b) => b.value - a.value);

    return '<section class="view">'
      + '<div class="vhead"><h2>Awarded deals</h2>'
      + '<p>' + M(H.awardedNet) + 'M net across ' + H.awardedDeals
      + ' deals — by account tier and service line.</p></div>'

      + '<div class="tiles">'
      + tile({ label: 'Awarded YTD', value: M(H.awardedNet), unit: 'M', accent: true,
               sub: H.awardedDeals + ' deals · ' + M(H.awardedGross) + 'M gross' })
      + tile({ label: 'H1', value: M(H.h1Awarded), unit: 'M', sub: H.h1Deals + ' deals' })
      + tile({ label: 'H2 to date', value: M(H.h2Awarded), unit: 'M', sub: H.h2Deals + ' deals' })
      + tile({
        label: 'Renewal retention',
        value: R.rate == null ? '—' : pct(R.rate, 1),
        sub: R.retained + ' of ' + R.total + ' renewals retained'
           + (R.lost ? ' · ' + M(R.lostValue) + 'M lost' : '')
      })
      + '</div>'

      + '<div class="cols2">'
      + '<div class="panel"><div class="ptitle">By account tier</div>'
      + barList(tiers.map(t => ({
        label: t.tier, value: t.net, color: TIER_COLOR[t.tier],
        note: t.deals + ' deals · ' + pct(t.share)
      })))
      + '<div class="tiernotes">' + tiers.map(t =>
        '<div class="tn"><b>' + esc(t.tier) + '</b> ' + t.topAccounts.slice(0, 4).map(a =>
          esc(a.account.slice(0, 28)) + ' ' + M1(a.net)).join(' · ') + '</div>').join('')
      + '</div></div>'
      + '<div class="panel"><div class="ptitle">By service line</div>'
      + barList(svcRows) + '</div>'
      + '</div>'

      + '<div class="panel"><div class="ptitle">Renewal book</div>'
      + '<div class="tiles sm">'
      + tile({ label: 'Retained (awarded)', value: M(R.retainedValue), unit: 'M', sub: R.retained + ' opportunities' })
      + tile({ label: 'Lost', value: M(R.lostValue), unit: 'M', sub: R.lost + ' opportunit' + (R.lost === 1 ? 'y' : 'ies') })
      + tile({ label: 'Renewal pipeline', value: M(R.pipelineValue), unit: 'M', sub: R.pipelineDeals + ' opportunities' })
      + tile({ label: 'of which committed', value: M(R.pipelineCommitted), unit: 'M', sub: 'floor + forecast' })
      + '</div>'
      + (R.lostDeals.length ? '<div class="ptitle sub">Renewals lost</div>' + table([
        { label: 'Account', key: 'account' },
        { label: 'Opportunity', key: 'opportunity' },
        { label: 'Net M', align: 'r', html: r => M(r.net) }
      ], R.lostDeals) : '')
      + '</div>'

      + '<div class="panel"><div class="ptitle">All awarded opportunities</div>'
      + table([
        { label: 'Account', key: 'account' },
        { label: 'Opportunity', key: 'opportunity' },
        { label: 'Service', html: r => esc(r.primaryService) },
        { label: 'Tier', html: r => tierPill(r.tier) },
        { label: 'Q', key: 'quarter' },
        { label: 'Type', key: 'newRenew' },
        { label: 'Net M', align: 'r', html: r => '<b>' + M(r.net) + '</b>' }
      ], m.opps.awarded, {
        foot: ['TOTAL ' + m.opps.awarded.length + ' deals', '', '', '', '', '',
               '<b>' + M(H.awardedNet) + '</b>']
      })
      + '</div></section>';
  };

  views.mix = function (m) {
    const which = state.filters.mixScope || 'awardedAll';
    const mix = m.mix[which];
    const label = { awardedAll: 'Awarded YTD', awardedH1: 'Awarded H1',
                    awardedH2: 'Awarded H2', pipeline: 'Pipeline', committed: 'Committed pipeline' };
    const total = mix[0].net + mix[1].net;

    return '<section class="view">'
      + '<div class="vhead"><h2>New vs renewal mix</h2>'
      + '<p>Where the book comes from — net new business against renewed contracts.</p></div>'
      + '<div class="segbar">' + Object.keys(label).map(k =>
        '<button class="segbtn' + (k === which ? ' on' : '') + '" data-mixscope="' + k + '">'
        + esc(label[k]) + '</button>').join('') + '</div>'

      + '<div class="panel">'
      + stackBar([
        { label: 'New', value: mix[0].net, color: '#222222' },
        { label: 'Renewal', value: mix[1].net, color: CAT_COLOR.Floor }
      ], total)
      + legend([
        { label: 'New ' + pct(mix[0].share) + ' · ' + mix[0].deals + ' deals', color: '#222222', value: mix[0].net },
        { label: 'Renewal ' + pct(mix[1].share) + ' · ' + mix[1].deals + ' deals', color: CAT_COLOR.Floor, value: mix[1].net }
      ])
      + '</div>'

      + '<div class="cols2">' + mix.map(x =>
        '<div class="panel"><div class="ptitle">' + esc(x.type) + ' — ' + M(x.net)
        + 'M · ' + pct(x.share) + ' · ' + x.deals + ' deals</div>'
        + table([
          { label: 'Account', html: r => esc(r.account.slice(0, 34)) },
          { label: 'Opportunity', html: r => esc(r.opportunity.slice(0, 44)) },
          { label: 'Net M', align: 'r', html: r => M(r.net) }
        ], x.top) + '</div>').join('') + '</div>'
      + '</section>';
  };

  views.forecast = function (m) {
    const H = m.headline;
    const tiers = m.tiers.committed;
    const sm = m.serviceMatrix;
    const foot = ['TOTAL',
      '<b>' + M(H.byCat.Floor.net) + '</b>',
      '<b>' + M(H.byCat.Forecast.net) + '</b>',
      '<b>' + M(H.byCat.Upside.net) + '</b>',
      '<b>' + M(H.byCat.Open.net) + '</b>',
      '<b>' + M(H.pipeNet) + '</b>',
      '<b>' + H.pipeDeals + '</b>'];

    return '<section class="view">'
      + '<div class="vhead"><h2>Forecast</h2>'
      + '<p>Committed book (floor + forecast) by tier, and the full pipeline split by '
      + 'confidence band. Pipeline is limited to deals closing by ' + esc(state.config.fyEnd) + '.</p></div>'

      + '<div class="tiles">'
      + tile({ label: 'Committed', value: M(H.committedNet), unit: 'M', accent: true,
               sub: H.committedDeals + ' deals · floor + forecast' })
      + tile({ label: 'Floor', value: M(H.byCat.Floor.net), unit: 'M', sub: H.byCat.Floor.deals + ' deals' })
      + tile({ label: 'Forecast', value: M(H.byCat.Forecast.net), unit: 'M', sub: H.byCat.Forecast.deals + ' deals' })
      + tile({ label: 'Upside', value: M(H.byCat.Upside.net), unit: 'M', sub: H.byCat.Upside.deals + ' deals' })
      + tile({ label: 'Open', value: M(H.byCat.Open.net), unit: 'M', sub: H.byCat.Open.deals + ' deals' })
      + '</div>'

      + '<div class="panel"><div class="ptitle">Committed by account tier</div>'
      + barList(tiers.map(t => ({
        label: t.tier, value: t.net, color: TIER_COLOR[t.tier],
        note: t.deals + ' deals · ' + pct(t.share)
      })))
      + (tiers.some(t => t.tier === 'Unassigned')
        ? '<p class="cap warn">Some committed value sits in <b>Unassigned</b> — map those '
          + 'accounts in Settings for a clean tier split.</p>' : '')
      + '</div>'

      + '<div class="panel"><div class="ptitle">Pipeline by service and confidence band</div>'
      + table([
        { label: 'Service', key: 'service' },
        { label: 'Floor', align: 'r', html: r => M(r.Floor) },
        { label: 'Forecast', align: 'r', html: r => M(r.Forecast) },
        { label: 'Upside', align: 'r', html: r => M(r.Upside) },
        { label: 'Open', align: 'r', html: r => M(r.Open) },
        { label: 'Total pipeline', align: 'r', html: r => '<b>' + M(r.pipeline) + '</b>' },
        { label: 'Deals', align: 'r', key: 'deals' }
      ], sm, { foot })
      + '<div class="stackrows">' + sm.map(r =>
        '<div class="srow"><div class="slabel">' + esc(r.service) + '</div>'
        + stackBar(QBR.CATEGORIES.map(c => ({ label: c, value: r[c], color: CAT_COLOR[c] })),
                   r.pipeline, { max: Math.max.apply(null, sm.map(x => x.pipeline)) })
        + '</div>').join('') + '</div>'
      + legend(QBR.CATEGORIES.map(c => ({ label: c, color: CAT_COLOR[c] })))
      + '</div></section>';
  };

  views.scorecard = function (m) {
    const sm = m.serviceMatrix.slice().sort((a, b) => b.committed - a.committed);
    const max = Math.max.apply(null, sm.map(r => r.committed).concat([1]));
    const totalCommitted = QBR.sum(sm, r => r.committed);

    return '<section class="view">'
      + '<div class="vhead"><h2>Services scorecard</h2>'
      + '<p>Committed book by service — signed to date plus floor and forecast pipeline. '
      + 'Total committed book ' + M(totalCommitted) + 'M.</p></div>'
      + '<div class="panel">'
      + '<div class="stackrows big">' + sm.map(r =>
        '<div class="srow"><div class="slabel">' + esc(r.service)
        + '<em>' + M(r.committed) + 'M</em></div>'
        + stackBar([
          { label: 'Signed', value: r.signed, color: '#222222' },
          { label: 'Floor', value: r.Floor, color: CAT_COLOR.Floor },
          { label: 'Forecast', value: r.Forecast, color: CAT_COLOR.Forecast }
        ], r.committed, { max })
        + '</div>').join('') + '</div>'
      + legend([
        { label: 'Signed (YTD)', color: '#222222' },
        { label: 'Floor', color: CAT_COLOR.Floor },
        { label: 'Forecast', color: CAT_COLOR.Forecast }
      ])
      + '</div>'
      + '<div class="panel">'
      + table([
        { label: 'Service', key: 'service' },
        { label: 'Signed', align: 'r', html: r => M(r.signed) },
        { label: 'Floor', align: 'r', html: r => M(r.Floor) },
        { label: 'Forecast', align: 'r', html: r => M(r.Forecast) },
        { label: 'Committed', align: 'r', html: r => '<b>' + M(r.committed) + '</b>' },
        { label: 'Upside', align: 'r', html: r => M(r.Upside) },
        { label: 'Open', align: 'r', html: r => M(r.Open) },
        { label: 'Signed deals', align: 'r', key: 'signedDeals' },
        { label: 'Pipeline deals', align: 'r', key: 'deals' }
      ], sm, { foot: ['TOTAL', '', '', '', '<b>' + M(totalCommitted) + '</b>', '', '', '', ''] })
      + '</div></section>';
  };

  views.top = function (m) {
    const n = state.filters.topN || 30;
    const opps = m.opps.pipeline.slice(0, n);
    const tot = QBR.sum(opps, o => o.net);
    const committed = QBR.sum(opps.filter(o => o.category === 'Floor' || o.category === 'Forecast'), o => o.net);

    return '<section class="view">'
      + '<div class="vhead"><h2>Top opportunities</h2>'
      + '<p>The ' + n + ' largest opportunities closing by ' + esc(state.config.fyEnd)
      + ' — ' + M(tot) + 'M, ' + pct(tot / m.headline.pipeNet) + ' of the '
      + M(m.headline.pipeNet) + 'M pipeline. ' + M(committed) + 'M of it is committed.</p></div>'
      + '<div class="segbar">' + [10, 20, 30, 50].map(k =>
        '<button class="segbtn' + (k === n ? ' on' : '') + '" data-topn="' + k + '">Top '
        + k + '</button>').join('') + '</div>'
      + '<div class="panel">'
      + table([
        { label: '#', align: 'r', html: r => String(r._i) },
        { label: 'Account', html: r => esc(r.account) },
        { label: 'Opportunity', html: r => esc(r.opportunity) },
        { label: 'Service', html: r => esc(r.serviceList.join(' + ')) },
        { label: 'Tier', html: r => tierPill(r.tier) },
        { label: 'Q', key: 'quarter' },
        { label: 'Stage', html: r => esc(shortStage(r.stage)) },
        { label: 'Band', html: r => catPill(r.category) },
        { label: 'Net M', align: 'r', html: r => '<b>' + M(r.net) + '</b>' }
      ], opps.map((o, i) => Object.assign({ _i: i + 1 }, o)),
         { foot: ['', 'TOTAL', '', '', '', '', '', '', '<b>' + M(tot) + '</b>'] })
      + '</div></section>';
  };

  views.services = function (m) {
    const keys = Object.keys(m.committedByService);
    if (!keys.length) return '<section class="view"><p class="empty">No committed pipeline.</p></section>';
    const active = (state.serviceTab && keys.indexOf(state.serviceTab) >= 0) ? state.serviceTab : keys[0];
    const c = m.committedByService[active];

    return '<section class="view">'
      + '<div class="vhead"><h2>Committed pipeline by service</h2>'
      + '<p>Floor and forecast opportunities per service line, ranked by net value.</p></div>'
      + '<div class="segbar">' + keys.map(k =>
        '<button class="segbtn' + (k === active ? ' on' : '') + '" data-svc="' + esc(k) + '">'
        + esc(k) + ' <em>' + M1(m.committedByService[k].total) + 'M</em></button>').join('') + '</div>'
      + '<div class="panel">'
      + '<div class="ptitle">' + esc(active) + ' — ' + M(c.total) + 'M · ' + c.opps.length
      + ' opportunities (' + c.floorCount + ' floor / ' + c.forecastCount + ' forecast)</div>'
      + table([
        { label: 'Customer', html: r => esc(r.account) },
        { label: 'Opportunity', html: r => esc(r.opportunity) },
        { label: 'Owner', html: r => esc(r.am) },
        { label: 'Q', key: 'quarter' },
        { label: 'Stage', html: r => esc(shortStage(r.stage)) },
        { label: 'Band', html: r => catPill(r.category) },
        { label: 'Net M', align: 'r', html: r => '<b>' + M(r.services[active] || r.net) + '</b>' }
      ], c.opps, { foot: ['TOTAL COMMITTED', '', '', '', '', '', '<b>' + M(c.total) + '</b>'] })
      + '<p class="cap">Value shown is this service\'s share of each opportunity; an '
      + 'opportunity spanning several services appears in each with its own portion.</p>'
      + '</div></section>';
  };

  views.winloss = function (m) {
    if (!m.hasLost) {
      return '<section class="view"><div class="vhead"><h2>Win / loss</h2></div>'
        + '<p class="empty">Add your <b>Lost Deals</b> workbook to unlock win rate, '
        + 'loss reasons and competitor analysis.</p></section>';
    }
    const W = m.winLoss;
    return '<section class="view">'
      + '<div class="vhead"><h2>Win / loss</h2>'
      + '<p>Awarded against lost, scoped to Digital Services so like is compared with like.</p></div>'
      + '<div class="tiles">'
      + tile({ label: 'Win rate (by value)', value: W.winRateValue == null ? '—' : pct(W.winRateValue, 1), accent: true,
               sub: M(W.wonValue) + 'M won vs ' + M(W.lostValue) + 'M lost' })
      + tile({ label: 'Win rate (by count)', value: W.winRateCount == null ? '—' : pct(W.winRateCount, 1),
               sub: W.won + ' won vs ' + W.lost + ' lost' })
      + tile({ label: 'Value lost', value: M(W.lostValue), unit: 'M', sub: W.lost + ' opportunities' })
      + tile({ label: 'Out of DS scope', value: M(W.outOfScope.value), unit: 'M',
               sub: W.outOfScope.deals + ' deals in other BUs — excluded' })
      + '</div>'
      + '<div class="cols2">'
      + '<div class="panel"><div class="ptitle">Why we lost</div>'
      + barList(W.byReason.map(r => ({ label: r.key, value: r.net, note: r.count + ' deals' })))
      + '</div>'
      + '<div class="panel"><div class="ptitle">Lost to</div>'
      + barList(W.byWinner.slice(0, 10).map(r => ({ label: r.key, value: r.net, note: r.count + ' deals', color: '#8A8A8A' })))
      + '</div></div>'
      + '<div class="cols2">'
      + '<div class="panel"><div class="ptitle">By service</div>'
      + barList(W.byService.map(r => ({ label: r.key, value: r.net, color: SVC_COLOR[r.key] || '#999', note: r.count + ' deals' })))
      + '</div>'
      + '<div class="panel"><div class="ptitle">By tier</div>'
      + barList(W.byTier.map(r => ({ label: r.key, value: r.net, color: TIER_COLOR[r.key] || '#999', note: r.count + ' deals' })))
      + '</div></div>'
      + '<div class="panel"><div class="ptitle">Lost opportunities</div>'
      + table([
        { label: 'Account', html: r => esc(r.account) },
        { label: 'Opportunity', html: r => esc(r.opportunity) },
        { label: 'Q', key: 'quarter' },
        { label: 'Type', key: 'newRenew' },
        { label: 'Net M', align: 'r', html: r => M(r.net) }
      ], W.rows)
      + '</div></section>';
  };

  views.movement = function (m) {
    if (!state.cmp) {
      return '<section class="view"><div class="vhead"><h2>Movement</h2></div>'
        + '<p class="empty">Drop <b>last week\'s</b> pipeline and awarded workbooks into the '
        + '“previous week” slot to see what changed — deals added, lost, re-banded or re-valued.'
        + '<br><br><button class="btn" id="addPrev">Add previous week\'s files</button></p></section>';
    }
    const C = state.cmp;
    const h = C.headline;
    const rows = [
      { label: 'Awarded', k: 'awardedNet' },
      { label: 'Pipeline', k: 'pipeNet' },
      { label: 'Committed', k: 'committedNet' },
      { label: 'Floor case', k: 'floorCase' },
      { label: 'Forecast case', k: 'forecastCase' }
    ];

    function oppTable(list, kind) {
      return table([
        { label: 'Account', html: r => esc((r.opp || r).account) },
        { label: 'Opportunity', html: r => esc((r.opp || r).opportunity) },
        { label: 'Band', html: r => catPill((r.opp || r).category) },
        { label: kind === 'moved' ? 'Change' : 'Net M', align: 'r',
          html: r => kind === 'moved'
            ? esc(r.from + ' → ' + r.to) + (r.fromStage !== r.toStage
                ? '<br><small>' + esc(shortStage(r.fromStage) + ' → ' + shortStage(r.toStage)) + '</small>' : '')
            : (kind === 'revalued' ? deltaSpan(r.delta) : M((r.opp || r).net)) }
      ], list);
    }

    return '<section class="view">'
      + '<div class="vhead"><h2>Movement since last week</h2>'
      + '<p>What changed between the two snapshots — the story to walk the room through.</p></div>'
      + '<div class="tiles">' + rows.map(r => {
        const e = h[r.k];
        return tile({
          label: r.label, value: sgn(e.delta), unit: 'M',
          accent: Math.abs(e.delta) > 5e6,
          sub: M(e.was) + 'M → ' + M(e.now) + 'M'
        });
      }).join('') + '</div>'

      + '<div class="panel"><div class="ptitle">Confidence bands</div>'
      + table([
        { label: 'Band', key: 'band' },
        { label: 'Was', align: 'r', html: r => M(r.was) },
        { label: 'Now', align: 'r', html: r => M(r.now) },
        { label: 'Change', align: 'r', html: r => deltaSpan(r.delta) }
      ], QBR.CATEGORIES.map(c => Object.assign({ band: c }, h.byCat[c])))
      + '</div>'

      + (C.newlyAwarded.length ? '<div class="panel"><div class="ptitle">Newly awarded — '
        + M(C.newlyAwardedValue) + 'M</div>' + oppTable(C.newlyAwarded, 'plain') + '</div>' : '')
      + (C.added.length ? '<div class="panel"><div class="ptitle">Added to pipeline — '
        + M(C.addedValue) + 'M</div>' + oppTable(C.added, 'plain') + '</div>' : '')
      + (C.removed.length ? '<div class="panel"><div class="ptitle">Gone from pipeline — '
        + M(C.removedValue) + 'M</div>' + oppTable(C.removed, 'plain') + '</div>' : '')
      + (C.moved.length ? '<div class="panel"><div class="ptitle">Re-banded or advanced ('
        + C.moved.length + ')</div>' + oppTable(C.moved, 'moved') + '</div>' : '')
      + (C.revalued.length ? '<div class="panel"><div class="ptitle">Re-valued ('
        + C.revalued.length + ')</div>' + oppTable(C.revalued, 'revalued') + '</div>' : '')
      + '<p class="cap">' + C.unchangedCount + ' opportunities unchanged.</p>'
      + '</section>';
  };

  views.explorer = function (m) {
    const f = state.filters;
    const rows = m.opps.pipeline.concat(m.opps.awarded.map(o =>
      Object.assign({}, o, { category: 'Awarded' })));

    const filtered = rows.filter(o =>
      (!f.am || o.am === f.am)
      && (!f.tier || o.tier === f.tier)
      && (!f.cat || o.category === f.cat)
      && (!f.svc || o.serviceList.indexOf(f.svc) >= 0)
      && (!f.q || o.quarter === f.q)
      && (!f.sector || o.sector === f.sector)
      && (!f.text || (o.account + ' ' + o.opportunity).toLowerCase()
            .indexOf(f.text.toLowerCase()) >= 0));

    const tot = QBR.sum(filtered, o => o.net);

    function sel(key, label, options) {
      return '<label class="fl">' + esc(label)
        + '<select data-filter="' + key + '"><option value="">All</option>'
        + options.map(o => '<option value="' + esc(o) + '"'
          + (f[key] === o ? ' selected' : '') + '>' + esc(o) + '</option>').join('')
        + '</select></label>';
    }

    return '<section class="view">'
      + '<div class="vhead"><h2>Explorer</h2>'
      + '<p>Every opportunity, filterable. ' + filtered.length + ' shown · ' + M(tot) + 'M net.</p></div>'
      + '<div class="filters">'
      + '<label class="fl">Search<input type="search" data-filter="text" placeholder="account or deal"'
      + ' value="' + esc(f.text || '') + '"></label>'
      + sel('am', 'Owner', m.dims.ams)
      + sel('tier', 'Tier', m.dims.tiers)
      + sel('cat', 'Band', QBR.CATEGORIES.concat(['Awarded']))
      + sel('svc', 'Service', m.dims.services)
      + sel('q', 'Quarter', m.dims.quarters)
      + sel('sector', 'Sector', m.dims.sectors)
      + '<button class="btn ghost" id="clearFilters">Clear</button>'
      + '</div>'
      + '<div class="panel">'
      + table([
        { label: 'Account', html: r => esc(r.account) },
        { label: 'Opportunity', html: r => esc(r.opportunity) },
        { label: 'Service', html: r => esc(r.serviceList.join(' + ')) },
        { label: 'Owner', html: r => esc(r.am) },
        { label: 'Tier', html: r => tierPill(r.tier) },
        { label: 'Sector', html: r => esc(r.sector) },
        { label: 'Q', key: 'quarter' },
        { label: 'Stage', html: r => esc(shortStage(r.stage)) },
        { label: 'Band', html: r => r.category === 'Awarded'
            ? '<span class="pill" style="background:#222;color:#fff">Awarded</span>' : catPill(r.category) },
        { label: 'Net M', align: 'r', html: r => '<b>' + M(r.net) + '</b>' }
      ], filtered.sort((a, b) => b.net - a.net),
         { foot: ['TOTAL', '', '', '', '', '', '', '', '', '<b>' + M(tot) + '</b>'] })
      + '</div>'

      + '<div class="cols2">'
      + '<div class="panel"><div class="ptitle">By account manager</div>'
      + table([
        { label: 'Owner', key: 'am' },
        { label: 'Awarded', align: 'r', html: r => M(r.awarded) },
        { label: 'Committed', align: 'r', html: r => M(r.committed) },
        { label: 'Book', align: 'r', html: r => '<b>' + M(r.book) + '</b>' },
        { label: 'Pipeline', align: 'r', html: r => M(r.pipeline) },
        { label: 'Deals', align: 'r', key: 'pipelineDeals' }
      ], m.amView) + '</div>'
      + '<div class="panel"><div class="ptitle">Stage funnel</div>'
      + barList(m.stageFunnel.map(s => ({
        label: shortStage(s.stage) + ' ' + s.stage.replace(/^[^:]*:\s*/, ''),
        value: s.net, note: s.deals + ' deals'
      }))) + '</div>'
      + '</div>'

      + '<div class="panel"><div class="ptitle">Top accounts</div>'
      + table([
        { label: 'Account', key: 'account' },
        { label: 'Tier', html: r => tierPill(r.tier) },
        { label: 'Owner', key: 'am' },
        { label: 'Sector', key: 'sector' },
        { label: 'Awarded', align: 'r', html: r => M(r.awarded) },
        { label: 'Committed', align: 'r', html: r => M(r.committed) },
        { label: 'Pipeline', align: 'r', html: r => M(r.pipeline) },
        { label: 'Book', align: 'r', html: r => '<b>' + M(r.book) + '</b>' }
      ], m.accountView.slice(0, 40))
      + '</div></section>';
  };

  views.settings = function (m) {
    const c = state.config;
    const un = m.unresolvedDetail;

    return '<section class="view">'
      + '<div class="vhead"><h2>Settings &amp; data health</h2>'
      + '<p>Tiers come from your approved-accounts workbook automatically. Only the target '
      + 'and financial year are set by hand, and they are saved in this browser.</p></div>'

      + '<div class="panel"><div class="ptitle">Targets and scope</div>'
      + '<div class="form">'
      + '<label>Organisation / team name'
      + '<input type="text" id="cfgBrand" value="' + esc(c.brand) + '"></label>'
      + '<label>Sub-heading'
      + '<input type="text" id="cfgBrandLine" value="' + esc(c.brandLine) + '"></label>'
      + '<label>Currency'
      + '<input type="text" id="cfgCurrency" value="' + esc(c.currency) + '"></label>'
      + '<label>Annual target (' + esc(c.currency) + ')'
      + '<input type="number" id="cfgTarget" step="1000000" value="' + c.target + '"></label>'
      + '<label>Financial year ends'
      + '<input type="date" id="cfgFyEnd" value="' + esc(c.fyEnd) + '"></label>'
      + '<label>H1 quarters'
      + '<select id="cfgH1"><option value="Q1,Q2"' + (c.h1Quarters.join(',') === 'Q1,Q2' ? ' selected' : '') + '>Q1 + Q2</option>'
      + '<option value="Q1,Q2,Q3"' + (c.h1Quarters.join(',') === 'Q1,Q2,Q3' ? ' selected' : '') + '>Q1 + Q2 + Q3</option></select></label>'
      + '<label class="chk"><input type="checkbox" id="cfgFold"' + (c.foldAlliance ? ' checked' : '') + '>'
      + ' Count alliance/partner accounts as Emerging</label>'
      + '</div>'
      + '<p class="cap">Partner / alliance accounts are counted as Emerging by default. '
      + 'Turn this off to report Alliance as its own tier.</p>'
      + '</div>'

      + '<div class="panel"><div class="ptitle">How tiers are decided</div>'
      + '<p class="cap">Tiers come straight from the approved-accounts workbook: '
      + '<b>Key</b> where its Key column says Yes, <b>Attack</b> where its Attack column says '
      + 'Yes, and everything else <b>Emerging</b>. Nothing to fill in.</p>'
      + '<div class="form"><label>Accounts absent from that workbook count as'
      + '<select id="cfgUnmatched">'
      + ['Emerging', 'Attack', 'Key', 'Unassigned'].map(t =>
        '<option value="' + t + '"' + ((c.unmatchedTier || 'Emerging') === t ? ' selected' : '')
        + '>' + t + '</option>').join('')
      + '</select></label></div>'
      + '</div>'

      + '<div class="panel"><div class="ptitle">Accounts not in the workbook ('
      + un.length + ')</div>'
      + (un.length === 0
        ? '<p class="ok">Every account was found in the approved-accounts workbook.</p>'
        : '<p class="cap">Counted as <b>' + esc(c.unmatchedTier || 'Emerging') + '</b> by the rule '
          + 'above — no action needed. Listed here only so nothing large is misfiled: set a tier '
          + 'if one of these should really be Key or Attack. Hints are name-similarity guesses, '
          + 'so check before accepting.</p>'
          + table([
            { label: 'Account', html: r => esc(r.account) },
            { label: 'Net M', align: 'r', html: r => '<b>' + M(r.net) + '</b>' },
            { label: 'Counts as', html: r => tierPill(
                state.config.tierOverrides[r.account] || c.unmatchedTier || 'Emerging') },
            { label: 'Similar names in workbook', html: r => r.suggestions.length
                ? r.suggestions.map(s => '<span class="hint">' + Math.round(s.score * 100) + '% '
                    + esc(s.account.long) + ' <i>' + esc(s.account.tier) + '</i></span>').join(' ')
                : '<span class="muted">no close match</span>' },
            { label: 'Override', html: r =>
                '<select data-tierfor="' + esc(r.account) + '">'
                + ['', 'Key', 'Attack', 'Emerging', 'Alliance'].map(t =>
                  '<option value="' + t + '"'
                  + ((state.config.tierOverrides[r.account] || '') === t ? ' selected' : '')
                  + '>' + (t || '— use the rule —') + '</option>').join('')
                + '</select>' }
          ], un))
      + '</div>'

      + '<div class="panel"><div class="ptitle">Tier overrides in force</div>'
      + (Object.keys(c.tierOverrides).length === 0
        ? '<p class="cap">None. Overrides take precedence over the account master.</p>'
        : table([
          { label: 'Account', html: r => esc(r.k) },
          { label: 'Forced tier', html: r => tierPill(r.v) },
          { label: '', html: r => '<button class="btn ghost sm" data-rmtier="' + esc(r.k) + '">remove</button>' }
        ], Object.keys(c.tierOverrides).map(k => ({ k, v: c.tierOverrides[k] }))))
      + '<p class="cap">Use an override where the accounts workbook disagrees with how you '
      + 'report an account. An override always wins over the workbook and over the rule for '
      + 'absent accounts.</p>'
      + '</div>'

      + '<div class="panel"><div class="ptitle">Data health</div>'
      + (m.warnings.length === 0 ? '<p class="ok">No issues found.</p>'
        : m.warnings.map((w, i) =>
          '<details class="warn-' + w.level + '"><summary>' + esc(w.msg) + '</summary>'
          + '<ul>' + w.detail.slice(0, 60).map(d => '<li>' + esc(d) + '</li>').join('')
          + (w.detail.length > 60 ? '<li>… ' + (w.detail.length - 60) + ' more</li>' : '')
          + '</ul></details>').join(''))
      + '</div>'

      + '<div class="panel"><div class="ptitle">Loaded sheets</div>'
      + table([
        { label: 'Used', html: r => r.used ? '<b>yes</b>' : 'no' },
        { label: 'File', key: 'file' },
        { label: 'Sheet', key: 'sheet' },
        { label: 'Detected as', key: 'kind' },
        { label: 'Rows', align: 'r', key: 'rows' },
        { label: 'Schema score', align: 'r', key: 'score' },
        { label: 'Note', html: r => esc(r.warn || r.msg || '') }
      ], state.log.filter(l => l.sheet || l.msg))
      + '<p class="cap">When a workbook holds several candidate sheets the one with the most '
      + 'complete schema wins — not the largest.</p>'
      + '</div>'

      + '<div class="panel"><div class="ptitle">Backup / transfer settings</div>'
      + '<p class="cap">Settings live in this browser. Copy this text somewhere safe, or paste it '
      + 'into the app on another machine to carry your target and tier mappings across.</p>'
      + '<textarea id="cfgJson" rows="4" spellcheck="false" style="width:100%;font:12px var(--mono);'
      + 'border:1px solid var(--rule);border-radius:5px;padding:8px">'
      + esc(JSON.stringify(c)) + '</textarea>'
      + '<div style="margin-top:8px"><button class="btn ghost" id="applyJson">Apply pasted settings</button></div>'
      + '</div>'

      + '<div class="panel"><div class="ptitle">Reset</div>'
      + '<button class="btn ghost" id="resetCfg">Reset all settings</button> '
      + '<button class="btn ghost" id="reloadFiles">Load different files</button>'
      + '</div></section>';
  };

  /* ------------------------------------------------------------- shell --- */

  const TABS = [
    ['overview', 'Overview'], ['awarded', 'Awarded'], ['mix', 'Deal mix'],
    ['forecast', 'Forecast'], ['scorecard', 'Scorecard'], ['top', 'Top deals'],
    ['services', 'By service'], ['winloss', 'Win / loss'], ['movement', 'Movement'],
    ['explorer', 'Explorer'], ['settings', 'Settings']
  ];

  function render() {
    if (!state.model) { renderDrop(); return; }
    const m = state.model;
    const warn = m.warnings.filter(w => w.level === 'warn').length;

    $('#app').innerHTML =
      '<header class="top">'
      + '<div class="brand"><b>' + esc(state.config.brand) + '</b><span>'
      + esc(state.config.brandLine) + '</span></div>'
      + '<nav class="tabs">' + TABS.map(t =>
        '<button class="tab' + (state.tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '">'
        + esc(t[1]) + (t[0] === 'settings' && warn ? ' <i class="dot"></i>' : '')
        + (t[0] === 'movement' && state.cmp ? ' <i class="dot ok"></i>' : '') + '</button>').join('')
      + '</nav>'
      + '<div class="acts">'
      + '<button class="btn" id="present">Present</button>'
      + '<button class="btn primary" id="export">Export PowerPoint</button>'
      + '</div></header>'
      + '<main id="main">' + (views[state.tab] || views.overview)(m) + '</main>'
      + '<footer class="foot">Built from ' + m.rows.awarded.length + ' awarded and '
      + m.rows.pipelineAll.length + ' pipeline rows'
      + (m.hasLost ? ' · ' + m.rows.lost.length + ' lost deals' : '')
      + (m.hasAccounts ? ' · ' + m.accounts.length + ' accounts in tier master' : '')
      + (state.asOf ? ' · as of ' + esc(state.asOf) : '') + '</footer>';

    wire();
  }

  // One labelled uploader per input. Each slot ingests on drop and reports what
  // it found, so a wrong file is obvious before the review is built.
  const SLOTS = [
    { kind: 'pipeline', label: 'Pipeline', hint: 'e.g. Pipeline YTD.xlsx', req: true,
      note: 'Open opportunities — floor, forecast, upside, open' },
    { kind: 'awarded', label: 'Awarded', hint: 'e.g. Awarded YTD.xlsx', req: true,
      note: 'Deals already won this year' },
    { kind: 'accounts', label: 'Approved accounts', hint: 'e.g. Approved_Accounts_Dashboard.xlsx',
      note: 'Supplies Key / Attack tiers automatically' },
    { kind: 'lost', label: 'Lost deals', hint: 'e.g. Lost Deals.xlsx',
      note: 'Unlocks win rate, loss reasons and competitors' }
  ];

  function slotCard(s) {
    const got = state.slots[s.kind];
    return '<div class="slot' + (got ? ' filled' : '') + (s.req ? ' req' : '')
      + '" data-slot="' + s.kind + '">'
      + '<input type="file" accept=".xlsx" data-slotinput="' + s.kind + '">'
      + '<div class="slot-head"><b>' + esc(s.label) + '</b>'
      + '<span class="slot-tag">' + (s.req ? 'required' : 'optional') + '</span></div>'
      + (got
        ? '<div class="slot-ok">✓ ' + esc(got.file) + '<br>'
          + '<small>sheet “' + esc(got.sheet) + '” · ' + got.rows + ' rows</small></div>'
        : '<div class="slot-empty"><b>Choose file</b> or drag here<br>'
          + '<small>' + esc(s.hint) + '</small></div>')
      + '<div class="slot-note">' + esc(s.note) + '</div>'
      + (got ? '<button class="slot-clear" data-clear="' + s.kind + '">remove</button>' : '')
      + '</div>';
  }

  function renderDrop() {
    const ready = state.slots.pipeline && state.slots.awarded;
    $('#app').innerHTML =
      '<div class="landing">'
      + '<div class="brand big"><b>' + esc(state.config.brand) + '</b><span>'
      + esc(state.config.brandLine) + '</span></div>'
      + '<h1>Load this week\'s workbooks</h1>'
      + '<p class="lead">The whole review is rebuilt from the raw extracts. Nothing leaves this '
      + 'computer — the files are read in the browser.</p>'
      + '<div class="slots">' + SLOTS.map(slotCard).join('') + '</div>'
      + '<div class="go">'
      + '<button class="btn primary big" id="build"' + (ready ? '' : ' disabled') + '>'
      + (ready ? 'Open the review' : 'Add pipeline and awarded to continue') + '</button>'
      + '</div>'
      + '<p class="tiny">Sheets are identified by their column headings, not file names — if a '
      + 'file goes into the wrong slot it is still filed correctly. Extra sheets are ignored.</p>'
      + '<div id="status"></div></div>';

    document.querySelectorAll('[data-slotinput]').forEach(inp =>
      inp.addEventListener('change', () => {
        if (inp.files && inp.files[0]) loadSlot(inp.files[0], inp.dataset.slotinput);
      }));

    document.querySelectorAll('[data-slot]').forEach(card => {
      ['dragenter', 'dragover'].forEach(e => card.addEventListener(e, ev => {
        ev.preventDefault(); card.classList.add('over');
      }));
      ['dragleave', 'drop'].forEach(e => card.addEventListener(e, ev => {
        ev.preventDefault(); card.classList.remove('over');
      }));
      card.addEventListener('drop', ev => {
        const fs = ev.dataTransfer.files;
        if (!fs || !fs.length) return;
        // Dropping several files onto one slot still works — each is routed by
        // what it actually contains.
        Array.from(fs).forEach((f, i) => loadSlot(f, i === 0 ? card.dataset.slot : null));
      });
    });

    document.querySelectorAll('[data-clear]').forEach(b =>
      b.addEventListener('click', ev => {
        ev.preventDefault(); ev.stopPropagation();
        delete state.slots[b.dataset.clear];
        renderDrop();
      }));

    const go = $('#build');
    if (go) go.addEventListener('click', buildFromSlots);
  }

  // Read one file and file it under whichever kind it really is.
  async function loadSlot(file, expectedKind) {
    const st = $('#status');
    if (st) st.innerHTML = '<p class="working">Reading ' + esc(file.name) + '…</p>';
    let res;
    try {
      res = await QBR.ingestFiles([file]);
    } catch (e) {
      if (st) st.innerHTML = '<p class="err">' + esc(file.name) + ': ' + esc(e.message) + '</p>';
      return;
    }
    const found = Object.keys(res.data).filter(k => res.data[k] && res.data[k].length);
    if (!found.length) {
      renderDrop();
      $('#status').innerHTML = '<p class="err">' + esc(file.name) + ' has no sheet that looks '
        + 'like a pipeline, awarded, accounts or lost-deals extract. '
        + esc((res.log[0] && res.log[0].msg) || '') + '</p>';
      return;
    }
    const notes = [];
    found.forEach(kind => {
      const chosen = res.chosen[kind];
      state.slots[kind] = {
        file: file.name, sheet: chosen.sheet, rows: chosen.rows, data: res.data[kind]
      };
      if (expectedKind && kind !== expectedKind && found.length === 1) {
        notes.push('That file is an <b>' + esc(kind) + '</b> extract, so it was filed there.');
      }
    });
    if (found.length > 1) {
      notes.push('That workbook covered ' + found.length + ' inputs at once: '
        + found.map(esc).join(', ') + '.');
    }
    renderDrop();
    if (notes.length) $('#status').innerHTML = '<p class="hintline">' + notes.join(' ') + '</p>';
  }

  function buildFromSlots() {
    state.data = {
      pipeline: state.slots.pipeline ? state.slots.pipeline.data : null,
      awarded: state.slots.awarded ? state.slots.awarded.data : null,
      accounts: state.slots.accounts ? state.slots.accounts.data : null,
      lost: state.slots.lost ? state.slots.lost.data : null
    };
    state.log = Object.keys(state.slots).map(k => ({
      file: state.slots[k].file, sheet: state.slots[k].sheet, kind: k,
      rows: state.slots[k].rows, used: true, score: '—'
    }));
    state.asOf = new Date().toISOString().slice(0, 10);
    rebuild();
    state.tab = 'overview';
    render();
  }

  // Only used for the previous-week comparison now; the landing page uses slots.
  async function handleFiles(files, asPrevious) {
    if (!files || !files.length) return;
    const st = $('#status');
    if (st) st.innerHTML = '<p class="working">Reading ' + files.length + ' file(s)…</p>';
    try {
      const res = await QBR.ingestFiles(Array.from(files));
      if (asPrevious) {
        if (!res.data.pipeline && !res.data.awarded) {
          alert('Those files contain no pipeline or awarded sheet.');
          return;
        }
        state.prevData = {
          pipeline: res.data.pipeline || state.data.pipeline,
          awarded: res.data.awarded || state.data.awarded,
          accounts: res.data.accounts || state.data.accounts,
          lost: res.data.lost || state.data.lost
        };
        state.prevLog = res.log;
        rebuild();
        state.tab = 'movement';
        render();
        return;
      }
      if (!res.data.pipeline && !res.data.awarded) {
        if (st) st.innerHTML = '<p class="err">No pipeline or awarded sheet found. '
          + res.log.map(l => esc(l.file) + ': ' + esc(l.msg || l.kind)).join('<br>') + '</p>';
        return;
      }
      state.data = res.data;
      state.log = res.log;
      state.asOf = new Date().toISOString().slice(0, 10);
      rebuild();
      state.tab = 'overview';
      render();
    } catch (e) {
      if (st) st.innerHTML = '<p class="err">' + esc(e.message) + '</p>';
    }
  }

  function pickFiles(asPrevious) {
    const i = document.createElement('input');
    i.type = 'file'; i.multiple = true; i.accept = '.xlsx';
    i.addEventListener('change', () => handleFiles(i.files, asPrevious));
    i.click();
  }

  /* -------------------------------------------------------------- wiring -- */

  function wire() {
    document.querySelectorAll('[data-tab]').forEach(b =>
      b.addEventListener('click', () => { state.tab = b.dataset.tab; render(); }));
    document.querySelectorAll('[data-svc]').forEach(b =>
      b.addEventListener('click', () => { state.serviceTab = b.dataset.svc; render(); }));
    document.querySelectorAll('[data-topn]').forEach(b =>
      b.addEventListener('click', () => { state.filters.topN = +b.dataset.topn; render(); }));
    document.querySelectorAll('[data-mixscope]').forEach(b =>
      b.addEventListener('click', () => { state.filters.mixScope = b.dataset.mixscope; render(); }));

    document.querySelectorAll('[data-filter]').forEach(el => {
      const ev = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        state.filters[el.dataset.filter] = el.value;
        if (ev === 'input') {
          clearTimeout(el._t);
          el._t = setTimeout(() => { render(); focusFilter(el.dataset.filter); }, 250);
        } else render();
      });
    });

    const cf = $('#clearFilters');
    if (cf) cf.addEventListener('click', () => {
      ['text', 'am', 'tier', 'cat', 'svc', 'q', 'sector'].forEach(k => delete state.filters[k]);
      render();
    });

    const p = $('#present'); if (p) p.addEventListener('click', startPresent);
    const x = $('#export'); if (x) x.addEventListener('click', doExport);
    const ap = $('#addPrev'); if (ap) ap.addEventListener('click', () => pickFiles(true));
    const rl = $('#reloadFiles');
    if (rl) rl.addEventListener('click', () => { state.slots = {}; state.data = null; renderDrop(); });

    const t = $('#cfgTarget');
    if (t) t.addEventListener('change', () => {
      state.config.target = +t.value || 0; saveConfig(); rebuild(); render();
    });
    const fy = $('#cfgFyEnd');
    if (fy) fy.addEventListener('change', () => {
      state.config.fyEnd = fy.value; saveConfig(); rebuild(); render();
    });
    const h1 = $('#cfgH1');
    if (h1) h1.addEventListener('change', () => {
      state.config.h1Quarters = h1.value.split(','); saveConfig(); rebuild(); render();
    });
    const fold = $('#cfgFold');
    if (fold) fold.addEventListener('change', () => {
      state.config.foldAlliance = fold.checked; saveConfig(); rebuild(); render();
    });


    [['cfgBrand', 'brand'], ['cfgBrandLine', 'brandLine'], ['cfgCurrency', 'currency']]
      .forEach(([id, key]) => {
        const el = $('#' + id);
        if (el) el.addEventListener('change', () => {
          state.config[key] = el.value.trim() || QBR.DEFAULT_CONFIG[key];
          saveConfig(); rebuild(); render();
        });
      });

    const umt = $('#cfgUnmatched');
    if (umt) umt.addEventListener('change', () => {
      state.config.unmatchedTier = umt.value; saveConfig(); rebuild(); render();
    });
    document.querySelectorAll('[data-tierfor]').forEach(s =>
      s.addEventListener('change', () => {
        const k = s.dataset.tierfor;
        if (s.value) state.config.tierOverrides[k] = s.value;
        else delete state.config.tierOverrides[k];
        saveConfig(); rebuild(); render();
      }));
    document.querySelectorAll('[data-rmtier]').forEach(b =>
      b.addEventListener('click', () => {
        delete state.config.tierOverrides[b.dataset.rmtier];
        saveConfig(); rebuild(); render();
      }));

    const aj = $('#applyJson');
    if (aj) aj.addEventListener('click', () => {
      const ta = $('#cfgJson');
      let parsed;
      try { parsed = JSON.parse(ta.value); }
      catch (e) { alert('That is not valid settings text: ' + e.message); return; }
      if (!parsed || typeof parsed !== 'object') { alert('Settings must be an object.'); return; }
      state.config = Object.assign({}, QBR.DEFAULT_CONFIG, parsed);
      state.config.tierOverrides = state.config.tierOverrides || {};
      saveConfig(); rebuild(); render();
    });

    const rc = $('#resetCfg');
    if (rc) rc.addEventListener('click', () => {
      if (!confirm('Reset target, financial year and every tier override?')) return;
      state.config = Object.assign({}, QBR.DEFAULT_CONFIG, { tierOverrides: {} });
      saveConfig(); rebuild(); render();
    });
  }

  function focusFilter(key) {
    const el = document.querySelector('[data-filter="' + key + '"]');
    if (el) { el.focus(); if (el.setSelectionRange) {
      const n = el.value.length; el.setSelectionRange(n, n);
    } }
  }

  /* ------------------------------------------------------ presentation --- */

  function slideDeck(m) {
    return window.QBRSlides.build(m, state.config, state.cmp);
  }

  function startPresent() {
    state.presenting = true;
    state.slide = 0;
    const deck = slideDeck(state.model);
    const host = document.createElement('div');
    host.id = 'stage';
    host.innerHTML = '<div class="stage-inner"></div>'
      + '<div class="stage-bar"><button id="sPrev">‹</button>'
      + '<span id="sNum"></span><button id="sNext">›</button>'
      + '<button id="sExit">Exit</button></div>';
    document.body.appendChild(host);
    document.body.classList.add('presenting');

    function draw() {
      const s = deck[state.slide];
      host.querySelector('.stage-inner').innerHTML =
        '<article class="slide">' + s.html + '</article>';
      host.querySelector('#sNum').textContent = (state.slide + 1) + ' / ' + deck.length;
    }
    function go(d) {
      state.slide = Math.max(0, Math.min(deck.length - 1, state.slide + d));
      draw();
    }
    host.querySelector('#sPrev').onclick = () => go(-1);
    host.querySelector('#sNext').onclick = () => go(1);
    host.querySelector('#sExit').onclick = stop;

    function key(e) {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); go(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
      else if (e.key === 'Escape') stop();
      else if (e.key === 'Home') { state.slide = 0; draw(); }
      else if (e.key === 'End') { state.slide = deck.length - 1; draw(); }
    }
    function stop() {
      document.removeEventListener('keydown', key);
      host.remove();
      document.body.classList.remove('presenting');
      state.presenting = false;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
    document.addEventListener('keydown', key);
    draw();
    if (host.requestFullscreen) host.requestFullscreen().catch(() => {});
  }

  /* ------------------------------------------------------------- export -- */

  async function doExport() {
    const btn = $('#export');
    const old = btn.textContent;
    btn.textContent = 'Building…';
    btn.disabled = true;
    try {
      const blob = await window.QBRPptx.build(state.model, state.config, state.cmp);
      const name = 'Sales_Review_' + (state.asOf || new Date().toISOString().slice(0, 10)) + '.pptx';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      btn.textContent = 'Saved ✓';
      setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 1800);
    } catch (e) {
      alert('Export failed: ' + e.message);
      btn.textContent = old; btn.disabled = false;
    }
  }

  /* --------------------------------------------------------------- boot -- */

  window.QBRApp = {
    boot() { loadConfig(); render(); },
    state, render, rebuild,
    // exposed for the automated test harness
    _loadForTest: async function (files, prevFiles) {
      const res = await QBR.ingestFiles(files);
      state.data = res.data; state.log = res.log;
      if (prevFiles) {
        const p = await QBR.ingestFiles(prevFiles);
        state.prevData = {
          pipeline: p.data.pipeline || res.data.pipeline,
          awarded: p.data.awarded || res.data.awarded,
          accounts: p.data.accounts || res.data.accounts,
          lost: p.data.lost || res.data.lost
        };
      }
      state.asOf = '2026-08-16';
      rebuild();
      return state.model;
    },
    _view(tab) { state.tab = tab; render(); return $('#main').innerHTML; },
    _renderDrop: renderDrop,
    _slotLoad: loadSlot,
    _slotBuild: buildFromSlots,
    _slides() { return slideDeck(state.model); }
  };
})();
