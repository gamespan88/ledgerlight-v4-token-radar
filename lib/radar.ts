// Ledgerlight data assembly: snapshot in, board + dashboard data out.
// All modelling lives in dashboard/model.js and dashboard/farm.js, the same
// files the page loads, so the gate's board and the screen agree by
// construction. Deterministic: seeded bootstrap, no clock, no network.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../dashboard/model.js');
const F = require('../dashboard/farm.js');

type Row = Record<string, any>;

export function parseSnapshot(text: string): Row {
  const raw = JSON.parse(text);
  const seen = new Set<string>();
  const protocols: Row[] = [];
  for (const p of Array.isArray(raw?.protocols) ? raw.protocols : []) {
    if (!p || typeof p.slug !== 'string' || !p.slug || seen.has(p.slug)) continue;
    seen.add(p.slug);
    protocols.push({
      slug: p.slug,
      name: typeof p.name === 'string' && p.name ? p.name : p.slug,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c: any) => typeof c === 'string') : [],
      tvl_usd: M.num(p.tvl_usd, 0),
      change_7d: typeof p.change_7d === 'number' && isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: p.gecko_id ?? null,
      symbol: p.symbol ?? null,
    });
  }
  return {
    as_of: typeof raw?.as_of === 'string' ? raw.as_of : '2026-11-14',
    floor_usd: M.num(raw?.floor_usd, 50_000_000),
    protocols,
    watchlist: Array.isArray(raw?.watchlist)
      ? raw.watchlist.filter((s: any) => typeof s === 'string') : [],
  };
}

export function buildRadar(snapshot: Row): Row {
  const asOfMs = Date.parse(`${snapshot.as_of}T00:00:00Z`);
  const protocols: Row[] = snapshot.protocols;
  const watch = new Set<string>(snapshot.watchlist);
  for (const p of protocols) {
    p._reason = M.setAsideReason(p);
    p._raw = M.raw(p, asOfMs);
    p._ageDays = M.ageDays(p, asOfMs);
  }
  const candidates = protocols.filter((p) => p._reason === null || watch.has(p.slug));
  const train = protocols
    .filter((p) => p.listed_at && (M.hasToken(p) || p._reason === null))
    .map((p) => ({
      slug: p.slug, y: M.hasToken(p) ? 1 : 0, cat: p._raw.cat,
      age: p._raw.age, ageH1: p._raw.ageH1, ageH2: p._raw.ageH2,
      ageH4: p._raw.ageH4, lt: p._raw.lt, ch: p._raw.ch,
      primary: p._raw.primary, chainList: p._raw.chainList,
      chains: p._raw.chains, slugLen: p._raw.slugLen,
      listed: Date.parse(`${String(p.listed_at).slice(0, 10)}T00:00:00Z`),
    }));
  const peers = protocols
    .filter((p) => M.hasToken(p) && p.mcap_usd > 0 && !M.WRAPPED_CATS[p.category])
    .map((p) => ({
      slug: p.slug, name: p.name, cat: p._raw.cat, tvl: p.tvl_usd, mcap: p.mcap_usd,
      lt: p._raw.lt, ch: p._raw.ch, age: p._raw.age, chains: p._raw.chains,
      slugLen: p._raw.slugLen, logCap: Math.log10(p.mcap_usd),
    }));

  const oddsSpec = M.ODDS_SPECS[6];
  const valueSpec = M.VALUE_SPECS[4][1];
  const oddsEvidence = M.oddsEvidence(train);
  const valueEvidence = M.valueEvidence(peers);
  const bands = M.residualBands(peers, valueEvidence[valueEvidence.shipped].oof);
  const valueFit = M.valueFit(peers, valueSpec, 20);
  const candRaw = candidates.map((p) => ({ ...p._raw, slug: p.slug }));
  const odds = M.oddsPredict(train, candRaw, oddsSpec).p;
  const rankRanges = M.bootstrapRanks(train, peers, candRaw, 100);

  const peerOof = valueEvidence[valueEvidence.shipped].oof;
  const rows = candidates.map((p, i) => {
    const ifLaunches = Math.pow(10, valueFit.predict(candRaw[i]));
    const implied = ifLaunches * odds[i];
    const catPeers = valueFit.counts[p._raw.cat] || 0;
    const confidence = catPeers >= 8 && p._ageDays !== null && p.tvl_usd >= snapshot.floor_usd ? 'A'
      : catPeers >= 4 && p._ageDays !== null ? 'B'
      : p._ageDays !== null || catPeers >= 2 ? 'C' : 'D';
    const comps = peers
      .map((q, j) => ({
        name: q.name, cat: q.cat, tvl: q.tvl, mcap: q.mcap,
        dist: Math.abs(q.lt - p._raw.lt) + (q.cat === p._raw.cat ? 0 : 0.35),
        miss: Math.pow(10, Math.abs(q.logCap - peerOof[j])),
        heldOut: Math.pow(10, peerOof[j]),
      }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 5)
      .map(({ dist, ...rest }) => rest);
    const row: Row = {
      slug: p.slug, name: p.name, category: p.category || 'Uncategorised',
      chains: p.chains, tvl: p.tvl_usd, change7d: p.change_7d,
      ageDays: p._ageDays, watchlist: watch.has(p.slug),
      tier: watch.has(p.slug) ? 'Watchlist'
        : p.tvl_usd >= snapshot.floor_usd ? 'Off-list' : 'Early',
      odds: odds[i], ifLaunches, implied,
      lo50: implied * Math.pow(10, bands.p25), hi50: implied * Math.pow(10, bands.p75),
      lo80: implied * Math.pow(10, bands.p10), hi80: implied * Math.pow(10, bands.p90),
      rankRange: rankRanges[i], confidence, catPeers,
      catOffset: valueFit.offsets[p._raw.cat] || 0,
      raw: candRaw[i], comps,
    };
    row.farm = F.economics(row);
    row.steps = F.steps(row);
    return row;
  });
  rows.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
  rows.forEach((r, i) => { r.rank = i + 1; });

  const audit: Record<string, number> = {
    total: protocols.length, ranked: rows.length,
    watchlist: rows.filter((r) => r.watchlist).length,
    offList: rows.filter((r) => r.tier === 'Off-list').length,
    early: rows.filter((r) => r.tier === 'Early').length,
    token: protocols.filter((p) => M.hasToken(p)).length,
    wrappedCat: protocols.filter((p) => p._reason === 'wrapped / staked / bridge / CEX').length,
    version: protocols.filter((p) => p._reason === 'version tail').length,
    wrappedName: protocols.filter((p) => p._reason === 'wrapped / exchange name').length,
  };
  const neverRanked = protocols
    .filter((p) => !M.hasToken(p) && p._reason !== null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, 8)
    .map((p) => ({ name: p.name, tvl: p.tvl_usd }));
  const ledger = protocols.map((p) => ({
    slug: p.slug, name: p.name, category: p.category || 'Uncategorised',
    tvl: p.tvl_usd, token: M.hasToken(p),
    verdict: watch.has(p.slug) ? 'Ranked · watchlist'
      : p._reason === null ? 'Ranked' : `Set aside · ${p._reason}`,
  })).sort((a, b) => b.tvl - a.tvl);
  const totalImplied = rows.reduce((s, r) => s + Math.round(r.implied), 0);
  let checksum = 2166136261;
  for (const r of rows) {
    const s = `${r.slug}:${Math.round(r.implied)};`;
    for (let i = 0; i < s.length; i++) {
      checksum ^= s.charCodeAt(i);
      checksum = Math.imul(checksum, 16777619);
    }
  }
  const data = {
    asOf: snapshot.as_of, floor: snapshot.floor_usd, audit, neverRanked,
    rows, train, peers, bands, totalImplied,
    checksum: (checksum >>> 0).toString(16),
    oddsHead: {
      n: train.length, pos: train.reduce((s, r) => s + r.y, 0),
      auc: oddsEvidence[oddsEvidence.shipped].auc,
      brier: oddsEvidence[oddsEvidence.shipped].brier,
      wfAuc: oddsEvidence[oddsEvidence.shipped].wfAuc,
      wfBrier: oddsEvidence[oddsEvidence.shipped].wfBrier,
    },
    valueHead: {
      n: peers.length,
      miss: valueEvidence[valueEvidence.shipped].miss,
      rmse: valueEvidence[valueEvidence.shipped].rmse,
      within4: valueEvidence[valueEvidence.shipped].within4,
    },
    ledger,
  };
  const boardRows = rows.map((r) => ({
    slug: r.slug, name: r.name, rank: r.rank,
    implied_value_usd: Math.max(1, Math.round(r.implied)),
    farm_steps: r.steps,
  }));
  return { data, boardRows, dataScript: `window.LEDGER_DATA = ${JSON.stringify(data)};\n` };
}

export function boardIssue(boardRows: Row[], snapshot: Row): string | null {
  if (boardRows.length < 100 || boardRows.length > 4000) return `rows ${boardRows.length}`;
  const slugs = new Set(boardRows.map((r) => r.slug));
  if (slugs.size !== boardRows.length) return 'duplicate slug';
  for (const slug of snapshot.watchlist) {
    if (!slugs.has(slug)) return `watchlist missing ${slug}`;
  }
  for (let i = 0; i < boardRows.length; i++) {
    const r = boardRows[i];
    if (r.rank !== i + 1) return 'rank sequence';
    if (i && r.implied_value_usd > boardRows[i - 1].implied_value_usd) return 'value rises';
    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `farm steps ${r.slug}`;
    }
    for (const s of r.farm_steps) {
      if (typeof s !== 'string' || s.trim().length < 20 || s.trim().length > 600) {
        return `farm step length ${r.slug}`;
      }
    }
  }
  return null;
}
