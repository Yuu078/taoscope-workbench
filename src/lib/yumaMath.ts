export interface YumaValidatorInput {
  readonly id: string
  readonly label: string
  readonly stakeTao: number
  readonly prevBonds: readonly number[] // previous normalized bonds across miners (0..1)
}

export interface YumaMinerResult {
  readonly id: string
  readonly label: string
  readonly consensusWeight: number // C_j stake-weighted kappa threshold
  readonly rankScore: number // pre-normalization clipped weighted sum
  readonly incentive: number // normalized miner emission share I_j
  readonly clippedMassPct: number // percentage of raw validator weight mass clipped above C_j
}

export interface YumaValidatorResult {
  readonly id: string
  readonly label: string
  readonly stakeShare: number
  readonly vtrust: number // proportion of stake-weighted score surviving clipping (T^v_i)
  readonly vtrustPenaltyPct: number
  readonly dividendShare: number // D_i proportional share of validator emissions
  readonly cosineSimilarityMax: number // max weight vector similarity to another validator
}

export interface YumaSimulationResult {
  readonly kappa: number
  readonly alphaEma: number
  readonly validators: readonly YumaValidatorResult[]
  readonly miners: readonly YumaMinerResult[]
  readonly clippedMatrix: readonly (readonly number[])[]
  readonly newBondsMatrix: readonly (readonly number[])[]
  readonly cabalAlert: boolean
  readonly cabalPairLabel: string | null
  readonly maxCosineSimilarity: number
}

export interface YumaPreset {
  readonly key: 'honest' | 'rogue' | 'cabal'
  readonly title: string
  readonly summary: string
  readonly kappa: number
  readonly alphaEma: number
  readonly stakes: readonly number[]
  readonly weights: readonly (readonly number[])[]
}

export const MINER_LABELS = ['M0 (Top Bench)', 'M1 (Balanced)', 'M2 (Specialist)', 'M3 (Sybil/Low)'] as const
export const VALIDATOR_LABELS = ['V0 (Foundation)', 'V1 (Institutional)', 'V2 (Community)', 'V3 (Target)'] as const

export const YUMA_PRESETS: readonly YumaPreset[] = [
  {
    key: 'honest',
    title: 'Honest Consensus',
    summary: 'Aligned validator scoring keeps vtrust >= 0.94 with minimal clipping.',
    kappa: 0.5,
    alphaEma: 0.1,
    stakes: [120000, 95000, 60000, 45000],
    weights: [
      [0.52, 0.26, 0.17, 0.05],
      [0.40, 0.36, 0.16, 0.08],
      [0.45, 0.23, 0.27, 0.05],
      [0.44, 0.31, 0.20, 0.05]
    ]
  },
  {
    key: 'rogue',
    title: 'Rogue Self-Weighting',
    summary: 'V3 pushes 82% weight onto M3 (low-consensus sybil miner), triggering severe kappa clipping.',
    kappa: 0.5,
    alphaEma: 0.1,
    stakes: [120000, 95000, 60000, 45000],
    weights: [
      [0.50, 0.30, 0.18, 0.02],
      [0.48, 0.31, 0.18, 0.03],
      [0.47, 0.30, 0.19, 0.04],
      [0.05, 0.07, 0.06, 0.82]
    ]
  },
  {
    key: 'cabal',
    title: 'Weight-Copying Risk',
    summary: 'V2 and V3 mirror identical unperturbed vectors (cosine similarity > 0.999) flagged prior to commit-reveal.',
    kappa: 0.5,
    alphaEma: 0.1,
    stakes: [110000, 85000, 62500, 62500],
    weights: [
      [0.45, 0.32, 0.18, 0.05],
      [0.42, 0.33, 0.20, 0.05],
      [0.45, 0.32, 0.18, 0.05],
      [0.45, 0.32, 0.18, 0.05]
    ]
  }
]

function normalizeRow(row: readonly number[]): number[] {
  const clean = row.map(v => (Number.isFinite(v) && v > 0 ? v : 0))
  const sum = clean.reduce((a, b) => a + b, 0)
  if (sum <= 0) {
    const uniform = 1 / Math.max(clean.length, 1)
    return clean.map(() => uniform)
  }
  return clean.map(v => v / sum)
}

function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (na <= 0 || nb <= 0) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}

/**
 * Weighted consensus threshold C_j such that at least `kappa` total stake assigns >= C_j weight.
 * Mirrors Bittensor Yuma Consensus `weighted_median_col` clipping logic.
 */
function weightedConsensusThreshold(
  stakeShares: readonly number[],
  columnWeights: readonly number[],
  kappa: number
): number {
  const pairs = columnWeights
    .map((w, idx) => ({ w, s: stakeShares[idx] }))
    .sort((a, b) => b.w - a.w)

  let cumulative = 0
  for (const pair of pairs) {
    cumulative += pair.s
    if (cumulative >= kappa) {
      return pair.w
    }
  }
  return pairs.length > 0 ? pairs[pairs.length - 1].w : 0
}

export function simulateYumaConsensus(params: {
  readonly stakes: readonly number[]
  readonly rawWeights: readonly (readonly number[])[]
  readonly kappa: number
  readonly alphaEma: number
}): YumaSimulationResult {
  const kappa = Math.min(0.95, Math.max(0.05, params.kappa))
  const alphaEma = Math.min(0.9, Math.max(0.01, params.alphaEma))

  const cleanStakes = params.stakes.map(s => (Number.isFinite(s) && s > 0 ? s : 0))
  const totalStake = cleanStakes.reduce((a, b) => a + b, 0)
  const stakeShares =
    totalStake > 0
      ? cleanStakes.map(s => s / totalStake)
      : cleanStakes.map(() => 1 / Math.max(cleanStakes.length, 1))

  const numValidators = stakeShares.length
  const numMiners = params.rawWeights[0]?.length ?? 4
  const normWeights = params.rawWeights.map(normalizeRow)

  const consensusWeights: number[] = []
  for (let j = 0; j < numMiners; j++) {
    const col = normWeights.map(row => row[j] ?? 0)
    consensusWeights.push(weightedConsensusThreshold(stakeShares, col, kappa))
  }

  const clippedMatrix: number[][] = normWeights.map(row =>
    row.map((w, j) => Math.min(w, consensusWeights[j]))
  )

  const rankScores: number[] = new Array(numMiners).fill(0)
  const rawColumnMass: number[] = new Array(numMiners).fill(0)
  for (let j = 0; j < numMiners; j++) {
    for (let i = 0; i < numValidators; i++) {
      rawColumnMass[j] += stakeShares[i] * normWeights[i][j]
      rankScores[j] += stakeShares[i] * clippedMatrix[i][j]
    }
  }

  const totalRank = rankScores.reduce((a, b) => a + b, 0)
  const incentives =
    totalRank > 0 ? rankScores.map(r => r / totalRank) : rankScores.map(() => 1 / numMiners)

  // EMA Bonds update step from uniform baseline mixed with clipped weights weighted by stake
  const rawBondsMatrix: number[][] = Array.from({ length: numValidators }, (_, i) =>
    Array.from({ length: numMiners }, (_, j) => {
      const targetBondMass = stakeShares[i] * clippedMatrix[i][j]
      const colSum = rankScores[j]
      const instBond = colSum > 0 ? targetBondMass / colSum : stakeShares[i]
      return alphaEma * instBond + (1 - alphaEma) * stakeShares[i]
    })
  )

  // Normalize bonds per miner column so dividends sum cleanly to 1
  const newBondsMatrix: number[][] = Array.from({ length: numValidators }, () =>
    new Array(numMiners).fill(0)
  )
  for (let j = 0; j < numMiners; j++) {
    let colSum = 0
    for (let i = 0; i < numValidators; i++) colSum += rawBondsMatrix[i][j]
    for (let i = 0; i < numValidators; i++) {
      newBondsMatrix[i][j] = colSum > 0 ? rawBondsMatrix[i][j] / colSum : stakeShares[i]
    }
  }

  const rawDividends = stakeShares.map((_, i) => {
    let d = 0
    for (let j = 0; j < numMiners; j++) {
      d += newBondsMatrix[i][j] * incentives[j]
    }
    return d
  })
  const totalDividends = rawDividends.reduce((a, b) => a + b, 0)
  const dividendShares =
    totalDividends > 0
      ? rawDividends.map(d => d / totalDividends)
      : rawDividends.map(() => 1 / numValidators)

  let maxCosineSimilarity = 0
  let cabalPairLabel: string | null = null
  const cosinePerVal = new Array(numValidators).fill(0)
  for (let i = 0; i < numValidators; i++) {
    for (let k = i + 1; k < numValidators; k++) {
      const sim = cosineSimilarity(normWeights[i], normWeights[k])
      if (sim > cosinePerVal[i]) cosinePerVal[i] = sim
      if (sim > cosinePerVal[k]) cosinePerVal[k] = sim
      if (sim > maxCosineSimilarity) {
        maxCosineSimilarity = sim
        cabalPairLabel = `${VALIDATOR_LABELS[i]} & ${VALIDATOR_LABELS[k]}`
      }
    }
  }

  const validators: YumaValidatorResult[] = stakeShares.map((stakeShare, i) => {
    const survivingWeightSum = clippedMatrix[i].reduce((a, b) => a + b, 0)
    const vtrust = Math.min(1, Math.max(0, survivingWeightSum))
    return {
      id: `v${i}`,
      label: VALIDATOR_LABELS[i] ?? `Validator ${i}`,
      stakeShare,
      vtrust,
      vtrustPenaltyPct: (1 - vtrust) * 100,
      dividendShare: dividendShares[i],
      cosineSimilarityMax: cosinePerVal[i]
    }
  })

  const miners: YumaMinerResult[] = Array.from({ length: numMiners }, (_, j) => {
    const rawM = rawColumnMass[j]
    const clippedPct = rawM > 0 ? Math.max(0, ((rawM - rankScores[j]) / rawM) * 100) : 0
    return {
      id: `m${j}`,
      label: MINER_LABELS[j] ?? `Miner ${j}`,
      consensusWeight: consensusWeights[j],
      rankScore: rankScores[j],
      incentive: incentives[j],
      clippedMassPct: clippedPct
    }
  })

  const CABAL_THRESHOLD = 0.9999
  return {
    kappa,
    alphaEma,
    validators,
    miners,
    clippedMatrix,
    newBondsMatrix,
    cabalAlert: maxCosineSimilarity >= CABAL_THRESHOLD,
    cabalPairLabel: maxCosineSimilarity >= CABAL_THRESHOLD ? cabalPairLabel : null,
    maxCosineSimilarity
  }
}
