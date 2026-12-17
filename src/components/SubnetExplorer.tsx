import { useMemo, useState } from 'react'
import type { OnChainSubnetTelemetry } from '../data/finneySnapshot'

interface SubnetExplorerProps {
  readonly subnets: readonly OnChainSubnetTelemetry[]
  readonly selectedNetuid: number
  readonly currentBlock: number
  readonly onSelectSubnet: (netuid: number) => void
}

export function SubnetExplorer({
  subnets,
  selectedNetuid,
  currentBlock,
  onSelectSubnet
}: SubnetExplorerProps) {
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState<'taoIn' | 'emissionSharePct' | 'spotPriceTao' | 'netuid'>('taoIn')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base = subnets.filter(s => {
      if (!q) return true
      return (
        String(s.netuid).includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.symbol.toLowerCase().includes(q)
      )
    })

    return [...base].sort((a, b) => {
      if (sortBy === 'netuid') return a.netuid - b.netuid
      return b[sortBy] - a[sortBy]
    })
  }, [subnets, query, sortBy])

  const totalPoolTao = useMemo(
    () => subnets.filter(s => s.netuid > 0).reduce((acc, s) => acc + s.taoIn, 0),
    [subnets]
  )

  return (
    <section className="panel" aria-labelledby="explorer-heading">
      <div className="panel-head">
        <div>
          <h2 id="explorer-heading" className="panel-title">
            Subtensor Dynamic TAO Subnet Ledger
          </h2>
          <p className="panel-desc">
            On-chain reserves across {subnets.length} subnets holding{' '}
            <span className="mono">{totalPoolTao.toLocaleString(undefined, { maximumFractionDigits: 0 })} τ</span>{' '}
            in dTAO AMM pools. Click any NetUID row to inspect reserves and simulate trades.
          </p>
        </div>

        <div className="header-controls">
          <input
            type="search"
            className="search-input"
            placeholder="Filter by NetUID or subnet name"
            value={query}
            onChange={e => setQuery(e.target.value)}
            aria-label="Filter subnets by NetUID or name"
          />

          <div className="segmented" role="group" aria-label="Sort subnets">
            <button
              type="button"
              aria-pressed={sortBy === 'taoIn'}
              onClick={() => setSortBy('taoIn')}
            >
              Liquidity
            </button>
            <button
              type="button"
              aria-pressed={sortBy === 'emissionSharePct'}
              onClick={() => setSortBy('emissionSharePct')}
            >
              Emission
            </button>
            <button
              type="button"
              aria-pressed={sortBy === 'spotPriceTao'}
              onClick={() => setSortBy('spotPriceTao')}
            >
              Spot Price
            </button>
            <button
              type="button"
              aria-pressed={sortBy === 'netuid'}
              onClick={() => setSortBy('netuid')}
            >
              NetUID
            </button>
          </div>
        </div>
      </div>

      <div className="ledger-table-wrap">
        <table className="ledger">
          <thead>
            <tr>
              <th>NetUID</th>
              <th>Subnet Identity</th>
              <th className="num">SubnetTAO (τ)</th>
              <th className="num">SubnetAlphaIn</th>
              <th className="num">Spot Alpha Price</th>
              <th className="num">Emission Share</th>
              <th className="num">Tempo Countdown</th>
              <th>Weights Policy</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, 36).map(subnet => {
              const tempo = Math.max(subnet.tempo, 1)
              const blocksIntoEpoch = (currentBlock + subnet.netuid) % (tempo + 1)
              const blocksRemaining = tempo - blocksIntoEpoch
              const selected = subnet.netuid === selectedNetuid

              return (
                <tr
                  key={subnet.netuid}
                  data-selected={selected}
                  onClick={() => onSelectSubnet(subnet.netuid)}
                >
                  <td className="mono">SN{subnet.netuid}</td>
                  <td>
                    <strong>{subnet.name}</strong>{' '}
                    <span className="mono" style={{ color: 'var(--text-muted)' }}>
                      ({subnet.symbol})
                    </span>
                  </td>
                  <td className="num">
                    {subnet.taoIn.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </td>
                  <td className="num">
                    {subnet.alphaIn.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </td>
                  <td className="num">{subnet.spotPriceTao.toFixed(6)} τ</td>
                  <td className="num">{subnet.emissionSharePct.toFixed(2)}%</td>
                  <td className="num">
                    {blocksRemaining} / {tempo} blk
                  </td>
                  <td>
                    {subnet.commitRevealEnabled ? 'Commit-Reveal' : 'Direct'}{' '}
                    {subnet.liquidAlphaEnabled ? '+ LiquidAlpha' : ''}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
