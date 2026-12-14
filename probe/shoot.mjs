// probe/shoot.mjs —— 用 CDP 精确控制移动端视口截图
// 用法: node probe/shoot.mjs <outputName> [clickSelector] [waitMs]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9444
const URL = 'file:///C:/Users/dell/Desktop/job/web/index.html'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const [, , outName = 'shot', clickArg = '-', waitMs = '900', evalJs = '', preloadFile = ''] = process.argv
// PowerShell 会把空字符串参数吞掉，用 '-' 当占位符
const clickSel = clickArg === '-' ? '' : clickArg

async function jget(u, method = 'GET') {
  const r = await fetch(u, { method })
  const t = await r.text()
  try { return JSON.parse(t) } catch { return t }
}

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map() }
  async open() {
    this.ws = new WebSocket(this.url)
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('ws fail')) })
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data)
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id); this.pending.delete(m.id)
        m.error ? p.rej(new Error(m.error.message)) : p.res(m.result)
      }
    }
  }
  send(method, params = {}) {
    const i = ++this.id
    return new Promise((res, rej) => {
      this.pending.set(i, { res, rej })
      this.ws.send(JSON.stringify({ id: i, method, params }))
      setTimeout(() => { if (this.pending.has(i)) { this.pending.delete(i); rej(new Error('timeout ' + method)) } }, 25000)
    })
  }
}

const userDir = path.join(os.tmpdir(), 'shot-' + Date.now())
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--allow-file-access-from-files', '--force-device-scale-factor=1',
  'about:blank',
], { detached: true, stdio: 'ignore' })
chrome.unref()

try {
  let ver = null
  for (let i = 0; i < 60; i++) {
    try { ver = await jget(`http://127.0.0.1:${PORT}/json/version`); if (ver?.webSocketDebuggerUrl) break } catch {}
    await sleep(300)
  }
  if (!ver) throw new Error('chrome not ready')

  const target = await jget(`http://127.0.0.1:${PORT}/json/new?about:blank`, 'PUT')
  const cdp = new CDP(target.webSocketDebuggerUrl)
  await cdp.open()

  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  if (preloadFile && fs.existsSync(preloadFile)) {
    const src = fs.readFileSync(preloadFile, 'utf8')
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: src })
  }
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
  })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true })

  await cdp.send('Page.navigate', { url: URL })
  await sleep(2200)

  if (clickSel) {
    await cdp.send('Runtime.evaluate', {
      expression: `(function(){var el=document.querySelector(${JSON.stringify(clickSel)}); if(!el) return 'NOTFOUND'; el.click(); return 'OK';})()`,
      returnByValue: true,
    })
    await sleep(Number(waitMs))
  }
  if (evalJs) {
    await cdp.send('Runtime.evaluate', { expression: evalJs, returnByValue: true })
    await sleep(600)
  }

  const info = await cdp.send('Runtime.evaluate', {
    expression: `JSON.stringify({w: innerWidth, h: innerHeight, cards: document.querySelectorAll('.job-card').length, title: document.querySelector('.brand__sub') ? document.querySelector('.brand__sub').textContent : ''})`,
    returnByValue: true,
  })
  console.log('page info:', info.result.value)

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  fs.mkdirSync('probe/shots', { recursive: true })
  const file = path.resolve('probe/shots', outName + '.png')
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'))
  console.log('saved:', file)

  cdp.ws.close()
  await jget(`http://127.0.0.1:${PORT}/json/close/${target.id}`)
} catch (e) {
  console.error('FAIL', e.message)
  process.exitCode = 1
} finally {
  try { process.kill(chrome.pid) } catch {}
}
