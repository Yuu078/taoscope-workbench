import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import {
  MINER_LABELS,
  VALIDATOR_LABELS,
  YUMA_PRESETS,
  simulateYumaConsensus,
  type YumaPreset
} from '../lib/yumaMath'

export function YumaSimulator() {
  const [presetKey, setPresetKey] = useState<YumaPreset['key']>('rogue')
  const [kappa, setKappa] = useState<number>(YUMA_PRESETS[1].kappa)
  const [alphaEma, setAlphaEma] = useState<number>(YUMA_PRESETS[1].alphaEma)
  const [stakes, setStakes] = useState<number[]>([...YUMA_PRESETS[1].stakes])
  const [weights, setWeights] = useState<number[][]>(
    YUMA_PRESETS[1].weights.map(row => [...row])
  )

  const applyPreset = (key: YumaPreset['key']) => {
    const preset = YUMA_PRESETS.find(p => p.key === key)
    if (!preset) return
    setPresetKey(key)
    setKappa(preset.kappa)
    setAlphaEma(preset.alphaEma)
    setStakes([...preset.stakes])
    setWeights(preset.weights.map(row => [...row]))
  }

  const updateStake = (idx: number, val: number) => {
    const next = [...stakes]
    next[idx] = Math.max(0, Number.isFinite(val) ? val : 0)
    setStakes(next)
  }

  const updateWeight = (vIdx: number, mIdx: number, val: number) => {
    const next = weights.map(r => [...r])
    next[vIdx][mIdx] = Math.max(0, Number.isFinite(val) ? val : 0)
    setWeights(next)
  }

  const result = useMemo(
    () =>
      simulateYumaConsensus({
        stakes,
        rawWeights: weights,
        kappa,
        alphaEma
      }),
    [stakes, weights, kappa, alphaEma]
  )

  return (
    <section className="panel" aria-labelledby="yuma-heading">
      <div className="panel-head">
        <div>
          <h2 id="yuma-heading" className="panel-title">
            Interactive Yuma Consensus Matrix &amp; κ-Clipping Simulator
          </h2>
          <p className="panel-desc">
            Adjust validator stakes and raw weights (<span className="mono">W_ij</span>) to observe
            stake-weighted clipping (<span className="mono">C_j</span>), Validator Trust penalties (
            <span className="mono">vtrust</span>), EMA Bonds, and weight-copying similarity.
          </p>
        </div>

        <div className="segmented" role="group" aria-label="Yuma Consensus scenarios">
          {YUMA_PRESETS.map(p => (
            <button
              key={p.key}
              type="button"
              aria-pressed={presetKey === p.key}
              onClick={() => applyPreset(p.key)}
            >
              {p.title}
            </button>
          ))}
        </div>
      </div>

      {result.cabalAlert ? (
        <div className="alert-banner" role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            Weight-copying alert: <strong>{result.cabalPairLabel}</strong> exhibit{' '}
            <span className="mono">{(result.maxCosineSimilarity * 100).toFixed(3)}%</span> cosine
            weight similarity. Enable Commit-Reveal weights before liquid weight copying drains honest
            dividends.
          </span>
        </div>
      ) : (
        <div className="alert-banner ok" role="status">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>
            Max validator vector similarity:{' '}
            <span className="mono">{(result.maxCosineSimilarity * 100).toFixed(2)}%</span> (within
            independent evaluation bounds). Lowest vtrust:{' '}
            <span className="mono">
              {Math.min(...result.validators.map(v => v.vtrust)).toFixed(3)}
            </span>
            .
          </span>
        </div>
      )}

      <div className="two-col">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="stat-grid">
            <div className="field-group">
              <div className="field-row">
                <label htmlFor="kappa-slider" className="field-label">
                  Consensus Quorum κ
                </label>
                <span className="mono">{kappa.toFixed(2)}</span>
              </div>
              <input
                id="kappa-slider"
                type="range"
                min={0.1}
                max={0.9}
                step={0.05}
                value={kappa}
                onChange={e => setKappa(Number(e.target.value))}
              />
            </div>

            <div className="field-group">
              <div className="field-row">
                <label htmlFor="ema-slider" className="field-label">
                  EMA Bonds Rate α
                </label>
                <span className="mono">{alphaEma.toFixed(2)}</span>
              </div>
              <input
                id="ema-slider"
                type="range"
                min={0.02}
                max={0.5}
                step={0.02}
                value={alphaEma}
                onChange={e => setAlphaEma(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="ledger-table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Validator</th>
                  <th className="num">Stake (τ)</th>
                  {MINER_LABELS.map(m => (
                    <th key={m} className="num">
                      {m.split(' ')[0]}
                    </th>
                  ))}
                  <th className="num">vtrust</th>
                </tr>
              </thead>
              <tbody>
                {result.validators.map((val, vIdx) => (
                  <tr key={val.id}>
                    <td>
                      <strong>{VALIDATOR_LABELS[vIdx].split(' ')[0]}</strong>{' '}
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
                        {VALIDATOR_LABELS[vIdx].split(' ')[1]}
                      </span>
                    </td>
                    <td className="num">
                      <input
                        type="number"
                        className="num-input"
                        style={{ width: '92px', padding: '4px 6px' }}
                        value={stakes[vIdx]}
                        min={0}
                        step={5000}
                        aria-label={`Stake for ${val.label}`}
                        onChange={e => updateStake(vIdx, Number(e.target.value))}
                      />
                    </td>
                    {MINER_LABELS.map((_, mIdx) => (
                      <td key={mIdx} className="num">
                        <input
                          type="number"
                          className="num-input"
                          style={{ width: '68px', padding: '4px 6px' }}
                          value={weights[vIdx][mIdx]}
                          min={0}
                          max={1}
                          step={0.05}
                          aria-label={`Weight for ${val.label} on M${mIdx}`}
                          onChange={e => updateWeight(vIdx, mIdx, Number(e.target.value))}
                        />
                      </td>
                    ))}
                    <td
                      className="num"
                      style={{
                        fontWeight: 600,
                        color: val.vtrust < 0.7 ? 'var(--danger)' : 'var(--positive)'
                      }}
                    >
                      {val.vtrust.toFixed(3)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="chart-frame">
            <strong style={{ display: 'block', marginBottom: '12px', fontSize: '0.9375rem' }}>
              Validator Trust (vtrust) &amp; Dividend Share After κ-Clipping
            </strong>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {result.validators.map(v => (
                <div key={v.id} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div className="field-row" style={{ fontSize: '0.8125rem' }}>
                    <span>
                      <strong>{v.label}</strong> (Stake {(v.stakeShare * 100).toFixed(1)}%)
                    </span>
                    <span className="mono">
                      vtrust {v.vtrust.toFixed(3)} (Div {(v.dividendShare * 100).toFixed(1)}%)
                    </span>
                  </div>
                  <div
                    style={{
                      width: '100%',
                      height: '10px',
                      backgroundColor: 'var(--surface-subtle)',
                      borderRadius: '4px',
                      overflow: 'hidden'
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.round(v.vtrust * 100)}%`,
                        height: '100%',
                        backgroundColor: v.vtrust < 0.7 ? 'var(--danger)' : 'var(--accent)',
                        transition: 'width 180ms ease'
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="ledger-table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Miner UID</th>
                  <th className="num">Consensus C_j</th>
                  <th className="num">Clipped Mass</th>
                  <th className="num">Final Incentive I_j</th>
                </tr>
              </thead>
              <tbody>
                {result.miners.map(m => (
                  <tr key={m.id}>
                    <td>{m.label}</td>
                    <td className="num">{m.consensusWeight.toFixed(3)}</td>
                    <td
                      className="num"
                      style={{ color: m.clippedMassPct > 10 ? 'var(--danger)' : 'var(--text)' }}
                    >
                      -{m.clippedMassPct.toFixed(1)}%
                    </td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {(m.incentive * 100).toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  )
}
