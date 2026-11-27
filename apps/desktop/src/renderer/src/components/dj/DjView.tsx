// DJ page: songs in, a mixed set out. The songs are analysed (tempo, key, energy, drop and mix-out point), put in a
// harmonic order, and joined with a transition per pair that can be changed (type, length, mix-out point).
// The timeline shows the two decks with their waveforms shaped by the transition curves.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useDj, orderedTracks, currentLayout, transOf, isFavPair } from '../../dj/store'
import { betterNext, compat, hasStems, mmss, renderMix, TRANS_TYPES, tracklist, envelope, transKey, type Curve, type Layout, type TransType } from '../../dj/mix'
import { PEAK_RATE, type DjFx, type DjTrack } from '../../dj/analysis'
import { sendToMastering } from '../../stores/mastering.store'
import { encodeWav } from '../../audio/wav'
import { tr, trf } from '../../i18n/tr'

const NOTE = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
const keyName = (t: DjTrack): string => NOTE[t.key.pc] + (t.key.minor ? 'm' : '')

const TNAME: Record<TransType, string> = { graves: 'Bass swap', fade: 'Fade', filtro: 'Filter', echo: 'Echo out', riser: 'Riser', stems: 'Stems (drums, bass, voice)', corte: 'Hard cut' }
const CURVES: [Curve, string][] = [['rise', 'Energy rising'], ['peak', 'Peak in the middle'], ['wave', 'Waves']]
const tname = (t: TransType): string => tr(TNAME[t])

const cssVar = (name: string, fallback: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

export function DjView(): React.ReactElement {
  const s = useDj()
  const lay = useMemo(() => currentLayout(s), [s.tracks, s.order, s.trans, s.masterBpm, s.sync, s.keyLock, s.rev]) // eslint-disable-line react-hooks/exhaustive-deps
  const [pos, setPos] = useState(0)
  const jsonInput = useRef<HTMLInputElement>(null)

  // follow the playhead while playing; stop at the end of the mix
  useEffect(() => {
    if (!s.playing) { setPos(useDj.getState().pos); return }
    let raf = 0
    const tick = (): void => {
      const st = useDj.getState()
      const p = st.position()
      if (p >= lay.total + 0.2) { st.stop(); st.seek(0); setPos(0); return }
      setPos(p)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [s.playing, lay.total])

  // leaving the page stops the mix (the Studio has its own transport)
  useEffect(() => () => useDj.getState().stop(), [])

  const add = async (): Promise<void> => {
    const paths: string[] = await window.api.dialog.openAudio()
    const audio = paths.filter((p) => !/\.(mid|midi)$/i.test(p))
    if (audio.length) await s.addPaths(audio)
  }
  const onDrop = (e: React.DragEvent): void => {
    e.preventDefault()
    const files = [...e.dataTransfer.files] as (File & { path?: string })[]
    const json = files.filter((f) => /\.json$/i.test(f.name))
    const audio = files.filter((f) => /\.(mp3|wav|flac|aiff?|m4a|ogg)$/i.test(f.name) && f.path).map((f) => f.path!)
    if (audio.length) void s.addPaths(audio)
    if (json.length) void s.addAllin1(json)
  }
  const exportWav = async (master = false): Promise<void> => {
    if (!lay.items.length || s.busy) return
    const path = await window.api.exporter.saveDialog('DJ mix', 'wav')
    if (!path) return
    useDj.setState({ busy: tr('Rendering the mix…') })
    try {
      s.stop()
      const buf = await renderMix(lay)
      await window.api.exporter.write(path, encodeWav(buf, 16))
      s.setMessage(trf('Mix saved: {path}', { path }))
      if (master) sendToMastering(path, 'DJ mix')
    } catch (e) {
      s.setMessage(trf('The mix could not be saved: {err}', { err: e instanceof Error ? e.message : String(e) }))
    } finally { useDj.setState({ busy: null }) }
  }
  const copyList = async (): Promise<void> => {
    try { await navigator.clipboard.writeText(tracklist(lay)); s.setMessage(tr('Tracklist copied.')) }
    catch { s.setMessage(tr('Could not copy. Select the tracklist and copy it by hand.')) }
  }

  const n = s.order.length
  return (
    <div style={{ height: '100%', overflowY: 'auto', display: 'flex', flexDirection: 'column' }} onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
      {/* top bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 50, padding: '0 20px', borderBottom: '1px solid var(--border)', flexShrink: 0, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>{tr('DJ')}</div>
        {n > 0 && <span style={chip}>{trf('{n} songs', { n })} · {mmss(lay.total)}</span>}
        <span style={{ flex: 1 }} />
        <button className="btn btn-ghost" disabled={!!s.busy} onClick={() => void add()}>{tr('Add songs…')}</button>
        <button className="btn btn-ghost" disabled={!n || !!s.busy} title={tr('Use All-In-One (allin1) analysis files: intro, verse, chorus and outro found by AI')} onClick={() => jsonInput.current?.click()}>{tr('AI analysis (.json)…')}</button>
        <input ref={jsonInput} type="file" accept=".json,application/json" multiple hidden
          onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void s.addAllin1(f) }} />
        <select value={s.curve} style={sel} title={tr('Energy curve for Auto order')} onChange={(e) => s.setCurve(e.target.value as Curve)}>
          {CURVES.map(([c, l]) => <option key={c} value={c}>{tr(l)}</option>)}
        </select>
        <button className="btn btn-ghost" disabled={n < 2 || !!s.busy} onClick={s.sortAuto}>{tr('Auto order')}</button>
        <button className="btn btn-ghost" disabled={!n || !!s.busy} title={tr('Save the mix as WAV and open it in Mastering')} onClick={() => void exportWav(true)}>{tr('Mix → Mastering…')}</button>
        <button className="btn btn-primary" disabled={!n || !!s.busy} onClick={() => void exportWav()}>{tr('Export WAV…')}</button>
      </div>

      {/* transport */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 20px', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
        <button className="btn btn-primary" style={{ minWidth: 92 }} disabled={!n} onClick={() => (s.playing ? s.stop() : void s.play(pos))}>{s.playing ? '■ ' + tr('Stop') : '▶ ' + tr('Play')}</button>
        <button className="btn btn-ghost" disabled={!n} title={tr('Back to the start')} onClick={() => { s.seek(0); setPos(0) }}>⏮</button>
        <div style={{ fontSize: 26, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary)', minWidth: 170 }}>
          {mmss(pos)} <span style={{ color: 'var(--text-muted)', fontSize: 16 }}>/ {mmss(lay.total)}</span>
        </div>
        <label style={lbl}>{tr('Master BPM')}
          <input type="number" min={60} max={200} step={0.1} value={Number(s.masterBpm.toFixed(2))} style={num}
            onChange={(e) => s.setMaster(Number(e.target.value))} />
        </label>
        <label style={lbl} title={tr('Matches each song to the master tempo (up to 10 %).')}>
          <input type="checkbox" checked={s.sync} onChange={(e) => s.setSync(e.target.checked)} /> {tr('Match tempo')}
        </label>
        <label style={lbl} title={tr('Key lock: songs keep their pitch when their tempo is matched (Signalsmith Stretch). Off: like a turntable, the pitch moves with the tempo.')}>
          <input type="checkbox" checked={s.keyLock} disabled={!s.sync} onChange={(e) => s.setKeyLock(e.target.checked)} /> {tr('Keep key')}
        </label>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{s.busy ?? s.message ?? ''}</span>
      </div>

      <div style={{ padding: '14px 20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Timeline lay={lay} pos={pos} onSeek={(t) => { s.seek(t); setPos(t) }} empty={!n} busy={s.busy} onAdd={() => void add()} />

        {n > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)', gap: 20, alignItems: 'start' }}>
            <Songs lay={lay} />
            <Transitions lay={lay} onHear={(t) => { const p = Math.max(0, t - 8); s.seek(p); setPos(p); if (!s.playing) void s.play(p) }} />
          </div>
        )}

        {n > 0 && (
          <section>
            <div style={h2}>{tr('Tracklist')}</div>
            <pre style={{ ...panel, margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.7 }}>{tracklist(lay)}</pre>
            <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => void copyList()}>{tr('Copy tracklist')}</button>
          </section>
        )}
      </div>
    </div>
  )
}

/* ---------- timeline: two decks, waveforms shaped by the transition curves ---------- */
function Timeline({ lay, pos, onSeek, empty, busy, onAdd }: { lay: Layout; pos: number; onSeek: (t: number) => void; empty: boolean; busy: string | null; onAdd: () => void }): React.ReactElement {
  const wrap = useRef<HTMLDivElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState({ start: 0, zoom: 0 })   // zoom 0 = fit the whole mix
  const [w, setW] = useState(800)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fit = lay.total > 0 ? (w - 24) / lay.total : 1
  const z = view.zoom > 0 ? view.zoom : fit
  let v0 = view.zoom > 0 ? view.start : 0
  // keep the playhead in sight while zoomed in
  if (view.zoom > 0 && (pos - v0) * z > w * 0.9) v0 = Math.max(0, pos - (w * 0.1) / z)

  useEffect(() => {
    const c = cv.current
    if (!c) return
    const H = 240, dpr = window.devicePixelRatio || 1
    c.width = Math.round(w * dpr); c.height = Math.round(H * dpr)
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, H)
    if (!lay.items.length) return
    const C = {
      d1: cssVar('--orange', '#f97316'), d2: cssVar('--blue', '#3b82f6'), ink: cssVar('--text-primary', '#eee'),
      mute: cssVar('--text-muted', '#888'), line: cssVar('--border-mid', '#333'), lane: cssVar('--bg-tertiary', '#222'),
    }
    const X = (t: number): number => (t - v0) * z
    const lanes: [number, number][] = [[24, H / 2 - 8], [H / 2 + 12, H - 6]]
    g.fillStyle = C.lane
    for (const [a, b] of lanes) g.fillRect(0, a, w, b - a)
    // ruler
    const step = [5, 10, 15, 30, 60, 120, 300, 600].find((x) => x * z >= 70) ?? 600
    g.font = '600 11px system-ui, sans-serif'; g.strokeStyle = C.line; g.fillStyle = C.mute; g.lineWidth = 1
    for (let t = Math.floor(v0 / step) * step; t < v0 + w / z; t += step) {
      const x = Math.round(X(t)) + 0.5
      if (x < 0) continue
      g.beginPath(); g.moveTo(x, 16); g.lineTo(x, H); g.stroke(); g.fillText(mmss(t), x + 4, 12)
    }
    // transition zones over both decks
    for (const it of lay.items) {
      const O = it.out
      if (!O) continue
      g.fillStyle = C.ink
      if (O.type === 'corte') { g.globalAlpha = 0.6; g.fillRect(X(O.t0) - 1, lanes[0][0], 2, lanes[1][1] - lanes[0][0]) }
      else { g.globalAlpha = 0.1; g.fillRect(X(O.t0), lanes[0][0], (O.t1 - O.t0) * z, lanes[1][1] - lanes[0][0]) }
      g.globalAlpha = 1
    }
    lay.items.forEach((it, i) => {
      const [a, b] = lanes[i % 2], col = i % 2 ? C.d2 : C.d1
      const x0 = X(it.st), x1 = X(it.end)
      if (x1 < 0 || x0 > w) return
      g.fillStyle = col; g.globalAlpha = 0.12; g.fillRect(x0, a, x1 - x0, b - a); g.globalAlpha = 1
      const mid = (a + b) / 2 + 7, hh = (b - a - 20) / 2, pk = it.t.peaks
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(w, Math.ceil(x1)); x++) {
        const tl = v0 + x / z
        const l0 = it.ls + (tl - it.st) * it.rate, l1 = it.ls + (tl + 1 / z - it.st) * it.rate
        const i0 = Math.floor(l0 * PEAK_RATE), i1 = Math.max(i0 + 1, Math.floor(l1 * PEAK_RATE))
        let m = 0
        for (let k = Math.max(0, i0); k < i1 && k < pk.length; k++) if (pk[k] > m) m = pk[k]
        const h = Math.max(0.5, m * hh * Math.max(0.04, envelope(it, tl).g))
        g.fillRect(x, mid - h, 1, h * 2)
      }
      g.save(); g.beginPath(); g.rect(x0, a, x1 - x0, b - a); g.clip()
      const toX = (l: number): number => X(it.st + (l - it.ls) / it.rate)
      g.font = '600 11px system-ui, sans-serif'
      if (it.t.segments) {
        g.strokeStyle = C.mute; g.fillStyle = C.mute
        for (const sg of it.t.segments) {
          if (sg.start < it.ls) continue
          const sx = Math.round(toX(sg.start)) + 0.5
          g.globalAlpha = 0.5; g.beginPath(); g.moveTo(sx, a + 18); g.lineTo(sx, b); g.stroke(); g.globalAlpha = 1
          g.fillText(sg.label, sx + 3, b - 4)
        }
      }
      if (it.t.introEnd > it.ls) {
        const dx = Math.round(toX(it.t.introEnd)) + 0.5
        g.strokeStyle = C.ink; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(dx, a + 18); g.lineTo(dx, b); g.stroke(); g.setLineDash([])
        g.fillStyle = C.ink; g.fillText(tr('drop'), dx + 4, a + 30)
      }
      if (it.out) {
        const ox = Math.round(X(it.out.t0)) + 0.5
        g.strokeStyle = C.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(ox, a + 18); g.lineTo(ox, b); g.stroke(); g.lineWidth = 1
        g.fillStyle = C.ink; g.fillText(tr('mix out'), ox + 4, a + 30)
      }
      g.fillStyle = C.ink; g.font = '700 12px system-ui, sans-serif'
      g.fillText(`${i + 1}. ${it.t.name}`, Math.max(x0, 0) + 8, a + 14)
      g.restore()
    })
    g.fillStyle = C.ink; g.font = '600 11px system-ui, sans-serif'
    for (const it of lay.items) {
      const O = it.out
      if (!O) continue
      const x = X(O.t0)
      if (x > w) continue
      g.fillText(tname(O.type) + (O.type === 'corte' ? '' : ' · ' + trf('{n} bars', { n: O.bars })), Math.max(4, x + 4), lanes[0][1] + 15)
    }
    const px = Math.round(X(pos)) + 0.5
    if (px >= 0 && px <= w) { g.strokeStyle = C.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(px, 14); g.lineTo(px, H); g.stroke() }
  }, [lay, pos, w, z, v0])

  return (
    <div>
      <div style={{ display: 'flex', gap: 16, fontSize: 12, color: 'var(--text-muted)', marginBottom: 6, flexWrap: 'wrap' }}>
        <span><b style={{ color: 'var(--orange)' }}>■</b> {tr('Deck 1')}</span>
        <span><b style={{ color: 'var(--blue)' }}>■</b> {tr('Deck 2')}</span>
        <span>{tr('Dashed line: drop · Solid line: mix out · Light area: transition')}</span>
        <span style={{ flex: 1 }} />
        <span>{tr('Zoom')}</span>
        <input type="range" min={0} max={60} value={view.zoom > 0 ? Math.round(10 * Math.log2(view.zoom / Math.max(fit, 1e-3))) : 0}
          onChange={(e) => { const v = Number(e.target.value); setView({ start: v0, zoom: v === 0 ? 0 : fit * Math.pow(2, v / 10) }) }} />
      </div>
      <div ref={wrap} style={{ position: 'relative', height: 240, borderRadius: 8, border: '1px solid var(--border-mid)', background: 'var(--bg-secondary)', overflow: 'hidden' }}>
        <canvas ref={cv} style={{ width: '100%', height: 240, display: 'block', cursor: 'crosshair' }}
          onClick={(e) => { if (!lay.items.length) return; const r = e.currentTarget.getBoundingClientRect(); onSeek(Math.min(lay.total, v0 + (e.clientX - r.left) / z)) }}
          onWheel={(e) => { if (view.zoom > 0 && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) setView({ start: Math.max(0, v0 + (e.deltaX || e.deltaY) / z), zoom: view.zoom }) }} />
        {empty && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center', color: 'var(--text-muted)', padding: 20 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>{busy ?? tr('Drop your songs here')}</div>
              {!busy && <>
                <div style={{ fontSize: 13, marginBottom: 12 }}>{tr('MP3, WAV, FLAC or M4A. Tempo, key, energy, drop and mix-out point are measured on your PC.')}</div>
                <button className="btn btn-primary" onClick={onAdd}>{tr('Add songs…')}</button>
              </>}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------- the songs ---------- */
function Songs({ lay }: { lay: Layout }): React.ReactElement {
  const s = useDj()
  const tracks = orderedTracks(s)
  const [open, setOpen] = useState<number | null>(null)
  return (
    <section>
      <div style={h2}>{tr('Songs')}</div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr>{['#', tr('Song'), tr('BPM'), tr('Key'), tr('Energy'), tr('Drop'), tr('Mix out'), ''].map((h, i) =>
          <th key={i} style={{ ...th, textAlign: i === 1 || i === 3 ? 'left' : 'right' }}>{h}</th>)}</tr></thead>
        <tbody>
          {tracks.map((t, i) => {
            const it = lay.items[i]
            const pct = it ? (it.rate - 1) * 100 : 0
            const synced = s.sync && Math.abs(s.masterBpm / t.bpm - 1) <= 0.1
            return (<React.Fragment key={t.id}>
              <tr>
                <td style={tdn}>{i + 1}</td>
                <td style={td}>
                  <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, marginRight: 8, background: i % 2 ? 'var(--blue)' : 'var(--orange)' }} />
                  {t.name}
                  {t.src === 'allin1' && <span style={{ ...chip, marginLeft: 8 }} title={tr('Sections from an All-In-One analysis')}>{tr('AI')}</span>}
                  {t.src === 'beatthis' && <span style={{ ...chip, marginLeft: 8 }} title={tr('Beat grid from Beat This! (AI)')}>{tr('AI grid')}</span>}
                </td>
                <td style={tdn}>
                  <input type="number" step={0.01} min={60} max={200} defaultValue={t.bpm.toFixed(2)} key={`${t.id}-${t.bpm}`} style={{ ...num, width: 78 }}
                    title={tr('Wrong tempo (double or half)? Type the right one: the grid and the cut points are measured again.')}
                    onBlur={(e) => { const v = Number(e.target.value); if (v !== t.bpm) s.setBpm(t.id, v) }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {!s.sync ? tr('not matched') : !synced ? tr('too far from master') : Math.abs(pct) < 0.05 ? tr('in tempo') : `${pct > 0 ? '+' : ''}${pct.toFixed(1)} %`}
                  </div>
                </td>
                <td style={td}>{keyName(t)} <b>{t.key.cam}</b></td>
                <td style={tdn}>{t.energy}/10</td>
                <td style={tdn}>{mmss(t.introEnd)}</td>
                <td style={tdn}>{mmss(t.outStart)}</td>
                <td style={{ ...tdn, whiteSpace: 'nowrap' }}>
                  <button className="btn btn-ghost" style={{ ...mini, color: fxOn(t.fx) ? 'var(--accent-light)' : undefined }} title={tr('Effects of this song: EQ, filter, echo, reverb')} onClick={() => setOpen(open === t.id ? null : t.id)}>FX</button>
                  <button className="btn btn-ghost" style={{ ...mini, color: hasStems(t) ? 'var(--green)' : undefined }} disabled={!!t.stemJob || hasStems(t)}
                    title={hasStems(t) ? tr('Stems ready') : tr('Separate voice, drums, bass and the rest (Demucs, needs the AI engine) for stem transitions')}
                    onClick={() => void s.splitStems(t.id)}>{t.stemJob ?? (hasStems(t) ? tr('Stems ✓') : tr('Stems'))}</button>
                  <button className="btn btn-ghost" style={mini} disabled={i === 0} title={tr('Move up')} onClick={() => s.move(t.id, -1)}>▲</button>
                  <button className="btn btn-ghost" style={mini} disabled={i === tracks.length - 1} title={tr('Move down')} onClick={() => s.move(t.id, 1)}>▼</button>
                  <button className="btn btn-ghost" style={mini} title={tr('Remove')} onClick={() => s.remove(t.id)}>✕</button>
                </td>
              </tr>
              {open === t.id && <tr><td colSpan={8} style={{ ...td, background: 'var(--bg-secondary)' }}><FxPanel t={t} /></td></tr>}
            </React.Fragment>)
          })}
        </tbody>
      </table>
    </section>
  )
}

/* ---------- the transitions ---------- */
const COMPAT: Record<string, [string, string]> = {
  good: ['Good match', 'var(--green)'], ok: ['Acceptable', 'var(--yellow)'], risky: ['Risky', 'var(--red)'],
}

function Transitions({ lay, onHear }: { lay: Layout; onHear: (t: number) => void }): React.ReactElement {
  const s = useDj()
  const outs = lay.items.filter((it) => it.out)
  const order = lay.items.map((it) => it.t)
  return (
    <section>
      <div style={h2}>{tr('Transitions')}</div>
      {!outs.length && <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{tr('Transitions appear when there are at least two songs.')}</div>}
      {outs.map((it, i) => {
        const O = it.out!, k = transKey(O.a, O.b), tr_ = transOf(O.a, O.b), [cn, cc] = COMPAT[compat(O.a, O.b)]
        return (
          <div key={k} style={{ ...panel, marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <b style={{ color: 'var(--text-primary)' }}>{i + 1} → {i + 2}</b>
              <span style={{ ...chip, color: cc, borderColor: cc }}>{tr(cn)}</span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{trf('starts at {t}', { t: mmss(O.t0) })}</span>
              <span style={{ flex: 1 }} />
              <button className="btn btn-ghost" style={{ ...mini, color: isFavPair(O.a, O.b) ? 'var(--yellow)' : undefined }}
                title={tr('Favourite pair: Auto order keeps these two together, in every set')} onClick={() => s.toggleFav(O.a, O.b)}>{isFavPair(O.a, O.b) ? '★' : '☆'}</button>
            </div>
            <div style={{ fontWeight: 600, margin: '4px 0 2px', color: 'var(--text-primary)' }}>{O.a.name} → {O.b.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{tr_.why}</div>
            {O.wanted === 'stems' && O.type !== 'stems' && (
              <div style={{ fontSize: 12, color: 'var(--yellow)', marginTop: 4 }}>{tr('Stem transition: press Stems on both songs first. Until then it plays as a bass swap.')}</div>
            )}
            {betterNext(order, i, isFavPair).map((x) => (
              <div key={x.id} style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span>{trf('Fits better after this song: {name} ({key}, {bpm} BPM)', { name: x.name, key: x.key.cam, bpm: x.bpm.toFixed(1) })}</span>
                <button className="btn btn-ghost" style={mini} onClick={() => s.moveAfter(x.id, O.a.id)}>{tr('Put it next')}</button>
              </div>
            ))}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              <select value={tr_.type} style={sel} onChange={(e) => s.setTrans(k, { type: e.target.value as TransType })}>
                {TRANS_TYPES.map((tt) => <option key={tt} value={tt}>{tname(tt)}</option>)}
              </select>
              <select value={tr_.bars} style={sel} disabled={tr_.type === 'corte'} onChange={(e) => s.setTrans(k, { bars: Number(e.target.value) })}>
                {[4, 8, 16, 32].map((b) => <option key={b} value={b}>{trf('{n} bars', { n: b })}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              <button className="btn btn-ghost" onClick={() => s.shiftOut(O.a.id, -8)}>{tr('Mix out −8 bars')}</button>
              <button className="btn btn-ghost" onClick={() => s.shiftOut(O.a.id, 8)}>{tr('Mix out +8 bars')}</button>
              <button className="btn btn-ghost" onClick={() => onHear(O.t0)}>▶ {tr('Listen')}</button>
              <button className="btn btn-ghost" title={tr('Back to the suggestion')} onClick={() => s.resetPair(O.a.id, k)}>{tr('Reset')}</button>
            </div>
          </div>
        )
      })}
    </section>
  )
}

/* ---------- the song's own effects ---------- */
const fxOn = (f: DjFx): boolean => !!(f.low || f.mid || f.high || f.filter || f.echo || f.reverb)
const FX_ROWS: [keyof DjFx, string, number, number, number, (v: number) => string][] = [
  ['low', 'Low', -24, 6, 0.5, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`],
  ['mid', 'Mid', -24, 6, 0.5, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`],
  ['high', 'High', -24, 6, 0.5, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`],
  ['filter', 'Filter', -1, 1, 0.02, (v) => (Math.abs(v) < 0.01 ? tr('off') : v < 0 ? trf('low-pass {n} %', { n: Math.round(-v * 100) }) : trf('high-pass {n} %', { n: Math.round(v * 100) }))],
  ['echo', 'Echo', 0, 1, 0.02, (v) => `${Math.round(v * 100)} %`],
  ['reverb', 'Reverb', 0, 1, 0.02, (v) => `${Math.round(v * 100)} %`],
]

function FxPanel({ t }: { t: DjTrack }): React.ReactElement {
  const s = useDj()
  const [v, setV] = useState<DjFx>(t.fx)
  useEffect(() => setV(t.fx), [t.fx])
  const commit = (k: keyof DjFx, x: number): void => s.setFx(t.id, { [k]: x })
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '8px 18px', padding: '4px 2px' }}>
      {FX_ROWS.map(([k, label, min, max, step, show]) => (
        <label key={k} style={{ display: 'grid', gap: 2, fontSize: 12, color: 'var(--text-secondary)' }}>
          <span style={{ display: 'flex', justifyContent: 'space-between' }}><span>{tr(label)}</span><span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary)' }}>{show(v[k])}</span></span>
          <input type="range" min={min} max={max} step={step} value={v[k]}
            onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })}
            onPointerUp={(e) => commit(k, Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => commit(k, Number((e.target as HTMLInputElement).value))}
            onDoubleClick={() => { setV({ ...v, [k]: 0 }); commit(k, 0) }} />
        </label>
      ))}
      <div style={{ fontSize: 11, color: 'var(--text-muted)', alignSelf: 'end' }}>{tr('Double-click a slider to reset it. Echo is in time with the master tempo.')}</div>
    </div>
  )
}

const chip: React.CSSProperties = { fontSize: 11, padding: '2px 8px', borderRadius: 999, border: '1px solid var(--border-mid)', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }
const lbl: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }
const num: React.CSSProperties = { width: 72, padding: '4px 6px', borderRadius: 6, border: '1px solid var(--border-mid)', background: 'var(--bg-tertiary)', color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }
const sel: React.CSSProperties = { padding: '5px 8px', borderRadius: 6, border: '1px solid var(--border-mid)', background: 'var(--bg-tertiary)', color: 'var(--text-primary)', fontSize: 12 }
const h2: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.06em' }
const panel: React.CSSProperties = { background: 'var(--bg-secondary)', border: '1px solid var(--border-mid)', borderRadius: 8, padding: 12 }
const th: React.CSSProperties = { fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', padding: '6px', borderBottom: '1px solid var(--border-mid)' }
const td: React.CSSProperties = { padding: '6px', borderBottom: '1px solid var(--border)', color: 'var(--text-primary)' }
const tdn: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
const mini: React.CSSProperties = { padding: '2px 8px', minWidth: 28 }
