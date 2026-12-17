import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateDtaoSlippageCurve, quoteDtaoSwap } from '../src/lib/dtaoMath.ts'
import { YUMA_PRESETS, simulateYumaConsensus } from '../src/lib/yumaMath.ts'
import { VERIFIED_MAINNET_SNAPSHOT } from '../src/data/finneySnapshot.ts'
import { storageMapBlake2ConcatU16Key, storageMapIdentityU16Key, storageValueKey } from '../src/lib/substrateCodec.ts'

test('dTAO constant product invariant k = taoIn * alphaIn holds under stake and unstake', () => {
  const subnet = VERIFIED_MAINNET_SNAPSHOT.subnets.find(s => s.netuid === 64)
  assert.ok(subnet, 'Verified mainnet snapshot contains NetUID 64')
  const kBefore = subnet.taoIn * subnet.alphaIn

  const stakeQuote = quoteDtaoSwap(subnet, 'stake', 500)
  assert.ok(stakeQuote.outputAmount > 0)
  assert.ok(stakeQuote.effectivePriceTao > stakeQuote.spotPriceTao)
  assert.ok(stakeQuote.postTradeSpotPriceTao > stakeQuote.spotPriceTao)
  assert.ok(Math.abs(stakeQuote.newTaoIn * stakeQuote.newAlphaIn - kBefore) / kBefore < 1e-9)

  const unstakeQuote = quoteDtaoSwap(subnet, 'unstake', 15000)
  assert.ok(unstakeQuote.outputAmount > 0)
  assert.ok(unstakeQuote.effectivePriceTao < unstakeQuote.spotPriceTao)
  assert.ok(unstakeQuote.postTradeSpotPriceTao < unstakeQuote.spotPriceTao)
  assert.ok(Math.abs(unstakeQuote.newTaoIn * unstakeQuote.newAlphaIn - kBefore) / kBefore < 1e-9)
})

test('dTAO slippage curve scales monotonically with trade size', () => {
  const subnet = VERIFIED_MAINNET_SNAPSHOT.subnets.find(s => s.netuid === 51)
  assert.ok(subnet)
  const curve = generateDtaoSlippageCurve(subnet, 'stake', 5000, 20)
  assert.equal(curve.length, 21)
  assert.equal(curve[0].priceImpactPct, 0)
  for (let i = 1; i < curve.length; i++) {
    assert.ok(curve[i].priceImpactPct > curve[i - 1].priceImpactPct)
    assert.ok(curve[i].postPriceTao > curve[i - 1].postPriceTao)
  }
})

test('Yuma Consensus penalizes rogue validator deviation and detects weight-copying cabal', () => {
  const honest = YUMA_PRESETS.find(p => p.key === 'honest')
  const rogue = YUMA_PRESETS.find(p => p.key === 'rogue')
  const cabal = YUMA_PRESETS.find(p => p.key === 'cabal')
  assert.ok(honest && rogue && cabal)

  const honestRes = simulateYumaConsensus({
    stakes: honest.stakes,
    rawWeights: honest.weights,
    kappa: honest.kappa,
    alphaEma: honest.alphaEma
  })
  assert.ok(honestRes.validators[3].vtrust > 0.9, 'Honest validator maintains high vtrust')
  assert.equal(honestRes.cabalAlert, false)

  const rogueRes = simulateYumaConsensus({
    stakes: rogue.stakes,
    rawWeights: rogue.weights,
    kappa: rogue.kappa,
    alphaEma: rogue.alphaEma
  })
  assert.ok(
    rogueRes.validators[3].vtrust < 0.25,
    'Rogue validator supporting outlier miner suffers steep vtrust clipping'
  )
  assert.ok(rogueRes.validators[3].vtrustPenaltyPct > 75)

  const cabalRes = simulateYumaConsensus({
    stakes: cabal.stakes,
    rawWeights: cabal.weights,
    kappa: cabal.kappa,
    alphaEma: cabal.alphaEma
  })
  assert.equal(cabalRes.cabalAlert, true)
  assert.ok(cabalRes.maxCosineSimilarity >= 0.9985)
})

test('Substrate storage key derivation formats match Subtensor Finney layout', () => {
  assert.equal(storageValueKey('SubtensorModule', 'TotalNetworks').length, 66)
  assert.equal(storageMapIdentityU16Key('SubtensorModule', 'SubnetTAO', 64).length, 70)
  assert.equal(storageMapBlake2ConcatU16Key('SubtensorModule', 'LiquidAlphaOn', 64).length, 102)
})
