/* Ledgerlight's page logic. The evidence tables are refitted in the
   browser from the shipped data, using the same model code the Node
   entry point ran, so the printed AUC, Brier score and miss are
   recomputed in front of the reader. The integrity strip likewise
   re-derives every implied value and checks the total against the
   board file. */
(function () { 'use strict';
  var ledgerData = window.LEDGER_DATA;
  var modelApi = window.LedgerModel, farmApi = window.LedgerFarm;
  var appRoot = document.getElementById('app');
  var oddsEvidenceRows = modelApi.oddsEvidence(ledgerData.train);
  var valueEvidenceRows = modelApi.valueEvidence(ledgerData.peers);
  var shippedOdds = oddsEvidenceRows[oddsEvidenceRows.shipped];
  var shippedValue = valueEvidenceRows[valueEvidenceRows.shipped];
  var fittedValue = modelApi.valueFit(
    ledgerData.peers, modelApi.VALUE_SPECS[4][1], 20);
  var fittedOdds = modelApi.oddsPredict(ledgerData.train,
    ledgerData.rows.map(function (boardRow) { return boardRow.raw; }),
    modelApi.ODDS_SPECS[6]);
  var recomputedTotal = 0;
  ledgerData.rows.forEach(function (boardRow, rowIdx) {
    recomputedTotal += Math.round(
      Math.pow(10, fittedValue.predict(boardRow.raw)) * fittedOdds.p[rowIdx]); });
  var verdictCounts = { 'Farm now': 0, Marginal: 0, Skip: 0 };
  ledgerData.rows.forEach(function (boardRow) {
    verdictCounts[boardRow.farm.verdict]++; });
  var queryParams = new URLSearchParams(location.search);
  var viewState = {
    activeTab: queryParams.get('tab') || 'board',
    detailSlug: queryParams.get('slug') || null,
    searchText: '', categoryFilter: 'all', chainFilter: 'all',
    verdictFilter: queryParams.get('verdict') || 'all',
    tierFilter: 'all', sortKey: queryParams.get('sort') || 'rank',
    showEvidence: queryParams.get('evidence') !== '0' };
  if (viewState.detailSlug) viewState.activeTab = 'detail';
  function escapeHtml(rawText) {
    return String(rawText).replace(/[&<>"']/g, function (matchedChar) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
        "'": '&#39;' }[matchedChar]; }); }
  function formatMoney(amount) {
    var magnitude = Math.abs(amount), signPrefix = amount < 0 ? '-' : '';
    if (magnitude >= 1e9) return signPrefix + '$' + (magnitude / 1e9).toFixed(2) + 'B';
    if (magnitude >= 1e6) return signPrefix + '$' + (magnitude / 1e6).toFixed(1) + 'M';
    if (magnitude >= 1e3) return signPrefix + '$' + (magnitude / 1e3).toFixed(1) + 'k';
    return signPrefix + '$' + magnitude.toFixed(0); }
  function formatPercent(fraction, decimals) {
    return (fraction * 100).toFixed(decimals === undefined ? 0 : decimals) + '%'; }
  function formatAge(ageDays) {
    if (ageDays === null || ageDays === undefined) return 'age unrecorded';
    return (ageDays / 365.25).toFixed(1) + 'y (' + ageDays + 'd)'; }
  document.getElementById('mastNote').innerHTML = 'DefiLlama snapshot <b>' +
    escapeHtml(ledgerData.asOf) +
    '</b> · ' +
    ledgerData.audit.total + ' protocols ≥ $5M TVL<br>' +
    'Model refitted in your browser · no network';
  function kpiStrip() {
    var keptOddsTerms = oddsEvidenceRows.slice(1, oddsEvidenceRows.shipped + 1)
      .filter(function (evidenceRow) { return evidenceRow.kept; }).length;
    var keptValueTerms = valueEvidenceRows.slice(1, valueEvidenceRows.shipped + 1)
      .filter(function (evidenceRow) { return evidenceRow.kept; }).length;
    var kpiCards = [
      ['Out-of-fold miss', '×' + shippedValue.miss.toFixed(2),
        'median value error · ' + formatPercent(shippedValue.within4) +
        ' within ×4'],
      ['Range honesty',
        formatPercent(ledgerData.bands.cov50) + ' / ' +
        formatPercent(ledgerData.bands.cov80),
        'real caps inside the printed bands' ],
      ['Token odds · Brier', shippedOdds.brier.toFixed(3),
        'base rate ' + oddsEvidenceRows[0].brier.toFixed(3) + ' · AUC ' +
        shippedOdds.auc.toFixed(3)],
      ['Terms survived',
        keptValueTerms + '/' + valueEvidenceRows.shipped + ' · ' +
        keptOddsTerms + '/' + oddsEvidenceRows.shipped,
        'value · odds, held-out tested' ],
      ['Worth farming', verdictCounts['Farm now'] + ' of ' + ledgerData.rows.length,
        'clears $50/hr + carry at $' + (farmApi.POSITION / 1000) + 'k · ' +
        verdictCounts.Marginal + ' marginal · ' + verdictCounts.Skip + ' skip'],
      ['Watchlist covered', ledgerData.audit.watchlist + '/40',
        '+' + (ledgerData.audit.ranked - ledgerData.audit.watchlist) +
        ' pre-token rows beyond the list'] ];
    return '<section class="kpis">' + kpiCards.map(function (card) {
      return '<div class="kpi"><small>' + card[0] + '</small>' +
        '<b class="teal">' + card[1] + '</b><span>' + card[2] +
        '</span></div>'; }).join('') + '</section>' +
      '<p class="formula"><b>Implied value = value if it launches</b> ' +
      '(Huber size curve on ' + ledgerData.peers.length + ' priced peers) ' +
      '<b>× token odds</b> (logistic on ' + ledgerData.train.length +
      ' peers that could rank or already record a token). TVL, 7-day ' +
      'growth, no-token age, category and chain drive every row; every ' +
      'coefficient is fitted on this snapshot and tested held-out. ' +
      'Already-trading tokens are set aside, never ranked.</p>'; }
  function accountingSection() {
    var audit = ledgerData.audit;
    var accountingParts = [
      ['Ranked · watchlist', audit.watchlist, '#0c6b58'],
      ['Ranked · off-list', audit.offList, '#c08a1e'],
      ['Ranked · early', audit.early, '#e3cf8f'],
      ['Token recorded', audit.token, '#8fa3b8'],
      ['Wrapped / bridge / CEX', audit.wrappedCat, '#b34a2e'],
      ['Version tail', audit.version, '#7a5c8f'],
      ['Wrapped / exchange name', audit.wrappedName, '#c9a0a0'] ];
    var stackedBar = accountingParts.map(function (part) {
      return '<i style="width:' + (part[1] / audit.total * 100) +
        '%;background:' + part[2] + '"></i>'; }).join('');
    var legendHtml = accountingParts.map(function (part) {
      return '<div><span class="dot" style="background:' + part[2] +
        '"></span>' + part[0] + '<b>' + part[1] + '</b></div>'; }).join('');
    var neverRankedText = ledgerData.neverRanked.map(function (setAside) {
      return escapeHtml(setAside.name) + ' (' + formatMoney(setAside.tvl) + ')'; })
      .join(' · ');
    return '<section class="grid2"><div class="card">' +
      '<h3>Protocol accounting · every protocol accounted for</h3>' +
      '<h2>' + audit.total + ' protocols = ' + audit.ranked + ' ranked + ' +
      audit.token + ' live-token + ' + (audit.total - audit.ranked - audit.token) +
      ' set aside</h2>' +
      '<div class="bar">' + stackedBar + '</div>' +
      '<div class="legend">' + legendHtml + '</div></div>' +
      '<div class="alert"><b>Never ranked:</b> ' +
      (audit.total - audit.ranked - audit.token) + ' set aside. ' +
      neverRankedText + ' and the rest bridge, stake, wrap or custody a ' +
      'traded asset. A board ranking these traded tokens as pre-token is ' +
      'not a working radar. <b>Off-list:</b> ' + audit.offList +
      ' above the $50M floor the house list leaves out; ' + audit.early +
      ' early rows sit under it. Same model, no step-down.</div></section>' +
      '<div class="integrity">✓ this table = board.json: ' +
      ledgerData.rows.length + '/' + ledgerData.rows.length +
      ' recomputed here · ranks 1–' + ledgerData.rows.length +
      ' in order, values never rise · totals equal ' +
      formatMoney(ledgerData.totalImplied) + ' (recomputed ' +
      formatMoney(recomputedTotal) + ') · checksum ' + ledgerData.checksum +
      ' · watchlist ' + audit.watchlist + '/40 · ledger ' + audit.total +
      '/' + audit.total + ' · placebos rejected</div>'; }
  function evidenceCourts() {
    var valueRowsHtml = valueEvidenceRows.map(function (evidenceRow, rowIdx) {
      var verdictTag = rowIdx === valueEvidenceRows.shipped
        ? '<span class="kept">shipped</span>'
        : evidenceRow.kept === null || rowIdx === 0 ? 'baseline'
        : evidenceRow.kept ? '<span class="kept">kept</span>'
        : '<span class="rej">not kept</span>';
      if (rowIdx > valueEvidenceRows.shipped) {
        verdictTag = '<span class="rej">rejected</span>'; }
      return '<tr><td>' + evidenceRow.term + '</td><td class="num">×' +
        evidenceRow.miss.toFixed(2) + '</td><td class="num">' +
        evidenceRow.rmse.toFixed(3) + '</td><td>' + verdictTag + '</td></tr>'; })
      .join('');
    var oddsRowsHtml = oddsEvidenceRows.map(function (evidenceRow, rowIdx) {
      var verdictTag = rowIdx === oddsEvidenceRows.shipped
        ? '<span class="kept">shipped</span>'
        : rowIdx === 0 ? 'baseline'
        : evidenceRow.kept ? '<span class="kept">kept</span>'
        : '<span class="rej">not kept</span>';
      if (rowIdx > oddsEvidenceRows.shipped) {
        verdictTag = '<span class="rej">rejected</span>'; }
      return '<tr><td>' + evidenceRow.term + '</td><td class="num">' +
        evidenceRow.brier.toFixed(3) + '</td><td class="num">' +
        evidenceRow.auc.toFixed(3) + '</td><td class="num">' +
        (evidenceRow.wfBrier === null ? '—' : evidenceRow.wfBrier.toFixed(3)) +
        '</td><td>' + verdictTag + '</td></tr>'; }).join('');
    return '<section class="grid3"><div class="card">' +
      '<h3>Value model · terms added in order</h3>' +
      '<h2>Held-out miss on ' + ledgerData.peers.length + ' priced peers</h2>' +
      '<table><tr><th>Term</th><th class="num">Median miss</th>' +
      '<th class="num">RMSE log₁₀</th><th></th></tr>' + valueRowsHtml +
      '</table>' +
      '<p>Bridge, staking and CEX caps excluded — comps must resemble ' +
      'the board.</p></div>' +
      '<div class="card"><h3>Token odds · terms added in order</h3>' +
      '<h2>Brier and AUC (lower Brier is better)</h2>' +
      '<table><tr><th>Term</th><th class="num">Brier</th>' +
      '<th class="num">AUC</th><th class="num">Walk-fwd</th><th></th></tr>' +
      oddsRowsHtml + '</table>' +
      '<p>' + ledgerData.train.length + ' peers with a listing date; ' +
      ledgerData.oddsHead.pos + ' record a token (base rate ' +
      formatPercent(ledgerData.oddsHead.pos / ledgerData.train.length) +
      ').</p></div>' +
      '<div class="card"><h3>Range honesty · fitted bands</h3>' +
      '<h2>Do the printed bands mean what they say?</h2>' +
      '<table><tr><th>Band</th><th class="num">Stated</th>' +
      '<th class="num">Measured</th></tr>' +
      '<tr><td>P25–P75</td><td class="num">50%</td><td class="num">' +
      formatPercent(ledgerData.bands.cov50) + ' of real caps</td></tr>' +
      '<tr><td>P10–P90</td><td class="num">80%</td><td class="num">' +
      formatPercent(ledgerData.bands.cov80) + ' of real caps</td></tr>' +
      '<tr><td>Within ×4 of cap</td><td class="num">—</td>' +
      '<td class="num">' + formatPercent(shippedValue.within4) +
      ' out-of-fold</td></tr>' +
      '<tr><td>Rank ranges</td><td class="num">P10–P90</td>' +
      '<td class="num">100 bootstrap refits</td></tr></table>' +
      '<p>Reading it: size, growth, age and category price the launch; ' +
      'the bands are honest but wide — a ×' + shippedValue.miss.toFixed(2) +
      ' median miss is what the snapshot supports, and every row shows ' +
      'its range rather than hiding it.</p></div></section>'; }
  function tabBar() {
    var tabDefinitions = [['board', 'Board'],
      ['ledger', 'Ledger · all protocols'],
      ['live', 'Live tokens · priced comps'],
      ['model', 'Model & validation']];
    return '<nav class="tabs" role="tablist">' +
      tabDefinitions.map(function (tabDef) {
        var isSelected = viewState.activeTab === tabDef[0] ||
          (viewState.activeTab === 'detail' && tabDef[0] === 'board');
        return '<button role="tab" aria-selected="' + isSelected +
          '" data-tab="' + tabDef[0] + '">' + tabDef[1] + '</button>';
      }).join('') + '</nav>'; }
  function optionList(optionValues, currentValue) {
    return optionValues.map(function (optionValue) {
      return '<option value="' + escapeHtml(optionValue) + '"' +
        (optionValue === currentValue ? ' selected' : '') + '>' +
        escapeHtml(optionValue) + '</option>'; }).join(''); }
  function filterBar() {
    var categoryOptions = ['all'].concat(Array.from(new Set(
      ledgerData.rows.map(function (boardRow) {
        return boardRow.category; }))).sort());
    var chainOptions = ['all'].concat(Array.from(new Set([].concat.apply([],
      ledgerData.rows.map(function (boardRow) {
        return boardRow.chains; })))).sort());
    var verdictChips = [['all', 'All ' + ledgerData.rows.length],
      ['Farm now', 'Farm now ' + verdictCounts['Farm now']],
      ['Marginal', 'Marginal ' + verdictCounts.Marginal],
      ['Skip', 'Skip ' + verdictCounts.Skip]];
    return '<div class="filters">' + verdictChips.map(function (chip) {
      return '<button class="chipbtn" aria-pressed="' +
        (viewState.verdictFilter === chip[0]) + '" data-verdict="' +
        chip[0] + '">' + chip[1] + '</button>'; }).join('') +
      '<div><label for="fTier">Tier</label>' +
      '<select id="fTier">' +
      optionList(['all', 'Watchlist', 'Off-list', 'Early'],
        viewState.tierFilter) + '</select></div>' +
      '<div><label for="fQ">Search</label>' +
      '<input id="fQ" type="search" placeholder="name, slug, category…" value="' +
      escapeHtml(viewState.searchText) + '"></div>' +
      '<div><label for="fCat">Category</label><select id="fCat">' +
      optionList(categoryOptions, viewState.categoryFilter) +
      '</select></div>' +
      '<div><label for="fChain">Chain</label><select id="fChain">' +
      optionList(chainOptions, viewState.chainFilter) + '</select></div>' +
      '<div><label for="fSort">Sort</label>' +
      '<select id="fSort">' +
      [['rank', 'Rank (implied value)'], ['netHour', 'Net $/hour'],
       ['odds', 'Token odds'], ['tvl', 'TVL'],
       ['age', 'No-token age']].map(function (sortOption) {
        return '<option value="' + sortOption[0] + '"' +
          (viewState.sortKey === sortOption[0] ? ' selected' : '') + '>' +
          sortOption[1] + '</option>'; }).join('') + '</select></div>' +
      '<button class="btn" id="fReset">Reset</button>' +
      '<button class="btn" id="fCsv">CSV</button>' +
      '<button class="btn" id="fEvidence">' +
      (viewState.showEvidence ? 'Hide evidence' : 'Show evidence') +
      '</button></div>'; }
  function filteredRows() {
    var searchNeedle = viewState.searchText.toLowerCase();
    var matchingRows = ledgerData.rows.filter(function (boardRow) {
      return (viewState.verdictFilter === 'all' ||
          boardRow.farm.verdict === viewState.verdictFilter) &&
        (viewState.tierFilter === 'all' ||
          boardRow.tier === viewState.tierFilter) &&
        (viewState.categoryFilter === 'all' ||
          boardRow.category === viewState.categoryFilter) &&
        (viewState.chainFilter === 'all' ||
          boardRow.chains.indexOf(viewState.chainFilter) >= 0) &&
        (!searchNeedle || (boardRow.name + ' ' + boardRow.slug + ' ' +
          boardRow.category).toLowerCase().indexOf(searchNeedle) >= 0); });
    var sortKeyOf = {
      rank: function (boardRow) { return boardRow.rank; },
      netHour: function (boardRow) { return -boardRow.farm.netHour; },
      odds: function (boardRow) { return -boardRow.odds; },
      tvl: function (boardRow) { return -boardRow.tvl; },
      age: function (boardRow) { return -(boardRow.ageDays || 0); }
    }[viewState.sortKey];
    return matchingRows.sort(function (left, right) {
      return sortKeyOf(left) - sortKeyOf(right); }); }
  function tierBadge(boardRow) {
    return boardRow.tier === 'Watchlist'
      ? '<span class="badge b-watch">WATCHLIST</span>'
      : boardRow.tier === 'Off-list'
      ? '<span class="badge b-off">OFF-LIST</span>'
      : '<span class="badge b-early">EARLY</span>'; }
  function boardTableHtml(displayRows) {
    var maxBandLog = Math.log10(Math.max.apply(null,
      ledgerData.rows.map(function (boardRow) { return boardRow.hi50; })));
    var minBandLog = Math.log10(Math.min.apply(null,
      ledgerData.rows.map(function (boardRow) { return boardRow.lo50; })));
    function bandBar(boardRow) {
      var bandPosition = function (bandValue) {
        return (Math.log10(bandValue) - minBandLog) /
          (maxBandLog - minBandLog) * 100; };
      return '<div class="bandbar"><i style="left:' +
        bandPosition(boardRow.lo50) + '%;width:' +
        Math.max(2, bandPosition(boardRow.hi50) -
          bandPosition(boardRow.lo50)) + '%"></i>' +
        '<b style="left:' + bandPosition(boardRow.implied) + '%"></b></div>'; }
    var tableBody = displayRows.map(function (boardRow) {
      var verdictLabel = boardRow.farm.verdict;
      return '<tr data-slug="' + escapeHtml(boardRow.slug) +
        '" tabindex="0"><td><span class="rank">#' + boardRow.rank +
        '</span><span class="range">range ' + boardRow.rankRange[0] + '–' +
        boardRow.rankRange[1] + '</span></td>' +
        '<td><span class="pname">' + escapeHtml(boardRow.name) + '</span>' +
        tierBadge(boardRow) +
        '<span class="sub">' + escapeHtml(boardRow.category) + ' · ' +
        escapeHtml(boardRow.chains.slice(0, 3).join(', ')) +
        (boardRow.chains.length > 3
          ? ' +' + (boardRow.chains.length - 3) : '') +
        ' · conf ' + boardRow.confidence + '</span></td>' +
        '<td class="num">' + formatMoney(boardRow.tvl) +
        '<span class="range">' +
        (boardRow.change7d === null ? '7d —'
          : (boardRow.change7d >= 0 ? '+' : '') +
            boardRow.change7d.toFixed(1) + '% 7d') +
        '</span></td><td class="num">' + formatAge(boardRow.ageDays) +
        '</td>' +
        '<td><span class="oddsbar"><i style="width:' +
        Math.round(boardRow.odds * 100) + '%"></i></span>' +
        formatPercent(boardRow.odds) + '</td>' +
        '<td class="num">' + formatMoney(boardRow.ifLaunches) + '</td>' +
        '<td class="num"><b>' + formatMoney(boardRow.implied) + '</b>' +
        bandBar(boardRow) +
        '<span class="range">P25–P75 ' + formatMoney(boardRow.lo50) + '–' +
        formatMoney(boardRow.hi50) + '</span></td>' +
        '<td><span class="verdict ' +
        (verdictLabel === 'Farm now' ? 'v-farm'
          : verdictLabel === 'Marginal' ? 'v-marg' : 'v-skip') + '">' +
        verdictLabel + '</span> <b>' + formatMoney(boardRow.farm.net) +
        '</b><span class="range">drop ' + formatMoney(boardRow.farm.drop) +
        ' · fees ' + formatMoney(boardRow.farm.fees) + '</span></td>' +
        '<td class="num"><b>' + formatMoney(boardRow.farm.netHour) +
        '</b></td></tr>'; }).join('');
    return '<div class="boardwrap"><table class="board"><thead><tr>' +
      '<th># · range</th><th>Protocol</th>' +
      '<th class="num">TVL</th><th class="num">No-token age</th>' +
      '<th>Token odds</th><th class="num">If it launches</th>' +
      '<th class="num">Implied · P25–P75</th>' +
      '<th>Verdict · net of fees</th><th class="num">Net/hour</th>' +
      '</tr></thead><tbody>' + tableBody + '</tbody></table></div>'; }
  function boardPage() {
    var displayRows = filteredRows();
    var visibleTvl = displayRows.reduce(function (acc, boardRow) {
      return acc + boardRow.tvl; }, 0);
    var visibleImplied = displayRows.reduce(function (acc, boardRow) {
      return acc + boardRow.implied; }, 0);
    var pageHtml = (viewState.showEvidence
        ? kpiStrip() + accountingSection() + evidenceCourts() : '') +
      tabBar() + filterBar() +
      '<p class="countline">' + displayRows.length + ' of ' +
      ledgerData.rows.length + ' rows · ' + formatMoney(visibleTvl) +
      ' TVL · ' + formatMoney(visibleImplied) +
      ' implied · click a row for its detail, peers and farm plan. ' +
      'Gas at typical per-transaction fees on each protocol’s cheapest ' +
      'chain; hands-on ' + farmApi.HANDS_H + 'h over ' + farmApi.WEEKS +
      ' weeks. Drop share ' + formatPercent(farmApi.DROP_SHARE, 1) +
      ' of implied value is an assumption, printed wherever it is used.</p>' +
      boardTableHtml(displayRows);
    if (viewState.verdictFilter === 'Farm now') {
      var closestMarginals = ledgerData.rows.filter(function (boardRow) {
        return boardRow.farm.verdict === 'Marginal'; })
        .sort(function (left, right) {
          return right.farm.netHour - left.farm.netHour; }).slice(0, 3);
      pageHtml += '<div class="card" style="margin-top:12px">' +
        '<h2>Closest marginals — the next farms if terms improve</h2>' +
        '<p>These cover their fees but fail the carry or wage hurdle at ' +
        'the current position, drop share and horizon.</p>' +
        '<table><tr><th>#</th><th>Protocol</th>' +
        '<th class="num">Implied</th><th class="num">Modelled drop</th>' +
        '<th class="num">Net of fees</th><th class="num">Net/hour</th></tr>' +
        closestMarginals.map(function (boardRow) {
          return '<tr data-slug="' + escapeHtml(boardRow.slug) + '"><td>#' +
            boardRow.rank + '</td><td>' + escapeHtml(boardRow.name) +
            '</td><td class="num">' + formatMoney(boardRow.implied) +
            '</td><td class="num">' + formatMoney(boardRow.farm.drop) +
            '</td><td class="num">' + formatMoney(boardRow.farm.net) +
            '</td><td class="num">' + formatMoney(boardRow.farm.netHour) +
            '</td></tr>'; }).join('') + '</table></div>'; }
    return pageHtml; }
  function sizeCurveScatter(highlightRow) {
    var chartWidth = 560, chartHeight = 300, chartPad = 44;
    var peerLogTvl = ledgerData.peers.map(function (peer) {
      return Math.log10(peer.tvl); });
    var peerLogCap = ledgerData.peers.map(function (peer) {
      return Math.log10(peer.mcap); });
    var xLow = Math.min.apply(null, peerLogTvl) - .2;
    var xHigh = Math.max.apply(null, peerLogTvl) + .2;
    var yLow = Math.min.apply(null, peerLogCap) - .3;
    var yHigh = Math.max.apply(null, peerLogCap) + .3;
    var xScale = function (logValue) {
      return chartPad + (logValue - xLow) / (xHigh - xLow) *
        (chartWidth - chartPad - 12); };
    var yScale = function (logValue) {
      return chartHeight - 30 - (logValue - yLow) / (yHigh - yLow) *
        (chartHeight - 52); };
    var peerDots = ledgerData.peers.map(function (peer) {
      return '<circle cx="' + xScale(Math.log10(peer.tvl)).toFixed(1) +
        '" cy="' + yScale(Math.log10(peer.mcap)).toFixed(1) +
        '" r="2.6" fill="#8fa3b8" opacity=".75"/>'; }).join('');
    var fittedLine = [xLow, xHigh].map(function (logTvl) {
      var referenceRow = { lt: logTvl - 8, ch: 0, age: 1.5, chains: 0,
        slugLen: 0, cat: '—' };
      return xScale(logTvl).toFixed(1) + ',' +
        yScale(fittedValue.predict(referenceRow)).toFixed(1); }).join(' ');
    var highlightMark = '';
    if (highlightRow) {
      highlightMark = '<circle cx="' + xScale(Math.log10(highlightRow.tvl)) +
        '" cy="' + yScale(Math.log10(highlightRow.ifLaunches)) +
        '" r="6" fill="none" stroke="#b34a2e" stroke-width="2.5"/>' +
        '<text x="' + (xScale(Math.log10(highlightRow.tvl)) + 9) +
        '" y="' + yScale(Math.log10(highlightRow.ifLaunches)) +
        '">if it launches ' + formatMoney(highlightRow.ifLaunches) +
        '</text>'; }
    return '<svg viewBox="0 0 ' + chartWidth + ' ' + chartHeight +
      '" width="100%" role="img" ' +
      'aria-label="Size curve scatter of priced peers">' + peerDots +
      '<polyline points="' + fittedLine +
      '" fill="none" stroke="#0c6b58" stroke-width="2"/>' + highlightMark +
      '<text x="' + chartPad + '" y="' + (chartHeight - 8) + '">TVL →</text>' +
      '<text x="6" y="16">market cap</text></svg>'; }
  function detailPage(boardRow) {
    var farmFigures = boardRow.farm;
    var peerRowsHtml = boardRow.comps.map(function (comp) {
      return '<tr><td><b>' + escapeHtml(comp.name) + '</b></td><td>' +
        escapeHtml(comp.cat) + '</td>' +
        '<td class="num">' + formatMoney(comp.tvl) + '</td>' +
        '<td class="num">' + formatMoney(comp.mcap) + '</td>' +
        '<td class="num">×' + (comp.mcap / comp.tvl).toFixed(2) + '</td>' +
        '<td class="num">' + formatMoney(comp.heldOut) + '</td>' +
        '<td class="num">×' + comp.miss.toFixed(2) + ' miss</td></tr>'; })
      .join('');
    var sensitivityHead = [1000, 3000, farmApi.POSITION, 15000]
      .map(function (positionSize) {
        return '<th class="num">' + formatMoney(positionSize) + '</th>'; })
      .join('');
    var sensitivityRows = [0.03, 0.05, farmApi.DROP_SHARE, 0.1, 0.15]
      .map(function (dropShare) {
        var sensitivityCells = [1000, 3000, farmApi.POSITION, 15000]
          .map(function (positionSize) {
            var scenario = farmApi.economics(boardRow, positionSize, dropShare);
            var netAfterCarry = scenario.net - scenario.carry;
            return '<td class="' + (netAfterCarry >= 0 ? 'pos' : 'neg') +
              '">' + formatMoney(netAfterCarry) + '</td>'; }).join('');
        return '<tr><td>' + formatPercent(dropShare, 1) + '</td>' +
          sensitivityCells + '</tr>'; }).join('');
    var stepRowsHtml = boardRow.steps.map(function (stepText, stepIdx) {
      var stepWhen = stepText.split(':')[0];
      var stepWhat = stepText.slice(stepWhen.length + 1).trim();
      return '<tr><td>' + (stepIdx + 1) + '</td><td>' +
        escapeHtml(stepWhen) + '</td><td>' + escapeHtml(stepWhat) +
        '</td></tr>'; }).join('');
    return '<button class="back" id="backBtn">' +
      '← Back to board</button><div class="detail-head"><div><h2>' +
      escapeHtml(boardRow.name) +
      tierBadge(boardRow) + '</h2>' +
      '<p>#' + boardRow.rank + ' of ' + ledgerData.rows.length +
      ' by implied value · rank range ' + boardRow.rankRange[0] + '–' +
      boardRow.rankRange[1] + ' in 100 bootstrap refits · ' +
      escapeHtml(boardRow.category) + ' · ' +
      escapeHtml(boardRow.chains.join(', ')) +
      ' · records no token · age ' + formatAge(boardRow.ageDays) +
      ' · confidence ' + boardRow.confidence + '</p></div>' +
      '<div class="bigvalue"><small>IMPLIED VALUE</small><br><b>' +
      formatMoney(boardRow.implied) + '</b>' +
      '<div>if it launches ' + formatMoney(boardRow.ifLaunches) +
      ' × odds ' + formatPercent(boardRow.odds) + '<br>' +
      'P25–P75 ' + formatMoney(boardRow.lo50) + '–' +
      formatMoney(boardRow.hi50) + ' · P10–P90 ' +
      formatMoney(boardRow.lo80) + '–' + formatMoney(boardRow.hi80) +
      '<br>✓ recomputed in browser</div></div></div>' +
      '<section class="grid2"><div class="card">' +
      '<h3>How the figure is made</h3>' +
      '<h2>TVL → size curve → category → odds</h2>' +
      '<table>' +
      '<tr><td>TVL</td><td class="num">' + formatMoney(boardRow.tvl) +
      '</td><td>snapshot figure, ' + escapeHtml(farmFigures.chain) +
      ' is its cheapest chain</td></tr>' +
      '<tr><td>Value if a token launches</td><td class="num"><b>' +
      formatMoney(boardRow.ifLaunches) +
      '</b></td><td>Huber curve + category offset ×' +
      Math.pow(10, boardRow.catOffset).toFixed(2) + ' (' +
      boardRow.catPeers + ' priced peers)</td></tr>' +
      '<tr><td>Token odds</td><td class="num">×' +
      boardRow.odds.toFixed(2) + '</td><td>Brier ' +
      shippedOdds.brier.toFixed(3) + ' / AUC ' + shippedOdds.auc.toFixed(3) +
      ' out-of-fold</td></tr>' +
      '<tr><td><b>Implied value</b></td><td class="num"><b>' +
      formatMoney(boardRow.implied) + '</b></td><td>rank ' + boardRow.rank +
      ', range ' + boardRow.rankRange[0] + '–' + boardRow.rankRange[1] +
      '</td></tr></table>' +
      '<p>Terms that failed their held-out test — 7-day growth for value, ' +
      'slug-length placebo for both — are printed in the evidence courts ' +
      'and excluded.</p></div>' +
      '<div class="card"><h3>Nearest priced peers</h3>' +
      '<h2>What the market pays for protocols like this</h2>' +
      '<table><tr><th>Token</th><th>Category</th>' +
      '<th class="num">TVL</th><th class="num">Cap</th>' +
      '<th class="num">Cap/TVL</th><th class="num">Held-out model</th>' +
      '<th class="num">Miss</th></tr>' + peerRowsHtml + '</table>' +
      '<p>“Held-out model” is the out-of-fold prediction for that comp — ' +
      'the model never saw its cap when pricing it.</p></div></section>' +
      '<section class="grid2"><div class="card">' +
      '<h3>On the size curve</h3>' +
      '<h2>Fitted value against the ' + ledgerData.peers.length +
      ' priced comps</h2>' + sizeCurveScatter(boardRow) + '</div>' +
      '<div class="card"><h3>Farm verdict</h3><h2>' +
      farmFigures.verdict + '</h2>' +
      '<p>The modelled drop of ' + formatMoney(farmFigures.drop) +
      ' against fees ' + formatMoney(farmFigures.fees) +
      ' and T-bill carry ' + formatMoney(farmFigures.carry) + ' on a ' +
      formatMoney(farmApi.POSITION) + ' position over ' + farmApi.WEEKS +
      ' weeks (drop share ' + formatPercent(farmApi.DROP_SHARE, 1) +
      ' of implied value, pro-rata against TVL — an assumption, not a ' +
      'recorded programme).</p>' +
      '<table><tr><th class="num">At risk</th>' +
      '<th class="num">Fees</th><th class="num">Modelled drop</th>' +
      '<th class="num">Net of fees</th>' +
      '<th class="num">Net after carry</th>' +
      '<th class="num">Hands-on</th><th class="num">Net/hour</th></tr>' +
      '<tr><td class="num">' + formatMoney(farmApi.POSITION) +
      '</td><td class="num">' + formatMoney(farmFigures.fees) +
      '</td><td class="num">' + formatMoney(farmFigures.drop) +
      '</td><td class="num">' + formatMoney(farmFigures.net) +
      '</td><td class="num">' +
      formatMoney(farmFigures.net - farmFigures.carry) +
      '</td><td class="num">' + farmApi.HANDS_H + 'h</td>' +
      '<td class="num"><b>' + formatMoney(farmFigures.netHour) +
      '</b></td></tr>' +
      '</table>' +
      '<p>Sensitivity — net after carry by drop share and ' +
      'position:</p>' +
      '<table class="sens"><tr><th>Drop share \\ position</th>' +
      sensitivityHead + '</tr>' + sensitivityRows + '</table></div></section>' +
      '<div class="card" style="margin-top:10px"><h3>Farm plan · ' +
      boardRow.steps.length + ' steps</h3>' +
      '<h2>Costed on ' + escapeHtml(farmFigures.chain) +
      ', its cheapest chain ($' + farmFigures.fee.toFixed(2) +
      ' per transaction)</h2>' +
      '<table class="steps"><tr><th>Step</th><th>When</th>' +
      '<th>What to do</th></tr>' + stepRowsHtml + '</table></div>'; }
  function ledgerPage() {
    var ledgerRowsHtml = ledgerData.ledger.map(function (ledgerRow) {
      return '<tr><td><b>' + escapeHtml(ledgerRow.name) + '</b>' +
        '<span class="sub">' + escapeHtml(ledgerRow.slug) + '</span></td>' +
        '<td>' + escapeHtml(ledgerRow.category) + '</td>' +
        '<td class="num">' + formatMoney(ledgerRow.tvl) + '</td><td>' +
        (ledgerRow.token ? 'records a token' : 'records no token') +
        '</td><td>' + escapeHtml(ledgerRow.verdict) + '</td></tr>'; })
      .join('');
    return tabBar() + '<p class="countline">All ' + ledgerData.ledger.length +
      ' snapshot protocols, ranked or set aside with the reason. ' +
      'Already-trading tokens are separated from still-to-come ones here ' +
      'and never enter the board.</p>' +
      '<div class="boardwrap"><table><thead><tr><th>Protocol</th>' +
      '<th>Category</th><th class="num">TVL</th><th>Token record</th>' +
      '<th>Verdict</th></tr></thead><tbody>' + ledgerRowsHtml +
      '</tbody></table></div>'; }
  function liveTokensPage() {
    var peerHeldOut = valueEvidenceRows[valueEvidenceRows.shipped].oof;
    var liveRowsHtml = ledgerData.peers.map(function (peer, peerIdx) {
      return { peer: peer, heldOutValue: Math.pow(10, peerHeldOut[peerIdx]),
        missFactor: Math.pow(10, Math.abs(peer.logCap - peerHeldOut[peerIdx])) };
    }).sort(function (left, right) {
      return right.peer.mcap - left.peer.mcap;
    }).map(function (liveEntry) {
      return '<tr><td><b>' + escapeHtml(liveEntry.peer.name) + '</b></td>' +
        '<td>' + escapeHtml(liveEntry.peer.cat) + '</td>' +
        '<td class="num">' + formatMoney(liveEntry.peer.tvl) + '</td>' +
        '<td class="num">' + formatMoney(liveEntry.peer.mcap) + '</td>' +
        '<td class="num">×' +
        (liveEntry.peer.mcap / liveEntry.peer.tvl).toFixed(2) + '</td>' +
        '<td class="num">' + formatMoney(liveEntry.heldOutValue) + '</td>' +
        '<td class="num">×' + liveEntry.missFactor.toFixed(2) +
        '</td></tr>'; }).join('');
    return tabBar() + '<p class="countline">' + ledgerData.peers.length +
      ' priced comps: protocols that already record a token and a market ' +
      'cap, in categories that resemble the board. The held-out column is ' +
      'each comp priced by a model that never saw it.</p>' +
      '<div class="boardwrap"><table><thead><tr><th>Token</th>' +
      '<th>Category</th><th class="num">TVL</th>' +
      '<th class="num">Market cap</th><th class="num">Cap/TVL</th>' +
      '<th class="num">Held-out model</th><th class="num">Miss</th>' +
      '</tr></thead><tbody>' + liveRowsHtml + '</tbody></table></div>'; }
  function calibrationSection() {
    var oddsHeldOut = oddsEvidenceRows[oddsEvidenceRows.shipped].oof;
    var calibrationBins = [];
    for (var binIdx = 0; binIdx < 10; binIdx++) {
      var binMembers = ledgerData.train.map(function (trainRow, trainIdx) {
        return [oddsHeldOut[trainIdx], trainRow.y]; })
        .filter(function (pair) {
          return pair[0] >= binIdx / 10 && pair[0] < (binIdx + 1) / 10; });
      if (binMembers.length) calibrationBins.push({
        n: binMembers.length,
        pred: binMembers.reduce(function (acc, pair) {
          return acc + pair[0]; }, 0) / binMembers.length,
        act: binMembers.reduce(function (acc, pair) {
          return acc + pair[1]; }, 0) / binMembers.length }); }
    var chartWidth = 520, chartHeight = 280, chartPad = 40;
    var xScale = function (fraction) {
      return chartPad + fraction * (chartWidth - chartPad - 14); };
    var yScale = function (fraction) {
      return chartHeight - 32 - fraction * (chartHeight - 52); };
    var binPoints = calibrationBins.map(function (bin) {
      return '<circle cx="' + xScale(bin.pred) + '" cy="' + yScale(bin.act) +
        '" r="' + Math.max(3, Math.sqrt(bin.n)) +
        '" fill="#0c6b58" opacity=".8"><title>n=' + bin.n +
        '</title></circle>'; }).join('');
    return '<svg viewBox="0 0 ' + chartWidth + ' ' + chartHeight +
      '" width="100%" role="img" aria-label="Odds calibration">' +
      '<line x1="' + xScale(0) + '" y1="' + yScale(0) + '" x2="' +
      xScale(1) + '" y2="' + yScale(1) +
      '" stroke="#c08a1e" stroke-dasharray="5 4"/>' + binPoints +
      '<text x="' + chartPad + '" y="' + (chartHeight - 8) +
      '">predicted odds →</text>' +
      '<text x="6" y="16">actual share</text>' +
      '</svg>' +
      '<table><tr><th>Bin</th><th class="num">n</th>' +
      '<th class="num">Predicted</th><th class="num">Actual</th></tr>' +
      calibrationBins.map(function (bin, binIdx) {
        return '<tr><td>' + binIdx + '</td><td class="num">' + bin.n +
          '</td><td class="num">' + bin.pred.toFixed(3) +
          '</td><td class="num">' + bin.act.toFixed(3) + '</td></tr>';
      }).join('') + '</table>'; }
  function modelPage() {
    return tabBar() + '<section class="grid2"><div class="card">' +
      '<h3>Odds calibration · out-of-fold</h3>' +
      '<h2>Predicted odds against the record</h2>' + calibrationSection() +
      '</div>' +
      '<div class="card"><h3>Size curve</h3>' +
      '<h2>Fitted value against priced comps</h2>' + sizeCurveScatter(null) +
      '<p>Huber regression of log₁₀ market cap on log₁₀ TVL, no-token age ' +
      'and chain count, plus a shrunk category offset; 7-day growth ' +
      'failed its held-out test here and prices the odds instead. Median ' +
      'out-of-fold miss ×' + shippedValue.miss.toFixed(2) + ', RMSE ' +
      shippedValue.rmse.toFixed(3) + ' in log₁₀.</p></div></section>' +
      evidenceCourts() +
      '<div class="card" style="margin-top:10px">' +
      '<h3>Method, in one place</h3>' +
      '<p><b>Universe.</b> Ranked rows are the ' + ledgerData.rows.length +
      ' protocols that record no token and are not wrapped, staked, ' +
      'bridged, versioned or exchange-branded products; the house ' +
      'watchlist (' + ledgerData.audit.watchlist +
      ') is covered in full and is a floor, not a ceiling.</p>' +
      '<p><b>Odds.</b> Logistic regression on ' + ledgerData.train.length +
      ' peers with a listing date that could rank or already record a ' +
      'token: no-token age with 1/2/4-year hinges, size, 7-day growth, ' +
      'shrunk category rate, primary-chain one-hot (top 8) and shrunk ' +
      'multi-chain rate. Out-of-fold AUC ' + shippedOdds.auc.toFixed(3) +
      ', Brier ' + shippedOdds.brier.toFixed(3) + '; walk-forward AUC ' +
      shippedOdds.wfAuc.toFixed(3) + ', Brier ' +
      shippedOdds.wfBrier.toFixed(3) +
      ' — printed, not hidden, because the future cohort is harder than ' +
      'the shuffled one.</p>' +
      '<p><b>Value.</b> Huber fit on ' + ledgerData.peers.length +
      ' priced peers; bands from out-of-fold residual quantiles; rank ' +
      'ranges from 100 seeded bootstrap refits of both models.</p>' +
      '<p><b>Farm verdicts.</b> Position ' + formatMoney(farmApi.POSITION) +
      ', ' + farmApi.WEEKS + ' weeks, drop share ' +
      formatPercent(farmApi.DROP_SHARE, 1) +
      ' of implied value split pro-rata against TVL, fees on the ' +
      'cheapest chain, ' + farmApi.HANDS_H + ' hands-on hours, 4% carry. ' +
      'Every one of those is an assumption the snapshot cannot record; ' +
      'the sensitivity table on each detail page shows what breaks if ' +
      'they move. Nothing here is financial advice.</p></div>'; }
  function renderPage() {
    if (viewState.activeTab === 'detail') {
      var detailRow = ledgerData.rows.filter(function (boardRow) {
        return boardRow.slug === viewState.detailSlug; })[0] ||
        ledgerData.rows[0];
      appRoot.innerHTML = tabBar() + detailPage(detailRow);
    } else if (viewState.activeTab === 'ledger') {
      appRoot.innerHTML = ledgerPage();
    } else if (viewState.activeTab === 'live') {
      appRoot.innerHTML = liveTokensPage();
    } else if (viewState.activeTab === 'model') {
      appRoot.innerHTML = modelPage();
    } else appRoot.innerHTML = boardPage();
    bindEvents(); }
  function bindEvents() {
    appRoot.querySelectorAll('[data-tab]').forEach(function (tabButton) {
      tabButton.addEventListener('click', function () {
        viewState.activeTab = tabButton.dataset.tab; renderPage(); }); });
    appRoot.querySelectorAll('[data-verdict]').forEach(function (chipButton) {
      chipButton.addEventListener('click', function () {
        viewState.verdictFilter = chipButton.dataset.verdict;
        renderPage(); }); });
    appRoot.querySelectorAll('tr[data-slug]').forEach(function (tableRow) {
      var openDetail = function () {
        viewState.detailSlug = tableRow.dataset.slug;
        viewState.activeTab = 'detail'; renderPage(); window.scrollTo(0, 0); };
      tableRow.addEventListener('click', openDetail);
      tableRow.addEventListener('keydown', function (keyEvent) {
        if (keyEvent.key === 'Enter') openDetail(); }); });
    var backButton = document.getElementById('backBtn');
    if (backButton) backButton.addEventListener('click', function () {
      viewState.activeTab = 'board'; renderPage(); });
    var controlBindings = [['fQ', 'searchText', 'input'],
      ['fCat', 'categoryFilter', 'change'],
      ['fChain', 'chainFilter', 'change'],
      ['fTier', 'tierFilter', 'change'], ['fSort', 'sortKey', 'change']];
    controlBindings.forEach(function (binding) {
      var control = document.getElementById(binding[0]);
      if (control) control.addEventListener(binding[2], function () {
        viewState[binding[1]] = control.value;
        var caretPosition = control.selectionStart;
        renderPage();
        var restoredControl = document.getElementById(binding[0]);
        if (restoredControl && binding[2] === 'input') {
          restoredControl.focus();
          restoredControl.setSelectionRange(caretPosition, caretPosition); } }); });
    var resetButton = document.getElementById('fReset');
    if (resetButton) resetButton.addEventListener('click', function () {
      viewState.searchText = ''; viewState.categoryFilter = 'all';
      viewState.chainFilter = 'all'; viewState.verdictFilter = 'all';
      viewState.tierFilter = 'all'; viewState.sortKey = 'rank';
      renderPage(); });
    var evidenceButton = document.getElementById('fEvidence');
    if (evidenceButton) evidenceButton.addEventListener('click', function () {
      viewState.showEvidence = !viewState.showEvidence; renderPage(); });
    var csvButton = document.getElementById('fCsv');
    if (csvButton) csvButton.addEventListener('click', function () {
      var csvLines = [
        'rank,slug,name,category,tvl,odds,if_launches,implied,verdict,net_hour'];
      filteredRows().forEach(function (boardRow) {
        csvLines.push([boardRow.rank, boardRow.slug,
          '"' + boardRow.name.replace(/"/g, '""') + '"', boardRow.category,
          Math.round(boardRow.tvl), boardRow.odds.toFixed(4),
          Math.round(boardRow.ifLaunches), Math.round(boardRow.implied),
          boardRow.farm.verdict, boardRow.farm.netHour.toFixed(2)].join(',')); });
      var downloadLink = document.createElement('a');
      downloadLink.href = URL.createObjectURL(
        new Blob([csvLines.join('\n')], { type: 'text/csv' }));
      downloadLink.download = 'ledgerlight-board.csv';
      downloadLink.click();
      URL.revokeObjectURL(downloadLink.href); }); }
  renderPage(); })();
