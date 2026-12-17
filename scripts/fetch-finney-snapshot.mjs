import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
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
} from '../src/lib/substrateCodec.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SNAPSHOT_OUT = path.resolve(__dirname, '../src/data/finneySnapshot.ts')

class WsRpcClient {
  constructor(url) {
    this.url = url
    this.nextId = 1
    this.pending = new Map()
    this.ws = new WebSocket(url)
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Connect timeout: ${url}`)), 15000)
      this.ws.onopen = () => {
        clearTimeout(timer)
        resolve()
      }
      this.ws.onerror = err => {
        clearTimeout(timer)
        reject(err)
      }
    })
    this.ws.onmessage = event => {
      const msg = JSON.parse(event.data)
      const waiter = this.pending.get(msg.id)
      if (!waiter) return
      this.pending.delete(msg.id)
      if (msg.error) waiter.reject(new Error(msg.error.message || JSON.stringify(msg.error)))
      else waiter.resolve(msg.result)
    }
  }

  async call(method, params = []) {
    await this.ready
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`RPC timeout on ${method}`))
      }, 20000)
      this.pending.set(id, {
        resolve: val => {
          clearTimeout(timer)
          resolve(val)
        },
        reject: err => {
          clearTimeout(timer)
          reject(err)
        }
      })
      this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
    })
  }

  close() {
    try {
      this.ws.close()
    } catch {
      // ignore
    }
  }
}

async function fetchNetworkSnapshot(endpoint, networkId) {
  const client = new WsRpcClient(endpoint)
  try {
    const [header, systemChain, runtimeVersion, blockHash] = await Promise.all([
      client.call('chain_getHeader'),
      client.call('system_chain'),
      client.call('state_getRuntimeVersion'),
      client.call('chain_getBlockHash')
    ])

    const blockNumber = parseInt(header.number, 16)
    const totalNetworksHex = await client.call('state_getStorage', [
      storageValueKey('SubtensorModule', 'TotalNetworks'),
      blockHash
    ])
    const totalIssuanceHex = await client.call('state_getStorage', [
      storageValueKey('SubtensorModule', 'TotalIssuance'),
      blockHash
    ])

    const networksAddedPrefix = storageValueKey('SubtensorModule', 'NetworksAdded')
    const addedKeys = await client.call('state_getKeysPaged', [networksAddedPrefix, 500, null, blockHash])
    const netuids = addedKeys
      .map(key => {
        const tail = key.slice(-4)
        const lo = parseInt(tail.slice(0, 2), 16)
        const hi = parseInt(tail.slice(2, 4), 16)
        return lo | (hi << 8)
      })
      .filter(n => Number.isInteger(n) && n >= 0)
      .sort((a, b) => a - b)

    const items = [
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
    ]

    const allKeys = []
    for (const netuid of netuids) {
      for (const item of items) {
        allKeys.push(storageMapIdentityU16Key('SubtensorModule', item, netuid))
      }
      allKeys.push(storageMapBlake2ConcatU16Key('SubtensorModule', 'LiquidAlphaOn', netuid))
      allKeys.push(storageMapBlake2ConcatU16Key('SubtensorModule', 'SubnetIdentitiesV3', netuid))
    }

    const storageMap = new Map()
    const CHUNK = 400
    for (let i = 0; i < allKeys.length; i += CHUNK) {
      const slice = allKeys.slice(i, i + CHUNK)
      const result = await client.call('state_queryStorageAt', [slice, blockHash])
      const changes = result?.[0]?.changes || []
      for (const [k, v] of changes) {
        storageMap.set(k.toLowerCase(), v)
      }
    }

    const subnetsRaw = netuids.map(netuid => {
      const getId = item => storageMap.get(storageMapIdentityU16Key('SubtensorModule', item, netuid).toLowerCase()) ?? null
      const getB2 = item => storageMap.get(storageMapBlake2ConcatU16Key('SubtensorModule', item, netuid).toLowerCase()) ?? null

      const taoIn = raoToTao(decodeU64(getId('SubnetTAO')) ?? 0n)
      const alphaIn = raoToTao(decodeU64(getId('SubnetAlphaIn')) ?? 0n)
      const alphaOut = raoToTao(decodeU64(getId('SubnetAlphaOut')) ?? 0n)
      const spotPriceTao = netuid === 0 ? 1 : alphaIn > 0 && taoIn > 0 ? taoIn / alphaIn : 0
      const movingPrice = decodeI96F32(getId('SubnetMovingPrice')) ?? spotPriceTao
      const rawName = decodeCompactVecString(getB2('SubnetIdentitiesV3'))
      const symbol = decodeCompactVecString(getId('TokenSymbol')) ?? `SN${netuid}`

      return {
        netuid,
        name: netuid === 0 ? 'Root Network' : rawName || `Subnet ${netuid}`,
        symbol: netuid === 0 ? 'τ' : symbol,
        taoIn: Number(taoIn.toFixed(4)),
        alphaIn: Number(alphaIn.toFixed(4)),
        alphaOut: Number(alphaOut.toFixed(4)),
        spotPriceTao: Number(spotPriceTao.toFixed(8)),
        movingPriceTao: Number(Math.max(0, movingPrice).toFixed(8)),
        tempo: decodeU16(getId('Tempo')) ?? 360,
        immunityPeriod: decodeU16(getId('ImmunityPeriod')) ?? 4096,
        maxAllowedValidators: decodeU16(getId('MaxAllowedValidators')) ?? 64,
        minAllowedWeights: decodeU16(getId('MinAllowedWeights')) ?? 0,
        weightsSetRateLimit: Number(decodeU64(getId('WeightsSetRateLimit')) ?? 100n),
        commitRevealEnabled: decodeBool(getId('CommitRevealWeightsEnabled')) ?? false,
        liquidAlphaEnabled: decodeBool(getB2('LiquidAlphaOn')) ?? false,
        burnCostTao: Number(raoToTao(decodeU64(getId('Burn')) ?? 0n).toFixed(6))
      }
    })

    const totalMovingPrice = subnetsRaw
      .filter(s => s.netuid > 0 && s.movingPriceTao > 0)
      .reduce((acc, s) => acc + s.movingPriceTao, 0)

    const subnets = subnetsRaw.map(s => ({
      ...s,
      emissionSharePct:
        s.netuid === 0 || totalMovingPrice <= 0
          ? 0
          : Number(((s.movingPriceTao / totalMovingPrice) * 100).toFixed(4))
    }))

    return {
      networkId,
      endpoint,
      chainName: systemChain,
      specVersion: runtimeVersion.specVersion,
      blockNumber,
      blockHash,
      fetchedAtUtc: new Date().toISOString(),
      totalNetworks: decodeU16(totalNetworksHex) ?? subnets.length,
      totalIssuanceTao: Number(raoToTao(decodeU64(totalIssuanceHex) ?? 0n).toFixed(4)),
      subnets
    }
  } finally {
    client.close()
  }
}

async function main() {
  const mainnet = await fetchNetworkSnapshot('wss://entrypoint-finney.opentensor.ai:443', 'mainnet')
  console.log('MAINNET SNAPSHOT:', {
    blockNumber: mainnet.blockNumber,
    blockHash: mainnet.blockHash,
    totalNetworks: mainnet.totalNetworks,
    totalIssuanceTao: mainnet.totalIssuanceTao,
    subnetCount: mainnet.subnets.length
  })
  const topMainnet = [...mainnet.subnets]
    .filter(s => s.netuid > 0)
    .sort((a, b) => b.taoIn - a.taoIn)
    .slice(0, 8)
  console.table(
    topMainnet.map(s => ({
      netuid: s.netuid,
      name: s.name,
      symbol: s.symbol,
      taoIn: s.taoIn,
      alphaIn: s.alphaIn,
      spotPriceTao: s.spotPriceTao,
      emissionPct: s.emissionSharePct,
      tempo: s.tempo,
      cr: s.commitRevealEnabled,
      liqAlpha: s.liquidAlphaEnabled
    }))
  )

  const testnet = await fetchNetworkSnapshot('wss://test.finney.opentensor.ai:443', 'testnet')
  console.log('TESTNET SNAPSHOT:', {
    blockNumber: testnet.blockNumber,
    totalNetworks: testnet.totalNetworks,
    subnetCount: testnet.subnets.length
  })

  // Keep verified complete mainnet snapshot + top 40 most active testnet subnets for compact bundle size
  const compactTestnet = {
    ...testnet,
    subnets: testnet.subnets
      .sort((a, b) => (a.netuid === 0 ? -1 : b.netuid === 0 ? 1 : b.taoIn - a.taoIn))
      .slice(0, 48)
      .sort((a, b) => a.netuid - b.netuid)
  }

  const tsContent = `// Auto-generated from live Subtensor Finney & Testnet RPC via scripts/fetch-finney-snapshot.mjs
export interface OnChainSubnetTelemetry {
  readonly netuid: number
  readonly name: string
  readonly symbol: string
  readonly taoIn: number
  readonly alphaIn: number
  readonly alphaOut: number
  readonly spotPriceTao: number
  readonly movingPriceTao: number
  readonly tempo: number
  readonly immunityPeriod: number
  readonly maxAllowedValidators: number
  readonly minAllowedWeights: number
  readonly weightsSetRateLimit: number
  readonly commitRevealEnabled: boolean
  readonly liquidAlphaEnabled: boolean
  readonly burnCostTao: number
  readonly emissionSharePct: number
}

export interface SubtensorChainSnapshot {
  readonly networkId: 'mainnet' | 'testnet'
  readonly endpoint: string
  readonly chainName: string
  readonly specVersion: number
  readonly blockNumber: number
  readonly blockHash: string
  readonly fetchedAtUtc: string
  readonly totalNetworks: number
  readonly totalIssuanceTao: number
  readonly subnets: readonly OnChainSubnetTelemetry[]
}

export const VERIFIED_MAINNET_SNAPSHOT: SubtensorChainSnapshot = ${JSON.stringify(mainnet, null, 2)}

export const VERIFIED_TESTNET_SNAPSHOT: SubtensorChainSnapshot = ${JSON.stringify(compactTestnet, null, 2)}
`

  await fs.writeFile(SNAPSHOT_OUT, tsContent, 'utf8')
  console.log('Saved snapshot file:', SNAPSHOT_OUT)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
