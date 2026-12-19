// src/services/fuzzyRestockService.js
// Mamdani FIS + 101-point Centroid Defuzzification (Subbab 3.5.8 & 4.2.3)

const EMA_ALPHA = 0.05;
const CRITICAL_THRESHOLD_PCT = 5;
const MAX_DAILY_GRAMS = 1800;
const GRAMS_PER_OPEN = 50;

function clamp(val, min, max) {
  return Math.min(Math.max(val, min), max);
}

function trapmf(x, a, b, c, d) {
  if (x <= a && a < b) return 0;
  if (x >= d && c < d) return 0;
  if (x >= b && x <= c) return 1;
  if (x > a && x < b) return (x - a) / (b - a);
  if (x > c && x < d) return (d - x) / (d - c);
  return 0;
}

// Compute EMA across chronological readings [oldest, ..., newest]
function applyEma(samples, alpha = EMA_ALPHA) {
  if (!Array.isArray(samples) || samples.length === 0) return null;
  let y = Number(samples[0]);
  for (let i = 1; i < samples.length; i++) {
    const x = Number(samples[i]);
    y = alpha * x + (1 - alpha) * y;
  }
  return Number(y.toFixed(2));
}

function fuzzifyRemaining(rawX1) {
  const x1 = clamp(rawX1, 0, 100);
  return {
    R: trapmf(x1, 0, 0, 20, 40),
    S: trapmf(x1, 20, 40, 60, 80),
    T: trapmf(x1, 60, 80, 100, 100),
  };
}

function fuzzifyDailyDemand(rawX2) {
  const x2 = clamp(rawX2, 0, MAX_DAILY_GRAMS);
  return {
    RG: trapmf(x2, 0, 0, 360, 720),
    SD: trapmf(x2, 360, 720, 1080, 1440),
    PD: trapmf(x2, 1080, 1440, 1800, 1800),
  };
}

function evaluateRules(muRem, muDem) {
  // 9 Monotonic Rules (Tabel 6b) using Mamdani MIN
  const r1 = Math.min(muRem.T, muDem.RG); // -> AM
  const r2 = Math.min(muRem.T, muDem.SD); // -> AM
  const r3 = Math.min(muRem.T, muDem.PD); // -> PT
  const r4 = Math.min(muRem.S, muDem.RG); // -> AM
  const r5 = Math.min(muRem.S, muDem.SD); // -> PT
  const r6 = Math.min(muRem.S, muDem.PD); // -> MD
  const r7 = Math.min(muRem.R, muDem.RG); // -> PT
  const r8 = Math.min(muRem.R, muDem.SD); // -> MD
  const r9 = Math.min(muRem.R, muDem.PD); // -> MD

  // MAX Aggregation per output set
  return {
    AM: Math.max(r1, r2, r4),
    PT: Math.max(r3, r5, r7),
    MD: Math.max(r6, r8, r9),
  };
}

function defuzzifyCentroid101(agg) {
  let numerator = 0;
  let denominator = 0;

  // 101-point uniform grid: z = 0, 1, 2, ..., 100 (matches MATLAB default)
  for (let z = 0; z <= 100; z++) {
    const muAM = Math.min(agg.AM, trapmf(z, 0, 0, 20, 40));
    const muPT = Math.min(agg.PT, trapmf(z, 20, 40, 60, 80));
    const muMD = Math.min(agg.MD, trapmf(z, 60, 80, 100, 100));

    const muAgg = Math.max(muAM, muPT, muMD);
    numerator += z * muAgg;
    denominator += muAgg;
  }

  return denominator === 0 ? 0 : Number((numerator / denominator).toFixed(2));
}

function classifyUrgency(score) {
  if (score < 35) return 'Aman';
  if (score < 65) return 'Pantau';
  return 'Mendesak';
}

function evaluateRestockUrgency(rawPct, smoothedPct, dailyScheduledGrams) {
  const xRaw = clamp(Number(rawPct), 0, 100);
  const xSmooth = clamp(Number(smoothedPct), 0, 100);
  const xDaily = clamp(Number(dailyScheduledGrams), 0, MAX_DAILY_GRAMS);

  // Crisp Safety Override (outside FIS)
  if (xRaw <= CRITICAL_THRESHOLD_PCT || xSmooth <= CRITICAL_THRESHOLD_PCT) {
    return {
      rawPct: xRaw,
      smoothedPct: xSmooth,
      dailyScheduledGrams: xDaily,
      urgencyScore: 100.0,
      urgencyStatus: 'Mendesak',
      safetyOverride: true,
    };
  }

  const muRem = fuzzifyRemaining(xSmooth);
  const muDem = fuzzifyDailyDemand(xDaily);
  const agg = evaluateRules(muRem, muDem);
  const urgencyScore = defuzzifyCentroid101(agg);
  const urgencyStatus = classifyUrgency(urgencyScore);

  return {
    rawPct: xRaw,
    smoothedPct: xSmooth,
    dailyScheduledGrams: xDaily,
    urgencyScore,
    urgencyStatus,
    safetyOverride: false,
  };
}

module.exports = {
  EMA_ALPHA,
  GRAMS_PER_OPEN,
  applyEma,
  evaluateRestockUrgency,
};