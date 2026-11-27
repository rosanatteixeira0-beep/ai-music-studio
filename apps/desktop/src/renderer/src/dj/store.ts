// DJ page state: the songs (analysed, kept in memory), their order, the transitions the user changed, the master
// tempo, and the live player. The player lives here (not in the component) so it keeps a single owner.
import { create } from 'zustand'
import { analyseTrack, applyAllin1, allin1Name, computeOut, deriveGrid, type DjTrack } from './analysis'
import { autoOrder, defaultTrans, layout, masterChain, schedule, transKey, type Layout, type Trans } from './mix'
import { loadBuffer, liveContext, isPlaying as studioPlaying, stop as stopStudio } from '../audio/engine'
import { outputBus } from '../audio/output'
import { tr, trf } from '../i18n/tr'

interface Live { base: number; p: number; sources: AudioBufferSourceNode[]; nodes: AudioNode[] }

interface DjState {
  tracks: DjTrack[]
  order: number[]
  trans: Record<string, Trans>
  masterBpm: number
  masterSet: boolean
  sync: boolean
  pos: number                 // play position on the mix timeline (seconds)
  playing: boolean
  busy: string | null         // what is being prepared right now (analysis, export)
  message: string | null
  rev: number                 // bumped when a song's analysis changes in place
  addPaths: (paths: string[]) => Promise<void>
  addAllin1: (files: File[]) => Promise<void>
  remove: (id: number) => void
  move: (id: number, dir: -1 | 1) => void
  sortAuto: () => void
  setBpm: (id: number, bpm: number) => void
  setMaster: (bpm: number) => void
  setSync: (on: boolean) => void
  setTrans: (key: string, patch: Partial<Trans>) => void
  shiftOut: (id: number, bars: number) => void
  resetPair: (id: number, key: string) => void
  setMessage: (m: string | null) => void
  play: (from?: number) => Promise<void>
  stop: () => void
  seek: (t: number) => void
  position: () => number
}

let live: Live | null = null
let uid = 0

const median = (ts: DjTrack[]): number => {
  const b = ts.map((t) => t.bpm).sort((x, y) => x - y)
  return b.length ? Math.round(b[b.length >> 1] * 10) / 10 : 124
}

const why = (v: { from: string; to: string; fits: boolean; pct: string; intro: number }): string =>
  trf(v.fits ? 'Keys {from} → {to} fit, tempo differs by {pct}%. Intro of the next song: {intro} bars.'
    : 'Keys {from} → {to} are far apart, tempo differs by {pct}%. Intro of the next song: {intro} bars.',
  { from: v.from, to: v.to, pct: v.pct, intro: v.intro })

export const useDj = create<DjState>((set, get) => {
  const touched = (id: number): void => {
    const trans = { ...get().trans }
    for (const k of Object.keys(trans)) if (k.split('-').includes(String(id))) delete trans[k]
    set({ trans })
  }
  // a change while playing: start again from the same place with the new plan
  const replan = (): void => { if (get().playing) { const p = get().position(); get().stop(); void get().play(p) } }

  return {
    tracks: [], order: [], trans: {}, masterBpm: 124, masterSet: false, sync: true,
    pos: 0, playing: false, busy: null, message: null, rev: 0,

    addPaths: async (paths) => {
      if (get().busy) return
      let ok = 0
      for (let i = 0; i < paths.length; i++) {
        const path = paths[i]
        const name = (path.split(/[\\/]/).pop() ?? path).replace(/\.[^.]+$/, '')
        set({ busy: trf('Analysing {i} of {n}: {name}', { i: i + 1, n: paths.length, name }) })
        const buf = await loadBuffer(path)
        if (!buf) { set({ message: trf('Could not read {name}.', { name }) }); continue }
        try {
          const t = await analyseTrack(++uid, name, path, buf)
          const tracks = [...get().tracks, t]
          set({ tracks, order: [...get().order, t.id], masterBpm: get().masterSet ? get().masterBpm : median(tracks) })
          ok++
        } catch (e) {
          set({ message: trf('Could not analyse {name}.', { name }) })
          console.warn('[dj] analysis failed', path, e)
        }
      }
      set({ busy: null })
      if (ok) set({ message: get().tracks.length > 1 ? tr('Songs analysed. Press Auto order, or arrange them yourself.') : tr('Song analysed. Add more songs to mix them.') })
      replan()
    },

    addAllin1: async (files) => {
      let n = 0
      for (const f of files) {
        try {
          const j = JSON.parse(await f.text())
          const names = allin1Name(j, f.name)
          const t = get().tracks.find((x) => names.includes(x.name.toLowerCase()))
          if (!t) { set({ message: trf('No song matches {file}. The JSON must have the same name as the song.', { file: f.name }) }); continue }
          applyAllin1(t, j)
          touched(t.id)
          n++
        } catch { set({ message: trf('{file} is not a valid analysis file.', { file: f.name }) }) }
      }
      if (n) set({ message: trf('AI analysis used for {n} song(s).', { n }), rev: get().rev + 1 })
      replan()
    },

    remove: (id) => {
      const tracks = get().tracks.filter((t) => t.id !== id)
      set({ tracks, order: get().order.filter((x) => x !== id), masterBpm: get().masterSet ? get().masterBpm : median(tracks) })
      replan()
    },

    move: (id, dir) => {
      const order = [...get().order], i = order.indexOf(id), j = i + dir
      if (i < 0 || j < 0 || j >= order.length) return
      ;[order[i], order[j]] = [order[j], order[i]]
      set({ order }); replan()
    },

    sortAuto: () => {
      set({ order: autoOrder(get().tracks), message: tr('Order suggested: neighbouring keys on the Camelot wheel, close tempos, rising energy.') })
      replan()
    },

    setBpm: (id, bpm) => {
      const t = get().tracks.find((x) => x.id === id)
      if (!t || !(bpm >= 60 && bpm <= 200)) return
      deriveGrid(t, bpm); t.src = 'auto'; t.segments = null
      touched(id)
      set({ rev: get().rev + 1, masterBpm: get().masterSet ? get().masterBpm : median(get().tracks) })
      replan()
    },

    setMaster: (bpm) => { if (bpm >= 60 && bpm <= 200) { set({ masterBpm: bpm, masterSet: true }); replan() } },
    setSync: (on) => { set({ sync: on }); replan() },

    setTrans: (key, patch) => {
      const cur = get().trans[key]
      if (!cur) return
      set({ trans: { ...get().trans, [key]: { ...cur, ...patch } } }); replan()
    },

    shiftOut: (id, bars) => {
      const t = get().tracks.find((x) => x.id === id)
      if (!t) return
      const bl = 4 * t.beat
      t.outStart = Math.min(t.dur - 4 * bl, Math.max(t.cueIn + 4 * bl, t.outStart + bars * bl))
      set({ rev: get().rev + 1 }); replan()
    },

    resetPair: (id, key) => {
      const t = get().tracks.find((x) => x.id === id)
      if (t) t.outStart = computeOut(t)
      const trans = { ...get().trans }
      delete trans[key]
      set({ trans, rev: get().rev + 1 }); replan()
    },

    setMessage: (m) => set({ message: m }),

    play: async (from) => {
      const lay = currentLayout(get())
      if (!lay.items.length) return
      if (live) get().stop()
      if (studioPlaying()) stopStudio()
      const ctx = liveContext()
      await ctx.resume()
      let p = from ?? get().pos
      if (p >= lay.total - 0.05) p = 0
      const { input, output } = masterChain(ctx, outputBus(ctx))
      const s = schedule(ctx, input, lay, p)
      live = { base: s.base, p, sources: s.sources, nodes: [input, output] }
      set({ playing: true, pos: p })
    },

    stop: () => {
      if (!live) { set({ playing: false }); return }
      const p = get().position()
      for (const s of live.sources) { try { s.stop() } catch { /* already stopped */ } }
      for (const n of live.nodes) { try { n.disconnect() } catch { /* gone */ } }
      live = null
      set({ playing: false, pos: p })
    },

    seek: (t) => {
      const was = get().playing
      if (was) get().stop()
      set({ pos: Math.max(0, t) })
      if (was) void get().play(Math.max(0, t))
    },

    position: () => (live ? live.p + Math.max(0, liveContext().currentTime - live.base) : get().pos),
  }
})

/** the songs in their order */
export function orderedTracks(s: Pick<DjState, 'tracks' | 'order'>): DjTrack[] {
  const by = new Map(s.tracks.map((t) => [t.id, t]))
  return s.order.map((id) => by.get(id)).filter((t): t is DjTrack => !!t)
}

/** the transition of a pair: the user's version, else the suggestion (stored so it stays stable) */
export function transOf(a: DjTrack, b: DjTrack): Trans {
  const k = transKey(a, b)
  const s = useDj.getState()
  const have = s.trans[k]
  if (have) return have
  const t = defaultTrans(a, b, why)
  s.trans[k] = t       // cache without a re-render: it is derived data until the user changes it
  return t
}

export function currentLayout(s: Pick<DjState, 'tracks' | 'order' | 'masterBpm' | 'sync'>): Layout {
  return layout(orderedTracks(s), s.masterBpm, s.sync, transOf)
}
