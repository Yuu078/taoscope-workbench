export interface StakeSwapSimulation {
  direction: 'stake' | 'unstake';
  taoReserveBefore: number;
  alphaInBefore: number;
  taoReserveAfter: number;
  alphaInAfter: number;
  kBefore: number;
  kAfter: number;
  inputAmount: number;
  outputAmount: number;
  spotPriceBeforeTao: number;
  spotPriceAfterTao: number;
  effectivePriceTao: number;
  priceImpactPct: number;
  roundTripSlippagePct: number;
}

export interface SlippageCurvePoint {
  label: string;
  taoAmount: number;
  alphaReceived: number;
  priceImpactPct: number;
  roundTripSlippagePct: number;
  breakEvenDays: number;
}

export function simulateStakeTaoToAlpha(
  taoReserve: number,
  alphaIn: number,
  taoAmount: number
): StakeSwapSimulation {
  const safeTao = Math.max(1e-9, taoReserve);
  const safeAlpha = Math.max(1e-9, alphaIn);
  const safeIn = Math.max(0, taoAmount);

  const kBefore = safeTao * safeAlpha;
  const spotPriceBeforeTao = safeTao / safeAlpha;

  const taoReserveAfter = safeTao + safeIn;
  const alphaInAfter = kBefore / taoReserveAfter;
  const alphaReceived = safeAlpha - alphaInAfter;
  const kAfter = taoReserveAfter * alphaInAfter;
  const spotPriceAfterTao = taoReserveAfter / alphaInAfter;

  const effectivePriceTao = alphaReceived > 0 ? safeIn / alphaReceived : spotPriceBeforeTao;
  const priceImpactPct =
    safeIn > 0 && spotPriceBeforeTao > 0
      ? ((effectivePriceTao - spotPriceBeforeTao) / spotPriceBeforeTao) * 100
      : 0;

  // Pool spot price displacement after constant-product execution
  const roundTripSlippagePct =
    safeIn > 0 && spotPriceBeforeTao > 0
      ? Math.abs(((spotPriceAfterTao - spotPriceBeforeTao) / spotPriceBeforeTao) * 100)
      : 0;

  return {
    direction: 'stake',
    taoReserveBefore: safeTao,
    alphaInBefore: safeAlpha,
    taoReserveAfter,
    alphaInAfter,
    kBefore,
    kAfter,
    inputAmount: safeIn,
    outputAmount: alphaReceived,
    spotPriceBeforeTao,
    spotPriceAfterTao,
    effectivePriceTao,
    priceImpactPct,
    roundTripSlippagePct,
  };
}

export function simulateUnstakeAlphaToTao(
  taoReserve: number,
  alphaIn: number,
  alphaAmount: number
): StakeSwapSimulation {
  const safeTao = Math.max(1e-9, taoReserve);
  const safeAlpha = Math.max(1e-9, alphaIn);
  const safeIn = Math.max(0, alphaAmount);

  const kBefore = safeTao * safeAlpha;
  const spotPriceBeforeTao = safeTao / safeAlpha;

  const alphaInAfter = safeAlpha + safeIn;
  const taoReserveAfter = kBefore / alphaInAfter;
  const taoReceived = safeTao - taoReserveAfter;
  const kAfter = taoReserveAfter * alphaInAfter;
  const spotPriceAfterTao = taoReserveAfter / alphaInAfter;

  const effectivePriceTao = safeIn > 0 ? taoReceived / safeIn : spotPriceBeforeTao;
  const priceImpactPct =
    safeIn > 0 && spotPriceBeforeTao > 0
      ? ((spotPriceBeforeTao - effectivePriceTao) / spotPriceBeforeTao) * 100
      : 0;

  const idealTao = safeIn * spotPriceBeforeTao;
  const roundTripSlippagePct = idealTao > 0 ? ((idealTao - taoReceived) / idealTao) * 100 : 0;

  return {
    direction: 'unstake',
    taoReserveBefore: safeTao,
    alphaInBefore: safeAlpha,
    taoReserveAfter,
    alphaInAfter,
    kBefore,
    kAfter,
    inputAmount: safeIn,
    outputAmount: taoReceived,
    spotPriceBeforeTao,
    spotPriceAfterTao,
    effectivePriceTao,
    priceImpactPct,
    roundTripSlippagePct,
  };
}

export function calculateBreakEvenDays(slippagePct: number, estimatedApyPct: number): number {
  if (slippagePct <= 0 || estimatedApyPct <= 0) return 0;
  const dailyRate = estimatedApyPct / 100 / 365;
  const days = slippagePct / 100 / dailyRate;
  return Number(days.toFixed(2));
}

export function buildSlippageCurve(
  taoReserve: number,
  alphaIn: number,
  estimatedApyPct: number
): SlippageCurvePoint[] {
  const sizes = [5, 25, 50, 100, 250, 500, 1000, 2500];
  return sizes.map((taoAmount) => {
    const sim = simulateStakeTaoToAlpha(taoReserve, alphaIn, taoAmount);
    return {
      label: `${taoAmount}`,
      taoAmount,
      alphaReceived: Number(sim.outputAmount.toFixed(2)),
      priceImpactPct: Number(sim.priceImpactPct.toFixed(4)),
      roundTripSlippagePct: Number(sim.roundTripSlippagePct.toFixed(4)),
      breakEvenDays: calculateBreakEvenDays(sim.priceImpactPct, estimatedApyPct),
    };
  });
}
