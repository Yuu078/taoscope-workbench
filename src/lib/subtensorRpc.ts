import {
  VERIFIED_MAINNET_SNAPSHOT,
  VERIFIED_TESTNET_SNAPSHOT,
  type OnChainSubnetTelemetry,
  type SubtensorChainSnapshot
} from '../data/finneySnapshot'
import {
  decodeBool,
  decodeCompactVecString,
  decodeI96F32,
  decodeU16,
  decodeU64,
  raoToTao,
  storageMapBlake2ConcatU16Key,
  storageMapIdentityU16Key,
  storageValueKey
} from './substrateCodec'

export type NetworkId = 'mainnet' | 'testnet'

export const SUBTENSOR_ENDPOINTS: Readonly<Record<NetworkId, string>> = {
  mainnet: 'wss://entrypoint-finney.opentensor.ai:443',
  testnet: 'wss://test.finney.opentensor.ai:443'
}

export type ConnectionMode = 'connecting' | 'live' | 'snapshot'

export interface LiveSubtensorState {
  readonly mode: ConnectionMode
  readonly snapshot: SubtensorChainSnapshot
  readonly lastLatencyMs: number | null
  readonly errorMessage: string | null
}

class BrowserWsRpc {
  private nextId = 1
  private ws: WebSocket
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  private ready: Promise<void>
  private closed = false

  constructor(url: string, timeoutMs = 10000) {
    this.ws = new WebSocket(url)
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.close()
        reject(new Error(`WebSocket connect timeout (${timeoutMs}ms)`))
      }, timeoutMs)

      this.ws.onopen = () => {
        clearTimeout(timer)
        resolve()
      }
      this.ws.onerror = () => {
        clearTimeout(timer)
        reject(new Error(`Unable to reach ${url}`))
      }
      this.ws.onclose = () => {
        if (!this.closed) {
          for (const [, waiter] of this.pending) {
            waiter.reject(new Error('WebSocket closed'))
          }
          this.pending.clear()
        }
      }
    })

    this.ws.onmessage = event => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          id?: number
          result?: unknown
          error?: { message?: string }
        }
        if (typeof msg.id !== 'number') return
        const waiter = this.pending.get(msg.id)
        if (!waiter) return
        this.pending.delete(msg.id)
        if (msg.error) {
          waiter.reject(new Error(msg.error.message || 'Subtensor RPC error'))
        } else {
          waiter.resolve(msg.result)
        }
      } catch {
        // ignore malformed frame
      }
    }
  }

  async call<T>(method: string, params: readonly unknown[] = []): Promise<T> {
    await this.ready
    return new Promise<T>((resolve, reject) => {
      const id = this.nextId++
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`RPC timeout: ${method}`))
      }, 12000)

      this.pending.set(id, {
        resolve: val => {
          clearTimeout(timer)
          resolve(val as T)
        },
        reject: err => {
          clearTimeout(timer)
          reject(err)
        }
      })

      this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
    })
  }

  close(): void {
    this.closed = true
    try {
      this.ws.close()
    } catch {
      // ignore
    }
  }
}

export function getVerifiedBaselineSnapshot(networkId: NetworkId): SubtensorChainSnapshot {
  return networkId === 'mainnet' ? VERIFIED_MAINNET_SNAPSHOT : VERIFIED_TESTNET_SNAPSHOT
}

export async function fetchLiveSubtensorSnapshot(
  networkId: NetworkId
): Promise<{ snapshot: SubtensorChainSnapshot; latencyMs: number }> {
  const endpoint = SUBTENSOR_ENDPOINTS[networkId]
  const baseline = getVerifiedBaselineSnapshot(networkId)
  const startedAt = performance.now()
  const rpc = new BrowserWsRpc(endpoint, 9500)

  try {
    const [header, blockHash, totalNetworksHex, totalIssuanceHex] = await Promise.all([
      rpc.call<{ number: string }>('chain_getHeader'),
      rpc.call<string>('chain_getBlockHash'),
      rpc.call<string | null>('state_getStorage', [storageValueKey('SubtensorModule', 'TotalNetworks')]),
      rpc.call<string | null>('state_getStorage', [storageValueKey('SubtensorModule', 'TotalIssuance')])
    ])

    const blockNumber = parseInt(header.number, 16)
    const targetNetuids = baseline.subnets.map(s => s.netuid)
    const idItems = [
      'SubnetTAO',
      'SubnetAlphaIn',
      'SubnetAlphaOut',
      'Tempo',
      'ImmunityPeriod',
      'MaxAllowedValidators',
      'MinAllowedWeights',
      'WeightsSetRateLimit',
      'CommitRevealWeightsEnabled',
      'Burn',
      'SubnetMovingPrice',
      'TokenSymbol'
    ] as const

    const keys: string[] = []
    for (const netuid of targetNetuids) {
      for (const item of idItems) {
        keys.push(storageMapIdentityU16Key('SubtensorModule', item, netuid))
      }
      keys.push(storageMapBlake2ConcatU16Key('SubtensorModule', 'LiquidAlphaOn', netuid))
      keys.push(storageMapBlake2ConcatU16Key('SubtensorModule', 'SubnetIdentitiesV3', netuid))
    }

    const storageMap = new Map<string, string | null>()
    const chunkSize = 420
    const batches: string[][] = []
    for (let i = 0; i < keys.length; i += chunkSize) {
      batches.push(keys.slice(i, i + chunkSize))
    }

    const batchResults = await Promise.all(
      batches.map(batch =>
        rpc.call<Array<{ changes: Array<[string, string | null]> }>>('state_queryStorageAt', [
          batch,
          blockHash
        ])
      )
    )

    for (const result of batchResults) {
      const changes = result?.[0]?.changes ?? []
      for (const [k, v] of changes) {
        storageMap.set(k.toLowerCase(), v)
      }
    }

    const baselineById = new Map<number, OnChainSubnetTelemetry>(
      baseline.subnets.map(s => [s.netuid, s])
    )

    const updatedRaw = targetNetuids.map(netuid => {
      const prev = baselineById.get(netuid)
      const getId = (item: string) =>
        storageMap.get(storageMapIdentityU16Key('SubtensorModule', item, netuid).toLowerCase()) ?? null
      const getB2 = (item: string) =>
        storageMap.get(storageMapBlake2ConcatU16Key('SubtensorModule', item, netuid).toLowerCase()) ??
        null

      const taoIn = raoToTao(decodeU64(getId('SubnetTAO')) ?? 0n)
      const alphaIn = raoToTao(decodeU64(getId('SubnetAlphaIn')) ?? 0n)
      const alphaOut = raoToTao(decodeU64(getId('SubnetAlphaOut')) ?? 0n)
      const spotPriceTao = netuid === 0 ? 1 : alphaIn > 0 && taoIn > 0 ? taoIn / alphaIn : 0
      const movingPrice = decodeI96F32(getId('SubnetMovingPrice')) ?? spotPriceTao
      const rawName = decodeCompactVecString(getB2('SubnetIdentitiesV3'))
      const symbol = decodeCompactVecString(getId('TokenSymbol')) ?? prev?.symbol ?? `SN${netuid}`

      return {
        netuid,
        name: netuid === 0 ? 'Root Network' : rawName || prev?.name || `Subnet ${netuid}`,
        symbol: netuid === 0 ? 'τ' : symbol,
        taoIn: Number(taoIn.toFixed(4)),
        alphaIn: Number(alphaIn.toFixed(4)),
        alphaOut: Number(alphaOut.toFixed(4)),
        spotPriceTao: Number(spotPriceTao.toFixed(8)),
        movingPriceTao: Number(Math.max(0, movingPrice).toFixed(8)),
        tempo: decodeU16(getId('Tempo')) ?? prev?.tempo ?? 360,
        immunityPeriod: decodeU16(getId('ImmunityPeriod')) ?? prev?.immunityPeriod ?? 4096,
        maxAllowedValidators:
          decodeU16(getId('MaxAllowedValidators')) ?? prev?.maxAllowedValidators ?? 64,
        minAllowedWeights: decodeU16(getId('MinAllowedWeights')) ?? prev?.minAllowedWeights ?? 0,
        weightsSetRateLimit: Number(
          decodeU64(getId('WeightsSetRateLimit')) ?? BigInt(prev?.weightsSetRateLimit ?? 100)
        ),
        commitRevealEnabled:
          decodeBool(getId('CommitRevealWeightsEnabled')) ?? prev?.commitRevealEnabled ?? false,
        liquidAlphaEnabled:
          decodeBool(getB2('LiquidAlphaOn')) ?? prev?.liquidAlphaEnabled ?? false,
        burnCostTao: Number(raoToTao(decodeU64(getId('Burn')) ?? 0n).toFixed(6))
      }
    })

    const totalMovingPrice = updatedRaw
      .filter(s => s.netuid > 0 && s.movingPriceTao > 0)
      .reduce((acc, s) => acc + s.movingPriceTao, 0)

    const subnets: OnChainSubnetTelemetry[] = updatedRaw.map(s => ({
      ...s,
      emissionSharePct:
        s.netuid === 0 || totalMovingPrice <= 0
          ? 0
          : Number(((s.movingPriceTao / totalMovingPrice) * 100).toFixed(4))
    }))

    const latencyMs = Math.round(performance.now() - startedAt)

    return {
      latencyMs,
      snapshot: {
        networkId,
        endpoint,
        chainName: baseline.chainName,
        specVersion: baseline.specVersion,
        blockNumber,
        blockHash,
        fetchedAtUtc: new Date().toISOString(),
        totalNetworks: decodeU16(totalNetworksHex) ?? baseline.totalNetworks,
        totalIssuanceTao: Number(raoToTao(decodeU64(totalIssuanceHex) ?? 0n).toFixed(4)),
        subnets
      }
    }
  } finally {
    rpc.close()
  }
}

export async function pollLatestHeader(
  networkId: NetworkId
): Promise<{ blockNumber: number; blockHash: string; latencyMs: number }> {
  const endpoint = SUBTENSOR_ENDPOINTS[networkId]
  const startedAt = performance.now()
  const rpc = new BrowserWsRpc(endpoint, 7000)
  try {
    const [header, blockHash] = await Promise.all([
      rpc.call<{ number: string }>('chain_getHeader'),
      rpc.call<string>('chain_getBlockHash')
    ])
    return {
      blockNumber: parseInt(header.number, 16),
      blockHash,
      latencyMs: Math.round(performance.now() - startedAt)
    }
  } finally {
    rpc.close()
  }
}
