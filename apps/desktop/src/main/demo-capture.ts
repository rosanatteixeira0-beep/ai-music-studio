// The app demo (AI chat / MCP "app_demo"): the page records its own window while it shows every function.
// getDisplayMedia() in the page is answered here with the app's own frame (no picker) and, on Windows, the sound
// the computer plays (loopback). Only while the page has asked for it (demo:capture-arm), so no other page or
// script can record the screen this way.
import { app, ipcMain, session } from 'electron'
import { execFile } from 'child_process'
import { mkdirSync, writeFileSync, unlinkSync } from 'fs'
import { join } from 'path'

let armedUntil = 0

export function registerDemoCapture(): void {
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    if (Date.now() > armedUntil || !request.frame) { callback({}); return }
    armedUntil = 0
    callback({ video: request.frame, audio: process.platform === 'win32' ? 'loopback' : undefined })
  })

  ipcMain.handle('demo:capture-arm', () => { armedUntil = Date.now() + 10000; return true })

  // the finished recording: into the Videos folder, as MP4 when ffmpeg is there (WebM otherwise)
  ipcMain.handle('demo:save', async (_, bytes: Uint8Array): Promise<{ path: string; mp4: boolean }> => {
    const dir = join(app.getPath('videos'), 'Estúdio DJ José Silva')
    mkdirSync(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
    const webm = join(dir, `demo-${stamp}.webm`)
    writeFileSync(webm, Buffer.from(bytes))
    const mp4 = join(dir, `demo-${stamp}.mp4`)
    const ok = await new Promise<boolean>((resolve) => {
      execFile('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', mp4], { windowsHide: true }, (err) => resolve(!err))
    })
    if (ok) { try { unlinkSync(webm) } catch { /* keep it */ } return { path: mp4, mp4: true } }
    return { path: webm, mp4: false }
  })
}
