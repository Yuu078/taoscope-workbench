import { useCallback, useEffect, useMemo, useState } from 'react'
import { TelemetryBar } from './components/TelemetryBar'
import { SubnetExplorer } from './components/SubnetExplorer'
import { DtaoSimulator } from './components/DtaoSimulator'
import { YumaSimulator } from './components/YumaSimulator'
import { HyperparamInspector } from './components/HyperparamInspector'
import {
  fetchLiveSubtensorSnapshot,
  getVerifiedBaselineSnapshot,
  pollLatestHeader,
  type LiveSubtensorState,
  type NetworkId
} from './lib/subtensorRpc'

type ActiveTab = 'explorer' | 'dtao' | 'yuma' | 'hyperparams'

export function App() {
  const [networkId, setNetworkId] = useState<NetworkId>('mainnet')
  const [activeTab, setActiveTab] = useState<ActiveTab>('dtao')
  const [selectedNetuid, setSelectedNetuid] = useState<number>(64)
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false)

  const [rpcState, setRpcState] = useState<LiveSubtensorState>(() => ({
    mode: 'connecting',
    snapshot: getVerifiedBaselineSnapshot('mainnet'),
    lastLatencyMs: null,
    errorMessage: null
  }))

  const syncFullState = useCallback(async (targetNetwork: NetworkId) => {
    setIsRefreshing(true)
    try {
      const { snapshot, latencyMs } = await fetchLiveSubtensorSnapshot(targetNetwork)
      setRpcState({
        mode: 'live',
        snapshot,
        lastLatencyMs: latencyMs,
        errorMessage: null
      })
    } catch (err) {
      setRpcState({
        mode: 'snapshot',
        snapshot: getVerifiedBaselineSnapshot(targetNetwork),
        lastLatencyMs: null,
        errorMessage: err instanceof Error ? err.message : 'WebSocket unavailable'
      })
    } finally {
      setIsRefreshing(false)
    }
  }, [])

  useEffect(() => {
    setRpcState({
      mode: 'connecting',
      snapshot: getVerifiedBaselineSnapshot(networkId),
      lastLatencyMs: null,
      errorMessage: null
    })
    void syncFullState(networkId)
  }, [networkId, syncFullState])

  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const hdr = await pollLatestHeader(networkId)
        setRpcState(prev => ({
          ...prev,
          mode: 'live',
          lastLatencyMs: hdr.latencyMs,
          snapshot: {
            ...prev.snapshot,
            blockNumber: hdr.blockNumber,
            blockHash: hdr.blockHash,
            fetchedAtUtc: new Date().toISOString()
          }
        }))
      } catch {
        // Retain current snapshot state cleanly if interval probe misses
      }
    }, 12000)

    return () => clearInterval(interval)
  }, [networkId])

  const selectableSubnets = useMemo(
    () =>
      [...rpcState.snapshot.subnets]
        .filter(s => s.netuid > 0 && s.taoIn > 0)
        .sort((a, b) => b.taoIn - a.taoIn),
    [rpcState.snapshot.subnets]
  )

  const selectedSubnet = useMemo(() => {
    const exact = rpcState.snapshot.subnets.find(s => s.netuid === selectedNetuid)
    if (exact && exact.netuid > 0) return exact
    return selectableSubnets[0] ?? rpcState.snapshot.subnets[0]
  }, [rpcState.snapshot.subnets, selectableSubnets, selectedNetuid])

  const handleSelectSubnetFromTable = (netuid: number) => {
    setSelectedNetuid(netuid)
    setActiveTab('dtao')
  }

  return (
    <div className="app-shell">
      <TelemetryBar
        state={rpcState}
        networkId={networkId}
        onSwitchNetwork={next => {
          setNetworkId(next)
          setSelectedNetuid(next === 'mainnet' ? 64 : 1)
        }}
        onRefresh={() => void syncFullState(networkId)}
        isRefreshing={isRefreshing}
      />

      <nav className="workbench-nav" aria-label="Workbench modules">
        <div className="tab-strip" role="tablist" aria-label="TaoScope sections">
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={activeTab === 'dtao'}
            onClick={() => setActiveTab('dtao')}
          >
            dTAO Slippage &amp; Curve
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={activeTab === 'yuma'}
            onClick={() => setActiveTab('yuma')}
          >
            Yuma Consensus Matrix
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={activeTab === 'explorer'}
            onClick={() => setActiveTab('explorer')}
          >
            Subnet Reserve Ledger
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={activeTab === 'hyperparams'}
            onClick={() => setActiveTab('hyperparams')}
          >
            Hyperparams &amp; btcli
          </button>
        </div>

        <div className="subnet-picker-wrap">
          <label htmlFor="active-subnet-select">Active Subnet</label>
          <select
            id="active-subnet-select"
            className="subnet-select mono"
            value={selectedSubnet.netuid}
            onChange={e => setSelectedNetuid(Number(e.target.value))}
          >
            {selectableSubnets.map(s => (
              <option key={s.netuid} value={s.netuid}>
                SN{s.netuid}: {s.name} ({s.spotPriceTao.toFixed(5)} τ)
              </option>
            ))}
          </select>
        </div>
      </nav>

      <main>
        {activeTab === 'explorer' && (
          <SubnetExplorer
            subnets={rpcState.snapshot.subnets}
            selectedNetuid={selectedSubnet.netuid}
            currentBlock={rpcState.snapshot.blockNumber}
            onSelectSubnet={handleSelectSubnetFromTable}
          />
        )}

        {activeTab === 'dtao' && <DtaoSimulator subnet={selectedSubnet} />}

        {activeTab === 'yuma' && <YumaSimulator />}

        {activeTab === 'hyperparams' && (
          <HyperparamInspector subnet={selectedSubnet} networkId={networkId} />
        )}
      </main>
    </div>
  )
}

export default App
