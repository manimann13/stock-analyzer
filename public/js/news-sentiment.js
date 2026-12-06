// Rules-based headline classifier (keyword lexicon). Transparent but crude: it reads headlines only,
// not articles. An LLM-based classifier can replace it once an API key is configured.
const BULL = ['beat', 'beats', 'surge', 'surges', 'soar', 'soars', 'jump', 'jumps', 'rally', 'rallies', 'upgrade', 'upgrades', 'upgraded', 'raises', 'raised', 'record', 'strong', 'outperform', 'partnership', 'contract', 'approval', 'approved', 'buyback', 'tops', 'exceeds', 'bullish', 'gains', 'climbs', 'rises', 'wins', 'expands', 'launches', 'breakthrough', 'higher', 'boost', 'boosts', 'accelerat', 'all-time high'];
const BEAR = ['miss', 'misses', 'plunge', 'plunges', 'plummet', 'sink', 'sinks', 'slump', 'falls', 'drop', 'drops', 'downgrade', 'downgrades', 'downgraded', 'cuts', 'lowers', 'lawsuit', 'probe', 'investigation', 'recall', 'weak', 'warning', 'warns', 'bearish', 'decline', 'declines', 'loses', 'sell-off', 'selloff', 'tariff', 'ban', 'fraud', 'delay', 'layoffs', 'resigns', 'halt', 'offering', 'dilution', 'short seller', '52-week low', 'slides', 'tumbles', 'lower', 'rout', 'crash'];
const HIGH = ['earnings', 'guidance', 'forecast', 'outlook', 'downgrade', 'upgrade', 'acquisition', 'acquire', 'merger', 'fda', 'sec ', 'doj', 'lawsuit', 'tariff', 'offering', 'split', 'buyback', 'ceo', 'bankruptcy', 'recall', 'contract', 'price target', 'fed', 'rate'];
const RUMOR = /\b(reportedly|rumou?r|sources say|people familiar|considering|weighs|in talks|could|may|might|speculat)/i;

const count = (t, words) => words.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0);

export function classifyHeadline(n, now = Date.now() / 1000) {
  const t = ` ${String(n.title || '').toLowerCase()} `;
  const b = count(t, BULL), s = count(t, BEAR);
  const score = b + s ? (b - s) / (b + s) : 0;
  const ageH = (now - (n.time || now)) / 3600;
  return {
    sentiment: score > 0.2 ? 'bullish' : score < -0.2 ? 'bearish' : 'neutral',
    score,
    impact: count(t, HIGH) ? 'high' : b + s >= 2 ? 'medium' : 'low',
    urgency: ageH < 2 ? 'breaking' : ageH < 24 ? 'today' : 'older',
    rumor: RUMOR.test(n.title || ''),
  };
}

export function newsSummary(items, now = Date.now() / 1000) {
  const recent = (items || []).filter((n) => now - n.time < 7 * 86400).map((n) => ({ ...n, cls: classifyHeadline(n, now) }));
  if (!recent.length) return { count: 0, avg: 0, bullish: 0, bearish: 0, high: [] };
  const w = (n) => (n.cls.impact === 'high' ? 2 : 1) * (n.cls.rumor ? 0.5 : 1);
  const tw = recent.reduce((a, n) => a + w(n), 0);
  return {
    count: recent.length,
    avg: recent.reduce((a, n) => a + n.cls.score * w(n), 0) / tw,
    bullish: recent.filter((n) => n.cls.sentiment === 'bullish').length,
    bearish: recent.filter((n) => n.cls.sentiment === 'bearish').length,
    high: recent.filter((n) => n.cls.impact === 'high'),
  };
}
