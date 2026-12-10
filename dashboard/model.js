/* Ledgerlight's shared modelling core, in one auditable place.
   One implementation serves both the browser page and the Node entry
   point, which keeps the published board and the on-screen figures in
   lockstep. Nothing protocol-specific is baked in.
   Token odds come from a logistic fit over dated peers, using how long
   each has gone without a token (with hinges at one, two and four
   years), scale, recent growth, a shrunk category rate, leading-chain
   indicators and a shrunk multi-chain rate. Launch value comes from a
   Huber fit of log market cap on scale, age and chain count, with a
   shrunk category offset. Every term is scored held-out, and the odds
   terms are also scored walk-forward.
   Implied value multiplies launch value by token odds; it is an
   estimate under stated assumptions, never a promise. */
(function (globalScope) { 'use strict';
  var WRAPPED_CATEGORIES = { Bridge: 1, 'Canonical Bridge': 1,
    'Liquid Staking': 1, 'Liquid Restaking': 1, 'Restaked BTC': 1, CEX: 1 };
  var VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  var WRAPPED_NAME_WORD = /\b(wrapped|staked|staking)\b/i;
  var EXCHANGE_NAME_HEAD = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
  var DAY_MS = 86400000;
  function asNumber(value, fallback) {
    return (typeof value === 'number' && isFinite(value)) ? value : fallback; }
  function clampWithin(value, low, high) {
    return Math.max(low, Math.min(high, value)); }
  function recordsToken(protocol) { return !!(protocol.gecko_id || protocol.symbol); }
  function daysSinceListing(protocol, asOfMs) {
    if (!protocol.listed_at) return null;
    var listedMs = Date.parse(String(protocol.listed_at).slice(0, 10) + 'T00:00:00Z');
    return isFinite(listedMs)
      ? Math.max(0, Math.round((asOfMs - listedMs) / DAY_MS)) : null; }
  /* The reason a protocol sits outside the ranked board, if any. */
  function exclusionReason(protocol) {
    if (recordsToken(protocol)) return 'token recorded';
    if (WRAPPED_CATEGORIES[protocol.category]) return 'wrapped / staked / bridge / CEX';
    if (VERSION_SUFFIX.test(protocol.name || '')) return 'version tail';
    if (WRAPPED_NAME_WORD.test(protocol.name || '') ||
        EXCHANGE_NAME_HEAD.test(protocol.name || '')) return 'wrapped / exchange name';
    return null; }
  function featureRow(protocol, asOfMs) {
    var listedDays = daysSinceListing(protocol, asOfMs);
    var ageYears = listedDays === null ? 1.5 : Math.min(listedDays / 365.25, 6);
    return { lt: Math.log10(Math.max(1, asNumber(protocol.tvl_usd, 0))) - 8,
      age: ageYears, ageKnown: listedDays === null ? 0 : 1,
      ageH1: Math.max(0, ageYears - 1), ageH2: Math.max(0, ageYears - 2),
      ageH4: Math.max(0, ageYears - 4),
      /* Snapshot growth is percent; clip it to plus or minus 40 points. */
      ch: clampWithin(asNumber(protocol.change_7d, 0), -40, 40) / 20,
      chains: Math.log1p((protocol.chains || []).length),
      cat: protocol.category || 'Uncategorised',
      chainList: (protocol.chains && protocol.chains.length)
        ? protocol.chains.slice() : ['?'],
      primary: (protocol.chains && protocol.chains[0]) || '?',
      slugLen: String(protocol.slug).length / 20 }; }
  function dotProduct(left, right) {
    var total = 0;
    for (var idx = 0; idx < left.length; idx++) total += left[idx] * right[idx];
    return total; }
  function solveLinear(matrix, rhs) {
    var size = rhs.length, row, col, pivotRow;
    for (row = 0; row < size; row++) {
      var chosen = row;
      for (pivotRow = row + 1; pivotRow < size; pivotRow++) {
        if (Math.abs(matrix[pivotRow][row]) > Math.abs(matrix[chosen][row])) chosen = pivotRow; }
      var heldRow = matrix[row]; matrix[row] = matrix[chosen]; matrix[chosen] = heldRow;
      var heldRhs = rhs[row]; rhs[row] = rhs[chosen]; rhs[chosen] = heldRhs;
      for (pivotRow = row + 1; pivotRow < size; pivotRow++) {
        var factor = matrix[pivotRow][row] / (matrix[row][row] || 1e-12);
        for (col = row; col < size; col++) matrix[pivotRow][col] -= factor * matrix[row][col];
        rhs[pivotRow] -= factor * rhs[row]; } }
    var solution = new Array(size).fill(0);
    for (row = size - 1; row >= 0; row--) {
      var remainder = rhs[row];
      for (col = row + 1; col < size; col++) remainder -= matrix[row][col] * solution[col];
      solution[row] = remainder / (matrix[row][row] || 1e-12); }
    return solution; }
  function foldOfSlug(slug) {
    var hash = 2166136261;
    for (var pos = 0; pos < slug.length; pos++) {
      hash ^= slug.charCodeAt(pos); hash = Math.imul(hash, 16777619); }
    return (hash >>> 0) % 5; }
  function rankAuc(labels, scores) {
    var positives = [], negatives = [], pIdx, nIdx, wins = 0;
    for (pIdx = 0; pIdx < labels.length; pIdx++) {
      (labels[pIdx] ? positives : negatives).push(scores[pIdx]); }
    for (pIdx = 0; pIdx < positives.length; pIdx++) {
      for (nIdx = 0; nIdx < negatives.length; nIdx++) {
        wins += positives[pIdx] > negatives[nIdx] ? 1
          : positives[pIdx] === negatives[nIdx] ? 0.5 : 0; } }
    return wins / Math.max(1, positives.length * negatives.length); }
  function brierScore(labels, scores) {
    var squared = 0;
    for (var idx = 0; idx < labels.length; idx++) {
      squared += (scores[idx] - labels[idx]) * (scores[idx] - labels[idx]); }
    return squared / Math.max(1, labels.length); }
  function quantileOf(sortedValues, fraction) {
    if (!sortedValues.length) return 0;
    var position = clampWithin(fraction, 0, 1) * (sortedValues.length - 1);
    var lower = Math.floor(position);
    var upperValue = sortedValues[Math.min(lower + 1, sortedValues.length - 1)];
    return sortedValues[lower] + (upperValue - sortedValues[lower]) * (position - lower); }
  /* Odds terms, added one at a time so each can be judged on its own.
     Each spec carries a label, feature fields, the category-rate
     shrinkage, how many leading chains get indicators, and the
     multi-chain shrinkage. The fit itself is Newton-stepped logistic
     regression with an L2 penalty of one. */
  var ODDS_TERM_SPECS = [
    ['No-token age',
      ['age'], 0, 0, 0],
    ['+ size (log TVL)',
      ['age', 'lt'], 0, 0, 0],
    ['+ 7-day growth',
      ['age', 'lt', 'ch'], 0, 0, 0],
    ['+ category rate (shrunk)',
      ['age', 'lt', 'ch'], 10, 0, 0],
    ['+ age hinges 1/2/4y',
      ['age', 'ageH1', 'ageH2', 'ageH4', 'lt', 'ch'], 10, 0, 0],
    ['+ primary-chain one-hot',
      ['age', 'ageH1', 'ageH2', 'ageH4', 'lt', 'ch'], 10, 8, 0],
    ['+ multi-chain rate (shrunk)',
      ['age', 'ageH1', 'ageH2', 'ageH4', 'lt', 'ch'], 10, 8, 20],
    ['placebo: slug length',
      ['age', 'ageH1', 'ageH2', 'ageH4', 'lt', 'ch', 'slugLen'], 10, 8, 20] ];
  function shrunkRateEncoder(trainingRows, keyOf, shrink) {
    var labelTotal = 0, groups = {};
    trainingRows.forEach(function (row) {
      labelTotal += row.y;
      var group = groups[keyOf(row)] || (groups[keyOf(row)] = { n: 0, k: 0 });
      group.n++; group.k += row.y; });
    labelTotal /= Math.max(1, trainingRows.length);
    return function (groupKey) {
      var group = groups[groupKey] || { n: 0, k: 0 };
      return ((group.k + shrink * labelTotal) / (group.n + shrink) - labelTotal) * 2; }; }
  function multiChainEncoder(trainingRows, shrink) {
    var labelTotal = 0, byChain = {};
    trainingRows.forEach(function (row) {
      labelTotal += row.y;
      row.chainList.forEach(function (chain) {
        var group = byChain[chain] || (byChain[chain] = { n: 0, k: 0 });
        group.n++; group.k += row.y; }); });
    labelTotal /= Math.max(1, trainingRows.length);
    return function (row) {
      var encoded = row.chainList.map(function (chain) {
        var group = byChain[chain] || { n: 0, k: 0 };
        return ((group.k + shrink * labelTotal) / (group.n + shrink) - labelTotal) * 2; });
      return encoded.reduce(function (acc, item) { return acc + item; }, 0) / encoded.length; }; }
  function leadingChains(trainingRows, keepCount) {
    var tally = {};
    trainingRows.forEach(function (row) {
      tally[row.primary] = (tally[row.primary] || 0) + 1; });
    return Object.keys(tally).sort(function (left, right) {
      return tally[right] - tally[left] || (left < right ? -1 : 1);
    }).slice(0, keepCount); }
  function oddsDesignMatrix(trainingRows, spec) {
    var categoryEncoder = spec[2]
      ? shrunkRateEncoder(trainingRows, function (row) { return row.cat; }, spec[2]) : null;
    var leading = spec[3] ? leadingChains(trainingRows, spec[3]) : [];
    var multiChain = spec[4] ? multiChainEncoder(trainingRows, spec[4]) : null;
    return { catEnc: categoryEncoder, tops: leading, multi: multiChain,
      x: function (row) {
        var vector = [1];
        spec[1].forEach(function (field) { vector.push(row[field]); });
        if (categoryEncoder) vector.push(categoryEncoder(row.cat));
        leading.forEach(function (chain) {
          vector.push(row.primary === chain ? 1 : 0); });
        if (multiChain) vector.push(multiChain(row));
        return vector; } }; }
  function fitLogisticNewton(designRows, labels, lambda) {
    var width = designRows[0].length, weights = new Array(width).fill(0);
    var iteration, rowIdx, colIdx;
    for (iteration = 0; iteration < 100; iteration++) {
      var gradient = new Array(width).fill(0), hessian = [];
      for (rowIdx = 0; rowIdx < width; rowIdx++) hessian.push(new Array(width).fill(0));
      designRows.forEach(function (vector, sampleIdx) {
        var probability = 1 / (1 + Math.exp(-dotProduct(weights, vector)));
        var residual = probability - labels[sampleIdx];
        var curvature = probability * (1 - probability) + 1e-9;
        for (rowIdx = 0; rowIdx < width; rowIdx++) {
          gradient[rowIdx] += vector[rowIdx] * residual;
          for (colIdx = 0; colIdx < width; colIdx++) {
            hessian[rowIdx][colIdx] += vector[rowIdx] * vector[colIdx] * curvature; } } });
      for (rowIdx = 1; rowIdx < width; rowIdx++) {
        gradient[rowIdx] += lambda * weights[rowIdx]; hessian[rowIdx][rowIdx] += lambda; }
      var stepVector = solveLinear(hessian, gradient), largestStep = 0;
      for (rowIdx = 0; rowIdx < width; rowIdx++) {
        weights[rowIdx] -= stepVector[rowIdx];
        largestStep = Math.max(largestStep, Math.abs(stepVector[rowIdx])); }
      if (largestStep < 1e-10) break; }
    return weights; }
  function predictOdds(trainingRows, scoringRows, spec) {
    var design = oddsDesignMatrix(trainingRows, spec);
    var weights = fitLogisticNewton(
      trainingRows.map(design.x),
      trainingRows.map(function (row) { return row.y; }), 1);
    return { w: weights, design: design, p: scoringRows.map(function (row) {
      return 1 / (1 + Math.exp(-dotProduct(weights, design.x(row)))); }) }; }
  /* Term-by-term odds evidence, scored both out-of-fold and in
     listing-date order so later cohorts are predicted from earlier. */
  function oddsTermEvidence(trainingRows) {
    var labels = trainingRows.map(function (row) { return row.y; });
    var baseRate = labels.reduce(function (acc, item) { return acc + item; }, 0) / labels.length;
    var evidence = [{ term: 'Base rate',
      brier: brierScore(labels, labels.map(function () { return baseRate; })),
      auc: 0.5, wfBrier: null, wfAuc: null,
      kept: null }];
    var chronological = trainingRows.slice().sort(function (left, right) {
      return left.listed - right.listed; });
    ODDS_TERM_SPECS.forEach(function (spec) {
      var heldOut = new Array(trainingRows.length), fold, block;
      for (fold = 0; fold < 5; fold++) {
        var foldTrain = [], foldTest = [], foldIndex = [];
        trainingRows.forEach(function (row, idx) {
          if (foldOfSlug(row.slug) === fold) { foldTest.push(row); foldIndex.push(idx); }
          else foldTrain.push(row); });
        predictOdds(foldTrain, foldTest, spec).p.forEach(function (prob, j) {
          heldOut[foldIndex[j]] = prob; }); }
      var walkLabels = [], walkScores = [];
      for (block = 1; block < 5; block++) {
        var cutAt = Math.floor(chronological.length * block / 5);
        var blockEnd = Math.floor(chronological.length * (block + 1) / 5);
        predictOdds(chronological.slice(0, cutAt),
          chronological.slice(cutAt, blockEnd), spec).p
          .forEach(function (prob, j) {
            walkScores.push(prob); walkLabels.push(chronological[cutAt + j].y); }); }
      evidence.push({ term: spec[0], brier: brierScore(labels, heldOut),
        auc: rankAuc(labels, heldOut), wfBrier: brierScore(walkLabels, walkScores),
        wfAuc: rankAuc(walkLabels, walkScores), oof: heldOut }); });
    for (var termIdx = 1; termIdx < evidence.length; termIdx++) {
      var previous = evidence[termIdx - 1];
      evidence[termIdx].kept =
        evidence[termIdx].brier < previous.brier && evidence[termIdx].auc > previous.auc; }
    /* The base rate occupies row zero; the shipped odds model is the
       multi-chain row, and the slug-length row after it is only a
       placebo check. */
    evidence.shipped = 7;
    return evidence; }
  /* Launch-value terms, likewise added in sequence: a Huber fit of
     log market cap with a shrunk per-category offset on top. */
  var VALUE_TERM_SPECS = [
    ['Flat multiple of TVL',
      [], 0],
    ['Size curve (log TVL)',
      ['lt'], 0],
    ['+ category offset (shrunk)',
      ['lt'], 20],
    ['+ no-token age',
      ['lt', 'age'], 20],
    ['+ chain count',
      ['lt', 'age', 'chains'], 20],
    ['+ 7-day growth',
      ['lt', 'age', 'chains', 'ch'], 20],
    ['placebo: slug length',
      ['lt', 'age', 'chains', 'slugLen'], 20] ];
  function valueFeatures(row, fields) {
    var vector = [1];
    fields.forEach(function (field) { vector.push(row[field]); });
    return vector; }
  function fitHuberIrls(designRows, targets, lambda) {
    var width = designRows[0].length;
    function weightedSolve(sampleWeights) {
      var normal = [], rhs = new Array(width).fill(0), rowIdx, colIdx;
      for (rowIdx = 0; rowIdx < width; rowIdx++) normal.push(new Array(width).fill(0));
      designRows.forEach(function (vector, sampleIdx) {
        for (rowIdx = 0; rowIdx < width; rowIdx++) {
          rhs[rowIdx] += sampleWeights[sampleIdx] * vector[rowIdx] * targets[sampleIdx];
          for (colIdx = 0; colIdx < width; colIdx++) {
            normal[rowIdx][colIdx] +=
              sampleWeights[sampleIdx] * vector[rowIdx] * vector[colIdx]; } } });
      for (rowIdx = 1; rowIdx < width; rowIdx++) normal[rowIdx][rowIdx] += lambda;
      return solveLinear(normal, rhs); }
    var weights = weightedSolve(targets.map(function () { return 1; }));
    for (var iteration = 0; iteration < 60; iteration++) {
      var sampleWeights = targets.map(function (target, sampleIdx) {
        var absError = Math.abs(target - dotProduct(weights, designRows[sampleIdx]));
        return Math.min(1, 0.5 / Math.max(absError, 1e-9)); });
      var refitted = weightedSolve(sampleWeights), largestShift = 0;
      refitted.forEach(function (value, idx) {
        largestShift = Math.max(largestShift, Math.abs(value - weights[idx])); });
      weights = refitted;
      if (largestShift < 1e-10) break; }
    return weights; }
  function fitValueModel(peerRows, fields, shrinkAmount) {
    var designRows = peerRows.map(function (row) { return valueFeatures(row, fields); });
    var targets = peerRows.map(function (row) { return row.logCap; });
    var weights = fitHuberIrls(designRows, targets, 1);
    var categoryOffsets = {}, categoryCounts = {};
    if (shrinkAmount) {
      var residualGroups = {};
      peerRows.forEach(function (row, idx) {
        var group = residualGroups[row.cat] ||
          (residualGroups[row.cat] = { n: 0, sum: 0 });
        group.n++; group.sum += targets[idx] - dotProduct(weights, designRows[idx]); });
      Object.keys(residualGroups).forEach(function (category) {
        var group = residualGroups[category];
        categoryCounts[category] = group.n;
        categoryOffsets[category] = clampWithin(
          (group.sum / group.n) * (group.n / (group.n + shrinkAmount)),
          -0.6, 0.6); }); }
    return { w: weights, offsets: categoryOffsets, counts: categoryCounts,
      predict: function (row) {
        return dotProduct(weights, valueFeatures(row, fields)) +
          (categoryOffsets[row.cat] || 0); } }; }
  function valueTermEvidence(peerRows) {
    var evidence = [];
    VALUE_TERM_SPECS.forEach(function (specEntry) {
      var fields = specEntry[1], shrink = specEntry[2];
      var heldOut = new Array(peerRows.length);
      for (var fold = 0; fold < 5; fold++) {
        var foldTrain = [], foldTest = [], foldIndex = [];
        peerRows.forEach(function (row, idx) {
          if (foldOfSlug(row.slug) === fold) { foldTest.push(row); foldIndex.push(idx); }
          else foldTrain.push(row); });
        var foldFit = fitValueModel(foldTrain, fields, shrink);
        foldTest.forEach(function (row, j) {
          heldOut[foldIndex[j]] = foldFit.predict(row); }); }
      var absErrors = peerRows.map(function (row, idx) {
        return Math.abs(row.logCap - heldOut[idx]); });
      var sortedErrors = absErrors.slice().sort(function (left, right) {
        return left - right; });
      var rmse = Math.sqrt(peerRows.reduce(function (acc, row, idx) {
        var error = row.logCap - heldOut[idx];
        return acc + error * error; }, 0) / peerRows.length);
      evidence.push({ term: specEntry[0],
        miss: Math.pow(10, quantileOf(sortedErrors, 0.5)), rmse: rmse,
        within4: absErrors.filter(function (error) {
          return error < Math.log10(4); }).length / absErrors.length,
        oof: heldOut }); });
    for (var termIdx = 1; termIdx < evidence.length; termIdx++) {
      /* The size term sets the scale, so it is judged on RMSE; later
         terms must improve the median miss without materially
         worsening RMSE, which is where the placebo falls down. */
      evidence[termIdx].kept = termIdx === 1
        ? evidence[termIdx].rmse < evidence[termIdx - 1].rmse
        : evidence[termIdx].miss < evidence[termIdx - 1].miss &&
          evidence[termIdx].rmse < evidence[termIdx - 1].rmse + 0.01; }
    /* The shipped value model stops at chain count; growth and the
       placebo were tested, failed held-out, and stay excluded. */
    evidence.shipped = 4;
    return evidence; }
  /* Printed uncertainty bands are quantiles of the shipped model's
     out-of-fold residuals, with their measured coverage alongside. */
  function bandQuantiles(peerRows, heldOut) {
    var residuals = peerRows.map(function (row, idx) {
      return row.logCap - heldOut[idx]; })
      .sort(function (left, right) { return left - right; });
    function coverageBetween(low, high) {
      return residuals.filter(function (error) {
        return error >= low && error <= high; }).length / residuals.length; }
    var atQuantile = function (fraction) { return quantileOf(residuals, fraction); };
    return { p10: atQuantile(0.1), p25: atQuantile(0.25),
      p75: atQuantile(0.75), p90: atQuantile(0.9),
      cov50: coverageBetween(atQuantile(0.25), atQuantile(0.75)),
      cov80: coverageBetween(atQuantile(0.1), atQuantile(0.9)) }; }
  function seededRandom(seedState) {
    return function nextRandom() {
      seedState = (seedState + 0x6D2B79F5) >>> 0;
      var mixed = seedState;
      mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296; }; }
  /* Rank ranges come from refitting both models on resampled peers
     under a fixed seed, so the printed ranges are reproducible. */
  function bootstrapRankRanges(trainingRows, peerRows, scoringRows, rounds) {
    var drawRandom = seededRandom(20261114);
    var collectedRanks = scoringRows.map(function () { return []; });
    var oddsSpec = ODDS_TERM_SPECS[6], valueFields = VALUE_TERM_SPECS[4][1];
    for (var round = 0; round < rounds; round++) {
      var resampledTrain = [], resampledPeers = [], drawIdx;
      for (drawIdx = 0; drawIdx < trainingRows.length; drawIdx++) {
        resampledTrain.push(
          trainingRows[Math.floor(drawRandom() * trainingRows.length)]); }
      for (drawIdx = 0; drawIdx < peerRows.length; drawIdx++) {
        resampledPeers.push(peerRows[Math.floor(drawRandom() * peerRows.length)]); }
      var roundOdds = predictOdds(resampledTrain, scoringRows, oddsSpec).p;
      var roundValue = fitValueModel(resampledPeers, valueFields, 20);
      var roundValues = scoringRows.map(function (row, j) {
        return Math.pow(10, roundValue.predict(row)) * roundOdds[j]; });
      var rankedPairs = roundValues.map(function (value, j) { return [value, j]; })
        .sort(function (left, right) { return right[0] - left[0]; });
      rankedPairs.forEach(function (pair, rankIdx) {
        collectedRanks[pair[1]].push(rankIdx + 1); }); }
    return collectedRanks.map(function (rankList) {
      var sortedRanks = rankList.slice().sort(function (left, right) {
        return left - right; });
      return [Math.round(quantileOf(sortedRanks, 0.1)),
        Math.round(quantileOf(sortedRanks, 0.9))]; }); }
  var exportedApi = {
    WRAPPED_CATS: WRAPPED_CATEGORIES, num: asNumber, clip: clampWithin,
    hasToken: recordsToken, ageDays: daysSinceListing,
    setAsideReason: exclusionReason, raw: featureRow, hashSlug: foldOfSlug,
    auc: rankAuc, brier: brierScore, quantile: quantileOf,
    ODDS_SPECS: ODDS_TERM_SPECS, VALUE_SPECS: VALUE_TERM_SPECS,
    oddsPredict: predictOdds, oddsEvidence: oddsTermEvidence,
    valueFit: fitValueModel, valueEvidence: valueTermEvidence,
    residualBands: bandQuantiles, bootstrapRanks: bootstrapRankRanges };
  globalScope.LedgerModel = exportedApi;
  if (typeof module !== 'undefined' && module.exports) module.exports = exportedApi;
})(typeof window === 'undefined' ? globalThis : window);
