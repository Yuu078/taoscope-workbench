import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBreakEvenDays,
  simulateStakeTaoToAlpha,
  simulateUnstakeAlphaToTao,
} from '../src/lib/dtaoMath.ts';
import { computeYumaConsensus } from '../src/lib/yumaConsensus.ts';

test('dTAO constant-product pool preserves k invariant on stake and unstake', () => {
  const stake = simulateStakeTaoToAlpha(20000, 4000000, 250);
  assert.ok(Math.abs(stake.kAfter - stake.kBefore) < 1e-3);
  assert.ok(stake.spotPriceAfterTao > stake.spotPriceBeforeTao);
  assert.ok(stake.priceImpactPct > 1.0 && stake.priceImpactPct < 2.0);

  const unstake = simulateUnstakeAlphaToTao(stake.taoReserveAfter, stake.alphaInAfter, stake.outputAmount);
  assert.ok(Math.abs(unstake.outputAmount - 250) < 1e-6);
});

test('larger TAO stake sizes produce monotonically higher slippage and break-even days', () => {
  const small = simulateStakeTaoToAlpha(50000, 2000000, 25);
  const large = simulateStakeTaoToAlpha(50000, 2000000, 1000);
  assert.ok(large.priceImpactPct > small.priceImpactPct);
  assert.ok(
    calculateBreakEvenDays(large.priceImpactPct, 18) >
      calculateBreakEvenDays(small.priceImpactPct, 18)
  );
});

test('Yuma Consensus clips rogue minority validator boosting an outlier miner at kappa = 0.50', () => {
  const result = computeYumaConsensus({
    validatorNames: ['Val-A (Honest)', 'Val-B (Honest)', 'Val-C (Cabal)'],
    minerNames: ['Miner-1', 'Miner-2', 'Miner-3 (Outlier)'],
    stakes: [40000, 35000, 25000], // Val-A + Val-B = 75% honest, Val-C = 25% minority
    weights: [
      [0.6, 0.4, 0.0],
      [0.55, 0.45, 0.0],
      [0.0, 0.0, 1.0],
    ],
    kappa: 0.5,
    emaAlpha: 0.2,
    liquidAlphaEnabled: false,
    commitRevealEnabled: true,
  });

  // Consensus benchmark for Miner-3 must be 0 because Val-A + Val-B (75% stake) gave it 0
  assert.equal(result.consensusWeights[2], 0);
  assert.equal(result.minerIncentive[2], 0);
  // Rogue validator receives 0 vtrust and 100% clipping penalty
  assert.equal(result.validatorTrust[2], 0);
  assert.equal(result.clippedPenaltyRatio[2], 1);
  // Honest validators keep full trust
  assert.ok(result.validatorTrust[0] > 0.9);
  assert.ok(result.validatorTrust[1] > 0.9);
});

test('weight-copying anomaly detector flags identical rows when commit-reveal is disabled', () => {
  const res = computeYumaConsensus({
    validatorNames: ['Val-Leader', 'Val-Copycat', 'Val-Other'],
    minerNames: ['M1', 'M2', 'M3'],
    stakes: [60000, 15000, 25000],
    weights: [
      [0.7, 0.2, 0.1],
      [0.7, 0.2, 0.1],
      [0.5, 0.3, 0.2],
    ],
    kappa: 0.5,
    emaAlpha: 0.15,
    liquidAlphaEnabled: true,
    commitRevealEnabled: false,
  });
  assert.equal(res.weightCopyAlerts.length, 1);
  assert.equal(res.weightCopyAlerts[0].copycatName, 'Val-Copycat');
  assert.equal(res.weightCopyAlerts[0].leaderName, 'Val-Leader');
  assert.equal(res.weightCopyAlerts[0].protectedByCommitReveal, false);
});
