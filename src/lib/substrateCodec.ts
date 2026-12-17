import { blake2b } from '@noble/hashes/blake2'

const P1 = 11400714785074694791n
const P2 = 14029467366897019727n
const P3 = 1609587929392839161n
const P4 = 9650029242287828579n
const P5 = 2870177450012600261n
const MASK64 = (1n << 64n) - 1n

function rotl64(x: bigint, r: bigint): bigint {
  return ((x << r) | (x >> (64n - r))) & MASK64
}

function readU64LE(bytes: Uint8Array, offset: number): bigint {
  let out = 0n
  for (let i = 0; i < 8; i++) {
    out |= BigInt(bytes[offset + i]) << BigInt(i * 8)
  }
  return out
}

function readU32LE(bytes: Uint8Array, offset: number): bigint {
  return (
    BigInt(bytes[offset]) |
    (BigInt(bytes[offset + 1]) << 8n) |
    (BigInt(bytes[offset + 2]) << 16n) |
    (BigInt(bytes[offset + 3]) << 24n)
  )
}

function xxRound(acc: bigint, input: bigint): bigint {
  return (rotl64((acc + ((input * P2) & MASK64)) & MASK64, 31n) * P1) & MASK64
}

function xxMergeRound(acc: bigint, val: bigint): bigint {
  return (((acc ^ xxRound(0n, val)) * P1) + P4) & MASK64
}

export function xxhash64(bytes: Uint8Array, seed: bigint): bigint {
  const n = bytes.length
  let i = 0
  let h: bigint
  if (n >= 32) {
    let v1 = (seed + P1 + P2) & MASK64
    let v2 = (seed + P2) & MASK64
    let v3 = seed & MASK64
    let v4 = (seed - P1) & MASK64
    while (i <= n - 32) {
      v1 = xxRound(v1, readU64LE(bytes, i))
      v2 = xxRound(v2, readU64LE(bytes, i + 8))
      v3 = xxRound(v3, readU64LE(bytes, i + 16))
      v4 = xxRound(v4, readU64LE(bytes, i + 24))
      i += 32
    }
    h = (rotl64(v1, 1n) + rotl64(v2, 7n) + rotl64(v3, 12n) + rotl64(v4, 18n)) & MASK64
    h = xxMergeRound(h, v1)
    h = xxMergeRound(h, v2)
    h = xxMergeRound(h, v3)
    h = xxMergeRound(h, v4)
  } else {
    h = (seed + P5) & MASK64
  }
  h = (h + BigInt(n)) & MASK64
  while (i + 8 <= n) {
    h = ((rotl64(h ^ xxRound(0n, readU64LE(bytes, i)), 27n) * P1) + P4) & MASK64
    i += 8
  }
  while (i + 4 <= n) {
    h = ((rotl64(h ^ ((readU32LE(bytes, i) * P1) & MASK64), 23n) * P2) + P3) & MASK64
    i += 4
  }
  while (i < n) {
    h = (rotl64(h ^ ((BigInt(bytes[i]) * P5) & MASK64), 11n) * P1) & MASK64
    i++
  }
  h ^= h >> 33n
  h = (h * P2) & MASK64
  h ^= h >> 29n
  h = (h * P3) & MASK64
  h ^= h >> 32n
  return h
}

export function bytesToHex(bytes: Uint8Array, withPrefix = true): string {
  let hex = withPrefix ? '0x' : ''
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0')
  }
  return hex
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder()

export function twox128Hex(label: string): string {
  const input = utf8Encoder.encode(label)
  const out = new Uint8Array(16)
  for (let seed = 0n; seed < 2n; seed++) {
    let v = xxhash64(input, seed)
    for (let j = 0; j < 8; j++) {
      out[Number(seed) * 8 + j] = Number(v & 0xffn)
      v >>= 8n
    }
  }
  return bytesToHex(out, false)
}

export function encodeU16LE(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >> 8) & 0xff])
}

export function storageValueKey(pallet: string, item: string): string {
  return '0x' + twox128Hex(pallet) + twox128Hex(item)
}

export function storageMapIdentityU16Key(pallet: string, item: string, netuid: number): string {
  return storageValueKey(pallet, item) + bytesToHex(encodeU16LE(netuid), false)
}

export function storageMapBlake2ConcatU16Key(pallet: string, item: string, netuid: number): string {
  const rawKey = encodeU16LE(netuid)
  const hash = blake2b(rawKey, { dkLen: 16 })
  return storageValueKey(pallet, item) + bytesToHex(hash, false) + bytesToHex(rawKey, false)
}

export function decodeU16(hex: string | null): number | null {
  if (!hex || hex.length < 6) return null
  const b = hexToBytes(hex)
  return b[0] | (b[1] << 8)
}

export function decodeU64(hex: string | null): bigint | null {
  if (!hex || hex.length < 18) return null
  return readU64LE(hexToBytes(hex), 0)
}

export function decodeBool(hex: string | null): boolean | null {
  if (!hex || hex.length < 4) return null
  return hexToBytes(hex)[0] !== 0
}

export function decodeI96F32(hex: string | null): number | null {
  if (!hex || hex.length < 34) return null
  const b = hexToBytes(hex)
  let raw = 0n
  for (let i = 0; i < 16; i++) {
    raw |= BigInt(b[i]) << BigInt(i * 8)
  }
  const signBit = 1n << 127n
  const signed = (raw & signBit) !== 0n ? raw - (1n << 128n) : raw
  const scale = 2 ** 32
  return Number(signed) / scale
}

export function decodeCompactVecString(hex: string | null): string | null {
  if (!hex || hex.length < 4) return null
  const b = hexToBytes(hex)
  const mode = b[0] & 0x03
  let len = 0
  let offset = 1
  if (mode === 0) {
    len = b[0] >> 2
  } else if (mode === 1 && b.length >= 2) {
    len = (b[0] | (b[1] << 8)) >> 2
    offset = 2
  } else if (mode === 2 && b.length >= 4) {
    len = ((b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 2)
    offset = 4
  } else {
    return null
  }
  if (len === 0 || offset + len > b.length) return null
  const str = utf8Decoder.decode(b.slice(offset, offset + len)).replace(/\u0000/g, '').trim()
  return str.length > 0 ? str : null
}

export function raoToTao(rao: bigint): number {
  return Number(rao) / 1e9
}
