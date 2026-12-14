// probe/testrefresh.mjs —— 验证刷新按钮在 http / file 两种环境下的行为
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9222
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const TARGETS = [
  ['http', 'http://127.0.0.1:8080/index.html'],
  ['file', 'file:///C:/Users/dell/Desktop/job/web/index.html'],
]

async function jget(u, m = 'GET') {
  const r = await fetch(u, { method: m })
  const t = await r.text()
  try { return JSON.parse(t) } catch { return t }
}
class CDP {
  constructor(u) { this.u = u; this.i = 0; this.p = new Map() }
  async open() {
    this.w = new WebSocket(this.u)
    await new Promise((a, b) => { this.w.onopen = a; this.w.onerror = () => b(new Error('ws')) })
    this.w.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.id && this.p.has(m.id)) { const q = this.p.get(m.id); this.p.delete(m.id); m.error ? q.rej(new Error(m.error.message)) : q.res(m.result) }
    }
  }
  send(method, params = {}) {
    const i = ++this.i
    return new Promise((res, rej) => {
      this.p.set(i, { res, rej })
      this.w.send(JSON.stringify({ id: i, method, params }))
      setTimeout(() => { if (this.p.has(i)) { this.p.delete(i); rej(new Error('t')) } }, 30000)
    })
  }
  async ev(e) {
    const r = await this.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })
    return r.result?.value
  }
}

const dir = path.join(os.tmpdir(), 'rf-' + Date.now())
const ch = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`,
  '--no-first-run', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', 'about:blank'],
  { detached: true, stdio: 'ignore' })
ch.unref()

try {
  let ok = false
  for (let i = 0; i < 60; i++) {
    try { const v = await jget(`http://127.0.0.1:${PORT}/json/version`); if (v?.webSocketDebuggerUrl) { ok = true; break } } catch {}
    await sleep(300)
  }
  if (!ok) throw new Error('chrome not ready')

  for (const [label, url] of TARGETS) {
    const t = await jget(`http://127.0.0.1:${PORT}/json/new?about:blank`, 'PUT')
    const c = new CDP(t.webSocketDebuggerUrl)
    await c.open()
    await c.send('Page.enable')
    await c.send('Runtime.enable')
    await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
    try { await c.send('Page.navigate', { url }) } catch {}
    await sleep(2500)

    const before = await c.ev("document.querySelector('.brand__sub').textContent")
    const t0 = Date.now()
    await c.ev("document.getElementById('btnRefresh').click()")
    // 真实采集可能要 20~30 秒，轮询等它转完
    for (let i = 0; i < 60; i++) {
      await sleep(1000)
      const spinning = await c.ev("document.getElementById('btnRefresh').classList.contains('is-spinning')")
      if (!spinning) break
    }
    const spent = Math.round((Date.now() - t0) / 1000)
    const toast = await c.ev("(document.getElementById('toast').textContent||'').trim()")
    const after = await c.ev("document.querySelector('.brand__sub').textContent")
    const spinning = await c.ev("document.getElementById('btnRefresh').classList.contains('is-spinning')")

    console.log(`── ${label} ──`)
    console.log('  刷新前:', before)
    console.log('  刷新后:', after)
    console.log('  toast :', toast)
    console.log('  耗时  :', spent + 's')
    console.log('  动画已停:', !spinning)

    c.w.close()
    await jget(`http://127.0.0.1:${PORT}/json/close/${t.id}`)
  }
} catch (e) {
  console.error('FAIL', e.message)
} finally {
  try { process.kill(ch.pid) } catch {}
}
