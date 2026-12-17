export interface YumaInput {
  validatorNames: string[];
  minerNames: string[];
  stakes: number[];
  weights: number[][]; // [validator][miner]
  previousBonds?: number[][];
  kappa: number; // e.g. 0.50
  emaAlpha: number; // e.g. 0.15
  liquidAlphaEnabled: boolean;
  commitRevealEnabled: boolean;
}

export interface WeightCopyAlert {
  copycatIndex: number;
  copycatName: string;
  leaderIndex: number;
  leaderName: string;
  cosineSimilarity: number;
  protectedByCommitReveal: boolean;
}

export interface YumaResult {
  normalizedStakes: number[];
  normalizedWeights: number[][];
  consensusWeights: number[];
  clippedWeights: number[][];
  validatorTrust: number[];
  clippedPenaltyRatio: number[];
  minerRank: number[];
  minerIncentive: number[];
  instantBonds: number[][];
  emaBonds: number[][];
  validatorDividends: number[];
  effectiveAlphaPerMiner: number[];
  weightCopyAlerts: WeightCopyAlert[];
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA <= 0 || normB <= 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function computeYumaConsensus(input: YumaInput): YumaResult {
  const numVals = input.stakes.length;
  const numMiners = input.minerNames.length;
  const kappa = Math.min(0.99, Math.max(0.01, input.kappa));

  const totalStake = input.stakes.reduce((acc, s) => acc + Math.max(0, s), 0) || 1;
  const normalizedStakes = input.stakes.map((s) => Math.max(0, s) / totalStake);

  const normalizedWeights = input.weights.map((row) => {
    const clean = Array.from({ length: numMiners }, (_, m) => Math.max(0, row[m] ?? 0));
    const sum = clean.reduce((a, b) => a + b, 0);
    return sum > 0 ? clean.map((w) => w / sum) : clean.map(() => 0);
  });

  // Stake-weighted kappa-majority consensus benchmark C[m]
  const consensusWeights: number[] = [];
  for (let m = 0; m < numMiners; m++) {
    const pairs = normalizedWeights
      .map((row, v) => ({ weight: row[m], stake: normalizedStakes[v] }))
      .sort((a, b) => b.weight - a.weight);

    let cumulative = 0;
    let benchmark = 0;
    for (const pair of pairs) {
      cumulative += pair.stake;
      if (cumulative >= kappa) {
        benchmark = pair.weight;
        break;
      }
    }
    consensusWeights.push(Number(benchmark.toFixed(6)));
  }

  // Clipped weights W_clipped[v][m] = min(W[v][m], C[m])
  const clippedWeights = normalizedWeights.map((row) =>
    row.map((w, m) => Math.min(w, consensusWeights[m]))
  );

  const validatorTrust = clippedWeights.map((row) =>
    Number(row.reduce((a, b) => a + b, 0).toFixed(6))
  );

  const clippedPenaltyRatio = normalizedWeights.map((row, v) => {
    const rawSum = row.reduce((a, b) => a + b, 0);
    if (rawSum <= 0) return 1;
    return Number(Math.max(0, 1 - validatorTrust[v] / rawSum).toFixed(6));
  });

  // Server rank R[m] = sum_v S[v] * W_clipped[v][m]
  const minerRank = Array.from({ length: numMiners }, (_, m) =>
    clippedWeights.reduce((sum, row, v) => sum + normalizedStakes[v] * row[m], 0)
  );
  const rankSum = minerRank.reduce((a, b) => a + b, 0);
  const minerIncentive = minerRank.map((r) =>
    Number((rankSum > 0 ? r / rankSum : 0).toFixed(6))
  );

  // Instant bonds deltaB[v][m] normalized across validators per miner
  const instantBonds: number[][] = Array.from({ length: numVals }, () =>
    Array.from({ length: numMiners }, () => 0)
  );
  for (let m = 0; m < numMiners; m++) {
    let colSum = 0;
    for (let v = 0; v < numVals; v++) {
      const b = normalizedStakes[v] * clippedWeights[v][m];
      instantBonds[v][m] = b;
      colSum += b;
    }
    if (colSum > 0) {
      for (let v = 0; v < numVals; v++) {
        instantBonds[v][m] /= colSum;
      }
    }
  }

  // Liquid alpha dynamically speeds up bond updates for miners near consensus variance
  const baseAlpha = Math.min(0.95, Math.max(0.01, input.emaAlpha));
  const effectiveAlphaPerMiner = Array.from({ length: numMiners }, (_, m) => {
    if (!input.liquidAlphaEnabled) return baseAlpha;
    const meanW = consensusWeights[m];
    const divergence =
      normalizedWeights.reduce((acc, row, v) => {
        return acc + normalizedStakes[v] * Math.abs(row[m] - meanW);
      }, 0) || 0;
    return Number(Math.min(0.85, baseAlpha + divergence * 0.45).toFixed(4));
  });

  const emaBonds = instantBonds.map((row, v) =>
    row.map((deltaB, m) => {
      const prev = input.previousBonds?.[v]?.[m] ?? deltaB;
      const alpha = effectiveAlphaPerMiner[m];
      return Number((alpha * deltaB + (1 - alpha) * prev).toFixed(6));
    })
  );

  // Validator dividends D[v] = sum_m B[v][m] * I[m] normalized across validators
  const rawDividends = emaBonds.map((row) =>
    row.reduce((sum, b, m) => sum + b * minerIncentive[m], 0)
  );
  const divSum = rawDividends.reduce((a, b) => a + b, 0);
  const validatorDividends = rawDividends.map((d) =>
    Number((divSum > 0 ? d / divSum : 0).toFixed(6))
  );

  // Weight-copying detection across validator rows
  const weightCopyAlerts: WeightCopyAlert[] = [];
  for (let v = 0; v < numVals; v++) {
    for (let u = 0; u < numVals; u++) {
      if (v === u) continue;
      if (normalizedStakes[u] <= normalizedStakes[v]) continue;
      const sim = cosineSimilarity(normalizedWeights[v], normalizedWeights[u]);
      if (sim >= 0.995) {
        weightCopyAlerts.push({
          copycatIndex: v,
          copycatName: input.validatorNames[v],
          leaderIndex: u,
          leaderName: input.validatorNames[u],
          cosineSimilarity: Number(sim.toFixed(5)),
          protectedByCommitReveal: input.commitRevealEnabled,
        });
        break;
      }
    }
  }

  return {
    normalizedStakes,
    normalizedWeights,
    consensusWeights,
    clippedWeights,
    validatorTrust,
    clippedPenaltyRatio,
    minerRank,
    minerIncentive,
    instantBonds,
    emaBonds,
    validatorDividends,
    effectiveAlphaPerMiner,
    weightCopyAlerts,
  };
}
