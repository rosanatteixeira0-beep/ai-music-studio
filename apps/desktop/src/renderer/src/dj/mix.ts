// DJ: the mix plan. Order of the songs (Camelot key, tempo, an energy curve, favourite pairs), the transition between
// each pair (type, length in bars, why), the timeline (where each song plays, at which playback rate) and the curves
// that play it: volume, bass, filter and echo per song, per stem in a stem transition. The same scheduling serves live
// playback (AudioContext) and the WAV export (OfflineAudioContext).
import { STEMS, type DjKey, type DjTrack, type StemName } from './analysis'
import { stretchNode, type StretchNode } from './stretch'

export type TransType = 'graves' | 'fade' | 'filtro' | 'echo' | 'riser' | 'stems' | 'corte'
export const TRANS_TYPES: TransType[] = ['graves', 'fade', 'filtro', 'echo', 'riser', 'stems', 'corte']

export interface Trans { type: TransType; bars: number; why: string; saved?: boolean }

export interface Out {
  t0: number; t1: number
  type: TransType          // what plays
  wanted: TransType        // what was chosen (a stem transition without stems plays as a bass swap)
  bars: number
  a: DjTrack; b: DjTrack
}

export interface LayItem {
  t: DjTrack
  rate: number          // playback rate (tempo match; also moves the pitch a little, like a turntable)
  ls: number            // where in the song playback starts (seconds)
  st: number            // where on the mix timeline it starts (seconds)
  in: Out | null        // transition into this song
  out: Out | null       // transition out of it
  end: number           // where it stops on the timeline
  stems: boolean        // plays its four stems (a stem transition with stems on both sides)
}

export interface Layout { items: LayItem[]; total: number; bpm: number; keyLock: boolean }

export const SYNC_LIMIT = 0.1   // tempo is matched only within ±10 %

export const hasStems = (t: DjTrack): boolean => !!t.stems && STEMS.every((s) => t.stems![s])

export const camDist = (a: DjKey, b: DjKey): number => {
  const d = Math.abs(a.num - b.num), c = Math.min(d, 12 - d)
  return c + (a.letter === b.letter ? 0 : 1)
}

/** tempo difference in percent (half and double tempo count as the same) */
export const bpmPct = (a: { bpm: number }, b: { bpm: number }): number => {
  const r = b.bpm / a.bpm
  return Math.min(...[r, r * 2, r / 2].map((x) => Math.abs(Math.log(x)))) * 100
}

/** how badly two songs follow each other: key distance and tempo difference */
export const pairCost = (a: DjTrack, b: DjTrack): number => 3 * camDist(a.key, b.key) + 0.6 * bpmPct(a, b)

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
  const type: TransType = p > 10 ? 'corte' : c > 2 ? 'filtro' : hasStems(a) && hasStems(b) && bars >= 8 ? 'stems' : bars >= 16 ? 'graves' : 'fade'
  return { type, bars, why: fmtWhy({ from: a.key.cam, to: b.key.cam, fits: c <= 1, pct: p.toFixed(1), intro: Math.round(ib) }) }
}

/* ---------- order ---------- */
export type Curve = 'rise' | 'wave' | 'peak'
const SHAPE: Record<Curve, (x: number) => number> = {
  rise: (x) => x,                                        // warm up → peak at the end
  peak: (x) => Math.sin(Math.PI * x),                    // calm → peak in the middle → calm
  wave: (x) => 0.5 - 0.5 * Math.cos(3 * Math.PI * x),    // up, down, up again
}

/** the energy each place of the set should have, between the calmest and the strongest song */
export function energyTargets(energies: number[], curve: Curve): number[] {
  const n = energies.length, lo = Math.min(...energies), hi = Math.max(...energies)
  return energies.map((_, i) => lo + (hi - lo) * SHAPE[curve](n > 1 ? i / (n - 1) : 0))
}

/** best order: fitting keys, close tempos, energy following the curve, favourite pairs kept together.
 *  Greedy from every start, then 2-opt on the whole set. */
export function autoOrder(tracks: DjTrack[], curve: Curve = 'rise', isFav: (a: DjTrack, b: DjTrack) => boolean = () => false): number[] {
  const n = tracks.length
  if (n < 2) return tracks.map((t) => t.id)
  const target = energyTargets(tracks.map((t) => t.energy), curve)
  const step = (a: DjTrack, b: DjTrack): number => pairCost(a, b) - (isFav(a, b) ? 6 : 0)
  const total = (p: DjTrack[]): number => {
    let s = 0
    for (let i = 0; i < p.length; i++) {
      s += 0.8 * Math.abs(p[i].energy - target[i])
      if (i < p.length - 1) s += step(p[i], p[i + 1])
    }
    return s
  }
  let best: DjTrack[] = tracks.slice(), bestCost = total(best)
  for (const start of tracks) {
    const path = [start], left = new Set(tracks.filter((t) => t !== start))
    while (left.size) {
      const last = path[path.length - 1], i = path.length
      let pick: DjTrack | null = null, pc = Infinity
      for (const t of left) { const c = step(last, t) + 0.8 * Math.abs(t.energy - target[i]); if (c < pc) { pc = c; pick = t } }
      path.push(pick!); left.delete(pick!)
    }
    let improved = true, guard = 0
    while (improved && guard++ < 40) {
      improved = false
      for (let i = 0; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const np = path.slice(0, i).concat(path.slice(i, j + 1).reverse(), path.slice(j + 1))
          if (total(np) < total(path) - 1e-9) { path.splice(0, n, ...np); improved = true }
        }
      }
    }
    const c = total(path)
    if (c < bestCost - 1e-9) { bestCost = c; best = path }
  }
  return best.map((t) => t.id)
}

/** songs later in the set that would follow `a` better than the song after it now (like rekordbox Related Tracks) */
export function betterNext(order: DjTrack[], i: number, isFav: (a: DjTrack, b: DjTrack) => boolean = () => false): DjTrack[] {
  const a = order[i], b = order[i + 1]
  if (!a || !b) return []
  const now = pairCost(a, b) - (isFav(a, b) ? 6 : 0)
  return order.slice(i + 2)
    .map((t) => ({ t, c: pairCost(a, t) - (isFav(a, t) ? 6 : 0) }))
    .filter((x) => x.c < now - 1.5 && compat(a, x.t) !== 'risky')
    .sort((x, y) => x.c - y.c)
    .slice(0, 2)
    .map((x) => x.t)
}

export const transKey = (a: DjTrack, b: DjTrack): string => `${a.id}-${b.id}`

/* ---------- timeline ---------- */
export function layout(order: DjTrack[], masterBpm: number, sync: boolean, transOf: (a: DjTrack, b: DjTrack) => Trans, keyLock = false): Layout {
  const items: LayItem[] = []
  let prev: Out | null = null, total = 0
  order.forEach((t, i) => {
    const nx = order[i + 1]
    const r = masterBpm / t.bpm
    const rate = sync && Math.abs(r - 1) <= SYNC_LIMIT ? r : 1
    const ls = i === 0 ? 0 : t.cueIn
    const st = prev ? prev.t0 : 0
    const toTL = (l: number): number => st + (l - ls) / rate
    const it: LayItem = { t, rate, ls, st, in: prev, out: null, end: toTL(t.dur), stems: false }
    if (nx) {
      const tr = transOf(t, nx), bl = 4 * t.beat
      const type: TransType = tr.type === 'stems' && !(hasStems(t) && hasStems(nx)) ? 'graves' : tr.type
      const o = Math.min(Math.max(t.outStart, ls + 4 * bl), t.dur - 0.5)
      const t0 = toTL(o), t1 = type === 'corte' ? t0 : t0 + (tr.bars * bl) / rate
      it.out = { t0, t1, type, wanted: tr.type, bars: tr.bars, a: t, b: nx }
      it.end = Math.min(it.end, type === 'corte' ? t0 : type === 'echo' ? (t0 + t1) / 2 : t1)
      prev = it.out
    }
    it.stems = it.in?.type === 'stems' || it.out?.type === 'stems'
    total = Math.max(total, it.end)
    items.push(it)
  })
  return { items, total, bpm: masterBpm, keyLock }
}

const cl = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const ramp = (u: number, a: number, b: number): number => cl((u - a) / (b - a))
const sIn = (x: number): number => Math.sin((cl(x) * Math.PI) / 2)
const sOut = (x: number): number => Math.cos((cl(x) * Math.PI) / 2)

export interface Env { g: number; lo: number; hp: number; echo: number }

// stem transition (like djay's Neural Mix): the new drums come first, the melodies cross in the middle, the basses
// swap at half time, the voices change last, so two singers never sing at once
const STEM_IN: Record<StemName, (u: number) => number> = {
  drums: (u) => sIn(ramp(u, 0, 0.25)), other: (u) => sIn(ramp(u, 0.25, 0.75)), bass: (u) => (u >= 0.5 ? 1 : 0), vocals: (u) => sIn(ramp(u, 0.75, 1)),
}
const STEM_OUT: Record<StemName, (u: number) => number> = {
  vocals: (u) => sOut(ramp(u, 0, 0.25)), other: (u) => sOut(ramp(u, 0.25, 0.75)), bass: (u) => (u < 0.5 ? 1 : 0), drums: (u) => sOut(ramp(u, 0.5, 1)),
}

/** volume, bass (low shelf dB), high-pass (Hz) and echo send of a song (or one of its stems) at timeline time tl */
export function envelope(it: LayItem, tl: number, stem?: StemName): Env {
  let g = 1, lo = 0, hp = 10, echo = 0
  const I = it.in, O = it.out
  if (I && I.type !== 'corte') {
    const u = cl((tl - I.t0) / (I.t1 - I.t0))
    switch (I.type) {
      case 'fade': g *= sIn(u); break
      case 'graves': g *= Math.min(1, u * 4); lo = u < 0.5 ? -30 : 0; break
      case 'filtro': g *= sIn(u * 2); break
      case 'echo': g *= sIn(u * 2); break
      case 'riser': g *= 0.35 + 0.65 * sIn(u * 1.33); break
      case 'stems': g *= stem ? STEM_IN[stem](u) : sIn(u); break
    }
  }
  if (O && O.type !== 'corte') {
    const u = cl((tl - O.t0) / (O.t1 - O.t0))
    switch (O.type) {
      case 'fade': g *= sOut(u); break
      case 'graves': if (u >= 0.5) lo = -30; if (u > 0.75) g *= sOut((u - 0.75) / 0.25); break
      case 'filtro': case 'riser': hp = 20 * Math.pow(75, u); if (u > 0.5) g *= sOut((u - 0.5) / 0.5); break
      // the last half beat feeds a growing echo, then the song stops and the echoes ring out under the next song
      case 'echo': g *= sOut(u / 0.5); echo = u < 0.5 ? sIn(u / 0.5) : 0; break
      case 'stems': g *= stem ? STEM_OUT[stem](u) : sOut(u); break
    }
  }
  return { g, lo, hp, echo }
}

/* ---------- sound ---------- */
export interface Scheduled { base: number; sources: { stop: () => void }[] }

function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds), b = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    let seed = 1234567 + c * 98765
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647
      d[i] = ((seed / 2147483647) * 2 - 1) * Math.pow(1 - i / len, 3)
    }
  }
  return b
}

function noise(ctx: BaseAudioContext): AudioBuffer {
  const len = ctx.sampleRate * 2, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0)
  let seed = 42
  for (let i = 0; i < len; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647) * 2 - 1 }
  return b
}

const knobFilter = (ctx: BaseAudioContext, f: number): BiquadFilterNode => {
  const k = ctx.createBiquadFilter()
  if (f < -0.01) { k.type = 'lowpass'; k.frequency.value = 20000 * Math.pow(200 / 20000, -f) }
  else if (f > 0.01) { k.type = 'highpass'; k.frequency.value = 20 * Math.pow(100, f) }
  else { k.type = 'lowpass'; k.frequency.value = 22000 }
  k.Q.value = 0.9
  return k
}

/** schedule the mix from timeline position p into dest. With key lock, songs played at another tempo go through
 *  a stretch node (same pitch); those are prepared first, since they need their audio before they can start. */
export async function schedule(ctx: BaseAudioContext, dest: AudioNode, lay: Layout, p: number): Promise<Scheduled> {
  const stretchers = new Map<AudioBuffer, StretchNode>()
  if (lay.keyLock) {
    for (const it of lay.items) {
      if (it.end <= p || Math.abs(it.rate - 1) < 0.0005) continue
      for (const b of it.stems && it.t.stems ? STEMS.map((s) => it.t.stems![s]!) : [it.t.buf]) {
        try { stretchers.set(b, await stretchNode(ctx, b)) } catch (e) { console.warn('[dj] key lock unavailable, playing with pitch change', e) }
      }
    }
  }
  const base = ctx.currentTime + (stretchers.size ? 0.25 : 0.08)
  const sources: { stop: () => void }[] = []
  const beat = 60 / (lay.bpm || 120)
  // echo bus: dotted eighth in time with the master tempo, darker with every repeat
  const delay = ctx.createDelay(4); delay.delayTime.value = Math.min(3.9, beat * 0.75)
  const fb = ctx.createGain(); fb.gain.value = 0.45
  const dark = ctx.createBiquadFilter(); dark.type = 'lowpass'; dark.frequency.value = 3500
  delay.connect(dark); dark.connect(fb); fb.connect(delay); dark.connect(dest)
  // reverb bus
  const verb = ctx.createConvolver(); verb.buffer = impulse(ctx, 2.4)
  const verbOut = ctx.createGain(); verbOut.gain.value = 0.6
  verb.connect(verbOut); verbOut.connect(dest)
  let noiseBuf: AudioBuffer | null = null

  const curve = (a: number, z: number, f: (tl: number) => number): Float32Array => {
    const steps = Math.max(2, Math.ceil((z - a) * 25)), c = new Float32Array(steps)
    for (let k = 0; k < steps; k++) c[k] = f(a + ((z - a) * k) / (steps - 1))
    return c
  }
  const setCurve = (param: AudioParam, c: Float32Array, when: number, dur: number): void => {
    param.value = c[0]
    param.setValueCurveAtTime(c, when, dur)
  }

  for (const it of lay.items) {
    if (it.end <= p) continue
    const a = Math.max(it.st, p), z = it.end, when = base + (a - p), dur = Math.max(0.01, z - a)
    const offset = it.ls + (a - it.st) * it.rate, fx = it.t.fx
    // channel: transition bass and high-pass → EQ → filter knob → fader, echo send, reverb send
    const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 180
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.Q.value = 0.7
    const eqL = ctx.createBiquadFilter(); eqL.type = 'lowshelf'; eqL.frequency.value = 250; eqL.gain.value = fx.low
    const eqM = ctx.createBiquadFilter(); eqM.type = 'peaking'; eqM.frequency.value = 1000; eqM.Q.value = 0.8; eqM.gain.value = fx.mid
    const eqH = ctx.createBiquadFilter(); eqH.type = 'highshelf'; eqH.frequency.value = 4000; eqH.gain.value = fx.high
    const knob = knobFilter(ctx, fx.filter)
    const fader = ctx.createGain(), echoSend = ctx.createGain(), verbSend = ctx.createGain()
    shelf.connect(hp); hp.connect(eqL); eqL.connect(eqM); eqM.connect(eqH); eqH.connect(knob)
    knob.connect(fader); fader.connect(dest)
    knob.connect(echoSend); echoSend.connect(delay)
    fader.connect(verbSend); verbSend.connect(verb)
    setCurve(shelf.gain, curve(a, z, (tl) => envelope(it, tl).lo), when, dur)
    setCurve(hp.frequency, curve(a, z, (tl) => envelope(it, tl).hp), when, dur)
    setCurve(echoSend.gain, curve(a, z, (tl) => { const e = envelope(it, tl); return e.echo + fx.echo * 0.5 * e.g }), when, dur)
    verbSend.gain.value = fx.reverb

    const play = (buf: AudioBuffer, gain: Float32Array): void => {
      const g = ctx.createGain()
      g.connect(shelf)
      setCurve(g.gain, gain, when, dur)
      const st = stretchers.get(buf)
      if (st) {
        st.connect(g)
        void st.schedule({ output: when, active: true, input: offset, rate: it.rate })
        void st.schedule({ output: base + (z - p) + 0.05, active: false })
        sources.push({ stop: () => { void st.schedule({ output: 0, active: false }); try { st.disconnect() } catch { /* gone */ } } })
        return
      }
      const s = ctx.createBufferSource()
      s.buffer = buf
      s.playbackRate.value = it.rate
      s.connect(g)
      s.start(when, offset)
      s.stop(base + (z - p) + 0.05)
      sources.push(s)
    }
    if (it.stems && it.t.stems) {
      for (const st of STEMS) play(it.t.stems[st]!, curve(a, z, (tl) => envelope(it, tl, st).g))
    } else play(it.t.buf, curve(a, z, (tl) => envelope(it, tl).g))

    // riser: filtered noise climbing over the transition, cut where the next song takes over
    const O = it.out
    if (O && O.type === 'riser' && O.t1 > p) {
      noiseBuf ??= noise(ctx)
      const ra = Math.max(O.t0, p), rw = base + (ra - p), rd = Math.max(0.01, O.t1 - ra)
      const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2
      const ng = ctx.createGain()
      n.connect(bp); bp.connect(ng); ng.connect(dest); ng.connect(verbSend)
      const u = (tl: number): number => cl((tl - O.t0) / (O.t1 - O.t0))
      setCurve(bp.frequency, curve(ra, O.t1, (tl) => 400 * Math.pow(20, u(tl))), rw, rd)
      setCurve(ng.gain, curve(ra, O.t1, (tl) => 0.2 * u(tl) ** 2), rw, rd)
      n.start(rw); n.stop(rw + rd)
      sources.push(n)
    }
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

/** render the whole mix (stereo), with a few seconds for the last echoes */
export async function renderMix(lay: Layout, sampleRate = 44100): Promise<AudioBuffer> {
  const oc = new OfflineAudioContext(2, Math.ceil((lay.total + 2) * sampleRate), sampleRate)
  const { input } = masterChain(oc, oc.destination)
  await schedule(oc, input, lay, 0)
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
