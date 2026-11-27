// DJ tools for MCP clients and the AI chat (apps/server/api/routes/mcp_server.py, tools app_dj_*): read the set,
// add songs, order them, change transitions and effects, separate stems, play, export. They act on the DJ page.
import { useDj, orderedTracks, currentLayout, transOf, isFavPair } from './store'
import { TRANS_TYPES, mmss, renderMix, compat, transKey, type Curve, type TransType } from './mix'
import { FX_OFF, type DjFx, type DjTrack } from './analysis'
import { encodeWav } from '../audio/wav'
import { sendToMastering } from '../stores/mastering.store'
import { useUIStore } from '../stores/ui.store'

type Args = Record<string, any>   // eslint-disable-line @typescript-eslint/no-explicit-any

const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const r2 = (x: number): number => Math.round(x * 100) / 100

function songOf(ref: unknown): DjTrack {
  const list = orderedTracks(useDj.getState())
  const s = String(ref ?? '').trim()
  if (!s) throw new Error('Give the song (its number in the set, or its name).')
  const n = Number(s)
  const t = (Number.isInteger(n) && n >= 1 ? list[n - 1] : undefined)
    ?? list.find((x) => x.name.toLowerCase() === s.toLowerCase()) ?? list.find((x) => x.name.toLowerCase().includes(s.toLowerCase()))
  if (!t) throw new Error(`No song "${s}" in the DJ set. Songs: ${list.map((x, i) => `${i + 1}. ${x.name}`).join(', ') || 'none'}`)
  return t
}

function snapshot(): unknown {
  const s = useDj.getState()
  const lay = currentLayout(s)
  return {
    masterBpm: s.masterBpm, matchTempo: s.sync, keyLock: s.keyLock, energyCurve: s.curve, length: mmss(lay.total), seconds: r2(lay.total),
    songs: lay.items.map((it, i) => ({
      n: i + 1, name: it.t.name, path: it.t.path, bpm: r2(it.t.bpm), key: NOTE[it.t.key.pc] + (it.t.key.minor ? 'm' : ''), camelot: it.t.key.cam,
      energy: it.t.energy, drop: r2(it.t.introEnd), mixOut: r2(it.t.outStart), seconds: r2(it.t.dur), analysis: it.t.src,
      stems: !!it.t.stems, effects: it.t.fx, startsInMix: mmss(it.st), playbackRate: r2(it.rate),
    })),
    transitions: lay.items.filter((it) => it.out).map((it, i) => ({
      n: i + 1, from: it.out!.a.name, to: it.out!.b.name, type: it.out!.wanted, plays: it.out!.type, bars: it.out!.bars,
      startsAt: mmss(it.out!.t0), fit: compat(it.out!.a, it.out!.b), favourite: isFavPair(it.out!.a, it.out!.b),
      why: transOf(it.out!.a, it.out!.b).why,
    })),
    transitionTypes: TRANS_TYPES,
  }
}

export const djHandlers: Record<string, (a: Args) => unknown | Promise<unknown>> = {
  dj_get_set: () => snapshot(),

  dj_add_songs: async (a) => {
    const paths = (Array.isArray(a.paths) ? a.paths : [a.path]).map(String).filter(Boolean)
    if (!paths.length) throw new Error('Give paths: a list of audio files on this PC.')
    useUIStore.getState().setActiveView('dj')
    await useDj.getState().addPaths(paths)
    return snapshot()
  },

  dj_auto_order: (a) => {
    const curve = (['rise', 'peak', 'wave'].includes(a.curve) ? a.curve : useDj.getState().curve) as Curve
    useDj.getState().setCurve(curve)
    useDj.getState().sortAuto()
    return snapshot()
  },

  dj_move_song: (a) => {
    const t = songOf(a.song), s = useDj.getState()
    const pos = Math.max(1, Math.min(s.order.length, Number(a.position)))
    const order = s.order.filter((x) => x !== t.id)
    order.splice(pos - 1, 0, t.id)
    useDj.setState({ order })
    return snapshot()
  },

  dj_set_transition: (a) => {
    const list = orderedTracks(useDj.getState()), n = Number(a.transition)
    const from = list[n - 1], to = list[n]
    if (!from || !to) throw new Error(`Transition ${a.transition} does not exist (1 = between song 1 and 2; ${Math.max(0, list.length - 1)} in this set).`)
    transOf(from, to)
    const patch: { type?: TransType; bars?: number } = {}
    if (a.type !== undefined) { if (!TRANS_TYPES.includes(a.type)) throw new Error(`type must be one of ${TRANS_TYPES.join(', ')}`); patch.type = a.type }
    if (a.bars !== undefined) { if (![4, 8, 16, 32].includes(Number(a.bars))) throw new Error('bars must be 4, 8, 16 or 32'); patch.bars = Number(a.bars) }
    if (Object.keys(patch).length) useDj.getState().setTrans(transKey(from, to), patch)
    if (a.shiftBars) useDj.getState().shiftOut(from.id, Number(a.shiftBars))
    if (a.favourite !== undefined && Boolean(a.favourite) !== isFavPair(from, to)) useDj.getState().toggleFav(from, to)
    return snapshot()
  },

  dj_set_master: (a) => {
    if (a.bpm !== undefined) useDj.getState().setMaster(Number(a.bpm))
    if (a.matchTempo !== undefined) useDj.getState().setSync(Boolean(a.matchTempo))
    if (a.keyLock !== undefined) useDj.getState().setKeyLock(Boolean(a.keyLock))
    return snapshot()
  },

  dj_set_bpm: (a) => { useDj.getState().setBpm(songOf(a.song).id, Number(a.bpm)); return snapshot() },

  dj_set_effects: (a) => {
    const t = songOf(a.song), patch: Partial<DjFx> = {}
    for (const k of Object.keys(FX_OFF) as (keyof DjFx)[]) if (a[k] !== undefined) patch[k] = Number(a[k])
    if (a.reset) Object.assign(patch, FX_OFF)
    useDj.getState().setFx(t.id, patch)
    return snapshot()
  },

  dj_split_stems: (a) => {
    const t = songOf(a.song)
    void useDj.getState().splitStems(t.id)
    return { started: t.name, note: 'Separation runs in the background; dj_get_set shows stems: true when it is done.' }
  },

  dj_transport: async (a) => {
    const s = useDj.getState()
    if (a.action === 'stop') s.stop()
    else if (a.action === 'play') { useUIStore.getState().setActiveView('dj'); await s.play(a.at !== undefined ? Number(a.at) : undefined) }
    else if (a.action === 'seek') s.seek(Number(a.at ?? 0))
    else throw new Error('action must be play, stop or seek')
    return { playing: useDj.getState().playing, at: r2(useDj.getState().position()) }
  },

  dj_export: async (a) => {
    const path = String(a.path ?? '').trim()
    if (!/\.wav$/i.test(path)) throw new Error('Give path: where to save the mix, ending in .wav')
    const s = useDj.getState(), lay = currentLayout(s)
    if (!lay.items.length) throw new Error('The DJ set is empty.')
    s.stop()
    const buf = await renderMix(lay)
    await window.api.exporter.write(path, encodeWav(buf, 16))
    if (a.mastering) sendToMastering(path, 'DJ mix')
    return { saved: path, length: mmss(lay.total) }
  },
}
