import { useMemo, useState } from 'react'
import type { OnChainSubnetTelemetry } from '../data/finneySnapshot'
import { generateDtaoSlippageCurve, quoteDtaoSwap, type TradeDirection } from '../lib/dtaoMath'

interface DtaoSimulatorProps {
  readonly subnet: OnChainSubnetTelemetry
}

export function DtaoSimulator({ subnet }: DtaoSimulatorProps) {
  const [direction, setDirection] = useState<TradeDirection>('stake')
  const maxTrade = useMemo(() => {
    if (direction === 'stake') {
      return Math.max(500, Math.round(Math.max(subnet.taoIn * 0.25, 250)))
    }
    return Math.max(5000, Math.round(Math.max(subnet.alphaIn * 0.25, 5000)))
  }, [direction, subnet.taoIn, subnet.alphaIn])

  const [tradeAmount, setTradeAmount] = useState<number>(250)

  const clampedAmount = Math.min(Math.max(tradeAmount, 0), maxTrade)

  const quote = useMemo(
    () => quoteDtaoSwap(subnet, direction, clampedAmount),
    [subnet, direction, clampedAmount]
  )

  const curve = useMemo(
    () => generateDtaoSlippageCurve(subnet, direction, maxTrade, 44),
    [subnet, direction, maxTrade]
  )

  const svgWidth = 640
  const svgHeight = 270
  const padL = 56
  const padR = 20
  const padT = 20
  const padB = 40
  const plotW = svgWidth - padL - padR
  const plotH = svgHeight - padT - padB

  const maxImpact = Math.max(
    ...curve.map(p => p.priceImpactPct),
    1
  )

  const linePath = curve
    .map((pt, idx) => {
      const x = padL + (pt.tradeAmount / Math.max(maxTrade, 1)) * plotW
      const y = padT + plotH - (pt.priceImpactPct / maxImpact) * plotH
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')

  const activeX = padL + (clampedAmount / Math.max(maxTrade, 1)) * plotW
  const activeY = padT + plotH - (quote.priceImpactPct / maxImpact) * plotH

  const handleDirectionChange = (next: TradeDirection) => {
    setDirection(next)
    if (next === 'stake') {
      setTradeAmount(Math.round(Math.max(100, Math.min(1000, subnet.taoIn * 0.02))))
    } else {
      setTradeAmount(Math.round(Math.max(1000, Math.min(25000, subnet.alphaIn * 0.02))))
    }
  }

  return (
    <section className="panel" aria-labelledby="dtao-heading">
      <div className="panel-head">
        <div>
          <h2 id="dtao-heading" className="panel-title">
            dTAO Constant-Product Pool &amp; Slippage Stress-Tester — SN{subnet.netuid} {subnet.name}
          </h2>
          <p className="panel-desc">
            Calculates constant-product AMM execution (<span className="mono">k = τ_in × α_in</span>),
            price impact, and estimated emission days required to break even on swap slippage.
          </p>
        </div>

        <div className="segmented" role="group" aria-label="Swap direction">
          <button
            type="button"
            aria-pressed={direction === 'stake'}
            onClick={() => handleDirectionChange('stake')}
          >
            Stake (τ → α)
          </button>
          <button
            type="button"
            aria-pressed={direction === 'unstake'}
            onClick={() => handleDirectionChange('unstake')}
          >
            Unstake (α → τ)
          </button>
        </div>
      </div>

      <div className="two-col">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="field-group">
            <div className="field-row">
              <label htmlFor="dtao-trade-input" className="field-label">
                {direction === 'stake' ? 'Stake Input Amount (τ)' : 'Unstake Input Amount (Alpha)'}
              </label>
              <input
                id="dtao-trade-input"
                type="number"
                className="num-input"
                min={0}
                max={maxTrade}
                step={direction === 'stake' ? 10 : 100}
                value={clampedAmount}
                onChange={e => setTradeAmount(Number(e.target.value))}
              />
            </div>

            <input
              id="dtao-trade-slider"
              type="range"
              min={0}
              max={maxTrade}
              step={direction === 'stake' ? Math.max(1, Math.round(maxTrade / 200)) : Math.max(10, Math.round(maxTrade / 200))}
              value={clampedAmount}
              onChange={e => setTradeAmount(Number(e.target.value))}
              aria-label="Adjust dTAO trade size"
            />

            <div className="field-row" style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
              <span className="mono">0</span>
              <span className="mono">Max 25% pool depth: {maxTrade.toLocaleString()}</span>
            </div>
          </div>

          <div className="stat-grid">
            <div className="stat-box">
              <span className="k">Estimated Output Received</span>
              <span className="v mono">
                {quote.outputAmount.toLocaleString(undefined, { maximumFractionDigits: 4 })}{' '}
                {direction === 'stake' ? 'α' : 'τ'}
              </span>
            </div>

            <div className="stat-box">
              <span className="k">Price Impact on Pool</span>
              <span
                className="v mono"
                style={{ color: quote.priceImpactPct > 5 ? 'var(--danger)' : 'var(--text)' }}
              >
                {quote.priceImpactPct.toFixed(3)}%
              </span>
            </div>

            <div className="stat-box">
              <span className="k">Effective Execution Price</span>
              <span className="v mono">{quote.effectivePriceTao.toFixed(6)} τ / α</span>
            </div>

            <div className="stat-box">
              <span className="k">Post-Trade Spot Price</span>
              <span className="v mono">{quote.postTradeSpotPriceTao.toFixed(6)} τ / α</span>
            </div>

            <div className="stat-box">
              <span className="k">Current Pool Reserve (τ / α)</span>
              <span className="v mono">
                {subnet.taoIn.toLocaleString(undefined, { maximumFractionDigits: 0 })} τ /{' '}
                {subnet.alphaIn.toLocaleString(undefined, { maximumFractionDigits: 0 })} α
              </span>
            </div>

            <div className="stat-box">
              <span className="k">Slippage Break-Even Horizon</span>
              <span className="v mono">
                {quote.breakEvenDays !== null
                  ? `${quote.breakEvenDays.toFixed(1)} days`
                  : direction === 'unstake'
                    ? 'Exit realized'
                    : 'N/A'}
              </span>
            </div>
          </div>
        </div>

        <div className="chart-frame">
          <div className="field-row" style={{ marginBottom: '8px' }}>
            <strong style={{ fontSize: '0.9375rem' }}>
              Constant-Product Slippage Curve (SN{subnet.netuid})
            </strong>
            <span className="mono" style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
              Spot: {quote.spotPriceTao.toFixed(6)} τ
            </span>
          </div>

          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            width="100%"
            role="img"
            aria-label="Constant-product dTAO price impact curve"
          >
            {[0, 0.25, 0.5, 0.75, 1].map(ratio => {
              const y = padT + plotH - ratio * plotH
              const label = (maxImpact * ratio).toFixed(1)
              return (
                <g key={ratio}>
                  <line
                    x1={padL}
                    x2={svgWidth - padR}
                    y1={y}
                    y2={y}
                    stroke="#E2E8F0"
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="#475569"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {label}%
                  </text>
                </g>
              )
            })}

            <line
              x1={padL}
              x2={padL}
              y1={padT}
              y2={padT + plotH}
              stroke="#94A3B8"
              strokeWidth="1"
            />
            <line
              x1={padL}
              x2={svgWidth - padR}
              y1={padT + plotH}
              y2={padT + plotH}
              stroke="#94A3B8"
              strokeWidth="1"
            />

            <path d={linePath} fill="none" stroke="#0B4F6C" strokeWidth="2.5" />

            <line
              x1={activeX}
              x2={activeX}
              y1={padT}
              y2={padT + plotH}
              stroke="#0F766E"
              strokeDasharray="4 4"
              strokeWidth="1.5"
            />
            <circle cx={activeX} cy={activeY} r="5.5" fill="#0B4F6C" stroke="#FFFFFF" strokeWidth="2" />

            <text
              x={padL + plotW / 2}
              y={svgHeight - 8}
              textAnchor="middle"
              fontSize="12"
              fill="#475569"
              fontFamily="IBM Plex Sans, sans-serif"
            >
              {direction === 'stake' ? 'Stake Size (τ)' : 'Unstake Size (Alpha)'}
            </text>
          </svg>
        </div>
      </div>
    </section>
  )
}
