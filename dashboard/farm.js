/* Costed farm verdicts for Ledgerlight rows.
   The modelled drop is an assumption and is labelled as one wherever
   it is printed: a fixed share of implied value, divided pro-rata by
   TVL. Fees use typical transaction costs on the cheapest available
   chain, and hands-on time allows 45 minutes of setup and exit plus
   ten minutes a week across twelve weeks. No points programme is
   invented here; readers are told to check the protocol itself and
   never to pay in order to claim. */
(function (globalScope) { 'use strict';
  var PLAN_POSITION = 7500, PLAN_DROP_SHARE = 0.075;
  var PLAN_WEEKS = 12, PLAN_HANDS_HOURS = 2.75;
  var FEE_BY_CHAIN = {
    Ethereum: 3, Solana: 0.25, Base: 0.4, Arbitrum: 0.4, Optimism: 0.4,
    Polygon: 0.1, BNB: 0.3, Avalanche: 0.5, Monad: 0.2, Hyperliquid: 0.5,
    Sui: 0.1, Aptos: 0.1, Berachain: 0.2, Sonic: 0.1, Sei: 0.1, Tron: 1,
    Bitcoin: 2, Bittensor: 0.5 };
  function pickCheapestChain(chainNames) {
    var chosenChain = null, chosenFee = 0.6;
    (chainNames || []).forEach(function (chainName) {
      var chainFee = FEE_BY_CHAIN[chainName] === undefined
        ? 0.6 : FEE_BY_CHAIN[chainName];
      if (chosenChain === null || chainFee < chosenFee) {
        chosenChain = chainName; chosenFee = chainFee; } });
    return { chain: chosenChain || 'its cheapest chain', fee: chosenFee }; }
  /* The plan spans seventeen transactions: funding, entry, twelve
     weekly actions, a check, the exit and the final sweep. */
  function farmEconomics(boardRow, positionOverride, dropShareOverride) {
    var position = positionOverride || PLAN_POSITION;
    var dropShare = dropShareOverride === undefined
      ? PLAN_DROP_SHARE : dropShareOverride;
    var cheapest = pickCheapestChain(boardRow.chains);
    var modelledDrop = boardRow.implied * dropShare * position /
      Math.max(1, boardRow.tvl);
    var totalFees = cheapest.fee * 17;
    var netAfterFees = modelledDrop - totalFees;
    /* Carry assumes a 4% T-bill rate over the plan horizon. */
    var carryCost = position * 0.04 * PLAN_WEEKS / 52;
    var verdictLabel = netAfterFees / PLAN_HANDS_HOURS >= 50 &&
        netAfterFees > carryCost ? 'Farm now'
      : netAfterFees > 0 ? 'Marginal' : 'Skip';
    return { chain: cheapest.chain, fee: cheapest.fee, drop: modelledDrop,
      fees: totalFees, net: netAfterFees, carry: carryCost,
      netHour: netAfterFees / PLAN_HANDS_HOURS, verdict: verdictLabel,
      position: position, dropShare: dropShare }; }
  var ACTION_BY_CATEGORY = {
    Dexs: 'swap a small pair both ways and, if the pool is deep, leave a ' +
      'thin LP position you can exit in one transaction',
    Lending: 'supply a blue-chip asset, borrow a small amount against it, ' +
      'and repay on a schedule so both sides of the book see you',
    Derivatives: 'open a small hedged position, close it the same week, ' +
      'and repeat rather than leaving leverage unattended',
    'Risk Curators': 'deposit into a vault whose curator and underlying ' +
      'markets you can name, because stacked vault risk is the cost of the yield',
    RWA: 'buy the smallest eligible tranche only after reading who ' +
      'custodies the underlying asset and how redemption works',
    Yield: 'deposit into the plainest vault, harvest weekly, and never ' +
      'chase a boosted rate into a market you cannot explain',
    'Yield Aggregator': 'deposit into the plainest vault, harvest weekly, ' +
      'and never chase a boosted rate into a market you cannot explain',
    CDP: 'mint a small amount against over-collateral, keep the ratio ' +
      'boring, and repay before any volatile week',
    'Basis Trading': 'run the cash-and-carry leg at small size and close ' +
      'both legs together; never leave one leg naked',
    'Onchain Capital Allocator': 'deposit into a vault whose curator and ' +
      'underlying markets you can name, because stacked vault risk is the cost of the yield',
    Restaking: 'restake a small amount only if you can name the operator ' +
      'and the slashing conditions in one sentence',
    'Prediction Market': 'place small, priced bets you would defend in ' +
      'writing; volume from guessing is just a fee donation',
    Payments: 'route a real small payment through it monthly so the ' +
      'activity is genuine use, not wash volume',
    Chain: 'bridge a small amount in, use two native apps weekly, and ' +
      'bridge back out once to prove the exit works',
    Indexes: 'hold the index token in the same wallet and rebalance only ' +
      'when the protocol itself does' };
  function categoryAction(categoryName) {
    return ACTION_BY_CATEGORY[categoryName] ||
      'use the core product at small size in a way you can explain, and log every transaction'; }
  function formatDollars(amount) {
    return '$' + Math.round(amount).toLocaleString('en-US'); }
  /* Six to eight concrete steps, shaped by chain, scale and age. */
  function farmSteps(boardRow) {
    var economics = farmEconomics(boardRow);
    var isLarge = boardRow.tvl >= 5e8;
    var isLongLived = boardRow.ageDays !== null && boardRow.ageDays >= 730;
    var stepList = [
      'Day 1: set up a fresh wallet for ' + boardRow.name + ' only on ' +
        economics.chain + ', its cheapest chain; keep the seed on a ' +
        'hardware wallet or offline' +
        (boardRow.watchlist ? '. It is on the house watchlist.' : '.'),
      'Day 1: verify ' + boardRow.name + ' on its DefiLlama page (slug ' +
        boardRow.slug + ') and follow only the official app link from ' +
        'there; bookmark it and never sign anything sent by DM.',
      'Day 1: fund the wallet with the plan position of ' +
        formatDollars(PLAN_POSITION) + ' plus a ' +
        formatDollars(Math.max(3, economics.fee * 10)) +
        ' gas buffer on ' + economics.chain + '.',
      'Day 1: enter at plan size: ' + categoryAction(boardRow.category) + '.',
      'Weekly x12: repeat one qualifying action every week for 12 weeks — ' +
        'a small top-up, swap, borrow or vote — always from the same ' +
        'wallet so the activity reads as one farmer, in the same ' +
        '10-minute sitting.' ];
    if (isLarge) stepList.push(
      'Weekly: at ' + formatDollars(boardRow.tvl) + ' TVL your share is ' +
      'diluted, so consistency beats size; do not raise the position to ' +
      'chase the modelled drop.');
    if (isLongLived) stepList.push(
      'Weekly: it has run ' + Math.round(boardRow.ageDays / 30) +
      ' months recording no token; check its own points or rewards page ' +
      'in the same sitting and claim only through links the protocol ' +
      'itself publishes — never pay to claim.');
    else stepList.push(
      'Weekly: check its own points or rewards page in the same 10 ' +
      'minutes and claim only through links the protocol itself ' +
      'publishes — never pay to claim.');
    stepList.push(
      'Exit trigger: stop adding if TVL falls 20% from ' +
      formatDollars(boardRow.tvl) + ' or the app asks for an approval ' +
      'you cannot read; queue an exit instead of averaging down.');
    stepList.push(
      'Week 12: log the wallet, dates, amounts and transaction hashes, ' +
      'then unwind in reverse order and move the funds back to cold storage.');
    return stepList; }
  var exportedApi = {
    POSITION: PLAN_POSITION, DROP_SHARE: PLAN_DROP_SHARE, WEEKS: PLAN_WEEKS,
    HANDS_H: PLAN_HANDS_HOURS, cheapestChain: pickCheapestChain,
    economics: farmEconomics, steps: farmSteps };
  globalScope.LedgerFarm = exportedApi;
  if (typeof module !== 'undefined' && module.exports) module.exports = exportedApi;
})(typeof window === 'undefined' ? globalThis : window);
