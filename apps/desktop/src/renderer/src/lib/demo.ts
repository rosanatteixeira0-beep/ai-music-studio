// The app demo (AI chat / MCP: app_demo): the app walks through every page with a caption that says what it does,
// plays something where that shows it best (a song in the Studio, the DJ mix), and can record the whole tour as a
// video of its own window (with the sound it plays) into the Videos folder.
import { create } from 'zustand'
import { useUIStore } from '../stores/ui.store'
import { useProjectStore } from '../stores/project.store'
import { useDj } from '../dj/store'
import { currentLayout } from '../dj/store'
import { isPlaying, play as playStudio, stop as stopStudio } from '../audio/engine'
import type { View } from '../types'
import { tr, trf } from '../i18n/tr'

interface Caption { title: string; text: string; step: number; steps: number }

export const useDemo = create<{ caption: Caption | null; running: boolean; stopAsked: boolean }>(() => ({ caption: null, running: false, stopAsked: false }))

export function stopDemo(): void { useDemo.setState({ stopAsked: true }) }

interface Step { view: View; title: string; text: string; seconds?: number; act?: () => Promise<void> }

const wait = (s: number): Promise<void> => new Promise((r) => {
  const end = Date.now() + s * 1000
  const tick = (): void => { if (Date.now() >= end || useDemo.getState().stopAsked) r(); else setTimeout(tick, 100) }
  tick()
})

type Call = (name: string, args: Record<string, unknown>) => unknown | Promise<unknown>

function steps(call: Call, songs: string[]): Step[] {
  return [
    { view: 'timeline', title: 'Estúdio DJ José Silva', text: 'A tour of every function of the app. Everything runs on this PC.', seconds: 4 },
    { view: 'create', title: 'Create music', text: 'Songs with vocals from your lyrics and a style description: ACE-Step 1.5 and the new 1.5 XL, MusicGen and more.' },
    { view: 'library', title: 'Library', text: 'Every song you made or imported, with tags, search, and one click to the Studio, Mastering or the DJ page.' },
    {
      view: 'timeline', title: 'Studio', seconds: 3,
      text: 'A full DAW: audio and MIDI tracks, a song generator and an AI band (drums, bass, guitar), VST plugins, automation.',
      act: async () => {
        // an empty project gets a short house song from the song generator; a project with tracks is only played
        if (!useProjectStore.getState().project.tracks.length) await call('generate_song', { genre: 'house', bpm: 124 })
        if (!isPlaying()) await playStudio()
        await wait(8)
        stopStudio()
      },
    },
    { view: 'piano-roll', title: 'Piano Roll', text: 'Notes, velocities and quantize for every MIDI clip, with the keys shown at the side or below.' },
    { view: 'vocal-editor', title: 'Vocal Editor', text: 'A melody and its syllables sung by the built-in voices.' },
    { view: 'instruments', title: 'AI Instruments', text: 'Strings, woodwinds and brass played by AI from your MIDI notes, with vibrato, bowing and breath.' },
    { view: 'mixer', title: 'Mixer', text: 'Faders, sends and effects, and a mix assistant that measures every track and proposes the balance.' },
    { view: 'stem-splitter', title: 'Stem Splitter', text: 'Vocals, drums, bass, guitar, piano and the rest from any song, with Demucs or the BS-RoFormer model.' },
    { view: 'audio-to-midi', title: 'Audio → MIDI', text: 'A song, melody, bass line or drums turned into editable MIDI, with tempo, key and chords.' },
    { view: 'mastering', title: 'Mastering', text: 'An assistant measures the song against a style, sets EQ, compression and limiter, and brings it to the loudness of Spotify, YouTube or the club.' },
    {
      view: 'dj', title: 'DJ', seconds: 3,
      text: 'Songs in, a DJ set out: tempo, key, drop and mix-out point measured, a harmonic order, and transitions with bass swap, filter, echo, riser or stems.',
      act: async () => {
        const dj = useDj.getState()
        if (songs.length && !dj.tracks.length) { await dj.addPaths(songs); if (useDj.getState().tracks.length > 1) useDj.getState().sortAuto() }
        const s = useDj.getState(), lay = currentLayout(s)
        if (!lay.items.length) { await wait(4); return }
        // the first transition, from a few seconds before it
        const t0 = lay.items.find((it) => it.out)?.out?.t0 ?? 0
        await s.play(Math.max(0, t0 - 4))
        await wait(lay.items.length > 1 ? 14 : 8)
        useDj.getState().stop()
      },
    },
    { view: 'ai-chat', title: 'AI Chat', text: 'Ask in your own words: the assistant uses the app for you (write a song, master a folder, build a DJ set, make this demo).' },
    { view: 'settings', title: 'Settings', text: 'AI engines, sound card and ASIO, VST plugins, MIDI controllers, languages and looks.' },
    { view: 'timeline', title: 'Estúdio DJ José Silva', text: 'Free, open source and local. Thank you for watching!', seconds: 4 },
  ]
}

async function startRecording(): Promise<{ stop: () => Promise<Blob> } | null> {
  try {
    await window.api.demo.armCapture()
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true })
    } catch {
      await window.api.demo.armCapture()
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false })
    }
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined)
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    rec.start(1000)
    return {
      stop: () => new Promise<Blob>((resolve) => {
        rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); resolve(new Blob(chunks, { type: rec.mimeType || 'video/webm' })) }
        rec.stop()
      }),
    }
  } catch (e) {
    console.warn('[demo] recording is not possible', e)
    return null
  }
}

/** the tour; `record` saves a video of it. `songs`: audio files for the DJ part when the DJ page is empty. */
export async function runDemo(a: { record?: boolean; seconds?: number; songs?: string[] }, call: Call): Promise<unknown> {
  if (useDemo.getState().running) throw new Error('A demo is already running.')
  useDemo.setState({ running: true, stopAsked: false })
  const ui = useUIStore.getState()
  const before = ui.activeView
  const per = Math.max(3, Math.min(20, Number(a.seconds ?? 6)))
  const list = steps(call, (a.songs ?? []).map(String))
  const recorder = a.record === false ? null : await startRecording()
  const shown: string[] = []
  try {
    for (let i = 0; i < list.length && !useDemo.getState().stopAsked; i++) {
      const st = list[i]
      useUIStore.getState().setActiveView(st.view)
      useDemo.setState({ caption: { title: tr(st.title), text: tr(st.text), step: i + 1, steps: list.length } })
      shown.push(st.title)
      await wait(1.2)
      if (st.act) { try { await st.act() } catch (e) { console.warn('[demo] step', st.title, e) } }
      await wait(st.seconds ?? per)
    }
  } finally {
    useDemo.setState({ caption: null, running: false })
    if (isPlaying()) stopStudio()
    useDj.getState().stop()
    useUIStore.getState().setActiveView(before)
  }
  let video: { path: string; mp4: boolean } | null = null
  if (recorder) {
    const blob = await recorder.stop()
    video = await window.api.demo.save(new Uint8Array(await blob.arrayBuffer()))
  }
  return {
    pages: shown,
    video: video?.path ?? null,
    note: video ? trf('The demo video is saved in {path}', { path: video.path })
      : a.record === false ? tr('The demo ran without recording.') : tr('The demo ran, but this window could not be recorded.'),
  }
}
