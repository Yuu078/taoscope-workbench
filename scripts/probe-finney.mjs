import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '../src/data/finneySnapshot.json');

const P1 = 11400714785074694791n;
const P2 = 14029467366897019727n;
const P3 = 1609587929392839161n;
const P4 = 9650029242287828579n;
const P5 = 2870177450012600261n;
const M64 = (1n << 64n) - 1n;

const rotl = (x, r) => ((x << r) | (x >> (64n - r))) & M64;

function xxh64(bytes, seed) {
  let h;
  let i = 0;
  const n = bytes.length;
  const rd64 = (o) => {
    let v = 0n;
    for (let k = 0; k < 8; k++) v |= BigInt(bytes[o + k]) << BigInt(k * 8);
    return v;
  };
  const rd32 = (o) =>
    BigInt(bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) & 0xffffffffn;

  if (n >= 32) {
    let v1 = (seed + P1 + P2) & M64;
    let v2 = (seed + P2) & M64;
    let v3 = seed & M64;
    let v4 = (seed - P1) & M64;
    while (i <= n - 32) {
      v1 = (rotl((v1 + rd64(i) * P2) & M64, 31n) * P1) & M64; i += 8;
      v2 = (rotl((v2 + rd64(i) * P2) & M64, 31n) * P1) & M64; i += 8;
      v3 = (rotl((v3 + rd64(i) * P2) & M64, 31n) * P1) & M64; i += 8;
      v4 = (rotl((v4 + rd64(i) * P2) & M64, 31n) * P1) & M64; i += 8;
    }
    h = (rotl(v1, 1n) + rotl(v2, 7n) + rotl(v3, 12n) + rotl(v4, 18n)) & M64;
    for (const v of [v1, v2, v3, v4]) {
      const t = (rotl((v * P2) & M64, 31n) * P1) & M64;
      h = (((h ^ t) * P1) + P4) & M64;
    }
  } else {
    h = (seed + P5) & M64;
  }
  h = (h + BigInt(n)) & M64;
  while (i <= n - 8) {
    const k = (rotl((rd64(i) * P2) & M64, 31n) * P1) & M64;
    h = ((rotl(h ^ k, 27n) * P1) + P4) & M64;
    i += 8;
  }
  while (i <= n - 4) {
    h = ((rotl(h ^ ((rd32(i) * P1) & M64), 23n) * P2) + P3) & M64;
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

const toLeHex = (v, len) => {
  let s = '';
  for (let i = 0; i < len; i++) {
    s += Number((v >> BigInt(i * 8)) & 0xffn).toString(16).padStart(2, '0');
  }
  return s;
};

const twox128 = (name) => {
  const bytes = Buffer.from(name, 'utf8');
  return toLeHex(xxh64(bytes, 0n), 8) + toLeHex(xxh64(bytes, 1n), 8);
};

const u16LeHex = (u16) => Buffer.from([u16 & 0xff, (u16 >> 8) & 0xff]).toString('hex');

const decodeLeBigInt = (hex) => {
  if (!hex || hex === '0x') return 0n;
  const buf = Buffer.from(hex.slice(2), 'hex');
  let val = 0n;
  for (let i = 0; i < buf.length; i++) val |= BigInt(buf[i]) << BigInt(i * 8);
  return val;
};

const PALLET = twox128('SubtensorModule');

const SUBNET_LABELS = {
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

const STORAGE_FIELDS = [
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
];

async function queryCluster(url, netuids) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const reqs = [
      ['header', 'chain_getHeader', []],
      ['runtime', 'state_getRuntimeVersion', []],
      ['chain', 'system_chain', []],
      ['totalNetworks', 'state_getStorage', ['0x' + PALLET + twox128('TotalNetworks')]],
    ];
    for (const netuid of netuids) {
      for (const field of STORAGE_FIELDS) {
        reqs.push([
          `${netuid}_${field}`,
          'state_getStorage',
          ['0x' + PALLET + twox128(field) + u16LeHex(netuid)],
        ]);
      }
    }

    const out = {};
    let received = 0;
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error(`WebSocket timeout on ${url} (received ${received}/${reqs.length})`));
    }, 9000);

    ws.onopen = () => {
      reqs.forEach(([, method, params], idx) => {
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: idx + 1, method, params }));
      });
    };
    ws.onmessage = (evt) => {
      const msg = JSON.parse(evt.data);
      const key = reqs[msg.id - 1][0];
      out[key] = msg.result;
      received += 1;
      if (received === reqs.length) {
        clearTimeout(timer);
        ws.close();
        resolve(out);
      }
    };
    ws.onerror = (err) => {
      clearTimeout(timer);
      reject(err instanceof Error ? err : new Error(String(err.message || err)));
    };
  });
}

function parseSubnet(netuid, raw) {
  const taoReserve = Number(decodeLeBigInt(raw[`${netuid}_SubnetTAO`])) / 1e9;
  const alphaIn = Number(decodeLeBigInt(raw[`${netuid}_SubnetAlphaIn`])) / 1e9;
  const alphaOut = Number(decodeLeBigInt(raw[`${netuid}_SubnetAlphaOut`])) / 1e9;
  const movingRaw = decodeLeBigInt(raw[`${netuid}_SubnetMovingPrice`]);
  const movingPriceTao = Number(movingRaw) / 4294967296;
  const spotPriceTao = alphaIn > 0 ? taoReserve / alphaIn : 0;

  return {
    netuid,
    label: SUBNET_LABELS[netuid] || `SN${netuid}`,
    taoReserve: Number(taoReserve.toFixed(4)),
    alphaIn: Number(alphaIn.toFixed(4)),
    alphaOut: Number(alphaOut.toFixed(4)),
    spotPriceTao: Number(spotPriceTao.toFixed(6)),
    movingPriceTao: Number(movingPriceTao.toFixed(6)),
    tempo: Number(decodeLeBigInt(raw[`${netuid}_Tempo`])) || 360,
    immunityPeriod: Number(decodeLeBigInt(raw[`${netuid}_ImmunityPeriod`])) || 5000,
    commitRevealWeightsEnabled: raw[`${netuid}_CommitRevealWeightsEnabled`] === '0x01',
    liquidAlphaEnabled: raw[`${netuid}_LiquidAlphaOn`] === '0x01',
    subnetworkN: Number(decodeLeBigInt(raw[`${netuid}_SubnetworkN`])),
    kappaU16: Number(decodeLeBigInt(raw[`${netuid}_Kappa`])) || 32767,
    bondsMovingAverage: Number(decodeLeBigInt(raw[`${netuid}_BondsMovingAverage`])) || 900000,
  };
}

async function main() {
  const netuids = [1, 3, 4, 8, 9, 18, 19, 51, 64, 75];
  const finneyRaw = await queryCluster('wss://entrypoint-finney.opentensor.ai:443', netuids);
  let testnetInfo = null;
  try {
    const testRaw = await queryCluster('wss://test.finney.opentensor.ai:443', [1]);
    testnetInfo = {
      endpoint: 'wss://test.finney.opentensor.ai:443',
      chain: testRaw.chain,
      blockNumber: parseInt(testRaw.header.number, 16),
      parentHash: testRaw.header.parentHash,
      specVersion: testRaw.runtime.specVersion,
      totalNetworks: Number(decodeLeBigInt(testRaw.totalNetworks)),
    };
  } catch (e) {
    testnetInfo = {
      endpoint: 'wss://test.finney.opentensor.ai:443',
      error: e instanceof Error ? e.message : String(e),
    };
  }

  const snapshot = {
    capturedAtIso: new Date().toISOString(),
    finney: {
      endpoint: 'wss://entrypoint-finney.opentensor.ai:443',
      chain: finneyRaw.chain,
      blockNumber: parseInt(finneyRaw.header.number, 16),
      parentHash: finneyRaw.header.parentHash,
      specName: finneyRaw.runtime.specName,
      specVersion: finneyRaw.runtime.specVersion,
      totalNetworks: Number(decodeLeBigInt(finneyRaw.totalNetworks)),
      subnets: netuids.map((n) => parseSubnet(n, finneyRaw)),
    },
    testnet: testnetInfo,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(snapshot, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
