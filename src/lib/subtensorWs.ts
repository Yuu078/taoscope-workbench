import finneySnapshot from '../data/finneySnapshot.json';

export type BittensorCluster = 'finney' | 'testnet';

export interface SubnetMetrics {
  netuid: number;
  label: string;
  taoReserve: number;
  alphaIn: number;
  alphaOut: number;
  spotPriceTao: number;
  movingPriceTao: number;
  tempo: number;
  immunityPeriod: number;
  commitRevealWeightsEnabled: boolean;
  liquidAlphaEnabled: boolean;
  subnetworkN: number;
  kappaU16: number;
  bondsMovingAverage: number;
}

export interface ChainTelemetrySnapshot {
  source: 'live-wss' | 'snapshot-fallback';
  cluster: BittensorCluster;
  endpoint: string;
  chain: string;
  blockNumber: number;
  parentHash: string;
  specVersion: number;
  totalNetworks: number;
  capturedAtIso: string;
  subnets: SubnetMetrics[];
}

export const CLUSTER_ENDPOINTS: Record<BittensorCluster, string> = {
  finney: 'wss://entrypoint-finney.opentensor.ai:443',
  testnet: 'wss://test.finney.opentensor.ai:443',
};

const SUBNET_LABELS: Record<number, string> = {
  1: 'SN1 Apex Text Prompting',
  3: 'SN3 Templar Training',
  4: 'SN4 Targon Inference',
  8: 'SN8 Taoshi Proprietary Trading',
  9: 'SN9 Pretraining',
  18: 'SN18 Cortex.t',
  19: 'SN19 Nineteen Inference',
  51: 'SN51 Celadon Compute',
  64: 'SN64 Chutes Serverless',
  75: 'SN75 Hippius Storage',
};

const P1 = 11400714785074694791n;
const P2 = 14029467366897019727n;
const P3 = 1609587929392839161n;
const P4 = 9650029242287828579n;
const P5 = 2870177450012600261n;
const M64 = (1n << 64n) - 1n;

const rotl = (x: bigint, r: bigint) => ((x << r) | (x >> (64n - r))) & M64;

function xxh64(bytes: Uint8Array, seed: bigint): bigint {
  let h: bigint;
  let i = 0;
  const n = bytes.length;
  const rd64 = (o: number) => {
    let v = 0n;
    for (let k = 0; k < 8; k++) v |= BigInt(bytes[o + k]) << BigInt(k * 8);
    return v;
  };
  const rd32 = (o: number) =>
    BigInt(bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) &
    0xffffffffn;

  if (n >= 32) {
    let v1 = (seed + P1 + P2) & M64;
    let v2 = (seed + P2) & M64;
    let v3 = seed & M64;
    let v4 = (seed - P1) & M64;
    while (i <= n - 32) {
      v1 = (rotl((v1 + rd64(i) * P2) & M64, 31n) * P1) & M64;
      i += 8;
      v2 = (rotl((v2 + rd64(i) * P2) & M64, 31n) * P1) & M64;
      i += 8;
      v3 = (rotl((v3 + rd64(i) * P2) & M64, 31n) * P1) & M64;
      i += 8;
      v4 = (rotl((v4 + rd64(i) * P2) & M64, 31n) * P1) & M64;
      i += 8;
    }
    h = (rotl(v1, 1n) + rotl(v2, 7n) + rotl(v3, 12n) + rotl(v4, 18n)) & M64;
    for (const v of [v1, v2, v3, v4]) {
      const t = (rotl((v * P2) & M64, 31n) * P1) & M64;
      h = ((h ^ t) * P1 + P4) & M64;
    }
  } else {
    h = (seed + P5) & M64;
  }
  h = (h + BigInt(n)) & M64;
  while (i <= n - 8) {
    const k = (rotl((rd64(i) * P2) & M64, 31n) * P1) & M64;
    h = (rotl(h ^ k, 27n) * P1 + P4) & M64;
    i += 8;
  }
  while (i <= n - 4) {
    h = (rotl(h ^ ((rd32(i) * P1) & M64), 23n) * P2 + P3) & M64;
    i += 4;
  }
  while (i < n) {
    h = (rotl(h ^ ((BigInt(bytes[i]) * P5) & M64), 11n) * P1) & M64;
    i += 1;
  }
  h = ((h ^ (h >> 33n)) * P2) & M64;
  h = ((h ^ (h >> 29n)) * P3) & M64;
  return (h ^ (h >> 32n)) & M64;
}

function toLeHex(v: bigint, len: number): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += Number((v >> BigInt(i * 8)) & 0xffn)
      .toString(16)
      .padStart(2, '0');
  }
  return out;
}

const utf8 = new TextEncoder();
function twox128(name: string): string {
  const bytes = utf8.encode(name);
  return toLeHex(xxh64(bytes, 0n), 8) + toLeHex(xxh64(bytes, 1n), 8);
}

function u16LeHex(netuid: number): string {
  return (
    (netuid & 0xff).toString(16).padStart(2, '0') +
    ((netuid >> 8) & 0xff).toString(16).padStart(2, '0')
  );
}

function decodeLeBigInt(hex: string | null | undefined): bigint {
  if (!hex || hex === '0x') return 0n;
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  let val = 0n;
  for (let i = 0; i < clean.length; i += 2) {
    const byte = parseInt(clean.slice(i, i + 2), 16);
    val |= BigInt(byte) << BigInt((i / 2) * 8);
  }
  return val;
}

const PALLET = twox128('SubtensorModule');
const FIELDS = [
  'SubnetTAO',
  'SubnetAlphaIn',
  'SubnetAlphaOut',
  'SubnetMovingPrice',
  'Tempo',
  'ImmunityPeriod',
  'CommitRevealWeightsEnabled',
  'LiquidAlphaOn',
  'SubnetworkN',
  'Kappa',
  'BondsMovingAverage',
] as const;

export function getFallbackSnapshot(cluster: BittensorCluster): ChainTelemetrySnapshot {
  if (cluster === 'testnet') {
    return {
      source: 'snapshot-fallback',
      cluster: 'testnet',
      endpoint: CLUSTER_ENDPOINTS.testnet,
      chain: finneySnapshot.testnet.chain,
      blockNumber: finneySnapshot.testnet.blockNumber,
      parentHash: finneySnapshot.testnet.parentHash,
      specVersion: finneySnapshot.testnet.specVersion,
      totalNetworks: finneySnapshot.testnet.totalNetworks,
      capturedAtIso: finneySnapshot.capturedAtIso,
      subnets: finneySnapshot.finney.subnets,
    };
  }
  return {
    source: 'snapshot-fallback',
    cluster: 'finney',
    endpoint: finneySnapshot.finney.endpoint,
    chain: finneySnapshot.finney.chain,
    blockNumber: finneySnapshot.finney.blockNumber,
    parentHash: finneySnapshot.finney.parentHash,
    specVersion: finneySnapshot.finney.specVersion,
    totalNetworks: finneySnapshot.finney.totalNetworks,
    capturedAtIso: finneySnapshot.capturedAtIso,
    subnets: finneySnapshot.finney.subnets,
  };
}

export async function fetchLiveSubtensorState(
  cluster: BittensorCluster,
  netuids: number[] = [1, 3, 4, 8, 9, 18, 19, 51, 64, 75]
): Promise<ChainTelemetrySnapshot> {
  const endpoint = CLUSTER_ENDPOINTS[cluster];
  try {
    const raw = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const ws = new WebSocket(endpoint);
      const reqs: Array<[string, string, unknown[]]> = [
        ['header', 'chain_getHeader', []],
        ['runtime', 'state_getRuntimeVersion', []],
        ['chain', 'system_chain', []],
        ['totalNetworks', 'state_getStorage', ['0x' + PALLET + twox128('TotalNetworks')]],
      ];
      for (const n of netuids) {
        for (const f of FIELDS) {
          reqs.push([`${n}_${f}`, 'state_getStorage', ['0x' + PALLET + twox128(f) + u16LeHex(n)]]);
        }
      }

      const acc: Record<string, unknown> = {};
      let got = 0;
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // ignore
        }
        reject(new Error('WSS timeout'));
      }, 4500);

      ws.onopen = () => {
        reqs.forEach(([, method, params], idx) => {
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: idx + 1, method, params }));
        });
      };
      ws.onmessage = (evt) => {
        const msg = JSON.parse(String(evt.data)) as { id: number; result: unknown };
        const key = reqs[msg.id - 1][0];
        acc[key] = msg.result;
        got += 1;
        if (got === reqs.length) {
          clearTimeout(timer);
          ws.close();
          resolve(acc);
        }
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('WSS connection failed'));
      };
    });

    const header = raw.header as { number: string; parentHash: string };
    const runtime = raw.runtime as { specVersion: number };
    const subnets: SubnetMetrics[] = netuids.map((netuid) => {
      const taoReserve = Number(decodeLeBigInt(raw[`${netuid}_SubnetTAO`] as string)) / 1e9;
      const alphaIn = Number(decodeLeBigInt(raw[`${netuid}_SubnetAlphaIn`] as string)) / 1e9;
      const alphaOut = Number(decodeLeBigInt(raw[`${netuid}_SubnetAlphaOut`] as string)) / 1e9;
      const movingPriceTao =
        Number(decodeLeBigInt(raw[`${netuid}_SubnetMovingPrice`] as string)) / 4294967296;
      const spotPriceTao = alphaIn > 0 ? taoReserve / alphaIn : 0;

      return {
        netuid,
        label: SUBNET_LABELS[netuid] ?? `SN${netuid} Custom Query`,
        taoReserve: Number(taoReserve.toFixed(4)),
        alphaIn: Number(alphaIn.toFixed(4)),
        alphaOut: Number(alphaOut.toFixed(4)),
        spotPriceTao: Number(spotPriceTao.toFixed(6)),
        movingPriceTao: Number(movingPriceTao.toFixed(6)),
        tempo: Number(decodeLeBigInt(raw[`${netuid}_Tempo`] as string)) || 360,
        immunityPeriod: Number(decodeLeBigInt(raw[`${netuid}_ImmunityPeriod`] as string)) || 5000,
        commitRevealWeightsEnabled: raw[`${netuid}_CommitRevealWeightsEnabled`] === '0x01',
        liquidAlphaEnabled: raw[`${netuid}_LiquidAlphaOn`] === '0x01',
        subnetworkN: Number(decodeLeBigInt(raw[`${netuid}_SubnetworkN`] as string)),
        kappaU16: Number(decodeLeBigInt(raw[`${netuid}_Kappa`] as string)) || 32767,
        bondsMovingAverage:
          Number(decodeLeBigInt(raw[`${netuid}_BondsMovingAverage`] as string)) || 900000,
      };
    });

    return {
      source: 'live-wss',
      cluster,
      endpoint,
      chain: String(raw.chain ?? 'Bittensor'),
      blockNumber: parseInt(header.number, 16),
      parentHash: header.parentHash,
      specVersion: runtime.specVersion,
      totalNetworks: Number(decodeLeBigInt(raw.totalNetworks as string)),
      capturedAtIso: new Date().toISOString(),
      subnets,
    };
  } catch {
    return getFallbackSnapshot(cluster);
  }
}
