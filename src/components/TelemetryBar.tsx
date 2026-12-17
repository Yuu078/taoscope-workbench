import { Activity, RefreshCw, Radio } from 'lucide-react'
import { SUBTENSOR_ENDPOINTS, type LiveSubtensorState, type NetworkId } from '../lib/subtensorRpc'

interface TelemetryBarProps {
  readonly state: LiveSubtensorState
  readonly networkId: NetworkId
  readonly onSwitchNetwork: (network: NetworkId) => void
  readonly onRefresh: () => void
  readonly isRefreshing: boolean
}

export function TelemetryBar({
  state,
  networkId,
  onSwitchNetwork,
  onRefresh,
  isRefreshing
}: TelemetryBarProps) {
  const { mode, snapshot, lastLatencyMs } = state
  const shortHash = `${snapshot.blockHash.slice(0, 10)}...${snapshot.blockHash.slice(-6)}`

  const statusText =
    mode === 'live'
      ? `LIVE ${networkId === 'mainnet' ? 'FINNEY' : 'TESTNET'} WSS`
      : mode === 'connecting'
        ? `CONNECTING ${networkId === 'mainnet' ? 'FINNEY' : 'TESTNET'}`
        : `VERIFIED SNAPSHOT #${snapshot.blockNumber.toLocaleString()}`

  return (
    <header className="telemetry-header">
      <div className="header-top">
        <div>
          <h1 className="brand-title">TaoScope Subtensor &amp; dTAO Workbench</h1>
          <p className="brand-subtitle">
            Direct Subtensor storage reader, constant-product dTAO slippage analyzer, Yuma Consensus
            clipping simulator, and btcli builder.
          </p>
        </div>

        <div className="header-controls">
          <div className="segmented" role="group" aria-label="Subtensor network selector">
            <button
              type="button"
              aria-pressed={networkId === 'mainnet'}
              onClick={() => onSwitchNetwork('mainnet')}
            >
              Finney Mainnet
            </button>
            <button
              type="button"
              aria-pressed={networkId === 'testnet'}
              onClick={() => onSwitchNetwork('testnet')}
            >
              Finney Testnet
            </button>
          </div>

          <span className="status-badge" data-mode={mode === 'live' ? 'live' : 'snapshot'}>
            {mode === 'live' ? <Radio size={14} aria-hidden="true" /> : <Activity size={14} aria-hidden="true" />}
            <span>{statusText}</span>
          </span>

          <button
            type="button"
            className="btn"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label="Reconnect and pull latest Subtensor state"
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>{isRefreshing ? 'Syncing' : 'Sync RPC'}</span>
          </button>
        </div>
      </div>

      <div className="telemetry-strip">
        <div className="metric-cell">
          <span className="metric-label">Current Block</span>
          <span className="metric-value mono">#{snapshot.blockNumber.toLocaleString()}</span>
        </div>

        <div className="metric-cell">
          <span className="metric-label">Block Hash &amp; Spec</span>
          <span className="metric-value mono" title={snapshot.blockHash}>
            {shortHash} (v{snapshot.specVersion})
          </span>
        </div>

        <div className="metric-cell">
          <span className="metric-label">Active Subnets</span>
          <span className="metric-value mono">{snapshot.totalNetworks} NetUIDs</span>
        </div>

        <div className="metric-cell">
          <span className="metric-label">Total Network Issuance</span>
          <span className="metric-value mono">
            {snapshot.totalIssuanceTao.toLocaleString(undefined, { maximumFractionDigits: 2 })} τ
          </span>
        </div>

        <div className="metric-cell">
          <span className="metric-label">RPC Endpoint Telemetry</span>
          <span className="metric-value mono" title={SUBTENSOR_ENDPOINTS[networkId]}>
            {lastLatencyMs !== null ? `${lastLatencyMs} ms RTT` : 'Cached baseline'}
          </span>
        </div>
      </div>
    </header>
  )
}
