// DJ: analysis of one song for automatic mixing. Everything runs in the renderer from the decoded AudioBuffer:
// tempo and beat grid (onset envelope + autocorrelation + comb search), bars and 8-bar phrases (where the
// energy changes most), the drop (first loud phrase) and the mix-out point (end of the last loud phrase),
// the musical key (chroma + Krumhansl-Kessler profiles, shown on the Camelot wheel) and a 1–10 energy value.
// An All-In-One (allin1) structure analysis (JSON) can replace the grid and the sections (applyAllin1).

export interface DjKey {
  pc: number            // pitch class of the tonic, 0 = C
  minor: boolean
  num: number           // Camelot number 1–12
  letter: 'A' | 'B'     // A = minor, B = major
  cam: string           // e.g. '8A'
}

export interface DjSegment { start: number; end: number; label: string }

export type StemName = 'vocals' | 'drums' | 'bass' | 'other'
export const STEMS: StemName[] = ['vocals', 'drums', 'bass', 'other']

/** the song's own effects (like the EQ, filter and send knobs of a DJ mixer channel) */
export interface DjFx {
  low: number           // dB, -24..+6 (low shelf 250 Hz)
  mid: number           // dB (peaking 1 kHz)
  high: number          // dB (high shelf 4 kHz)
  filter: number        // -1 (low-pass) .. 0 (off) .. +1 (high-pass)
  echo: number          // send 0..1, delay in time with the master tempo
  reverb: number        // send 0..1
}
export const FX_OFF: DjFx = { low: 0, mid: 0, high: 0, filter: 0, echo: 0, reverb: 0 }

export interface DjFeatures { e: Float32Array; on: Float32Array; fps: number; F: number }

export interface DjTrack {
  id: number
  name: string
  path: string
  buf: AudioBuffer
  dur: number
  peaks: Float32Array          // 20 per second, 0..1
  key: DjKey
  fe: DjFeatures
  detBpm: number               // tempo as measured
  bpm: number
  beat: number                 // seconds per beat
  bar0: number                 // start of the first bar of the grid (seconds)
  cueIn: number                // where the song starts when it is mixed in (first bar with sound)
  introEnd: number             // the drop: first loud phrase
  outroStart: number           // end of the last loud phrase
  outStart: number             // where the mix out starts (user can move it in steps of 8 bars)
  energy: number               // 1..10
  src: 'auto' | 'allin1' | 'beatthis'
  segments: DjSegment[] | null
  fx: DjFx
  stems: Partial<Record<StemName, AudioBuffer>> | null   // separated with Demucs (for stem transitions)
  stemJob: string | null       // what the separation is doing right now
}

export const PEAK_RATE = 20

const CAM_MAJ = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1]
const CAM_MIN = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10]
const KMAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const KMIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

const yieldUi = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

export function makeKey(pc: number, minor: boolean): DjKey {
  const num = minor ? CAM_MIN[pc] : CAM_MAJ[pc]
  const letter = minor ? 'A' : 'B'
  return { pc, minor, num, letter, cam: `${num}${letter}` }
}

function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0
      for (let j = 0; j < h; j++) {
        const a = i + j, b = a + h
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr
      }
    }
  }
}

/** key of a mono signal (sample rate sr) with chroma vectors and the Krumhansl-Kessler key profiles */
export function detectKey(x: Float32Array, sr: number): DjKey {
  const N = 4096, n = x.length
  const frames = Math.max(1, Math.min(240, Math.floor((n * 0.8) / N)))
  const re = new Float32Array(N), im = new Float32Array(N), win = new Float32Array(N)
  const pcOf = new Int8Array(N / 2), chroma = new Float64Array(12)
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))
  for (let k = 1; k < N / 2; k++) {
    const f = (k * sr) / N
    pcOf[k] = f < 60 || f > 2200 ? -1 : (((Math.round(12 * Math.log2(f / 440)) + 69) % 12) + 12) % 12
  }
  const s0 = Math.floor(n * 0.1), span = Math.max(0, Math.floor(n * 0.8) - N)
  for (let fi = 0; fi < frames; fi++) {
    const st = s0 + Math.floor((span * fi) / frames)
    for (let i = 0; i < N; i++) { re[i] = (x[st + i] || 0) * win[i]; im[i] = 0 }
    fft(re, im)
    const c = new Float64Array(12)
    for (let k = 1; k < N / 2; k++) { const p = pcOf[k]; if (p >= 0) c[p] += Math.hypot(re[k], im[k]) }
    let m = 0
    for (const v of c) if (v > m) m = v
    if (m > 0) for (let p = 0; p < 12; p++) chroma[p] += c[p] / m
  }
  const corr = (prof: number[], r: number): number => {
    let ma = 0, mb = 0
    for (let i = 0; i < 12; i++) { ma += chroma[i]; mb += prof[i] }
    ma /= 12; mb /= 12
    let sxy = 0, sx = 0, sy = 0
    for (let i = 0; i < 12; i++) {
      const a = chroma[i] - ma, b = prof[(i - r + 12) % 12] - mb
      sxy += a * b; sx += a * a; sy += b * b
    }
    return sxy / Math.sqrt(sx * sy || 1)
  }
  let best = { r: -2, pc: 0, minor: false }
  for (let r = 0; r < 12; r++) {
    const a = corr(KMAJ, r), b = corr(KMIN, r)
    if (a > best.r) best = { r: a, pc: r, minor: false }
    if (b > best.r) best = { r: b, pc: r, minor: true }
  }
  return makeKey(best.pc, best.minor)
}

/** frame energies and onset envelope of a mono signal and its low band (below 150 Hz) */
export function features(x: Float32Array, lo: Float32Array, sr: number): DjFeatures {
  const hop = 256, fps = sr / hop, F = Math.floor(x.length / hop)
  const e = new Float32Array(F), el = new Float32Array(F), on = new Float32Array(F)
  for (let i = 0; i < F; i++) {
    let a = 0, b = 0
    for (let k = i * hop, z = k + hop; k < z; k++) { a += x[k] * x[k]; b += lo[k] * lo[k] }
    e[i] = Math.sqrt(a / hop); el[i] = Math.sqrt(b / hop)
  }
  for (let i = 1; i < F; i++) {
    on[i] = Math.max(0, Math.log(1e-4 + e[i]) - Math.log(1e-4 + e[i - 1])) +
      Math.max(0, Math.log(1e-4 + el[i]) - Math.log(1e-4 + el[i - 1]))
  }
  return { e, on, fps, F }
}

/** tempo in BPM (folded into 85–170) from an onset envelope */
export function detectTempo(fe: DjFeatures): number {
  const { on, fps, F } = fe
  let mean = 0
  for (let i = 0; i < F; i++) mean += on[i]
  mean /= Math.max(1, F)
  const o = on.map((v) => v - mean)
  let best = -Infinity, bestL = Math.round((fps * 60) / 122)
  for (let L = Math.floor((fps * 60) / 180); L <= Math.ceil((fps * 60) / 70); L++) {
    let s = 0
    for (let i = L; i < F; i++) s += o[i] * o[i - L]
    const bpm = (60 * fps) / L
    s *= Math.exp(-0.5 * (Math.log2(bpm / 122) / 0.6) ** 2)
    if (s > best) { best = s; bestL = L }
  }
  let b0 = (60 * fps) / bestL
  while (b0 < 85) b0 *= 2
  while (b0 > 170) b0 /= 2
  let bb = b0, bs = -1
  for (let b = b0 * 0.97; b <= b0 * 1.03; b += 0.02) {
    const P = (60 * fps) / b
    for (let ph = 0; ph < P; ph += 1) {
      let s = 0
      for (let q = ph; q < F; q += P) s += on[Math.round(q)] || 0
      if (s > bs) { bs = s; bb = b }
    }
  }
  if (Math.abs(bb - Math.round(bb)) < 0.12) bb = Math.round(bb)
  return bb
}

export function snapToBar(t: DjTrack, time: number): number {
  const bl = 4 * t.beat
  return t.bar0 + Math.round((time - t.bar0) / bl) * bl
}

/** the suggested mix-out point: the end of the last loud phrase, with at least 8 bars of audio after it */
export function computeOut(t: DjTrack): number {
  const bl = 4 * t.beat
  let o = t.outroStart
  const maxOut = t.dur - 8 * bl
  if (o > maxOut) o = t.bar0 + Math.floor((maxOut - t.bar0) / bl) * bl
  return Math.max(o, t.cueIn + 4 * bl, 0)
}

/** beat grid, bars, phrases, cue points and energy for a tempo (also after the user corrects the BPM).
 *  `fixed`: a grid found by an AI beat tracker (first beat and which of the first four beats is beat 1). */
export function deriveGrid(t: DjTrack, bpm: number, fixed?: { first: number; bph: number }): void {
  const { e, on, fps, F } = t.fe
  const P = (60 * fps) / bpm, beat = 60 / bpm
  let bp = 0, bs = -1
  if (!fixed) {
    for (let ph = 0; ph < P; ph += 0.5) {
      let s = 0
      for (let q = ph; q < F; q += P) s += on[Math.round(q)] || 0
      if (s > bs) { bs = s; bp = ph }
    }
  }
  const first = fixed ? fixed.first : bp / fps
  const nb = Math.max(0, Math.floor((t.dur - first) / beat))
  const be = new Float32Array(nb)
  for (let k = 0; k < nb; k++) {
    const a = Math.floor((first + k * beat) * fps), z = Math.floor((first + (k + 1) * beat) * fps)
    let s = 0
    for (let i = a; i < z && i < F; i++) s += e[i]
    be[k] = s / Math.max(1, z - a)
  }
  const group = (arr: ArrayLike<number>, size: number, off: number): number[] => {
    const out: number[] = []
    for (let i = off; i + size <= arr.length; i += size) {
      let s = 0
      for (let j = i; j < i + size; j++) s += arr[j]
      out.push(s / size)
    }
    return out
  }
  // squared changes: a boundary split over two groups scores less than a sharp one, so the grid lands on it
  const nov = (g: number[]): number => {
    let s = 0
    for (let i = 1; i < g.length; i++) s += (g[i] - g[i - 1]) ** 2
    return s / Math.max(1, g.length - 1)
  }
  let bph = fixed ? fixed.bph : 0, bn = -1
  if (!fixed) for (let p = 0; p < 4; p++) { const v = nov(group(be, 4, p)); if (v > bn) { bn = v; bph = p } }
  const bars = group(be, 4, bph)
  let qph = 0, qn = -1
  for (let q = 0; q < 8; q++) { const v = nov(group(bars, 8, q)); if (v > qn) { qn = v; qph = q } }
  const barT = (i: number): number => first + (bph + 4 * i) * beat
  const barLen = 4 * beat
  const maxBar = Math.max(1e-6, ...bars)
  let ci = 0
  while (ci < bars.length && bars[ci] < 0.1 * maxBar) ci++
  const phr = group(bars, 8, qph)
  const sorted = [...phr].sort((a, b) => a - b)
  const hi = sorted.length ? sorted[Math.floor(sorted.length * 0.75)] : maxBar
  let b0 = barT(0)
  while (b0 - barLen > -0.06) b0 -= barLen
  t.bpm = bpm; t.beat = beat; t.bar0 = b0
  t.cueIn = Math.max(0, ci === 0 ? b0 : bars.length ? barT(Math.min(ci, bars.length - 1)) : 0)
  const m1 = phr.findIndex((v) => v >= 0.8 * hi)
  t.introEnd = m1 > 0 ? barT(qph + 8 * m1) : t.cueIn
  if (t.introEnd < t.cueIn) t.introEnd = t.cueIn
  let m2 = -1
  for (let m = phr.length - 1; m >= 0; m--) if (phr[m] >= 0.8 * hi) { m2 = m; break }
  let out = m2 >= 0 ? barT(qph + 8 * (m2 + 1)) : t.dur - 16 * barLen
  if (out > t.dur - 2 * barLen) out = t.dur - 16 * barLen
  t.outroStart = snapToBar(t, Math.max(out, t.introEnd + 8 * barLen))
  t.energy = Math.max(1, Math.min(10, Math.round(((20 * Math.log10(hi || 1e-6) + 30) / 22) * 9 + 1)))
  t.outStart = computeOut(t)
}

/** full analysis of a decoded song */
export async function analyseTrack(id: number, name: string, path: string, buf: AudioBuffer): Promise<DjTrack> {
  const sr = 11025, n = Math.max(1, Math.ceil(buf.duration * sr))
  const render = async (lowpass: boolean): Promise<Float32Array> => {
    const oc = new OfflineAudioContext(1, n, sr)
    const s = oc.createBufferSource()
    s.buffer = buf
    let node: AudioNode = s
    if (lowpass) { const f = oc.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 150; s.connect(f); node = f }
    node.connect(oc.destination)
    s.start()
    return (await oc.startRendering()).getChannelData(0)
  }
  const x = await render(false)
  await yieldUi()
  const lo = await render(true)
  await yieldUi()
  const fe = features(x, lo, sr)
  const pb = Math.floor(sr / PEAK_RATE), np = Math.ceil(n / pb), peaks = new Float32Array(np)
  let mx = 1e-6
  for (let i = 0; i < np; i++) {
    let m = 0
    for (let k = i * pb, z = Math.min(n, k + pb); k < z; k++) { const v = Math.abs(x[k]); if (v > m) m = v }
    peaks[i] = m
    if (m > mx) mx = m
  }
  for (let i = 0; i < np; i++) peaks[i] /= mx
  const bpm = detectTempo(fe)
  await yieldUi()
  const key = detectKey(x, sr)
  const t: DjTrack = {
    id, name, path, buf, dur: buf.duration, peaks, key, fe, detBpm: bpm, bpm, beat: 60 / bpm, bar0: 0, cueIn: 0,
    introEnd: 0, outroStart: 0, outStart: 0, energy: 5, src: 'auto', segments: null, fx: { ...FX_OFF }, stems: null, stemJob: null,
  }
  deriveGrid(t, bpm)
  return t
}

/** use the beats and downbeats of an AI beat tracker (Beat This!) as the grid; the drop and the mix-out point are
 *  then found on it as before. Returns false when the grid is unusable (too few beats). */
export function applyBeatGrid(t: DjTrack, beats: number[], downbeats: number[]): boolean {
  const b = beats.filter(Number.isFinite)
  if (b.length < 16) return false
  const d: number[] = []
  for (let i = 1; i < b.length; i++) d.push(b[i] - b[i - 1])
  d.sort((x, y) => x - y)
  // the tempo from a straight line through all beats (beat k at a + k * interval), robust to a few missed beats
  // (numbered from neighbour to neighbour, so a slightly wrong first guess cannot add up over the song)
  const approx = d[d.length >> 1]
  const idx = [0]
  for (let i = 1; i < b.length; i++) idx.push(idx[i - 1] + Math.max(1, Math.round((b[i] - b[i - 1]) / approx)))
  const mi = idx.reduce((s, x) => s + x, 0) / idx.length, mb = b.reduce((s, x) => s + x, 0) / b.length
  let num = 0, den = 0
  for (let i = 0; i < b.length; i++) { num += (idx[i] - mi) * (b[i] - mb); den += (idx[i] - mi) ** 2 }
  let bpm = 60 / (den > 0 ? num / den : approx)
  while (bpm < 85) bpm *= 2
  while (bpm > 170) bpm /= 2
  if (Math.abs(bpm - Math.round(bpm)) < 0.15) bpm = Math.round(bpm)
  const beat = 60 / bpm
  // align the grid on the tracker's beats: the median offset of its beats from the ideal grid
  const offs = b.map((x) => ((x % beat) + beat) % beat).sort((x, y) => x - y)
  const first = offs[offs.length >> 1]
  const db = downbeats.filter(Number.isFinite)
  let bph = 0
  if (db.length) {
    const votes = [0, 0, 0, 0]
    for (const x of db) votes[((Math.round((x - first) / beat) % 4) + 4) % 4]++
    bph = votes.indexOf(Math.max(...votes))
  }
  deriveGrid(t, bpm, { first, bph })
  t.src = 'beatthis'
  t.segments = null
  return true
}

interface Allin1Json {
  path?: string
  bpm?: number
  beats?: number[]
  downbeats?: number[]
  segments?: { start: number; end: number; label: string }[]
}

/** name of the song an allin1 JSON belongs to (its "path", else the JSON file's own name), lower case */
export function allin1Name(j: Allin1Json, fileName: string): string[] {
  const base = (s: string): string => s.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '').toLowerCase()
  return [j.path ? base(String(j.path)) : '', base(fileName)].filter(Boolean)
}

/** use an All-In-One analysis (beats, downbeats, intro/outro sections) for a song */
export function applyAllin1(t: DjTrack, j: Allin1Json): void {
  const beats = (j.beats ?? []).filter(Number.isFinite)
  if (beats.length > 8) {
    const d: number[] = []
    for (let i = 1; i < beats.length; i++) d.push(beats[i] - beats[i - 1])
    d.sort((a, b) => a - b)
    t.bpm = Math.round(6000 / d[d.length >> 1]) / 100
  } else if (Number.isFinite(Number(j.bpm))) t.bpm = Number(j.bpm)
  t.beat = 60 / t.bpm
  const db = (j.downbeats ?? []).filter(Number.isFinite)
  if (db.length) { const bl = 4 * t.beat; t.bar0 = db[0] - Math.floor(db[0] / bl) * bl; t.cueIn = db[0] }
  const segs: DjSegment[] = (j.segments ?? [])
    .filter((s) => s && Number.isFinite(Number(s.start)) && s.label !== 'start' && s.label !== 'end')
    .map((s) => ({ start: Number(s.start), end: Number(s.end), label: String(s.label) }))
  const near = (x: number): number => (db.length ? db.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a)) : snapToBar(t, x))
  const intro = segs.find((s) => s.label === 'intro')
  t.introEnd = near(intro ? intro.end : segs[0] ? segs[0].start : t.cueIn)
  const outro = [...segs].reverse().find((s) => s.label === 'outro')
  t.outroStart = outro ? near(outro.start) : snapToBar(t, t.dur - 16 * 4 * t.beat)
  t.outStart = computeOut(t)
  t.segments = segs
  t.src = 'allin1'
}
