# TaoScope — Bittensor dTAO Subnet & Yuma Consensus Workbench

**Live Workbench:** https://taoscope-workbench.pages.dev/

TaoScope is a browser-native quantitative terminal for Bittensor subnet owners, validators, stakers, and testnet builders. It reads live `SubtensorModule` storage directly from Finney Mainnet and Testnet over WebSocket JSON-RPC, evaluates constant-product Dynamic TAO (`dTAO`) AMM slippage and emission break-even horizons, simulates Yuma Consensus `kappa` clipping and validator trust (`vtrust`) penalties, and generates ready-to-run `btcli` operational commands.

## Architecture

```mermaid
flowchart LR
    WS["Finney / Testnet Subtensor WSS<br/>wss://entrypoint-finney.opentensor.ai:443"] -->|chain_getHeader & state_queryStorageAt| CODEC["Substrate Key Hasher & SCALE Codec<br/>twox128 + Blake2_128Concat + U16/U64/I96F32"]
    SNAP["Verified On-Chain Baseline Snapshot<br/>src/data/finneySnapshot.ts"] -->|Offline / Rate-Limit Fallback| STORE["Live Telemetry State"]
    CODEC --> STORE
    STORE --> EXP["Subnet Reserve Ledger<br/>140 NetUIDs, Tempo, Emission Share"]
    STORE --> DTAO["dTAO AMM Simulator<br/>k = taoIn * alphaIn"]
    DTAO --> YUMA["Yuma Consensus Matrix<br/>kappa clipping, vtrust, EMA bonds"]
    STORE --> CLI["Hyperparameter Inspector & btcli Builder"]
```

## Core Modules

1. **Direct Subtensor Substrate Reader (`src/lib/substrateCodec.ts`, `src/lib/subtensorRpc.ts`)**
   - Derives `twox128` + `Identity(u16)` and `Blake2_128Concat(u16)` storage keys without shipping a multi-megabyte chain SDK bundle (`~97 kB` gzipped total build).
   - Queries `TotalNetworks`, `TotalIssuance`, `SubnetTAO`, `SubnetAlphaIn`, `SubnetAlphaOut`, `Tempo`, `ImmunityPeriod`, `MaxAllowedValidators`, `MinAllowedWeights`, `WeightsSetRateLimit`, `CommitRevealWeightsEnabled`, `LiquidAlphaOn`, `Burn`, `SubnetMovingPrice`, `TokenSymbol`, and `SubnetIdentitiesV3` in batched `state_queryStorageAt` calls.
   - Falls back cleanly to a verified Finney Mainnet & Testnet snapshot (`src/data/finneySnapshot.ts`) if browser WebSockets are blocked or rate-limited, clearly indicating `LIVE FINNEY WSS` vs `VERIFIED SNAPSHOT #...`.

2. **dTAO Constant-Product Pool & Slippage Stress-Tester (`src/lib/dtaoMath.ts`)**
   - Computes exact AMM swap invariants:
     $$k = \tau_{\text{in}} \cdot \alpha_{\text{in}}$$
     $$\Delta \alpha = \alpha_{\text{in}} - \frac{k}{\tau_{\text{in}} + \Delta \tau}, \qquad \Delta \tau_{\text{out}} = \tau_{\text{in}} - \frac{k}{\alpha_{\text{in}} + \Delta \alpha}$$
   - Projects post-trade spot price, price impact percentage, round-trip slippage, and emission break-even days from the selected subnet's live reserve depth and emission share.

3. **Yuma Consensus Matrix & `kappa`-Clipping Simulator (`src/lib/yumaMath.ts`)**
   - Normalizes raw validator weight vectors $W_{ij}$, computes stake-weighted consensus thresholds $C_j(\kappa)$, clips outlier weights $\bar{W}_{ij} = \min(W_{ij}, C_j)$, evaluates Validator Trust $T^v_i = \sum_j \bar{W}_{ij}$, updates EMA Bonds, and flags near-identical weight copying (`cosineSimilarity >= 0.9999`) before Commit-Reveal misconfigurations drain honest dividends.

4. **Hyperparameter Inspector & `btcli` Generator (`src/components/HyperparamInspector.tsx`)**
   - Displays decoded governance flags (`CommitRevealWeightsEnabled`, `LiquidAlphaOn`, `Tempo`, `ImmunityPeriod`, `Burn`) alongside live copyable `btcli` commands matching the selected network (`finney` / `test`) and NetUID.

## Local Setup & Verification

```bash
npm install
npm run test        # Node built-in unit tests for dTAO AMM, Yuma Consensus, and Substrate keys
npm run typecheck   # Strict TypeScript check
npm run build       # Production static bundle in dist/
```

To refresh the verified baseline snapshot directly from live Finney Mainnet and Testnet RPC:

```bash
npm run snapshot:finney
```

## License

[MIT](./LICENSE)
