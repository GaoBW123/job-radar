// probe/checkurl.mjs —— 用真浏览器打开详情页，确认链接对得上岗位
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9666
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function jget(u, m = 'GET') {
  const r = await fetch(u, { method: m })
  const t = await r.text()
  try { return JSON.parse(t) } catch { return t }
}

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.p = new Map() }
  async open() {
    this.ws = new WebSocket(this.url)
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('ws')) })
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.id && this.p.has(m.id)) { const q = this.p.get(m.id); this.p.delete(m.id); m.error ? q.rej(new Error(m.error.message)) : q.res(m.result) }
    }
  }
  send(method, params = {}) {
    const i = ++this.id
    return new Promise((res, rej) => {
      this.p.set(i, { res, rej })
      this.ws.send(JSON.stringify({ id: i, method, params }))
      setTimeout(() => { if (this.p.has(i)) { this.p.delete(i); rej(new Error('timeout ' + method)) } }, 40000)
    })
  }
}

const jobs = JSON.parse(fs.readFileSync('data/jobs.json', 'utf8'))
const seen = new Set()
const picks = []
for (const j of jobs) if (!seen.has(j.companyId)) { seen.add(j.companyId); picks.push(j) }

const userDir = path.join(os.tmpdir(), 'chk-' + Date.now())
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--lang=zh-CN', 'about:blank',
], { detached: true, stdio: 'ignore' })
chrome.unref()

try {
  let ok = false
  for (let i = 0; i < 60; i++) {
    try { const v = await jget(`http://127.0.0.1:${PORT}/json/version`); if (v?.webSocketDebuggerUrl) { ok = true; break } } catch {}
    await sleep(300)
  }
  if (!ok) throw new Error('chrome not ready')

  for (const job of picks) {
    const target = await jget(`http://127.0.0.1:${PORT}/json/new?about:blank`, 'PUT')
    const cdp = new CDP(target.webSocketDebuggerUrl)
    await cdp.open()
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
    try { await cdp.send('Page.navigate', { url: job.url }) } catch {}
    await sleep(10000)

    let text = ''
    try {
      const r = await cdp.send('Runtime.evaluate', { expression: 'document.body.innerText.slice(0,4000)', returnByValue: true })
      text = r.result.value || ''
    } catch {}
    const probe = job.title.slice(0, 8).replace(/\s/g, '')
    let hit = text.replace(/\s/g, '').includes(probe)
    if (!hit) {
      // 再等一会，有些 SPA 详情页首屏是骨架
      await sleep(6000)
      try {
        const r = await cdp.send('Runtime.evaluate', { expression: 'document.body.innerText.slice(0,4000)', returnByValue: true })
        text = r.result.value || text
      } catch {}
      hit = text.replace(/\s/g, '').includes(probe)
    }
    console.log(`${job.companyId.padEnd(12)} ${hit ? '✅ 命中' : '❌ 未命中'}  ${job.title.slice(0, 26)}  |  ${job.url.slice(0, 88)}`)
    if (!hit) console.log('    页面文本开头:', text.replace(/\s+/g, ' ').slice(0, 160))

    cdp.ws.close()
    await jget(`http://127.0.0.1:${PORT}/json/close/${target.id}`)
  }
} catch (e) {
  console.error('FAIL', e.message)
} finally {
  try { process.kill(chrome.pid) } catch {}
}
