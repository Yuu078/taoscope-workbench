# TaoScope — Bittensor dTAO & Yuma Consensus Workbench

**Live Workbench:** https://taoscope-workbench.pages.dev

TaoScope is a zero-dependency client-side developer telemetry and simulation terminal for Bittensor Subtensor (Finney & Testnet), built for subnet owners, validators, stakers, and protocol researchers.

---

## Core Modules

1. **Live Subtensor & dTAO Pool Monitor (`src/lib/subtensorWs.ts`):**
   - Queries live Substrate WebSocket JSON-RPC (`wss://entrypoint-finney.opentensor.ai:443` and `wss://test.finney.opentensor.ai:443`) using pure-TypeScript `Twox128` + `Identity(u16)` `SubtensorModule` storage keys (`TotalNetworks`, `SubnetTAO`, `SubnetAlphaIn`, `SubnetAlphaOut`, `SubnetMovingPrice`, `Tempo`, `ImmunityPeriod`, `CommitRevealWeightsEnabled`, `LiquidAlphaOn`, `SubnetworkN`, `Kappa`, `BondsMovingAverage`).
   - Gracefully falls back to a block-stamped snapshot (`src/data/finneySnapshot.json`) when running offline or behind restrictive browser proxies.

2. **dTAO Slippage & Staking Break-Even Simulator (`src/lib/dtaoMath.ts`):**
   - Solves exact constant-product subnet AMM swaps (`k = taoReserve * alphaIn`) for stake and unstake sizing.
   - Computes spot price before/after, execution price, one-way price impact %, round-trip slippage drag, and projected days of subnet emission APY required to recover entry slippage.

3. **Interactive Yuma Consensus & Clipping Matrix (`src/lib/yumaConsensus.ts`):**
   - Simulates stake-weighted `kappa`-majority consensus benchmarks (`kappa = 0.50` default), clipped weights (`min(W[v][m], C[m])`), Validator Trust (`vTrust`), Miner Server Rank & normalized Incentive, Instant & EMA Bonds (with dynamic Liquid Alpha variance acceleration), and Validator Dividends.
   - Detects weight-copying clusters via pairwise cosine similarity (`>= 0.995`) against higher-stake validators when Commit-Reveal is disabled.

4. **Hyperparameter Inspector & `btcli` Generator (`src/lib/btcliGenerator.ts`):**
   - Reads live on-chain runtime subnet hyperparameters and generates ready-to-run `btcli subnet show`, `btcli tx add-stake`, and `btcli tx set-hyperparameter` commands.

---

## Mathematical Formulations

- **Constant-Product Pool Impact (TAO -> Alpha Stake):**
  - `k = R_tao * R_alpha`
  - `alpha_out = R_alpha - k / (R_tao + delta_tao)`
  - `effective_price = delta_tao / alpha_out`
  - `impact_pct = ((effective_price - spot_before) / spot_before) * 100`
- **Yuma Consensus Clipping & Dividends:**
  - `C[m] = max w : sum_{v: W[v][m] >= w} S[v] >= kappa`
  - `W_clipped[v][m] = min(W[v][m], C[m])`
  - `vTrust[v] = sum_m W_clipped[v][m]`
  - `I[m] = (sum_v S[v] * W_clipped[v][m]) / Z`
  - `B_ema[v][m] = alpha * deltaB[v][m] + (1 - alpha) * prevB[v][m]`
  - `D[v] = sum_m B_ema[v][m] * I[m]`

---

## Local Development & Verification

```bash
npm install
npm test            # Runs Node built-in unit tests for dTAO AMM + Yuma Consensus
npm run probe       # Probes live Finney & Testnet WSS storage state into finneySnapshot.json
npm run typecheck   # tsc --noEmit
npm run build       # Production Vite bundle -> dist/
```

## License

MIT
