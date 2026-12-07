// Plain-English explanations behind the ⓘ buttons. info('key') returns the button HTML.
export const HELP = {
  verdict: ['MarketPilot verdict', 'Adds up evidence from 10 areas (trend, structure, zones, volume, options, news, fundamentals, macro, risk/reward…) into a 0–100 “setup quality” score, plus a separate direction (bullish or bearish). 70+ = STRONG, 50+ = BUY/SELL, otherwise WAIT. It measures how much evidence lines up — it is NOT the chance a trade wins. Missing data lowers the score instead of being guessed.'],
  coverage: ['Data coverage', 'How much of the evidence was actually available. If options, news or fundamentals haven’t loaded (or don’t exist for this ticker), coverage drops and the verdict leans toward WAIT.'],
  risk: ['Risk manager', 'A safety check that can override the score. It vetoes setups with poor reward vs risk (below 1:2), very low trading volume, stale prices or too little data, and warns about earnings coming up.'],
  scalper: ['Pro Scalper', 'A short-term checklist (best on 1–15 minute charts): price vs VWAP, fast vs slow moving averages, the bigger-timeframe trend, momentum, unusually high volume and a confirming candle. When 5 of 6 line up it gives a plan: where to enter, where to exit if wrong (stop-loss), and three profit targets.'],
  rr: ['Risk : reward', 'How much you could make vs. lose. 1:2 means the target is twice as far from your entry as your stop-loss. Many traders skip anything below 1:2.'],
  stop: ['Stop-loss & trailing stop', 'The stop-loss is the price where the idea is proven wrong and you exit to limit the loss. A trailing stop follows the price up (for a long) by a fixed distance, locking in profit.'],
  momentum: ['Momentum score', 'A quick −100 to +100 technical reading for this timeframe (moving averages, RSI, MACD, recent patterns). Positive = bullish momentum. The scanner and watchlist chips use it.'],
  structure: ['Market structure (BOS / CHoCH)', 'Trends are a series of swing highs and lows. Higher highs + higher lows = uptrend. BOS (break of structure) = price breaks a swing in the trend’s direction, so the trend continues. CHoCH (change of character) = the first break against the trend, an early reversal warning. MSS = a CHoCH with a strong candle.'],
  zones: ['Supply & demand zones', 'Price areas where a quiet pause was followed by a sharp move. Demand (green) = buyers previously overwhelmed sellers there; supply (red) = the opposite. Fresh zones haven’t been revisited yet. These are price-pattern estimates, not proof of big-money orders.'],
  sweeps: ['Liquidity sweep', 'Price briefly pokes past an obvious high or low (where many stop-losses sit), then snaps back. Bullish sweep = dips below a low and closes back above it. “Confirmed” needs follow-through and extra volume; “potential” doesn’t yet.'],
  absorption: ['Absorption bubbles (estimated)', 'A candle with very high volume but a small price range — lots of trading that didn’t move price, suggesting big passive orders soaked it up. Bigger bubble = stronger. Estimated from candle data only; true order flow needs paid tick data.'],
  fvg: ['Fair value gap & order block', 'A fair value gap is a 3-candle jump that left a price gap; price often returns to fill it. An order block is the last opposite candle before a strong move — often revisited. Both are price-based estimates.'],
  vp: ['Volume profile (POC / VAH / VAL)', 'Where the most trading happened by price. POC = the busiest price. VAH/VAL = the top and bottom of the range holding 70% of volume. Price often reacts at these levels.'],
  levels: ['Key levels', 'PDH/PDL = previous day high/low. PMH/PML = pre-market high/low. ORB = opening range (first 15 minutes). PWH/PWL = previous week high/low. Traders watch these for bounces and breakouts.'],
  rvol: ['Relative volume (RVOL)', 'Current volume compared with the normal amount. 2× means twice the usual trading — something is happening. Moves on high RVOL are more trustworthy.'],
  atr: ['ATR (average true range)', 'The typical size of one candle’s move. Used to set stops that aren’t too tight: e.g. a stop 1–2 ATR away gives normal noise room.'],
  indicators: ['RSI, MACD, ADX…', 'RSI (0–100): above 70 = stretched up, below 30 = stretched down. MACD: momentum turning up (above 0) or down. Stochastic: similar to RSI, faster. ADX: trend strength (above 25 = trending, below 20 = choppy). MFI: RSI that includes volume.'],
  mtf: ['Timeframes', 'The same stock can be rising on a 5-minute chart and falling on the daily. Scalpers watch 1–5m, day traders 15m–1H, swing traders 4H–1D, investors 1W–1M. “Aligned” means every timeframe agrees.'],
  options: ['Options basics', 'Calls profit if the stock rises, puts if it falls. Green/red bars show call vs put activity (volume today, open interest = contracts still open). Put/call ratio above 1 = more puts. This shows activity, not certainty — options are also sold or used as insurance.'],
  maxpain: ['Max pain & expected move', 'Max pain = the price where the most options would expire worthless; some traders think price drifts toward it near expiration (weak evidence). Expected move = how far the options market prices the stock could move by expiration (±).'],
  gex: ['Gamma exposure (estimated)', 'An estimate of how option dealers may hedge. Positive gamma tends to calm price moves; negative gamma can amplify them. Based on assumptions about who owns the options, so treat it as a rough guide.'],
  iv: ['Implied vs historical volatility', 'Implied volatility (IV) = how much movement options are pricing in. Historical volatility (HV) = how much the stock actually moved recently. IV much higher than HV = options are expensive.'],
  analysts: ['Analysts & ownership', 'Wall Street ratings and price targets (opinions, often late), insider buys/sells (executives — filed within ~2 days), big institutions’ holdings (filed quarterly, up to 45 days late) and short interest (bets against the stock, updated twice a month).'],
  short: ['Short interest & squeeze', '% of shares sold short = bets the price falls. Days to cover = how many days of normal volume it would take shorts to buy back. High on both = squeeze risk if the price rises.'],
  mood: ['Market mood', 'MarketPilot’s own 0–100 gauge combining volatility (VIX), S&P momentum, stocks vs bonds, breadth and put/call. Low = fear, high = greed. Not CNN’s index.'],
  breadth: ['Breadth', 'How many stocks are participating. If the index rises but most stocks fall, gains are narrow (riskier). % above the 50/200-day average shows how many are in uptrends.'],
  macro: ['Macro data', 'Economy-wide numbers from the Federal Reserve’s FRED database. Rising yields and inflation usually pressure growth/tech stocks; rising unemployment hurts cyclical companies. An inverted yield curve (10y below 2y) has often come before recessions.'],
  rotation: ['Sector rotation', 'Which sectors are beating the S&P 500 over the last month. Money moving into tech/consumer = risk-on; into utilities/staples/health care = defensive (risk-off).'],
  simple: ['Simple vs Pro mode', 'Simple hides the advanced overlays and cards and shows just the chart, the verdict, the trade plan and key levels. Pro shows everything.'],
};

export const info = (key) => (HELP[key] ? `<button type="button" class="info-btn" data-help="${key}" aria-label="What is ${HELP[key][0]}?">ⓘ</button>` : '');

export function showHelp(key) {
  const h = HELP[key];
  if (!h) return;
  let el = document.getElementById('help-sheet');
  if (!el) {
    el = document.createElement('div');
    el.id = 'help-sheet';
    el.className = 'help-sheet';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('.help-close')) el.hidden = true; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') el.hidden = true; });
  }
  el.innerHTML = `<div class="help-card"><div class="help-head"><b></b><button type="button" class="icon-btn help-close" aria-label="Close">✕</button></div><p></p></div>`;
  el.querySelector('b').textContent = h[0];
  el.querySelector('p').textContent = h[1];
  el.hidden = false;
  el.querySelector('.help-close').focus();
}
