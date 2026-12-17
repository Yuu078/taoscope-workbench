import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { OnChainSubnetTelemetry } from '../data/finneySnapshot'
import type { NetworkId } from '../lib/subtensorRpc'

interface HyperparamInspectorProps {
  readonly subnet: OnChainSubnetTelemetry
  readonly networkId: NetworkId
}

export function HyperparamInspector({ subnet, networkId }: HyperparamInspectorProps) {
  const [stakeTaoInput, setStakeTaoInput] = useState('25')
  const [walletName, setWalletName] = useState('default')
  const [hotkeyName, setHotkeyName] = useState('validator')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const netFlag = networkId === 'mainnet' ? '--subtensor.network finney' : '--subtensor.network test'

  const commands = [
    {
      id: 'stake-add',
      label: `Stake ${stakeTaoInput || '0'} τ into SN${subnet.netuid} (${subnet.name})`,
      cmd: `btcli stake add --netuid ${subnet.netuid} --amount ${stakeTaoInput || '0'} --wallet.name ${walletName || 'default'} --wallet.hotkey ${hotkeyName || 'validator'} ${netFlag}`
    },
    {
      id: 'subnet-hyperparams',
      label: `Inspect live runtime hyperparameters for SN${subnet.netuid}`,
      cmd: `btcli subnet hyperparameters --netuid ${subnet.netuid} ${netFlag}`
    },
    {
      id: 'metagraph',
      label: `Fetch metagraph validator/miner weights on SN${subnet.netuid}`,
      cmd: `btcli subnet metagraph --netuid ${subnet.netuid} ${netFlag}`
    }
  ]

  const copyCmd = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Fallback visual confirmation in headless contexts
    }
    setCopiedKey(id)
    setTimeout(() => setCopiedKey(curr => (curr === id ? null : curr)), 1800)
  }

  return (
    <section className="panel" aria-labelledby="hyperparams-heading">
      <div className="panel-head">
        <div>
          <h2 id="hyperparams-heading" className="panel-title">
            Hyperparameter Inspector &amp; btcli Command Builder — SN{subnet.netuid} {subnet.name}
          </h2>
          <p className="panel-desc">
            Inspect decoded on-chain governance settings from Subtensor storage and synthesize valid
            commands for testnet validation or Finney staking.
          </p>
        </div>
      </div>

      <div className="two-col">
        <div className="ledger-table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>On-Chain Parameter</th>
                <th className="num">Value</th>
                <th>Operational Impact</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="mono">Tempo</td>
                <td className="num">{subnet.tempo} blocks</td>
                <td>~{Math.round((subnet.tempo * 12) / 60)} min per Yuma emission epoch</td>
              </tr>
              <tr>
                <td className="mono">ImmunityPeriod</td>
                <td className="num">{subnet.immunityPeriod} blocks</td>
                <td>~{((subnet.immunityPeriod * 12) / 3600).toFixed(1)} hrs before pruning eligibility</td>
              </tr>
              <tr>
                <td className="mono">MaxAllowedValidators</td>
                <td className="num">{subnet.maxAllowedValidators}</td>
                <td>Top stake-weighted validator permits active</td>
              </tr>
              <tr>
                <td className="mono">MinAllowedWeights</td>
                <td className="num">{subnet.minAllowedWeights}</td>
                <td>Minimum UIDs scored per weight submission</td>
              </tr>
              <tr>
                <td className="mono">WeightsSetRateLimit</td>
                <td className="num">{subnet.weightsSetRateLimit} blocks</td>
                <td>Cooldown between validator weight updates</td>
              </tr>
              <tr>
                <td className="mono">CommitRevealWeightsEnabled</td>
                <td className="num">{subnet.commitRevealEnabled ? 'true' : 'false'}</td>
                <td>
                  {subnet.commitRevealEnabled
                    ? 'Drand-sealed commits block real-time weight copying'
                    : 'Direct plaintext weights visible next block'}
                </td>
              </tr>
              <tr>
                <td className="mono">LiquidAlphaOn</td>
                <td className="num">{subnet.liquidAlphaEnabled ? 'true' : 'false'}</td>
                <td>Dynamic EMA consensus-rate bounds enabled</td>
              </tr>
              <tr>
                <td className="mono">Burn</td>
                <td className="num">{subnet.burnCostTao.toFixed(4)} τ</td>
                <td>Current miner/validator UID registration burn</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            <div className="field-group">
              <label htmlFor="btcli-amount" className="field-label">
                Stake τ
              </label>
              <input
                id="btcli-amount"
                type="number"
                className="num-input"
                style={{ width: '100%' }}
                min={0.1}
                step={1}
                value={stakeTaoInput}
                onChange={e => setStakeTaoInput(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="btcli-wallet" className="field-label">
                Wallet Name
              </label>
              <input
                id="btcli-wallet"
                type="text"
                className="num-input"
                style={{ width: '100%', textAlign: 'left' }}
                value={walletName}
                onChange={e => setWalletName(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="btcli-hotkey" className="field-label">
                Hotkey Name
              </label>
              <input
                id="btcli-hotkey"
                type="text"
                className="num-input"
                style={{ width: '100%', textAlign: 'left' }}
                value={hotkeyName}
                onChange={e => setHotkeyName(e.target.value)}
              />
            </div>
          </div>

          {commands.map(item => (
            <div key={item.id} className="field-group">
              <span className="field-label">{item.label}</span>
              <div className="code-block">
                <code style={{ wordBreak: 'break-all' }}>{item.cmd}</code>
                <button
                  type="button"
                  className="btn"
                  style={{ flexShrink: 0 }}
                  onClick={() => copyCmd(item.id, item.cmd)}
                  aria-label={`Copy ${item.id} command`}
                >
                  {copiedKey === item.id ? (
                    <>
                      <Check size={14} aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
