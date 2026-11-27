// Mastering several songs in one go (the AI chat and MCP: "master every song in folder X as Afro House").
// Each song goes the way a user would take it on the Mastering page: the assistant measures it against a style
// profile, every proposal it ticks by itself is applied to the default chain, then the loudness is brought to the
// style's target (or the one asked for) with the true-peak limiter, measured on the rendered result. The originals
// are never changed; the masters are written as 24-bit WAV files into another folder.
import { analyze, type Analysis } from './dsp'
import { defaultChain, renderChain, TARGETS, type Chain } from './chain'
import { bassWidth, measureBalance, PROFILES, silenceAtEdges, suggest } from './assistant'
import { encodeWav } from '../wav'
import { chansOf, decodeFile } from '../../components/mastering/masterFiles'

export const AUDIO_FILE = /\.(wav|mp3|flac|ogg|m4a|aiff?)$/i

export interface MasterResult {
  file: string
  saved?: string
  error?: string
  before?: { lufs: number; truePeak: number }
  after?: { lufs: number; truePeak: number }
  applied?: string[]                 // the assistant's proposals used for this song
}

const r1 = (x: number): number => Math.round(x * 10) / 10
const lvl = (a: Analysis): { lufs: number; truePeak: number } => ({ lufs: r1(a.integrated), truePeak: r1(a.truePeak) })

/** the chain for one song: the assistant's proposals for the style, then the loudness target */
export async function masterSong(buf: AudioBuffer, styleId: string, targetId?: string): Promise<{ out: AudioBuffer; chain: Chain; before: Analysis; after: Analysis; applied: string[] }> {
  const profile = PROFILES.find((p) => p.id === styleId) ?? PROFILES[0]
  const tgt = TARGETS.find((t) => t.id === (targetId ?? profile.target)) ?? TARGETS[0]
  const ch = chansOf(buf), sr = buf.sampleRate
  const before = analyze(ch, sr)
  const sug = suggest(before, measureBalance(ch, sr), bassWidth(ch, sr), profile, null, silenceAtEdges(ch, sr), 'en')
  let c = defaultChain()
  const applied: string[] = []
  for (const s of sug) if (s.on && s.apply) { c = s.apply(c); applied.push(s.text) }
  c = { ...c, limiter: { ...c.limiter, on: true, ceilingDb: tgt.ceiling } }
  let out = await renderChain(buf, c), after = analyze(chansOf(out), sr)
  for (let i = 0; i < 4 && Number.isFinite(after.integrated); i++) {
    const diff = tgt.lufs - after.integrated
    if (Math.abs(diff) < 0.2) break
    c = { ...c, louderDb: Math.max(-12, Math.min(24, Math.round((c.louderDb + diff * (diff > 0 ? 1.1 : 1)) * 10) / 10)) }
    out = await renderChain(buf, c)
    after = analyze(chansOf(out), sr)
  }
  return { out, chain: c, before, after, applied }
}

const baseName = (p: string): string => (p.split(/[\\/]/).pop() ?? p).replace(/\.[^.]+$/, '')
const folderOf = (p: string): string => p.replace(/[\\/][^\\/]*$/, '')
const join = (dir: string, name: string): string => `${dir}${dir.includes('\\') ? '\\' : '/'}${name}`

/** masters every file; `outFolder` defaults to a "mastered" folder next to the first song */
export async function masterFiles(paths: string[], styleId: string, targetId?: string, outFolder?: string,
  onProgress?: (i: number, n: number, name: string) => void): Promise<{ folder: string; style: string; target: string; results: MasterResult[] }> {
  const list = paths.filter((p) => AUDIO_FILE.test(p))
  if (!list.length) throw new Error('No audio files given (WAV, MP3, FLAC, OGG, M4A, AIFF).')
  const profile = PROFILES.find((p) => p.id === styleId) ?? PROFILES[0]
  const tgt = TARGETS.find((t) => t.id === (targetId ?? profile.target)) ?? TARGETS[0]
  const folder = outFolder?.trim() || join(folderOf(list[0]), 'mastered')
  const results: MasterResult[] = []
  for (let i = 0; i < list.length; i++) {
    const file = list[i]
    onProgress?.(i, list.length, baseName(file))
    try {
      const buf = await decodeFile(file)
      const m = await masterSong(buf, profile.id, tgt.id)
      const saved = join(folder, `${baseName(file)} (master).wav`)
      await window.api.exporter.write(saved, encodeWav(m.out, 24))
      results.push({ file, saved, before: lvl(m.before), after: lvl(m.after), applied: m.applied })
    } catch (e) {
      results.push({ file, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return { folder, style: profile.label, target: tgt.label, results }
}
