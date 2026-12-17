import { describe, it, expect } from 'vitest'
import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import * as raw from 'multiformats/codecs/raw'
import * as dagPb from '@ipld/dag-pb'
import { CarWriter } from '@ipld/car'
import { verifyCarStream } from './verifyCid'

const enc = (s: string) => new TextEncoder().encode(s)
type Block = { cid: CID; bytes: Uint8Array }

async function rawBlock(s: string): Promise<Block> {
  const bytes = enc(s)
  return { cid: CID.createV1(raw.code, await sha256.digest(bytes)), bytes }
}
async function parentBlock(children: Block[]): Promise<Block> {
  const bytes = dagPb.encode({ Links: children.map((c) => ({ Hash: c.cid, Name: '', Tsize: c.bytes.length })) })
  return { cid: CID.createV1(dagPb.code, await sha256.digest(bytes)), bytes }
}
async function* makeCar(root: CID, blocks: Block[]): AsyncGenerator<Uint8Array> {
  const { writer, out } = CarWriter.create([root])
  const chunks: Uint8Array[] = []
  const done = (async () => { for await (const c of out) chunks.push(c) })()
  for (const b of blocks) await writer.put(b)
  await writer.close(); await done
  yield* chunks
}

describe('verifyCarStream', () => {
  it('accepts a valid single block', async () => {
    const a = await rawBlock('hello')
    expect(await verifyCarStream(a.cid, makeCar(a.cid, [a]))).toMatchObject({ ok: true, blocks: 1 })
  })
  it('accepts a valid multi-block DAG', async () => {
    const a = await rawBlock('a'), b = await rawBlock('b'), p = await parentBlock([a, b])
    expect(await verifyCarStream(p.cid, makeCar(p.cid, [p, a, b]))).toMatchObject({ ok: true, blocks: 3 })
  })
  it('detects substituted content under the right CID', async () => {
    const a = await rawBlock('hello')
    const evil = { cid: a.cid, bytes: enc('HELLO') }
    expect(await verifyCarStream(a.cid, makeCar(a.cid, [evil]))).toMatchObject({ ok: false, reason: 'hash_mismatch' })
  })
  it('detects a corrupted child block', async () => {
    const a = await rawBlock('a'), b = await rawBlock('b'), p = await parentBlock([a, b])
    const bad = { cid: b.cid, bytes: enc('x') }
    expect(await verifyCarStream(p.cid, makeCar(p.cid, [p, a, bad]))).toMatchObject({ ok: false, reason: 'hash_mismatch' })
  })
  it('detects missing blocks', async () => {
    const a = await rawBlock('a'), b = await rawBlock('b'), p = await parentBlock([a, b])
    expect(await verifyCarStream(p.cid, makeCar(p.cid, [p, a]))).toMatchObject({ ok: false, reason: 'missing_blocks' })
  })
  it('rejects a CAR whose root is a different CID', async () => {
    const a = await rawBlock('a'), b = await rawBlock('b')
    expect(await verifyCarStream(a.cid, makeCar(b.cid, [b]))).toMatchObject({ ok: false, reason: 'invalid_car' })
  })
  it('enforces the size cap', async () => {
    const a = await rawBlock('hello')
    expect(await verifyCarStream(a.cid, makeCar(a.cid, [a]), { maxBytes: 2 })).toMatchObject({ ok: false, reason: 'too_large' })
  })
  it('reports garbage input as invalid_car, not a crash', async () => {
    const a = await rawBlock('a')
    async function* junk() { yield enc('not a car') }
    expect((await verifyCarStream(a.cid, junk())).ok).toBe(false)
  })
})
