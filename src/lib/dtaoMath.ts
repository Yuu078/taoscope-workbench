export type TradeDirection = 'stake' | 'unstake'

export interface DtaoPoolState {
  readonly taoIn: number
  readonly alphaIn: number
  readonly emissionSharePct: number
  readonly networkDailyTaoEmission?: number
}

export interface DtaoSwapQuote {
  readonly direction: TradeDirection
  readonly inputAmount: number
  readonly outputAmount: number
  readonly spotPriceTao: number
  readonly effectivePriceTao: number
  readonly postTradeSpotPriceTao: number
  readonly priceImpactPct: number
  readonly roundTripLossPct: number
  readonly newTaoIn: number
  readonly newAlphaIn: number
  readonly dailyAlphaEmissionShare: number
  readonly breakEvenDays: number | null
}

export interface DtaoCurvePoint {
  readonly tradeAmount: number
  readonly outputAmount: number
  readonly priceImpactPct: number
  readonly postPriceTao: number
}

export const BLOCKS_PER_DAY = 7200
export const BASE_TAO_PER_BLOCK = 1 // 1 TAO/block post-halving schedule reference adjustable by emission share

/**
 * Constant-product AMM swap quote for Bittensor Dynamic TAO (dTAO) subnet pools:
 * k = taoIn * alphaIn.
 * Stake (TAO -> Alpha): newTaoIn = taoIn + amountTao; alphaOut = alphaIn - k / newTaoIn.
 * Unstake (Alpha -> TAO): newAlphaIn = alphaIn + amountAlpha; taoOut = taoIn - k / newAlphaIn.
 */
export function quoteDtaoSwap(
  pool: DtaoPoolState,
  direction: TradeDirection,
  rawInputAmount: number
): DtaoSwapQuote {
  const taoIn = Math.max(pool.taoIn, 0)
  const alphaIn = Math.max(pool.alphaIn, 0)
  const inputAmount = Number.isFinite(rawInputAmount) && rawInputAmount > 0 ? rawInputAmount : 0

  if (taoIn <= 0 || alphaIn <= 0) {
    return {
      direction,
      inputAmount,
      outputAmount: 0,
      spotPriceTao: 0,
      effectivePriceTao: 0,
      postTradeSpotPriceTao: 0,
      priceImpactPct: 0,
      roundTripLossPct: 0,
      newTaoIn: taoIn,
      newAlphaIn: alphaIn,
      dailyAlphaEmissionShare: 0,
      breakEvenDays: null
    }
  }

  const k = taoIn * alphaIn
  const spotPriceTao = taoIn / alphaIn

  let outputAmount = 0
  let newTaoIn = taoIn
  let newAlphaIn = alphaIn
  let effectivePriceTao = spotPriceTao

  if (inputAmount > 0) {
    if (direction === 'stake') {
      newTaoIn = taoIn + inputAmount
      newAlphaIn = k / newTaoIn
      outputAmount = alphaIn - newAlphaIn
      effectivePriceTao = outputAmount > 0 ? inputAmount / outputAmount : spotPriceTao
    } else {
      newAlphaIn = alphaIn + inputAmount
      newTaoIn = k / newAlphaIn
      outputAmount = taoIn - newTaoIn
      effectivePriceTao = outputAmount / inputAmount
    }
  }

  const postTradeSpotPriceTao = newTaoIn / newAlphaIn
  const priceImpactPct =
    inputAmount <= 0
      ? 0
      : Math.abs((postTradeSpotPriceTao - spotPriceTao) / spotPriceTao) * 100

  // Estimate round-trip value retained if immediately reversed (k conservation ignores protocol fee)
  const roundTripLossPct =
    inputAmount <= 0
      ? 0
      : Math.abs((effectivePriceTao - spotPriceTao) / spotPriceTao) * 100

  const dailyTaoToPool = (pool.networkDailyTaoEmission ?? 3600) * (pool.emissionSharePct / 100)
  const dailyAlphaToPool = spotPriceTao > 0 ? dailyTaoToPool / spotPriceTao : 0
  const stakerPoolFraction =
    direction === 'stake' && outputAmount > 0
      ? outputAmount / (alphaIn + outputAmount)
      : 0
  const dailyAlphaEmissionShare = dailyAlphaToPool * stakerPoolFraction
  const dailyTaoEquivalent = dailyAlphaEmissionShare * postTradeSpotPriceTao
  const slippageCostTao =
    direction === 'stake' ? inputAmount * (roundTripLossPct / 100) : outputAmount * (roundTripLossPct / 100)

  const breakEvenDays =
    direction === 'stake' && dailyTaoEquivalent > 0 && slippageCostTao > 0
      ? slippageCostTao / dailyTaoEquivalent
      : null

  return {
    direction,
    inputAmount,
    outputAmount,
    spotPriceTao,
    effectivePriceTao,
    postTradeSpotPriceTao,
    priceImpactPct,
    roundTripLossPct,
    newTaoIn,
    newAlphaIn,
    dailyAlphaEmissionShare,
    breakEvenDays
  }
}

export function generateDtaoSlippageCurve(
  pool: DtaoPoolState,
  direction: TradeDirection,
  maxInputAmount: number,
  steps = 40
): readonly DtaoCurvePoint[] {
  const safeMax = Math.max(maxInputAmount, 1)
  const points: DtaoCurvePoint[] = []
  for (let i = 0; i <= steps; i++) {
    const tradeAmount = (safeMax * i) / steps
    const quote = quoteDtaoSwap(pool, direction, tradeAmount)
    points.push({
      tradeAmount,
      outputAmount: quote.outputAmount,
      priceImpactPct: quote.priceImpactPct,
      postPriceTao: quote.postTradeSpotPriceTao
    })
  }
  return points
}
