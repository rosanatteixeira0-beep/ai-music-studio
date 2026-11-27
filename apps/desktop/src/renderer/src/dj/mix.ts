// DJ: the mix plan. Order of the songs (Camelot key, tempo, energy), the transition between each pair (type, length
// in bars, why), the timeline (where each song plays, at which playback rate) and the volume / bass / filter curves
// that play it. The same scheduling serves live playback (AudioContext) and the WAV export (OfflineAudioContext).
import type { DjKey, DjTrack } from './analysis'

export type TransType = 'graves' | 'fade' | 'filtro' | 'corte'
export const TRANS_TYPES: TransType[] = ['graves', 'fade', 'filtro', 'corte']

export interface Trans { type: TransType; bars: number; why: string }

export interface Out { t0: number; t1: number; type: TransType; bars: number; a: DjTrack; b: DjTrack }

export interface LayItem {
  t: DjTrack
  rate: number          // playback rate (tempo match; also moves the pitch a little, like a turntable)
  ls: number            // where in the song playback starts (seconds)
  st: number            // where on the mix timeline it starts (seconds)
  in: Out | null        // transition into this song
  out: Out | null       // transition out of it
  end: number           // where it stops on the timeline
}

export interface Layout { items: LayItem[]; total: number }

export const SYNC_LIMIT = 0.1   // tempo is matched only within ±10 %

export const camDist = (a: DjKey, b: DjKey): number => {
  const d = Math.abs(a.num - b.num), c = Math.min(d, 12 - d)
  return c + (a.letter === b.letter ? 0 : 1)
}

/** tempo difference in percent (half and double tempo count as the same) */
export const bpmPct = (a: { bpm: number }, b: { bpm: number }): number => {
  const r = b.bpm / a.bpm
  return Math.min(...[r, r * 2, r / 2].map((x) => Math.abs(Math.log(x)))) * 100
}

export const pairCost = (a: DjTrack, b: DjTrack): number =>
  3 * camDist(a.key, b.key) + 0.6 * bpmPct(a, b) + 0.5 * Math.max(0, a.energy - b.energy)

export type Compat = 'good' | 'ok' | 'risky'
export function compat(a: DjTrack, b: DjTrack): Compat {
  const c = camDist(a.key, b.key), p = bpmPct(a, b)
  if (c <= 1 && p <= 6) return 'good'
  if (c <= 2 && p <= 10) return 'ok'
  return 'risky'
}

/** the suggested transition: length from the outgoing outro and the incoming intro (like Mixxx AutoDJ), type from
 *  how well the pair fits (like VirtualDJ's Smart automix): far tempo → cut, clashing keys → filter */
export function defaultTrans(a: DjTrack, b: DjTrack, fmtWhy: (v: { from: string; to: string; fits: boolean; pct: string; intro: number }) => string): Trans {
  const ob = (a.dur - a.outStart) / (4 * a.beat)
  const ib = (b.introEnd - b.cueIn) / (4 * b.beat)
  const p = bpmPct(a, b), c = camDist(a.key, b.key)
  const lim = Math.min(ob, Math.max(ib, 8))
  const bars = [32, 16, 8, 4].find((x) => x <= lim + 0.5) ?? 4
  const type: TransType = p > 10 ? 'corte' : c > 2 ? 'filtro' : bars >= 16 ? 'graves' : 'fade'
  return { type, bars, why: fmtWhy({ from: a.key.cam, to: b.key.cam, fits: c <= 1, pct: p.toFixed(1), intro: Math.round(ib) }) }
}

/** greedy nearest neighbour from the calmest song, then 2-opt: fitting keys, close tempos, rising energy */
export function autoOrder(tracks: DjTrack[]): number[] {
  if (tracks.length < 2) return tracks.map((t) => t.id)
  const start = tracks.reduce((m, t) => (t.energy < m.energy || (t.energy === m.energy && t.bpm < m.bpm) ? t : m))
  const path = [start]
  const left = new Set(tracks.filter((t) => t !== start))
  while (left.size) {
    const last = path[path.length - 1]
    let best: DjTrack | null = null, bc = Infinity
    for (const t of left) { const c = pairCost(last, t); if (c < bc) { bc = c; best = t } }
    path.push(best!)
    left.delete(best!)
  }
  const total = (p: DjTrack[]): number => { let s = 0; for (let i = 0; i < p.length - 1; i++) s += pairCost(p[i], p[i + 1]); return s }
  let improved = true, guard = 0
  while (improved && guard++ < 60) {
    improved = false
    for (let i = 1; i < path.length - 1; i++) {
      for (let j = i + 1; j < path.length; j++) {
        const np = path.slice(0, i).concat(path.slice(i, j + 1).reverse(), path.slice(j + 1))
        if (total(np) < total(path) - 1e-9) { path.splice(0, path.length, ...np); improved = true }
      }
    }
  }
  return path.map((t) => t.id)
}

export const transKey = (a: DjTrack, b: DjTrack): string => `${a.id}-${b.id}`

export function layout(order: DjTrack[], masterBpm: number, sync: boolean, transOf: (a: DjTrack, b: DjTrack) => Trans): Layout {
  const items: LayItem[] = []
  let prev: Out | null = null, total = 0
  order.forEach((t, i) => {
    const nx = order[i + 1]
    const r = masterBpm / t.bpm
    const rate = sync && Math.abs(r - 1) <= SYNC_LIMIT ? r : 1
    const ls = i === 0 ? 0 : t.cueIn
    const st = prev ? prev.t0 : 0
    const toTL = (l: number): number => st + (l - ls) / rate
    const it: LayItem = { t, rate, ls, st, in: prev, out: null, end: toTL(t.dur) }
    if (nx) {
      const tr = transOf(t, nx), bl = 4 * t.beat
      const o = Math.min(Math.max(t.outStart, ls + 4 * bl), t.dur - 0.5)
      const t0 = toTL(o), t1 = tr.type === 'corte' ? t0 : t0 + (tr.bars * bl) / rate
      it.out = { t0, t1, type: tr.type, bars: tr.bars, a: t, b: nx }
      it.end = Math.min(it.end, tr.type === 'corte' ? t0 : t1)
      prev = it.out
    }
    total = Math.max(total, it.end)
    items.push(it)
  })
  return { items, total }
}

const cl = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

/** [gain, low shelf dB, high-pass Hz] of a song at timeline time tl */
export function envelope(it: LayItem, tl: number): [number, number, number] {
  let g = 1, lo = 0, hp = 10
  const I = it.in, O = it.out
  if (I && I.type !== 'corte') {
    const u = cl((tl - I.t0) / (I.t1 - I.t0))
    if (I.type === 'fade') g *= Math.sin((u * Math.PI) / 2)
    else if (I.type === 'graves') { g *= Math.min(1, u * 4); lo = u < 0.5 ? -30 : 0 }
    else if (I.type === 'filtro') g *= Math.sin((Math.min(1, u * 2) * Math.PI) / 2)
  }
  if (O && O.type !== 'corte') {
    const u = cl((tl - O.t0) / (O.t1 - O.t0))
    if (O.type === 'fade') g *= Math.cos((u * Math.PI) / 2)
    else if (O.type === 'graves') { if (u >= 0.5) lo = -30; if (u > 0.75) g *= Math.cos((((u - 0.75) / 0.25) * Math.PI) / 2) }
    else if (O.type === 'filtro') { hp = 20 * Math.pow(75, u); if (u > 0.5) g *= Math.cos((((u - 0.5) / 0.5) * Math.PI) / 2) }
  }
  return [g, lo, hp]
}

export interface Scheduled { base: number; sources: AudioBufferSourceNode[] }

/** schedule the mix from timeline position p into dest */
export function schedule(ctx: BaseAudioContext, dest: AudioNode, lay: Layout, p: number): Scheduled {
  const base = ctx.currentTime + 0.08
  const sources: AudioBufferSourceNode[] = []
  for (const it of lay.items) {
    if (it.end <= p) continue
    const s = ctx.createBufferSource()
    s.buffer = it.t.buf
    s.playbackRate.value = it.rate
    const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 180
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.Q.value = 0.7
    const g = ctx.createGain()
    s.connect(shelf); shelf.connect(hp); hp.connect(g); g.connect(dest)
    const a = Math.max(it.st, p), z = it.end, steps = Math.max(2, Math.ceil((z - a) * 25))
    const cg = new Float32Array(steps), cs = new Float32Array(steps), ch = new Float32Array(steps)
    for (let k = 0; k < steps; k++) {
      const v = envelope(it, a + ((z - a) * k) / (steps - 1))
      cg[k] = v[0]; cs[k] = v[1]; ch[k] = v[2]
    }
    const when = base + (a - p), dur = Math.max(0.01, z - a)
    g.gain.value = cg[0]; shelf.gain.value = cs[0]; hp.frequency.value = ch[0]
    g.gain.setValueCurveAtTime(cg, when, dur)
    shelf.gain.setValueCurveAtTime(cs, when, dur)
    hp.frequency.setValueCurveAtTime(ch, when, dur)
    s.start(when, it.ls + (a - it.st) * it.rate)
    s.stop(base + (z - p) + 0.05)
    sources.push(s)
  }
  return { base, sources }
}

/** the master: a little headroom and a fast compressor as a safety limiter */
export function masterChain(ctx: BaseAudioContext, out: AudioNode): { input: GainNode; output: DynamicsCompressorNode } {
  const m = ctx.createGain(); m.gain.value = 0.9
  const c = ctx.createDynamicsCompressor()
  c.threshold.value = -3; c.knee.value = 0; c.ratio.value = 12; c.attack.value = 0.003; c.release.value = 0.25
  m.connect(c); c.connect(out)
  return { input: m, output: c }
}

/** render the whole mix (stereo) */
export async function renderMix(lay: Layout, sampleRate = 44100): Promise<AudioBuffer> {
  const oc = new OfflineAudioContext(2, Math.ceil((lay.total + 0.5) * sampleRate), sampleRate)
  const { input } = masterChain(oc, oc.destination)
  schedule(oc, input, lay, 0)
  return oc.startRendering()
}

export const mmss = (s: number): string => {
  s = Math.max(0, s || 0)
  const m = Math.floor(s / 60), x = Math.floor(s % 60)
  return `${m}:${String(x).padStart(2, '0')}`
}

/** "0:00  Song" lines, each song at the middle of its transition in (for YouTube / Mixcloud descriptions) */
export function tracklist(lay: Layout): string {
  return lay.items.map((it, i) => {
    const s = i === 0 || !it.in ? 0 : it.in.type === 'corte' ? it.in.t0 : (it.in.t0 + it.in.t1) / 2
    return `${mmss(s)}  ${it.t.name}`
  }).join('\n')
}
