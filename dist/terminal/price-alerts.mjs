// Real client-side Price Alerts Engine & Deterministic Theta Stop-Hunt Risk Sizer.
// Strictly zero inline style= attributes, zero external network calls, 100% CSP-pure.

const STORAGE_PREFIX = 'nortivo.terminal.priceAlerts.v1:';
const SOUND_KEY = 'nortivo.terminal.alertSound.v1';

export function readPriceAlerts(userKey = 'guest') {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_PREFIX + userKey) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(a => a && typeof a.id === 'string' && typeof a.symbol === 'string' && Number.isFinite(Number(a.targetPrice)) && Number(a.targetPrice) > 0).slice(0, 60);
  } catch {
    return [];
  }
}

export function savePriceAlerts(userKey = 'guest', alerts = []) {
  try {
    localStorage.setItem(STORAGE_PREFIX + userKey, JSON.stringify((alerts || []).slice(0, 60)));
  } catch {}
}

export function alertSoundEnabled() {
  try { return localStorage.getItem(SOUND_KEY) === '1'; } catch { return false; }
}

export function setAlertSoundEnabled(on) {
  try { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch {}
}

export function playAlertChime() {
  if (!alertSoundEnabled() || typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    for (const [freq, start, dur] of [[880, 0, 0.09], [1318.5, 0.085, 0.14]]) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.055, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    }
    setTimeout(() => { try { ctx.close(); } catch {} }, 400);
  } catch {}
}

export function createPriceAlert({ symbol, instrumentId = null, assetKind = 'stock', condition = 'above', targetPrice, note = '' }) {
  const sym = String(symbol || '').trim().toUpperCase();
  const px = Number(targetPrice);
  if (!sym || !Number.isFinite(px) || px <= 0) return null;
  const cond = condition === 'below' ? 'below' : 'above';
  return {
    id: `al_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    symbol: sym,
    instrumentId: instrumentId || null,
    assetKind: assetKind === 'crypto' ? 'crypto' : 'stock',
    condition: cond,
    targetPrice: px,
    note: String(note || '').trim().slice(0, 80),
    active: true,
    createdAt: new Date().toISOString(),
    triggeredAt: null,
    triggeredPrice: null,
  };
}

export function evaluatePriceAlerts(alerts, symbol, price, nowIso = new Date().toISOString()) {
  const px = Number(price);
  if (!Array.isArray(alerts) || !alerts.length || !symbol || !Number.isFinite(px) || px <= 0) {
    return { alerts, triggered: [] };
  }
  const sym = String(symbol).trim().toUpperCase();
  const triggered = [];
  const next = alerts.map(a => {
    if (!a.active || a.triggeredAt || a.symbol !== sym) return a;
    const hit = a.condition === 'above' ? px >= a.targetPrice : px <= a.targetPrice;
    if (!hit) return a;
    const updated = { ...a, active: false, triggeredAt: nowIso, triggeredPrice: px };
    triggered.push(updated);
    return updated;
  });
  return { alerts: next, triggered };
}

export function thetaAlertPresets(thetaCloud, currentPrice, priceScale = 100) {
  const px = Number(currentPrice);
  if (!Number.isFinite(px) || px <= 0) return [];
  const presets = [];
  if (thetaCloud && Number.isFinite(thetaCloud.upLvl) && Number.isFinite(thetaCloud.dnLvl) && thetaCloud.entry > 0) {
    const ratio = px / (thetaCloud.entry / priceScale);
    const up = (thetaCloud.upLvl / priceScale) * (Number.isFinite(ratio) && ratio > 0 ? ratio : 1);
    const dn = (thetaCloud.dnLvl / priceScale) * (Number.isFinite(ratio) && ratio > 0 ? ratio : 1);
    if (up > px) presets.push({ label: `θ +1σ (${thetaCloud.fillUp1Pct ?? 0}% fill)`, condition: 'above', price: up });
    if (dn > 0 && dn < px) presets.push({ label: `θ -1σ (${thetaCloud.fillDn1Pct ?? 0}% fill)`, condition: 'below', price: dn });
  }
  presets.push(
    { label: '+2.0%', condition: 'above', price: px * 1.02 },
    { label: '-2.0%', condition: 'below', price: px * 0.98 },
  );
  return presets;
}

export function computeThetaRiskGuard({
  entry,
  stopLoss,
  takeProfit,
  accountEquity = 100000,
  riskPct = 1,
  side = 'buy',
  thetaCloud = null,
  feeBps = 10,
} = {}) {
  const e = Number(entry), eq = Number(accountEquity), rp = Number(riskPct);
  if (!Number.isFinite(e) || e <= 0) return { valid: false };
  const isLong = side !== 'sell';
  const horizonSigPct = Number.isFinite(Number(thetaCloud?.horizonSigPct)) && thetaCloud.horizonSigPct > 0
    ? Number(thetaCloud.horizonSigPct)
    : 1.6;
  const noiseFloorPct = Math.max(0.25, horizonSigPct * 0.55);
  const optimalSlPct = Number(Math.max(noiseFloorPct * 1.25, horizonSigPct * 0.85).toFixed(2));
  const optimalTpPct = Number((optimalSlPct * 2.1).toFixed(2));
  const optimalSl = isLong ? e * (1 - optimalSlPct / 100) : e * (1 + optimalSlPct / 100);
  const optimalTp = isLong ? e * (1 + optimalTpPct / 100) : e * (1 - optimalTpPct / 100);

  const sl = Number(stopLoss) > 0 ? Number(stopLoss) : optimalSl;
  const tp = Number(takeProfit) > 0 ? Number(takeProfit) : optimalTp;
  const slDist = isLong ? (e - sl) : (sl - e);
  const tpDist = isLong ? (tp - e) : (e - tp);
  const slPct = (slDist / e) * 100;
  const tpPct = (tpDist / e) * 100;
  const validGeom = slDist > 0 && tpDist > 0;
  const rMultiple = validGeom ? tpDist / slDist : null;
  const riskUsd = Number.isFinite(eq) && eq > 0 && Number.isFinite(rp) && rp > 0 ? (eq * rp) / 100 : 0;
  const rawUnits = validGeom && riskUsd > 0 ? riskUsd / slDist : 0;
  const rawPositionUsd = rawUnits * e;
  const cappedPositionUsd = Number.isFinite(eq) && eq > 0 ? Math.min(rawPositionUsd, eq) : rawPositionUsd;
  const units = e > 0 ? cappedPositionUsd / e : 0;
  const estFeeUsd = cappedPositionUsd * (Number(feeBps || 10) / 10000);
  const stopInNoiseTrap = validGeom && slPct < noiseFloorPct;

  return {
    valid: validGeom,
    entry: e,
    stopLoss: sl,
    takeProfit: tp,
    slPct,
    tpPct,
    rMultiple,
    riskUsd: units * Math.max(0, slDist),
    positionUsd: cappedPositionUsd,
    units,
    estFeeUsd,
    noiseFloorPct,
    stopInNoiseTrap,
    optimalSl,
    optimalTp,
    optimalSlPct,
    optimalTpPct,
    thetaSurenessPct: thetaCloud?.sureness != null ? Math.round(thetaCloud.sureness * 100) : null,
    thetaDirection: thetaCloud?.direction || null,
  };
}
