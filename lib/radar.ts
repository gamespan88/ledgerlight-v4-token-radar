// Assembling Ledgerlight's data: one sealed snapshot goes in, and the
// ranked board plus the dashboard payload come out. Modelling itself
// lives in the dashboard scripts the page also loads, so the gate's
// board and the reader's screen agree by construction. Everything is
// deterministic: a seeded bootstrap, no clock reads, no network.
import { createRequire as makeRequire } from 'node:module';

const requireModule = makeRequire(import.meta.url);
const modelApi = requireModule('../dashboard/model.js');
const farmApi = requireModule('../dashboard/farm.js');

type AnyRecord = Record<string, any>;

export function readSnapshotText(snapshotText: string): AnyRecord {
  const parsed = JSON.parse(snapshotText);
  const seenSlugs = new Set<string>();
  const protocolRows: AnyRecord[] = [];
  for (const entry of Array.isArray(parsed?.protocols) ? parsed.protocols : []) {
    if (!entry || typeof entry.slug !== 'string' || !entry.slug ||
        seenSlugs.has(entry.slug)) continue;
    seenSlugs.add(entry.slug);
    protocolRows.push({
      slug: entry.slug,
      name: typeof entry.name === 'string' && entry.name ? entry.name : entry.slug,
      category: typeof entry.category === 'string' ? entry.category : null,
      chains: Array.isArray(entry.chains)
        ? entry.chains.filter((chain: any) => typeof chain === 'string') : [],
      tvl_usd: modelApi.num(entry.tvl_usd, 0),
      change_7d: typeof entry.change_7d === 'number' && isFinite(entry.change_7d)
        ? entry.change_7d : null,
      mcap_usd: typeof entry.mcap_usd === 'number' && isFinite(entry.mcap_usd)
        ? entry.mcap_usd : null,
      listed_at: typeof entry.listed_at === 'string' ? entry.listed_at : null,
      gecko_id: entry.gecko_id ?? null,
      symbol: entry.symbol ?? null }); }
  return { as_of: typeof parsed?.as_of === 'string'
      ? parsed.as_of : '2026-11-14',
    floor_usd: modelApi.num(parsed?.floor_usd, 50_000_000),
    protocols: protocolRows,
    watchlist: Array.isArray(parsed?.watchlist)
      ? parsed.watchlist.filter((slug: any) => typeof slug === 'string') : [] }; }

export function assembleRadar(snapshot: AnyRecord): AnyRecord {
  const asOfMillis = Date.parse(`${snapshot.as_of}T00:00:00Z`);
  const protocolRows: AnyRecord[] = snapshot.protocols;
  const watchlistSlugs = new Set<string>(snapshot.watchlist);
  for (const protocol of protocolRows) {
    protocol._exclusion = modelApi.setAsideReason(protocol);
    protocol._features = modelApi.raw(protocol, asOfMillis);
    protocol._listedDays = modelApi.ageDays(protocol, asOfMillis); }
  const boardCandidates = protocolRows.filter(
    (protocol) => protocol._exclusion === null || watchlistSlugs.has(protocol.slug));
  const oddsTraining = protocolRows
    .filter((protocol) => protocol.listed_at &&
      (modelApi.hasToken(protocol) || protocol._exclusion === null))
    .map((protocol) => ({
      slug: protocol.slug, y: modelApi.hasToken(protocol) ? 1 : 0,
      cat: protocol._features.cat,
      age: protocol._features.age, ageH1: protocol._features.ageH1,
      ageH2: protocol._features.ageH2, ageH4: protocol._features.ageH4,
      lt: protocol._features.lt, ch: protocol._features.ch,
      primary: protocol._features.primary,
      chainList: protocol._features.chainList,
      chains: protocol._features.chains, slugLen: protocol._features.slugLen,
      listed: Date.parse(`${String(protocol.listed_at).slice(0, 10)}T00:00:00Z`) }));
  const pricedPeers = protocolRows
    .filter((protocol) => modelApi.hasToken(protocol) && protocol.mcap_usd > 0 &&
      !modelApi.WRAPPED_CATS[protocol.category])
    .map((protocol) => ({
      slug: protocol.slug, name: protocol.name, cat: protocol._features.cat,
      tvl: protocol.tvl_usd, mcap: protocol.mcap_usd,
      lt: protocol._features.lt, ch: protocol._features.ch,
      age: protocol._features.age, chains: protocol._features.chains,
      slugLen: protocol._features.slugLen,
      logCap: Math.log10(protocol.mcap_usd) }));

  const shippedOddsSpec = modelApi.ODDS_SPECS[6];
  const shippedValueFields = modelApi.VALUE_SPECS[4][1];
  const oddsEvidenceRows = modelApi.oddsEvidence(oddsTraining);
  const valueEvidenceRows = modelApi.valueEvidence(pricedPeers);
  const uncertaintyBands = modelApi.residualBands(
    pricedPeers, valueEvidenceRows[valueEvidenceRows.shipped].oof);
  const fittedValue = modelApi.valueFit(pricedPeers, shippedValueFields, 20);
  const candidateFeatures = boardCandidates.map(
    (protocol) => ({ ...protocol._features, slug: protocol.slug }));
  const candidateOdds = modelApi.oddsPredict(
    oddsTraining, candidateFeatures, shippedOddsSpec).p;
  const rankRanges = modelApi.bootstrapRanks(
    oddsTraining, pricedPeers, candidateFeatures, 100);

  const peerHeldOut = valueEvidenceRows[valueEvidenceRows.shipped].oof;
  const rankedRows = boardCandidates.map((protocol, candidateIdx) => {
    const launchValue = Math.pow(10, fittedValue.predict(candidateFeatures[candidateIdx]));
    const impliedValue = launchValue * candidateOdds[candidateIdx];
    const categoryPeerCount = fittedValue.counts[protocol._features.cat] || 0;
    const confidenceGrade =
      categoryPeerCount >= 8 && protocol._listedDays !== null &&
        protocol.tvl_usd >= snapshot.floor_usd ? 'A'
      : categoryPeerCount >= 4 && protocol._listedDays !== null ? 'B'
      : protocol._listedDays !== null || categoryPeerCount >= 2 ? 'C' : 'D';
    const nearestPeers = pricedPeers
      .map((peer, peerIdx) => ({
        name: peer.name, cat: peer.cat, tvl: peer.tvl, mcap: peer.mcap,
        dist: Math.abs(peer.lt - protocol._features.lt) +
          (peer.cat === protocol._features.cat ? 0 : 0.35),
        miss: Math.pow(10, Math.abs(peer.logCap - peerHeldOut[peerIdx])),
        heldOut: Math.pow(10, peerHeldOut[peerIdx]) }))
      .sort((left, right) => left.dist - right.dist).slice(0, 5)
      .map(({ dist, ...peerRest }) => peerRest);
    const boardRow: AnyRecord = {
      slug: protocol.slug, name: protocol.name,
      category: protocol.category || 'Uncategorised',
      chains: protocol.chains, tvl: protocol.tvl_usd,
      change7d: protocol.change_7d, ageDays: protocol._listedDays,
      watchlist: watchlistSlugs.has(protocol.slug),
      tier: watchlistSlugs.has(protocol.slug) ? 'Watchlist'
        : protocol.tvl_usd >= snapshot.floor_usd ? 'Off-list' : 'Early',
      odds: candidateOdds[candidateIdx], ifLaunches: launchValue,
      implied: impliedValue,
      lo50: impliedValue * Math.pow(10, uncertaintyBands.p25),
      hi50: impliedValue * Math.pow(10, uncertaintyBands.p75),
      lo80: impliedValue * Math.pow(10, uncertaintyBands.p10),
      hi80: impliedValue * Math.pow(10, uncertaintyBands.p90),
      rankRange: rankRanges[candidateIdx], confidence: confidenceGrade,
      catPeers: categoryPeerCount,
      catOffset: fittedValue.offsets[protocol._features.cat] || 0,
      raw: candidateFeatures[candidateIdx], comps: nearestPeers };
    boardRow.farm = farmApi.economics(boardRow);
    boardRow.steps = farmApi.steps(boardRow);
    return boardRow; });
  rankedRows.sort((left, right) =>
    right.implied - left.implied || (left.slug < right.slug ? -1 : 1));
  rankedRows.forEach((row, rowIdx) => { row.rank = rowIdx + 1; });

  const auditCounts: Record<string, number> = {
    total: protocolRows.length, ranked: rankedRows.length,
    watchlist: rankedRows.filter((row) => row.watchlist).length,
    offList: rankedRows.filter((row) => row.tier === 'Off-list').length,
    early: rankedRows.filter((row) => row.tier === 'Early').length,
    token: protocolRows.filter((protocol) => modelApi.hasToken(protocol)).length,
    wrappedCat: protocolRows.filter(
      (protocol) => protocol._exclusion === 'wrapped / staked / bridge / CEX').length,
    version: protocolRows.filter(
      (protocol) => protocol._exclusion === 'version tail').length,
    wrappedName: protocolRows.filter(
      (protocol) => protocol._exclusion === 'wrapped / exchange name').length };
  const largestSetAside = protocolRows
    .filter((protocol) => !modelApi.hasToken(protocol) && protocol._exclusion !== null)
    .sort((left, right) => right.tvl_usd - left.tvl_usd).slice(0, 8)
    .map((protocol) => ({ name: protocol.name, tvl: protocol.tvl_usd }));
  const fullLedger = protocolRows.map((protocol) => ({
    slug: protocol.slug, name: protocol.name,
    category: protocol.category || 'Uncategorised',
    tvl: protocol.tvl_usd, token: modelApi.hasToken(protocol),
    verdict: watchlistSlugs.has(protocol.slug) ? 'Ranked · watchlist'
      : protocol._exclusion === null ? 'Ranked'
      : `Set aside · ${protocol._exclusion}` }))
    .sort((left, right) => right.tvl - left.tvl);
  const totalImplied = rankedRows.reduce(
    (acc, row) => acc + Math.round(row.implied), 0);
  let checksumValue = 2166136261;
  for (const row of rankedRows) {
    const checksumText = `${row.slug}:${Math.round(row.implied)};`;
    for (let charIdx = 0; charIdx < checksumText.length; charIdx++) {
      checksumValue ^= checksumText.charCodeAt(charIdx);
      checksumValue = Math.imul(checksumValue, 16777619); } }
  const dashboardData = {
    asOf: snapshot.as_of, floor: snapshot.floor_usd, audit: auditCounts,
    neverRanked: largestSetAside, rows: rankedRows, train: oddsTraining,
    peers: pricedPeers, bands: uncertaintyBands, totalImplied,
    checksum: (checksumValue >>> 0).toString(16),
    oddsHead: { n: oddsTraining.length,
      pos: oddsTraining.reduce((acc, row) => acc + row.y, 0),
      auc: oddsEvidenceRows[oddsEvidenceRows.shipped].auc,
      brier: oddsEvidenceRows[oddsEvidenceRows.shipped].brier,
      wfAuc: oddsEvidenceRows[oddsEvidenceRows.shipped].wfAuc,
      wfBrier: oddsEvidenceRows[oddsEvidenceRows.shipped].wfBrier },
    valueHead: { n: pricedPeers.length,
      miss: valueEvidenceRows[valueEvidenceRows.shipped].miss,
      rmse: valueEvidenceRows[valueEvidenceRows.shipped].rmse,
      within4: valueEvidenceRows[valueEvidenceRows.shipped].within4 },
    ledger: fullLedger };
  const boardRows = rankedRows.map((row) => ({
    slug: row.slug, name: row.name, rank: row.rank,
    implied_value_usd: Math.max(1, Math.round(row.implied)),
    farm_steps: row.steps }));
  return { data: dashboardData, boardRows,
    dataScript: `window.LEDGER_DATA = ${JSON.stringify(dashboardData)};\n` }; }

export function findBoardProblem(
  boardRows: AnyRecord[], snapshot: AnyRecord): string | null {
  if (boardRows.length < 100 || boardRows.length > 4000) {
    return `rows ${boardRows.length}`; }
  const boardSlugs = new Set(boardRows.map((row) => row.slug));
  if (boardSlugs.size !== boardRows.length) return 'duplicate slug';
  for (const watchSlug of snapshot.watchlist) {
    if (!boardSlugs.has(watchSlug)) return `watchlist missing ${watchSlug}`; }
  for (let rowIdx = 0; rowIdx < boardRows.length; rowIdx++) {
    const row = boardRows[rowIdx];
    if (row.rank !== rowIdx + 1) return 'rank sequence';
    if (rowIdx && row.implied_value_usd > boardRows[rowIdx - 1].implied_value_usd) {
      return 'value rises'; }
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 ||
        row.farm_steps.length > 12) {
      return `farm steps ${row.slug}`; }
    for (const stepText of row.farm_steps) {
      if (typeof stepText !== 'string' || stepText.trim().length < 20 ||
          stepText.trim().length > 600) {
        return `farm step length ${row.slug}`; } } }
  return null; }
