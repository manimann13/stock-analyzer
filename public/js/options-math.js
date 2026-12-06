// Options-chain analytics (pure). Call/put volume describes activity, NOT direction: options can be bought,
// sold or used as hedges. Gamma exposure assumes dealers are long calls / short puts — a common but unverified convention.

const phi = (x) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
export function bsGamma(S, K, T, iv, r = 0.045) {
  if (!(S > 0 && K > 0 && T > 0 && iv > 0)) return 0;
  const d1 = (Math.log(S / K) + (r + 0.5 * iv * iv) * T) / (iv * Math.sqrt(T));
  return phi(d1) / (S * iv * Math.sqrt(T));
}

const mid = (o) => (o.b > 0 && o.a > 0 ? (o.b + o.a) / 2 : o.l || 0);

export function optionsAnalytics(chain, { now = Date.now() / 1000 } = {}) {
  const S = chain.price, calls = chain.calls || [], puts = chain.puts || [];
  const sum = (arr, k) => arr.reduce((a, o) => a + (o[k] || 0), 0);
  const callVol = sum(calls, 'v'), putVol = sum(puts, 'v'), callOI = sum(calls, 'oi'), putOI = sum(puts, 'oi');
  const days = Math.max(0.5, (chain.expiration + 16 * 3600 - now) / 86400);
  const T = days / 365;

  const strikes = [...new Set([...calls, ...puts].map((o) => o.k))].sort((a, b) => a - b);
  let maxPain = null, best = Infinity;
  for (const K of strikes) {
    let pain = 0;
    for (const c of calls) pain += c.oi * Math.max(0, K - c.k);
    for (const p of puts) pain += p.oi * Math.max(0, p.k - K);
    if (pain < best) { best = pain; maxPain = K; }
  }

  const atmK = strikes.reduce((b, k) => (Math.abs(k - S) < Math.abs(b - S) ? k : b), strikes[0]);
  const atmC = calls.find((o) => o.k === atmK), atmP = puts.find((o) => o.k === atmK);
  const ivs = [atmC?.iv, atmP?.iv].filter((x) => x > 0.01);
  const atmIV = ivs.length ? ivs.reduce((a, b) => a + b, 0) / ivs.length : null;
  const straddle = atmC && atmP ? mid(atmC) + mid(atmP) : null;
  const ivMove = atmIV ? S * atmIV * Math.sqrt(T) : null;

  const byStrike = strikes.map((K) => {
    const c = calls.find((o) => o.k === K) || {}, p = puts.find((o) => o.k === K) || {};
    const gc = (c.oi || 0) * bsGamma(S, K, T, c.iv), gp = (p.oi || 0) * bsGamma(S, K, T, p.iv);
    return { k: K, cv: c.v || 0, pv: p.v || 0, coi: c.oi || 0, poi: p.oi || 0, civ: c.iv ?? null, piv: p.iv ?? null, gex: (gc - gp) * 100 * S * S * 0.01 };
  });
  const near = byStrike.filter((r) => Math.abs(r.k - S) <= S * 0.2);
  const totalGex = byStrike.reduce((a, r) => a + r.gex, 0);
  const top = (key, n = 5) => [...byStrike].sort((a, b) => b[key] - a[key]).slice(0, n).filter((r) => r[key] > 0);

  const unusual = [
    ...calls.map((o) => ({ ...o, type: 'call' })), ...puts.map((o) => ({ ...o, type: 'put' })),
  ].filter((o) => o.v >= 500 && o.v > 2 * Math.max(1, o.oi)).sort((a, b) => b.v - a.v).slice(0, 10)
    .map((o) => ({ type: o.type, k: o.k, v: o.v, oi: o.oi, iv: o.iv, premium: o.v * mid(o) * 100 }));

  const otm = (arr, below) => arr.filter((o) => (below ? o.k < S * 0.95 && o.k > S * 0.85 : o.k > S * 1.05 && o.k < S * 1.15) && o.iv > 0.01);
  const avgIv = (arr) => (arr.length ? arr.reduce((a, o) => a + o.iv, 0) / arr.length : null);
  const putSkew = avgIv(otm(puts, true)), callSkew = avgIv(otm(calls, false));

  return {
    days, callVol, putVol, callOI, putOI,
    pcVol: callVol ? putVol / callVol : null, pcOI: callOI ? putOI / callOI : null,
    maxPain, atmK, atmIV, straddle, ivMove, expectedMove: straddle ?? ivMove,
    byStrike: near.length ? near : byStrike, totalGex, gexFlip: totalGex >= 0 ? 'positive' : 'negative',
    topCallOI: top('coi'), topPutOI: top('poi'), topCallVol: top('cv'), topPutVol: top('pv'),
    unusual, skew: putSkew != null && callSkew != null ? putSkew - callSkew : null,
  };
}
