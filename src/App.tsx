import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Check, CheckCircle2, Copy, RefreshCw } from 'lucide-react';
import {
  buildSlippageCurve,
  calculateBreakEvenDays,
  simulateStakeTaoToAlpha,
  simulateUnstakeAlphaToTao,
} from './lib/dtaoMath';
import { computeYumaConsensus } from './lib/yumaConsensus';
import {
  BittensorCluster,
  ChainTelemetrySnapshot,
  fetchLiveSubtensorState,
  getFallbackSnapshot,
} from './lib/subtensorWs';
import { generateBtcliCommands } from './lib/btcliGenerator';

type TabKey = 'pools' | 'dtao' | 'yuma' | 'hyperparams';
type YumaPreset = 'honest' | 'cabal' | 'weight-copy';

const YUMA_PRESETS: Record<
  YumaPreset,
  {
    validators: string[];
    miners: string[];
    stakes: number[];
    weights: number[][];
    commitReveal: boolean;
  }
> = {
  honest: {
    validators: ['Val-1 (42%)', 'Val-2 (28%)', 'Val-3 (18%)', 'Val-4 (12%)'],
    miners: ['UID-12', 'UID-47', 'UID-89', 'UID-104'],
    stakes: [42000, 28000, 18000, 12000],
    weights: [
      [0.45, 0.30, 0.15, 0.10],
      [0.42, 0.32, 0.16, 0.10],
      [0.40, 0.28, 0.20, 0.12],
      [0.44, 0.29, 0.17, 0.10],
    ],
    commitReveal: true,
  },
  cabal: {
    validators: ['Val-1 (38%)', 'Val-2 (27%)', 'Val-Cabal-A (20%)', 'Val-Cabal-B (15%)'],
    miners: ['UID-12', 'UID-47', 'UID-89', 'UID-Self (Target)'],
    stakes: [38000, 27000, 20000, 15000],
    weights: [
      [0.48, 0.32, 0.20, 0.00],
      [0.45, 0.35, 0.20, 0.00],
      [0.05, 0.05, 0.05, 0.85],
      [0.00, 0.05, 0.05, 0.90],
    ],
    commitReveal: true,
  },
  'weight-copy': {
    validators: ['Val-Leader (48%)', 'Val-Sync (24%)', 'Val-Copycat (16%)', 'Val-Alt (12%)'],
    miners: ['UID-12', 'UID-47', 'UID-89', 'UID-104'],
    stakes: [48000, 24000, 16000, 12000],
    weights: [
      [0.52, 0.26, 0.14, 0.08],
      [0.48, 0.28, 0.15, 0.09],
      [0.52, 0.26, 0.14, 0.08],
      [0.40, 0.30, 0.20, 0.10],
    ],
    commitReveal: false,
  },
};

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('pools');
  const [cluster, setCluster] = useState<BittensorCluster>('finney');
  const [snapshot, setSnapshot] = useState<ChainTelemetrySnapshot>(() =>
    getFallbackSnapshot('finney')
  );
  const [loadingChain, setLoadingChain] = useState(false);
  const [selectedNetuid, setSelectedNetuid] = useState<number>(64);
  const [customNetuidInput, setCustomNetuidInput] = useState('64');

  // Module 2: dTAO slippage state
  const [swapDir, setSwapDir] = useState<'stake' | 'unstake'>('stake');
  const [tradeAmount, setTradeAmount] = useState(250);
  const [targetApyPct, setTargetApyPct] = useState(18);
  const [depthScale, setDepthScale] = useState(1.0);

  // Module 3: Yuma Consensus matrix state
  const [presetName, setPresetName] = useState<YumaPreset>('cabal');
  const [weights, setWeights] = useState<number[][]>(YUMA_PRESETS.cabal.weights);
  const [stakes, setStakes] = useState<number[]>(YUMA_PRESETS.cabal.stakes);
  const [kappa, setKappa] = useState(0.5);
  const [emaAlpha, setEmaAlpha] = useState(0.2);
  const [commitReveal, setCommitReveal] = useState(true);
  const [liquidAlpha, setLiquidAlpha] = useState(false);

  // Module 4: Hyperparameter btcli state
  const [tempoInput, setTempoInput] = useState(360);
  const [immunityInput, setImmunityInput] = useState(5000);
  const [copiedCmdKey, setCopiedCmdKey] = useState<string | null>(null);

  const loadClusterState = async (targetCluster: BittensorCluster, netuids?: number[]) => {
    setLoadingChain(true);
    const data = await fetchLiveSubtensorState(targetCluster, netuids);
    setSnapshot(data);
    setLoadingChain(false);
  };

  useEffect(() => {
    void loadClusterState(cluster);
  }, [cluster]);

  const activeSubnet = useMemo(() => {
    return (
      snapshot.subnets.find((s) => s.netuid === selectedNetuid) ?? snapshot.subnets[0]
    );
  }, [snapshot.subnets, selectedNetuid]);

  useEffect(() => {
    if (activeSubnet) {
      setTempoInput(activeSubnet.tempo);
      setImmunityInput(activeSubnet.immunityPeriod);
    }
  }, [activeSubnet]);

  const totalSubnetTao = useMemo(
    () => snapshot.subnets.reduce((sum, s) => sum + s.taoReserve, 0) || 1,
    [snapshot.subnets]
  );

  const poolCompareData = useMemo(
    () =>
      snapshot.subnets.map((s) => ({
        name: `SN${s.netuid}`,
        taoK: Number((s.taoReserve / 1000).toFixed(2)),
        spotPrice: s.spotPriceTao,
      })),
    [snapshot.subnets]
  );

  const scaledTaoReserve = activeSubnet.taoReserve * depthScale;
  const scaledAlphaIn = activeSubnet.alphaIn * depthScale;

  const swapSim = useMemo(() => {
    return swapDir === 'stake'
      ? simulateStakeTaoToAlpha(scaledTaoReserve, scaledAlphaIn, tradeAmount)
      : simulateUnstakeAlphaToTao(scaledTaoReserve, scaledAlphaIn, tradeAmount);
  }, [swapDir, scaledTaoReserve, scaledAlphaIn, tradeAmount]);

  const breakEvenDays = useMemo(
    () => calculateBreakEvenDays(swapSim.priceImpactPct, targetApyPct),
    [swapSim.priceImpactPct, targetApyPct]
  );

  const slippageCurve = useMemo(
    () => buildSlippageCurve(scaledTaoReserve, scaledAlphaIn, targetApyPct),
    [scaledTaoReserve, scaledAlphaIn, targetApyPct]
  );

  const applyPreset = (p: YumaPreset) => {
    setPresetName(p);
    setWeights(YUMA_PRESETS[p].weights.map((row) => [...row]));
    setStakes([...YUMA_PRESETS[p].stakes]);
    setCommitReveal(YUMA_PRESETS[p].commitReveal);
  };

  const updateWeightCell = (v: number, m: number, value: number) => {
    setWeights((prev) =>
      prev.map((row, rIdx) =>
        rIdx === v ? row.map((cell, cIdx) => (cIdx === m ? Math.max(0, value) : cell)) : row
      )
    );
  };

  const yumaOut = useMemo(
    () =>
      computeYumaConsensus({
        validatorNames: YUMA_PRESETS[presetName].validators,
        minerNames: YUMA_PRESETS[presetName].miners,
        stakes,
        weights,
        kappa,
        emaAlpha,
        liquidAlphaEnabled: liquidAlpha,
        commitRevealEnabled: commitReveal,
      }),
    [presetName, stakes, weights, kappa, emaAlpha, liquidAlpha, commitReveal]
  );

  const yumaChartData = useMemo(
    () =>
      YUMA_PRESETS[presetName].miners.map((miner, idx) => ({
        name: miner,
        incentivePct: Number((yumaOut.minerIncentive[idx] * 100).toFixed(2)),
        consensusPct: Number((yumaOut.consensusWeights[idx] * 100).toFixed(2)),
      })),
    [presetName, yumaOut]
  );

  const btcliBundle = useMemo(
    () =>
      generateBtcliCommands({
        cluster,
        netuid: activeSubnet.netuid,
        stakeTao: tradeAmount,
        commitReveal,
        liquidAlpha,
        tempo: tempoInput,
        immunityPeriod: immunityInput,
      }),
    [cluster, activeSubnet.netuid, tradeAmount, commitReveal, liquidAlpha, tempoInput, immunityInput]
  );

  const handleCopyCmd = async (key: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmdKey(key);
      setTimeout(() => setCopiedCmdKey(null), 1600);
    } catch {
      setCopiedCmdKey(null);
    }
  };

  const handleQueryCustomSubnet = async () => {
    const parsed = parseInt(customNetuidInput, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const base = [1, 3, 4, 8, 9, 18, 19, 51, 64, 75];
    const targetList = base.includes(parsed) ? base : [...base, parsed];
    setSelectedNetuid(parsed);
    await loadClusterState(cluster, targetList);
  };

  const blocksIntoTempo = snapshot.blockNumber % Math.max(1, activeSubnet.tempo);
  const tempoRemaining = Math.max(1, activeSubnet.tempo) - blocksIntoTempo;
  const tempoPct = Math.round((blocksIntoTempo / Math.max(1, activeSubnet.tempo)) * 100);
  const emissionSharePct = ((activeSubnet.taoReserve / totalSubnetTao) * 100).toFixed(2);

  return (
    <div className="min-h-screen bg-[#F3F5F8] text-[#0D1622]">
      <header className="border-b border-[#C6D0DC] bg-[#FFFFFF]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#0D1622]">
              TaoScope — Bittensor dTAO &amp; Yuma Consensus Workbench
            </h1>
            <p className="mt-0.5 text-sm text-[#435368]">
              Live Subtensor pool reserves, constant-product slippage simulator, kappa-clipping matrix, and btcli generator
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex overflow-hidden rounded border border-[#C6D0DC] bg-[#E7ECF2]">
              {(['finney', 'testnet'] as BittensorCluster[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  data-testid={`cluster-${c}`}
                  onClick={() => setCluster(c)}
                  className={`cursor-pointer px-3 py-1.5 text-xs font-medium capitalize ${
                    cluster === c
                      ? 'bg-[#1D4ED8] text-[#FFFFFF]'
                      : 'text-[#0D1622] hover:bg-[#D8E0EB]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <div
              className={`rounded border px-3 py-1.5 text-xs font-medium ${
                snapshot.source === 'live-wss'
                  ? 'border-[#0F766E] bg-[#FFFFFF] text-[#0F766E]'
                  : 'border-[#C6D0DC] bg-[#FFFFFF] text-[#435368]'
              }`}
            >
              <span className="font-mono-tabular">
                {snapshot.source === 'live-wss' ? 'LIVE WSS' : 'SNAPSHOT'} #
                {snapshot.blockNumber.toLocaleString()} (v{snapshot.specVersion})
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadClusterState(cluster)}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#C6D0DC] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#0D1622] hover:bg-[#E7ECF2]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingChain ? 'animate-spin' : ''}`} />
              Sync
            </button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-7xl flex-wrap gap-2 px-6 pb-3" aria-label="TaoScope sections">
          <button
            type="button"
            data-testid="tab-pools"
            onClick={() => setActiveTab('pools')}
            className={`cursor-pointer rounded px-3.5 py-2 text-sm font-medium ${
              activeTab === 'pools'
                ? 'bg-[#1D4ED8] text-[#FFFFFF]'
                : 'bg-[#E7ECF2] text-[#0D1622] hover:bg-[#D8E0EB]'
            }`}
          >
            Live dTAO Pool Monitor
          </button>
          <button
            type="button"
            data-testid="tab-dtao"
            onClick={() => setActiveTab('dtao')}
            className={`cursor-pointer rounded px-3.5 py-2 text-sm font-medium ${
              activeTab === 'dtao'
                ? 'bg-[#1D4ED8] text-[#FFFFFF]'
                : 'bg-[#E7ECF2] text-[#0D1622] hover:bg-[#D8E0EB]'
            }`}
          >
            Slippage &amp; Break-Even
          </button>
          <button
            type="button"
            data-testid="tab-yuma"
            onClick={() => setActiveTab('yuma')}
            className={`cursor-pointer rounded px-3.5 py-2 text-sm font-medium ${
              activeTab === 'yuma'
                ? 'bg-[#1D4ED8] text-[#FFFFFF]'
                : 'bg-[#E7ECF2] text-[#0D1622] hover:bg-[#D8E0EB]'
            }`}
          >
            Yuma Consensus Matrix
          </button>
          <button
            type="button"
            data-testid="tab-hyperparams"
            onClick={() => setActiveTab('hyperparams')}
            className={`cursor-pointer rounded px-3.5 py-2 text-sm font-medium ${
              activeTab === 'hyperparams'
                ? 'bg-[#1D4ED8] text-[#FFFFFF]'
                : 'bg-[#E7ECF2] text-[#0D1622] hover:bg-[#D8E0EB]'
            }`}
          >
            Hyperparams &amp; btcli
          </button>
        </nav>
      </header>

      <main data-testid="workbench-main" className="mx-auto max-w-7xl px-6 py-6">
        {activeTab === 'pools' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] px-4 py-3">
              <div className="flex flex-wrap gap-1.5">
                {snapshot.subnets.map((s) => (
                  <button
                    key={s.netuid}
                    type="button"
                    data-testid={`netuid-${s.netuid}`}
                    onClick={() => {
                      setSelectedNetuid(s.netuid);
                      setCustomNetuidInput(String(s.netuid));
                    }}
                    className={`cursor-pointer rounded border px-2.5 py-1 text-xs font-medium ${
                      selectedNetuid === s.netuid
                        ? 'border-[#1D4ED8] bg-[#1D4ED8] text-[#FFFFFF]'
                        : 'border-[#C6D0DC] bg-[#F3F5F8] text-[#0D1622]'
                    }`}
                  >
                    SN{s.netuid}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={snapshot.totalNetworks || 512}
                  value={customNetuidInput}
                  onChange={(e) => setCustomNetuidInput(e.target.value)}
                  className="font-mono-tabular w-20 rounded border border-[#C6D0DC] bg-[#F3F5F8] px-2.5 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleQueryCustomSubnet()}
                  className="cursor-pointer rounded bg-[#0D1622] px-3 py-1 text-xs font-medium text-[#FFFFFF]"
                >
                  Query NetUID
                </button>
              </div>
            </div>

            <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-4">
                <div className="text-xs text-[#435368]">TAO Pool Reserve ({activeSubnet.label})</div>
                <div className="font-mono-tabular mt-1 text-xl font-semibold text-[#0D1622]">
                  {activeSubnet.taoReserve.toLocaleString()} TAO
                </div>
                <div className="mt-1 text-xs text-[#435368]">
                  Share of tracked TAO: {emissionSharePct}%
                </div>
              </div>
              <div className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-4">
                <div className="text-xs text-[#435368]">Implied Alpha Spot vs Moving</div>
                <div className="font-mono-tabular mt-1 text-xl font-semibold text-[#1D4ED8]">
                  {activeSubnet.spotPriceTao.toFixed(6)} TAO
                </div>
                <div className="font-mono-tabular mt-1 text-xs text-[#435368]">
                  EMA price: {activeSubnet.movingPriceTao.toFixed(6)} TAO
                </div>
              </div>
              <div className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-4">
                <div className="text-xs text-[#435368]">Alpha Pool In / Issued Out</div>
                <div className="font-mono-tabular mt-1 text-xl font-semibold text-[#0D1622]">
                  {(activeSubnet.alphaIn / 1e6).toFixed(2)}M α
                </div>
                <div className="font-mono-tabular mt-1 text-xs text-[#435368]">
                  AlphaOut: {(activeSubnet.alphaOut / 1e6).toFixed(2)}M α
                </div>
              </div>
              <div className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-4">
                <div className="text-xs text-[#435368]">Epoch Tempo Countdown</div>
                <div className="font-mono-tabular mt-1 text-xl font-semibold text-[#0F766E]">
                  {tempoRemaining} / {activeSubnet.tempo} blk
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-[#E7ECF2]">
                  <div className="h-full bg-[#0F766E]" style={{ width: `${tempoPct}%` }} />
                </div>
              </div>
            </section>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-5 lg:col-span-6">
                <h2 className="text-base font-semibold text-[#0D1622]">
                  Tracked Finney Subnets — TAO Pool Depth (k TAO)
                </h2>
                <p className="mt-0.5 text-xs text-[#435368]">
                  Snapshot block #{snapshot.blockNumber.toLocaleString()} ({snapshot.totalNetworks} active networks on {snapshot.chain})
                </p>
                <div className="mt-4 h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={poolCompareData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                      <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#435368' }} />
                      <YAxis
                        tick={{ fontSize: 12, fill: '#435368' }}
                        tickFormatter={(v: number) => `${v}k`}
                      />
                      <Tooltip />
                      <Bar dataKey="taoK" name="TAO Reserve (k)" fill="#1D4ED8" isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-5 lg:col-span-6">
                <h2 className="text-base font-semibold text-[#0D1622]">
                  Subtensor Storage Matrix ({activeSubnet.subnetworkN} active UIDs on SN{activeSubnet.netuid})
                </h2>
                <div className="mt-3 max-h-72 overflow-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#C6D0DC] text-left text-[#435368]">
                        <th className="py-2">Subnet</th>
                        <th className="py-2 text-right">TAO Reserve</th>
                        <th className="py-2 text-right">Spot (TAO)</th>
                        <th className="py-2 text-right">Tempo</th>
                        <th className="py-2 text-right">Commit-Reveal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#C6D0DC]">
                      {snapshot.subnets.map((s) => (
                        <tr
                          key={s.netuid}
                          onClick={() => setSelectedNetuid(s.netuid)}
                          className={`cursor-pointer ${
                            s.netuid === selectedNetuid ? 'bg-[#E7ECF2] font-medium' : 'hover:bg-[#F3F5F8]'
                          }`}
                        >
                          <td className="py-2">{s.label}</td>
                          <td className="font-mono-tabular py-2 text-right">
                            {s.taoReserve.toLocaleString()}
                          </td>
                          <td className="font-mono-tabular py-2 text-right">
                            {s.spotPriceTao.toFixed(6)}
                          </td>
                          <td className="font-mono-tabular py-2 text-right">{s.tempo}</td>
                          <td className="py-2 text-right">
                            {s.commitRevealWeightsEnabled ? 'Enabled' : 'Disabled'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </div>
        )}

        {activeTab === 'dtao' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-5 lg:col-span-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[#0D1622]">
                  SN{activeSubnet.netuid} AMM Parameters
                </h2>
                <div className="flex gap-1.5">
                  {(['stake', 'unstake'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      data-testid={`dir-${d}`}
                      onClick={() => setSwapDir(d)}
                      className={`cursor-pointer rounded border px-2.5 py-1 text-xs font-medium capitalize ${
                        swapDir === d
                          ? 'border-[#1D4ED8] bg-[#1D4ED8] text-[#FFFFFF]'
                          : 'border-[#C6D0DC] bg-[#F3F5F8] text-[#0D1622]'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-5 space-y-4">
                <div>
                  <div className="flex justify-between text-sm">
                    <label htmlFor="trade-amount" className="font-medium">
                      {swapDir === 'stake' ? 'Stake Order (TAO)' : 'Unstake Order (Alpha)'}
                    </label>
                    <span className="font-mono-tabular font-semibold text-[#1D4ED8]">
                      {tradeAmount.toLocaleString()} {swapDir === 'stake' ? 'TAO' : 'α'}
                    </span>
                  </div>
                  <input
                    id="trade-amount"
                    type="range"
                    min={5}
                    max={2500}
                    step={5}
                    value={tradeAmount}
                    onChange={(e) => setTradeAmount(Number(e.target.value))}
                    className="mt-1.5 w-full cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-sm">
                    <label htmlFor="target-apy" className="font-medium">
                      Projected Subnet Emission APY
                    </label>
                    <span className="font-mono-tabular font-semibold text-[#0F766E]">
                      {targetApyPct}%
                    </span>
                  </div>
                  <input
                    id="target-apy"
                    type="range"
                    min={4}
                    max={60}
                    step={1}
                    value={targetApyPct}
                    onChange={(e) => setTargetApyPct(Number(e.target.value))}
                    className="mt-1.5 w-full cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-sm">
                    <label htmlFor="pool-depth-scale" className="font-medium">
                      Pool Liquidity Sensitivity
                    </label>
                    <span className="font-mono-tabular font-semibold text-[#0D1622]">
                      {depthScale.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    id="pool-depth-scale"
                    type="range"
                    min={0.25}
                    max={3.0}
                    step={0.05}
                    value={depthScale}
                    onChange={(e) => setDepthScale(Number(e.target.value))}
                    className="mt-1.5 w-full cursor-pointer"
                  />
                </div>

                <table className="mt-4 w-full border-collapse text-xs">
                  <tbody className="divide-y divide-[#C6D0DC]">
                    <tr>
                      <td className="py-2 text-[#435368]">Spot Price Before</td>
                      <td className="font-mono-tabular py-2 text-right font-medium">
                        {swapSim.spotPriceBeforeTao.toFixed(6)} TAO
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 text-[#435368]">Spot Price After Swap</td>
                      <td className="font-mono-tabular py-2 text-right font-medium">
                        {swapSim.spotPriceAfterTao.toFixed(6)} TAO
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 text-[#435368]">Execution Price</td>
                      <td className="font-mono-tabular py-2 text-right font-medium">
                        {swapSim.effectivePriceTao.toFixed(6)} TAO
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 text-[#435368]">Constant Invariant k</td>
                      <td className="font-mono-tabular py-2 text-right font-medium">
                        {swapSim.kAfter.toExponential(3)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <div className="space-y-6 lg:col-span-8">
              <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-4">
                  <div className="text-xs text-[#435368]">Expected Output</div>
                  <div className="font-mono-tabular mt-1 text-xl font-semibold text-[#0D1622]">
                    {swapSim.outputAmount.toFixed(2)} {swapDir === 'stake' ? 'α' : 'TAO'}
                  </div>
                </div>
                <div className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-4">
                  <div className="text-xs text-[#435368]">One-Way Price Impact</div>
                  <div className="font-mono-tabular mt-1 text-xl font-semibold text-[#1D4ED8]">
                    {swapSim.priceImpactPct.toFixed(3)}%
                  </div>
                </div>
                <div className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-4">
                  <div className="text-xs text-[#435368]">Spot Price Shift</div>
                  <div className="font-mono-tabular mt-1 text-xl font-semibold text-[#B91C1C]">
                    {swapSim.roundTripSlippagePct.toFixed(3)}%
                  </div>
                </div>
                <div className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-4">
                  <div className="text-xs text-[#435368]">Slippage Break-Even</div>
                  <div className="font-mono-tabular mt-1 text-xl font-semibold text-[#0F766E]">
                    {breakEvenDays} days
                  </div>
                </div>
              </section>

              <section className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-5">
                <h2 className="text-base font-semibold text-[#0D1622]">
                  TAO Order Size vs Price Impact (%) &amp; Staking Break-Even Horizon
                </h2>
                <p className="mt-0.5 text-xs text-[#435368]">
                  Models constant-product swap impact across 5–2,500 TAO orders at {scaledTaoReserve.toLocaleString()} TAO pool depth
                </p>
                <div className="mt-4 h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={slippageCurve} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#435368' }} />
                      <YAxis
                        yAxisId="pct"
                        tick={{ fontSize: 12, fill: '#435368' }}
                        tickFormatter={(v: number) => `${v}%`}
                      />
                      <YAxis
                        yAxisId="days"
                        orientation="right"
                        tick={{ fontSize: 12, fill: '#0F766E' }}
                        tickFormatter={(v: number) => `${v}d`}
                      />
                      <Tooltip />
                      <Area
                        yAxisId="pct"
                        type="monotone"
                        dataKey="priceImpactPct"
                        name="Price Impact (%)"
                        stroke="#1D4ED8"
                        strokeWidth={2}
                        fill="#DBEAFE"
                        fillOpacity={0.65}
                        isAnimationActive={false}
                      />
                      <Line
                        yAxisId="days"
                        type="monotone"
                        dataKey="breakEvenDays"
                        name="Break-Even Days"
                        stroke="#0F766E"
                        strokeWidth={2.5}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </section>
            </div>
          </div>
        )}

        {activeTab === 'yuma' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-5 lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[#0D1622]">
                  Yuma Consensus Controls
                </h2>
                <div className="flex gap-1.5">
                  {(['honest', 'cabal', 'weight-copy'] as YumaPreset[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      data-testid={`yuma-${p}`}
                      onClick={() => applyPreset(p)}
                      className={`cursor-pointer rounded border px-2.5 py-1 text-xs font-medium capitalize ${
                        presetName === p
                          ? 'border-[#1D4ED8] bg-[#1D4ED8] text-[#FFFFFF]'
                          : 'border-[#C6D0DC] bg-[#F3F5F8] text-[#0D1622]'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 space-y-3">
                <div>
                  <div className="flex justify-between text-xs">
                    <label htmlFor="yuma-kappa" className="font-medium">
                      Consensus Majority Threshold (kappa)
                    </label>
                    <span className="font-mono-tabular font-semibold text-[#1D4ED8]">
                      {kappa.toFixed(2)}
                    </span>
                  </div>
                  <input
                    id="yuma-kappa"
                    type="range"
                    min={0.3}
                    max={0.7}
                    step={0.05}
                    value={kappa}
                    onChange={(e) => setKappa(Number(e.target.value))}
                    className="mt-1 w-full cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs">
                    <label htmlFor="ema-alpha" className="font-medium">
                      EMA Bonds Learning Rate
                    </label>
                    <span className="font-mono-tabular font-semibold text-[#0F766E]">
                      {emaAlpha.toFixed(2)}
                    </span>
                  </div>
                  <input
                    id="ema-alpha"
                    type="range"
                    min={0.05}
                    max={0.5}
                    step={0.05}
                    value={emaAlpha}
                    onChange={(e) => setEmaAlpha(Number(e.target.value))}
                    className="mt-1 w-full cursor-pointer"
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="yuma-cr-toggle"
                    onClick={() => setCommitReveal((v) => !v)}
                    className={`cursor-pointer rounded border px-3 py-1.5 text-xs font-medium ${
                      commitReveal
                        ? 'border-[#0F766E] bg-[#0F766E] text-[#FFFFFF]'
                        : 'border-[#B91C1C] bg-[#FFFFFF] text-[#B91C1C]'
                    }`}
                  >
                    Commit-Reveal: {commitReveal ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    data-testid="yuma-la-toggle"
                    onClick={() => setLiquidAlpha((v) => !v)}
                    className={`cursor-pointer rounded border px-3 py-1.5 text-xs font-medium ${
                      liquidAlpha
                        ? 'border-[#1D4ED8] bg-[#1D4ED8] text-[#FFFFFF]'
                        : 'border-[#C6D0DC] bg-[#F3F5F8] text-[#0D1622]'
                    }`}
                  >
                    Liquid Alpha: {liquidAlpha ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              <div className="mt-5 overflow-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#C6D0DC] text-left text-[#435368]">
                      <th className="py-1.5">Validator</th>
                      {YUMA_PRESETS[presetName].miners.map((m) => (
                        <th key={m} className="py-1.5 text-center">
                          {m}
                        </th>
                      ))}
                      <th className="py-1.5 text-right">vTrust</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#C6D0DC]">
                    {YUMA_PRESETS[presetName].validators.map((vName, vIdx) => (
                      <tr key={vName}>
                        <td className="py-2 font-medium">{vName}</td>
                        {weights[vIdx].map((w, mIdx) => {
                          const normW = yumaOut.normalizedWeights[vIdx]?.[mIdx] ?? 0;
                          const clipW = yumaOut.clippedWeights[vIdx]?.[mIdx] ?? 0;
                          const wasClipped = normW - clipW > 0.01;
                          return (
                            <td key={mIdx} className="p-1 text-center">
                              <input
                                type="number"
                                min={0}
                                max={1}
                                step={0.05}
                                value={w}
                                onChange={(e) =>
                                  updateWeightCell(vIdx, mIdx, Number(e.target.value))
                                }
                                className={`font-mono-tabular w-14 rounded border px-1 py-0.5 text-center text-xs ${
                                  wasClipped
                                    ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]'
                                    : 'border-[#C6D0DC] bg-[#F3F5F8]'
                                }`}
                              />
                            </td>
                          );
                        })}
                        <td
                          className={`font-mono-tabular py-2 text-right font-semibold ${
                            yumaOut.validatorTrust[vIdx] < 0.7 ? 'text-[#B91C1C]' : 'text-[#0F766E]'
                          }`}
                        >
                          {(yumaOut.validatorTrust[vIdx] * 100).toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="space-y-6 lg:col-span-7">
              <section className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-5">
                <h2 className="text-base font-semibold text-[#0D1622]">
                  Clipped Consensus Weights &amp; Miner Emission Incentive (%)
                </h2>
                <div className="mt-3 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={yumaChartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                      <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#435368' }} />
                      <YAxis
                        tick={{ fontSize: 12, fill: '#435368' }}
                        tickFormatter={(v: number) => `${v}%`}
                      />
                      <Tooltip />
                      <Bar dataKey="incentivePct" name="Miner Incentive (%)" fill="#1D4ED8" isAnimationActive={false} />
                      <Bar dataKey="consensusPct" name="Kappa Consensus (%)" fill="#0F766E" isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-5">
                <h2 className="text-base font-semibold text-[#0D1622]">
                  Dividends &amp; Weight-Copying Anomaly Monitor
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {YUMA_PRESETS[presetName].validators.map((vName, vIdx) => (
                    <div key={vName} className="rounded border border-[#C6D0DC] bg-[#F3F5F8] p-2.5 text-xs">
                      <div className="truncate font-medium text-[#0D1622]">{vName}</div>
                      <div className="font-mono-tabular mt-1 text-sm font-semibold text-[#1D4ED8]">
                        Div {(yumaOut.validatorDividends[vIdx] * 100).toFixed(1)}%
                      </div>
                      <div className="font-mono-tabular text-[#435368]">
                        Clipped {(yumaOut.clippedPenaltyRatio[vIdx] * 100).toFixed(1)}%
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4">
                  {yumaOut.weightCopyAlerts.length > 0 ? (
                    yumaOut.weightCopyAlerts.map((alert) => (
                      <div
                        key={alert.copycatName}
                        className={`flex items-center gap-2 rounded border px-3 py-2 text-xs ${
                          alert.protectedByCommitReveal
                            ? 'border-[#0F766E] bg-[#F3F5F8] text-[#0F766E]'
                            : 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]'
                        }`}
                      >
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>
                          <strong>{alert.copycatName}</strong> closely mirrors{' '}
                          <strong>{alert.leaderName}</strong> (cosine{' '}
                          <span className="font-mono-tabular">{alert.cosineSimilarity}</span>).{' '}
                          {alert.protectedByCommitReveal
                            ? 'Mitigated while Commit-Reveal is active.'
                            : 'Vulnerable to free-riding while Commit-Reveal is OFF.'}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="flex items-center gap-2 rounded border border-[#0F766E] bg-[#F3F5F8] px-3 py-2 text-xs text-[#0F766E]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>No identical low-stake weight-copying clusters detected.</span>
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {activeTab === 'hyperparams' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-5 lg:col-span-5">
              <h2 className="text-base font-semibold text-[#0D1622]">
                SN{activeSubnet.netuid} Hyperparameters
              </h2>
              <table className="mt-4 w-full border-collapse text-xs">
                <tbody className="divide-y divide-[#C6D0DC]">
                  <tr>
                    <td className="py-2.5 text-[#435368]">Tempo (blocks/epoch)</td>
                    <td className="py-2.5 text-right">
                      <input
                        type="number"
                        value={tempoInput}
                        onChange={(e) => setTempoInput(Number(e.target.value) || 360)}
                        className="font-mono-tabular w-24 rounded border border-[#C6D0DC] bg-[#F3F5F8] px-2 py-1 text-right"
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#435368]">Immunity Period (blocks)</td>
                    <td className="py-2.5 text-right">
                      <input
                        type="number"
                        value={immunityInput}
                        onChange={(e) => setImmunityInput(Number(e.target.value) || 5000)}
                        className="font-mono-tabular w-24 rounded border border-[#C6D0DC] bg-[#F3F5F8] px-2 py-1 text-right"
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#435368]">CommitRevealWeightsEnabled</td>
                    <td className="font-mono-tabular py-2.5 text-right font-medium">
                      {String(activeSubnet.commitRevealWeightsEnabled)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#435368]">LiquidAlphaOn</td>
                    <td className="font-mono-tabular py-2.5 text-right font-medium">
                      {String(activeSubnet.liquidAlphaEnabled)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#435368]">Kappa (u16 fixed point)</td>
                    <td className="font-mono-tabular py-2.5 text-right font-medium">
                      {activeSubnet.kappaU16} (~{(activeSubnet.kappaU16 / 65535).toFixed(3)})
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#435368]">BondsMovingAverage</td>
                    <td className="font-mono-tabular py-2.5 text-right font-medium">
                      {activeSubnet.bondsMovingAverage.toLocaleString()}
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>

            <section className="rounded-lg border border-[#C6D0DC] bg-[#FFFFFF] p-5 lg:col-span-7">
              <h2 className="text-base font-semibold text-[#0D1622]">
                Generated btcli Commands ({cluster})
              </h2>
              <div className="mt-4 space-y-3">
                {Object.entries(btcliBundle).map(([key, cmd]) => (
                  <div key={key} className="rounded border border-[#C6D0DC] bg-[#F3F5F8] p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#0D1622]">{key}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyCmd(key, cmd)}
                        className="inline-flex cursor-pointer items-center gap-1 text-[#1D4ED8] hover:underline"
                      >
                        {copiedCmdKey === key ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedCmdKey === key ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre className="font-mono-tabular mt-1.5 overflow-x-auto text-xs text-[#0D1622]">
                      {cmd}
                    </pre>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
