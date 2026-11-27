// The caption of the app demo (lib/demo.ts): what the page on screen does, in the recording too. Esc stops the demo.
import React, { useEffect } from 'react'
import { useDemo, stopDemo } from '../../lib/demo'
import { tr, trf } from '../../i18n/tr'

export function DemoOverlay(): React.ReactElement | null {
  const caption = useDemo((s) => s.caption)
  const running = useDemo((s) => s.running)
  useEffect(() => {
    if (!running) return
    const k = (e: KeyboardEvent): void => { if (e.key === 'Escape') stopDemo() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [running])
  if (!caption) return null
  return (
    <div style={{ position: 'fixed', left: '50%', bottom: 48, transform: 'translateX(-50%)', zIndex: 9999, pointerEvents: 'none',
      width: 'min(860px, calc(100vw - 80px))', background: 'rgba(12,12,16,0.92)', border: '1px solid var(--accent)', borderRadius: 14,
      padding: '16px 22px', boxShadow: '0 12px 40px rgba(0,0,0,0.45)', color: '#fff' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
        <div style={{ fontSize: 24, fontWeight: 800 }}>{caption.title}</div>
        <div style={{ flex: 1 }} />
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', fontVariantNumeric: 'tabular-nums' }}>{trf('{i} of {n}', { i: caption.step, n: caption.steps })} · {tr('Esc stops')}</div>
      </div>
      <div style={{ fontSize: 16, lineHeight: 1.45, marginTop: 6, color: 'rgba(255,255,255,0.9)' }}>{caption.text}</div>
      <div style={{ height: 3, background: 'rgba(255,255,255,0.12)', borderRadius: 2, marginTop: 12 }}>
        <div style={{ height: 3, width: `${(caption.step / caption.steps) * 100}%`, background: 'var(--accent)', borderRadius: 2, transition: 'width 0.4s' }} />
      </div>
    </div>
  )
}
