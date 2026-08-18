/* ============================================================================
   QBR Slides — one slide model, two renderers (on-screen HTML + PowerPoint).
   Keeping a single spec means the deck you present and the deck you send out
   can never drift apart.
   ========================================================================== */
(function () {
  'use strict';

  const INK = '#222222', MUTED = '#8A8A8A', RULE = '#E5E5E5', ACCENT = '#C8102E';
  const CAT = { Floor: '#C8102E', Forecast: '#D94257', Upside: '#EB8C99', Open: '#F4C4CC' };
  const TIER = {
    Key: '#C8102E', Attack: '#D94257', Emerging: '#EB8C99',
    Alliance: '#F4C4CC', Unassigned: '#B9BDC6'
  };
  const SVC = {
    'ADM': '#C8102E', 'EAS': '#D94257', 'Data, AI & IoT': '#EB8C99',
    'Customs': '#8A8A8A', 'Tawasol': '#C3C7CE', 'Strategic Programs': '#A9AEB6', 'Other': '#D9D9D9'
  };

  const M = (v, d) => (v / 1e6).toFixed(d == null ? 2 : d);
  const M1 = v => (v / 1e6).toFixed(1);
  const pct = (v, d) => (v * 100).toFixed(d == null ? 0 : d) + '%';
  const sgn = v => (v >= 0 ? '+' : '−') + M(Math.abs(v));

  const c = (t, o) => Object.assign({ t: String(t == null ? '' : t) }, o || {});

  function build(m, cfg, cmp) {
    const H = m.headline;
    const cur = cfg.currency || 'QAR';
    const slides = [];
    let n = 0;
    const no = () => String(++n).padStart(2, '0');

    /* ---- 01 year-end forecast ---- */
    const total = H.awardedNet + H.pipeNet;
    slides.push({
      no: no(), kicker: 'YEAR-END FORECAST', title: 'Year-end forecast',
      sub: 'Full-year book — awarded to date plus remaining pipeline — against the '
         + M1(H.target) + 'M ' + cur + ' target.',
      blocks: [
        { type: 'tiles', items: [
          { label: 'ANNUAL TARGET', value: M1(H.target), unit: 'M' },
          { label: 'AWARDED YTD', value: M(H.awardedNet), unit: 'M', accent: true,
            sub: pct(H.attainment, 1) + ' of target' },
          { label: 'COMMITTED BOOK', value: M(H.forecastCase), unit: 'M',
            sub: pct(H.forecastAttainment) + ' of target' },
          { label: 'FLOOR CASE', value: M(H.floorCase), unit: 'M',
            sub: pct(H.floorAttainment) + ' of target' },
          { label: 'TOTAL PIPELINE', value: M(H.pipeNet), unit: 'M',
            sub: M(H.pipeGross) + 'M gross' }
        ] },
        { type: 'stack', total, target: H.target,
          targetLabel: 'TARGET ' + M1(H.target) + 'M',
          segments: [
            { label: 'Awarded', value: H.awardedNet, color: INK },
            { label: 'Floor', value: H.byCat.Floor.net, color: CAT.Floor },
            { label: 'Forecast', value: H.byCat.Forecast.net, color: CAT.Forecast },
            { label: 'Upside', value: H.byCat.Upside.net, color: CAT.Upside },
            { label: 'Open', value: H.byCat.Open.net, color: CAT.Open }
          ] },
        { type: 'cols', of: [
          [{ type: 'bars', title: 'HALVES', rows: [
            { label: 'H1 awarded', value: H.h1Awarded, note: H.h1Deals + ' deals', color: INK },
            { label: 'H2 awarded', value: H.h2Awarded, note: H.h2Deals + ' deals', color: '#555555' },
            { label: 'H2 committed pipeline', value: H.committedNet, note: H.committedDeals + ' deals', color: CAT.Floor }
          ] }],
          [{ type: 'table', title: 'GAP TO TARGET', cols: [
            { label: '', width: 62 }, { label: 'M ' + cur, align: 'r', width: 38 }
          ], rows: [
            [c('Target'), c(M(H.target), { align: 'r' })],
            [c('Awarded YTD'), c(M(H.awardedNet), { align: 'r' })],
            [c('Gap remaining', { b: true }), c(M(H.gapToTarget), { align: 'r', b: true })],
            [c('Gap after floor lands'), c(M(H.gapToTargetAfterFloor), { align: 'r' })],
            [c('Pipeline cover of gap'),
             c(H.coverage == null ? '—' : H.coverage.toFixed(2) + '×', { align: 'r' })]
          ] }]
        ] },
        { type: 'note', text: 'Bar spans ' + M(total) + 'M. Awarded ' + M(H.awardedNet)
          + 'M is ' + pct(H.attainment, 1) + ' of target; the marker shows where '
          + M1(H.target) + 'M falls.' }
      ]
    });

    /* ---- 02 awarded deals ---- */
    const svcAw = {};
    m.rows.awarded.forEach(r => { svcAw[r.service] = (svcAw[r.service] || 0) + r.net; });
    const svcAwRows = Object.keys(svcAw).filter(k => svcAw[k])
      .map(k => ({ label: k, value: svcAw[k], color: SVC[k] || MUTED,
                   note: pct(svcAw[k] / H.awardedNet) }))
      .sort((a, b) => b.value - a.value);
    const R = m.retention;

    slides.push({
      no: no(), kicker: 'AWARDED DEALS', title: 'Awarded deals',
      sub: M(H.awardedNet) + 'M net across ' + H.awardedDeals
         + ' deals — by account tier and service line.',
      blocks: [
        { type: 'tiles', items: [
          { label: 'AWARDED YTD', value: M(H.awardedNet), unit: 'M', accent: true,
            sub: H.awardedDeals + ' deals' },
          { label: 'H1', value: M(H.h1Awarded), unit: 'M', sub: H.h1Deals + ' deals' },
          { label: 'H2 TO DATE', value: M(H.h2Awarded), unit: 'M', sub: H.h2Deals + ' deals' },
          { label: 'RENEWAL RETENTION', value: R.rate == null ? '—' : pct(R.rate, 1),
            sub: R.retained + ' of ' + R.total + ' retained' }
        ] },
        { type: 'cols', of: [
          [{ type: 'bars', title: 'BY ACCOUNT TIER',
             rows: m.tiers.awardedAll.map(t => ({
               label: t.tier, value: t.net, color: TIER[t.tier],
               note: t.deals + ' deals · ' + pct(t.share)
             })) }],
          [{ type: 'bars', title: 'BY SERVICE LINE', rows: svcAwRows }]
        ] },
        { type: 'table', title: 'RENEWAL BOOK', cols: [
          { label: '', width: 40 }, { label: 'Value M ' + cur, align: 'r', width: 30 },
          { label: 'Opportunities', align: 'r', width: 30 }
        ], rows: [
          [c('Renewals retained'), c(M(R.retainedValue), { align: 'r' }), c(R.retained, { align: 'r' })],
          [c('Renewals lost'), c(M(R.lostValue), { align: 'r' }), c(R.lost, { align: 'r' })],
          [c('Renewal pipeline'), c(M(R.pipelineValue), { align: 'r' }), c(R.pipelineDeals, { align: 'r' })],
          [c('… of which committed', { b: true }), c(M(R.pipelineCommitted), { align: 'r', b: true }), c('', {})]
        ] },
        { type: 'note', text: m.tiers.awardedAll.map(t => t.tier.toUpperCase() + ' '
          + t.topAccounts.slice(0, 3).map(a => a.account.split(' ').slice(0, 3).join(' ')
            + ' ' + M1(a.net)).join(' · ')).join('   |   ') }
      ]
    });

    /* ---- 03 deal mix ---- */
    const mix = m.mix.awardedAll;
    slides.push({
      no: no(), kicker: 'AWARDED DEAL MIX', title: 'New vs renewal',
      sub: 'Where the awarded book came from — net new business against renewed contracts.',
      blocks: [
        { type: 'stack', total: mix[0].net + mix[1].net, segments: [
          { label: 'New ' + pct(mix[0].share), value: mix[0].net, color: INK },
          { label: 'Renewal ' + pct(mix[1].share), value: mix[1].net, color: CAT.Floor }
        ] },
        { type: 'cols', of: mix.map(x => [{
          type: 'table',
          title: x.type.toUpperCase() + '  ' + M(x.net) + 'M · ' + pct(x.share) + ' · ' + x.deals + ' deals',
          cols: [{ label: 'Account', width: 40 }, { label: 'Opportunity', width: 42 },
                 { label: 'M', align: 'r', width: 18 }],
          rows: x.top.slice(0, 8).map(o => [
            c(clip(o.account, 26)), c(clip(o.opportunity, 30)), c(M(o.net), { align: 'r' })
          ])
        }]) }
      ]
    });

    /* ---- 04 forecast ---- */
    slides.push({
      no: no(), kicker: 'FORECAST', title: 'Forecast',
      sub: 'Committed book by tier, and the full pipeline split by confidence band. '
         + 'Pipeline covers deals closing by ' + cfg.fyEnd + '.',
      blocks: [
        { type: 'tiles', items: [
          { label: 'COMMITTED', value: M(H.committedNet), unit: 'M', accent: true,
            sub: H.committedDeals + ' deals' },
          { label: 'FLOOR', value: M(H.byCat.Floor.net), unit: 'M', sub: H.byCat.Floor.deals + ' deals' },
          { label: 'FORECAST', value: M(H.byCat.Forecast.net), unit: 'M', sub: H.byCat.Forecast.deals + ' deals' },
          { label: 'UPSIDE', value: M(H.byCat.Upside.net), unit: 'M', sub: H.byCat.Upside.deals + ' deals' },
          { label: 'OPEN', value: M(H.byCat.Open.net), unit: 'M', sub: H.byCat.Open.deals + ' deals' }
        ] },
        { type: 'bars', title: 'COMMITTED BY ACCOUNT TIER',
          rows: m.tiers.committed.map(t => ({
            label: t.tier, value: t.net, color: TIER[t.tier],
            note: t.deals + ' deals · ' + pct(t.share)
          })) },
        { type: 'table', title: 'PIPELINE BY SERVICE AND CONFIDENCE BAND',
          cols: [{ label: 'Service', width: 28 }, { label: 'Floor', align: 'r', width: 12 },
                 { label: 'Forecast', align: 'r', width: 12 }, { label: 'Upside', align: 'r', width: 12 },
                 { label: 'Open', align: 'r', width: 12 }, { label: 'Total', align: 'r', width: 12 },
                 { label: 'Deals', align: 'r', width: 12 }],
          rows: m.serviceMatrix.map(r => [
            c(r.service), c(M(r.Floor), { align: 'r' }), c(M(r.Forecast), { align: 'r' }),
            c(M(r.Upside), { align: 'r' }), c(M(r.Open), { align: 'r' }),
            c(M(r.pipeline), { align: 'r', b: true }), c(r.deals, { align: 'r' })
          ]),
          foot: [c('TOTAL', { b: true }), c(M(H.byCat.Floor.net), { align: 'r', b: true }),
                 c(M(H.byCat.Forecast.net), { align: 'r', b: true }),
                 c(M(H.byCat.Upside.net), { align: 'r', b: true }),
                 c(M(H.byCat.Open.net), { align: 'r', b: true }),
                 c(M(H.pipeNet), { align: 'r', b: true }), c(H.pipeDeals, { align: 'r', b: true })]
        }
      ]
    });

    /* ---- 05 scorecard ---- */
    const sm = m.serviceMatrix.slice().sort((a, b) => b.committed - a.committed);
    const maxCommitted = Math.max.apply(null, sm.map(r => r.committed).concat([1]));
    const totCommitted = sm.reduce((a, r) => a + r.committed, 0);
    slides.push({
      no: no(), kicker: 'SERVICES SCORECARD', title: 'Services scorecard',
      sub: 'Committed book by service — signed to date plus floor and forecast pipeline. '
         + 'Total committed book ' + M(totCommitted) + 'M.',
      blocks: [
        { type: 'stackrows', max: maxCommitted,
          legend: [{ label: 'Signed (YTD)', color: INK },
                   { label: 'Floor', color: CAT.Floor }, { label: 'Forecast', color: CAT.Forecast }],
          rows: sm.map(r => ({
            label: r.service, total: r.committed,
            segments: [
              { label: 'Signed', value: r.signed, color: INK },
              { label: 'Floor', value: r.Floor, color: CAT.Floor },
              { label: 'Forecast', value: r.Forecast, color: CAT.Forecast }
            ]
          })) },
        { type: 'table', cols: [
          { label: 'Service', width: 30 }, { label: 'Signed', align: 'r', width: 14 },
          { label: 'Floor', align: 'r', width: 14 }, { label: 'Forecast', align: 'r', width: 14 },
          { label: 'Committed', align: 'r', width: 14 }, { label: 'Deals', align: 'r', width: 14 }
        ], rows: sm.map(r => [
          c(r.service), c(M(r.signed), { align: 'r' }), c(M(r.Floor), { align: 'r' }),
          c(M(r.Forecast), { align: 'r' }), c(M(r.committed), { align: 'r', b: true }),
          c(r.signedDeals + r.deals, { align: 'r' })
        ]), foot: [c('TOTAL', { b: true }), c('', {}), c('', {}), c('', {}),
                   c(M(totCommitted), { align: 'r', b: true }), c('', {})] }
      ]
    });

    /* ---- 06 top opportunities (split across two slides) ---- */
    const top = m.opps.pipeline.slice(0, 30);
    const topTot = top.reduce((a, o) => a + o.net, 0);
    const topCommitted = top.filter(o => o.category === 'Floor' || o.category === 'Forecast')
      .reduce((a, o) => a + o.net, 0);
    const topCols = [
      { label: '#', align: 'r', width: 5 }, { label: 'Account', width: 26 },
      { label: 'Opportunity', width: 33 }, { label: 'Q', align: 'c', width: 7 },
      { label: 'Band', align: 'c', width: 14 }, { label: 'Net M', align: 'r', width: 15 }
    ];
    const topRow = (o, i) => [
      c(i + 1, { align: 'r', muted: true }), c(clip(o.account, 30)), c(clip(o.opportunity, 40)),
      c(o.quarter, { align: 'c' }),
      c(o.category, { align: 'c', color: CAT[o.category], b: true }),
      c(M(o.net), { align: 'r', b: true })
    ];
    for (let part = 0; part < 2; part++) {
      const chunk = top.slice(part * 15, part * 15 + 15);
      if (!chunk.length) continue;
      slides.push({
        no: no(), kicker: 'TOP OPPORTUNITIES',
        title: 'Top 30 opportunities' + (part ? ' (16–30)' : ' (1–15)'),
        sub: M(topTot) + 'M — ' + pct(topTot / H.pipeNet) + ' of the ' + M(H.pipeNet)
           + 'M pipeline, of which ' + M(topCommitted) + 'M is committed.',
        blocks: [{ type: 'table', cols: topCols,
                   rows: chunk.map((o, i) => topRow(o, part * 15 + i)),
                   foot: part === 1
                     ? [c('', {}), c('TOP 30 TOTAL', { b: true }), c('', {}), c('', {}), c('', {}),
                        c(M(topTot), { align: 'r', b: true })] : null }]
      });
    }

    /* ---- 07..11 committed pipeline per service ----
       Paginated: 18 rows is what fits above the footer, and splitting beats
       truncating — every committed opportunity stays in the deck. */
    const SVC_PAGE = 18;
    Object.keys(m.committedByService).forEach(svc => {
      const cs = m.committedByService[svc];
      const rows = cs.opps.map(o => [
        c(clip(o.account, 32)), c(clip(o.opportunity, 40)), c(clip(o.am, 18)),
        c(o.quarter, { align: 'c' }),
        c(o.category, { align: 'c', color: CAT[o.category], b: true }),
        c(M(o.services[svc] || o.net), { align: 'r', b: true })
      ]);
      const pages = Math.max(1, Math.ceil(rows.length / SVC_PAGE));
      for (let p = 0; p < pages; p++) {
        const chunk = rows.slice(p * SVC_PAGE, (p + 1) * SVC_PAGE);
        const last = p === pages - 1;
        slides.push({
          no: no(), kicker: svc.toUpperCase() + ' — COMMITTED',
          title: svc + ' — committed pipeline'
               + (pages > 1 ? ' (' + (p + 1) + ' of ' + pages + ')' : ''),
          sub: 'Floor and forecast opportunities, ranked by net value. '
             + cs.opps.length + ' opportunities (' + cs.floorCount + ' floor / '
             + cs.forecastCount + ' forecast) worth ' + M(cs.total) + 'M.',
          blocks: [{ type: 'table',
            cols: [{ label: 'Customer', width: 26 }, { label: 'Opportunity', width: 30 },
                   { label: 'Owner', width: 16 }, { label: 'Q', align: 'c', width: 7 },
                   { label: 'Band', align: 'c', width: 12 }, { label: 'Net M', align: 'r', width: 9 }],
            rows: chunk,
            foot: last
              ? [c('TOTAL COMMITTED', { b: true }), c('', {}), c('', {}), c('', {}), c('', {}),
                 c(M(cs.total), { align: 'r', b: true })]
              : null }]
        });
      }
    });

    /* ---- win / loss ---- */
    if (m.hasLost) {
      const W = m.winLoss;
      slides.push({
        no: no(), kicker: 'WIN / LOSS', title: 'Win / loss',
        sub: 'Awarded against lost, scoped to Digital Services. '
           + W.outOfScope.deals + ' losses in other business units ('
           + M(W.outOfScope.value) + 'M) are excluded.',
        blocks: [
          { type: 'tiles', items: [
            { label: 'WIN RATE BY VALUE', value: W.winRateValue == null ? '—' : pct(W.winRateValue, 1),
              accent: true, sub: M(W.wonValue) + 'M vs ' + M(W.lostValue) + 'M' },
            { label: 'WIN RATE BY COUNT', value: W.winRateCount == null ? '—' : pct(W.winRateCount, 1),
              sub: W.won + ' won · ' + W.lost + ' lost' },
            { label: 'VALUE LOST', value: M(W.lostValue), unit: 'M', sub: W.lost + ' opportunities' },
            { label: 'RENEWAL LOSSES', value: M(m.retention.lostValue), unit: 'M',
              sub: m.retention.lost + ' renewal(s)' }
          ] },
          { type: 'cols', of: [
            [{ type: 'bars', title: 'WHY WE LOST',
               rows: W.byReason.slice(0, 6).map(r => ({
                 label: clip(r.key, 30), value: r.net, note: r.count + ' deals', color: MUTED })) }],
            [{ type: 'bars', title: 'LOST TO',
               rows: W.byWinner.slice(0, 6).map(r => ({
                 label: clip(r.key, 30), value: r.net, note: r.count + ' deals', color: '#B9BDC6' })) }]
          ] }
        ]
      });
    }

    /* ---- movement ---- */
    if (cmp) {
      const ch = cmp.headline;
      slides.push({
        no: no(), kicker: 'MOVEMENT', title: 'Movement since last review',
        sub: 'What changed between the two snapshots.',
        blocks: [
          { type: 'tiles', items: [
            { label: 'AWARDED', value: sgn(ch.awardedNet.delta), unit: 'M', accent: true,
              sub: M(ch.awardedNet.was) + ' → ' + M(ch.awardedNet.now) },
            { label: 'PIPELINE', value: sgn(ch.pipeNet.delta), unit: 'M',
              sub: M(ch.pipeNet.was) + ' → ' + M(ch.pipeNet.now) },
            { label: 'COMMITTED', value: sgn(ch.committedNet.delta), unit: 'M',
              sub: M(ch.committedNet.was) + ' → ' + M(ch.committedNet.now) },
            { label: 'FORECAST CASE', value: sgn(ch.forecastCase.delta), unit: 'M',
              sub: M(ch.forecastCase.was) + ' → ' + M(ch.forecastCase.now) }
          ] },
          { type: 'table', title: 'CONFIDENCE BANDS',
            cols: [{ label: 'Band', width: 40 }, { label: 'Was', align: 'r', width: 20 },
                   { label: 'Now', align: 'r', width: 20 }, { label: 'Change', align: 'r', width: 20 }],
            rows: ['Floor', 'Forecast', 'Upside', 'Open'].map(k => [
              c(k), c(M(ch.byCat[k].was), { align: 'r' }), c(M(ch.byCat[k].now), { align: 'r' }),
              c(sgn(ch.byCat[k].delta), { align: 'r', b: true })
            ]) },
          { type: 'table', title: 'BIGGEST MOVES',
            cols: [{ label: 'Change', width: 16 }, { label: 'Account', width: 30 },
                   { label: 'Opportunity', width: 34 }, { label: 'Net M', align: 'r', width: 20 }],
            rows: [].concat(
              cmp.newlyAwarded.slice(0, 4).map(o => [c('AWARDED', { fill: INK, color: '#FFFFFF', align: 'c' }),
                c(clip(o.account, 28)), c(clip(o.opportunity, 34)), c(M(o.net), { align: 'r', b: true })]),
              cmp.added.slice(0, 4).map(o => [c('ADDED', { fill: CAT.Floor, color: '#FFFFFF', align: 'c' }),
                c(clip(o.account, 28)), c(clip(o.opportunity, 34)), c(M(o.net), { align: 'r', b: true })]),
              cmp.removed.slice(0, 4).map(o => [c('GONE', { fill: '#B9BDC6', color: '#3A3A3A', align: 'c' }),
                c(clip(o.account, 28)), c(clip(o.opportunity, 34)), c(M(o.net), { align: 'r', b: true })])
            ) }
        ]
      });
    }

    slides.forEach(s => {
      s.brand = cfg.brand || 'Sales Review';
      s.brandLine = cfg.brandLine || '';
      s.html = toHtml(s);
    });
    return slides;
  }

  function clip(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }

  /* ------------------------------------------------------- HTML renderer -- */

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function blockHtml(b, ctx) {
    if (!b) return '';
    switch (b.type) {
      case 'tiles':
        return '<div class="s-tiles">' + b.items.map(i =>
          '<div class="s-tile' + (i.accent ? ' accent' : '') + '">'
          + '<div class="s-tl">' + esc(i.label) + '</div>'
          + '<div class="s-tv">' + esc(i.value) + (i.unit ? '<em>' + esc(i.unit) + '</em>' : '') + '</div>'
          + (i.sub ? '<div class="s-ts">' + esc(i.sub) + '</div>' : '') + '</div>').join('') + '</div>';

      case 'stack': {
        const max = b.total || 1;
        let bar = b.segments.filter(s => s.value > 0).map(s => {
          const w = s.value / max * 100;
          return '<div class="s-seg" style="width:' + w + '%;background:' + s.color + '">'
            + (w > 6 ? '<span>' + M1(s.value) + '</span>' : '') + '</div>';
        }).join('');
        let mk = '';
        if (b.target && b.target <= max) {
          mk = '<div class="s-target" style="left:' + (b.target / max * 100) + '%"><span>'
            + esc(b.targetLabel || '') + '</span></div>';
        }
        return '<div class="s-stack">' + bar + mk + '</div>'
          + '<div class="s-legend">' + b.segments.map(s =>
            '<span><i style="background:' + s.color + '"></i>' + esc(s.label)
            + ' <b>' + M(s.value) + '</b></span>').join('') + '</div>';
      }

      case 'stackrows': {
        const max = b.max || 1;
        return (b.legend ? '<div class="s-legend">' + b.legend.map(l =>
            '<span><i style="background:' + l.color + '"></i>' + esc(l.label) + '</span>').join('') + '</div>' : '')
          + '<div class="s-rows">' + b.rows.map(r =>
            '<div class="s-r"><div class="s-rl">' + esc(r.label)
            + '<em>' + M(r.total) + 'M</em></div>'
            + '<div class="s-rt">' + r.segments.filter(s => s.value > 0).map(s =>
              '<div class="s-seg" style="width:' + (s.value / max * 100) + '%;background:'
              + s.color + '"></div>').join('') + '</div></div>').join('') + '</div>';
      }

      case 'bars': {
        const max = Math.max.apply(null, b.rows.map(r => Math.abs(r.value)).concat([1]));
        return (b.title ? '<div class="s-bt">' + esc(b.title) + '</div>' : '')
          + '<div class="s-bars">' + b.rows.map(r =>
            '<div class="s-b"><div class="s-bl">' + esc(r.label) + '</div>'
            + '<div class="s-btr"><div class="s-bf" style="width:'
            + (Math.abs(r.value) / max * 100) + '%;background:' + (r.color || ACCENT) + '"></div></div>'
            + '<div class="s-bv">' + M(r.value) + '</div>'
            + '<div class="s-bn">' + esc(r.note || '') + '</div></div>').join('') + '</div>';
      }

      case 'table': {
        const cell = (cl, tag) => '<' + tag + ' class="' + (cl.align === 'r' ? 'r' : cl.align === 'c' ? 'c' : '')
          + '"' + (cl.width ? ' style="width:' + cl.width + '%"' : '') + '>' + esc(cl.label != null ? cl.label : cl.t) + '</' + tag + '>';
        const dcell = cl => {
          let st = '';
          if (cl.fill) {
            st = ' style="background:' + cl.fill + ';color:' + (cl.color || '#fff')
               + ';text-align:center;border-radius:3px"';
          } else if (cl.color) {
            st = ' style="color:' + cl.color + '"';
          }
          return '<td class="' + (cl.align === 'r' ? 'r' : cl.align === 'c' ? 'c' : '')
            + (cl.b ? ' b' : '') + (cl.muted ? ' mu' : '') + '"' + st + '>' + esc(cl.t) + '</td>';
        };
        return (b.title ? '<div class="s-bt">' + esc(b.title) + '</div>' : '')
          + '<table class="s-tbl"><thead><tr>' + b.cols.map(cl => cell(cl, 'th')).join('')
          + '</tr></thead><tbody>'
          + b.rows.map(r => '<tr>' + r.map(dcell).join('') + '</tr>').join('')
          + '</tbody>' + (b.foot ? '<tfoot><tr>' + b.foot.map(dcell).join('') + '</tr></tfoot>' : '')
          + '</table>';
      }

      case 'cols':
        return '<div class="s-cols">' + b.of.map(col =>
          '<div class="s-col">' + col.map(x => blockHtml(x, ctx)).join('') + '</div>').join('') + '</div>';

      case 'note':
        return '<div class="s-note">' + esc(b.text) + '</div>';

      default: return '';
    }
  }

  function toHtml(s, cfg) {
    return '<div class="s-head">'
      + '<div class="s-kick">' + esc(s.kicker) + '</div>'
      + '<div class="s-no">' + esc(s.no) + '</div>'
      + '<h1>' + esc(s.title) + '</h1>'
      + '<p>' + esc(s.sub) + '</p></div>'
      + '<div class="s-body">' + s.blocks.map(b => blockHtml(b, s)).join('') + '</div>'
      + '<div class="s-foot"><b>' + esc(s.brand) + '</b><span>' + esc(s.brandLine) + '</span></div>';
  }

  window.QBRSlides = { build, COLORS: { INK, MUTED, RULE, ACCENT, CAT, TIER, SVC } };
})();
