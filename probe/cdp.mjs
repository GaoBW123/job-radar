// probe/cdp.mjs —— 用 Headless Chrome 的 DevTools 协议真实捕获招聘站的 XHR/Fetch
// 用法: node probe/cdp.mjs meituan netease ...
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const OUT = path.resolve('probe/out')
fs.mkdirSync(OUT, { recursive: true })

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9333
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export const SITES = {
  meituan:     { name: '美团',     url: 'https://zhaopin.meituan.com/web/home', scroll: 3 },
  netease:     { name: '网易',     url: 'https://hr.163.com/positionList.html', scroll: 3 },
  bilibili:    { name: '哔哩哔哩', url: 'https://jobs.bilibili.com/social/positions', scroll: 3 },
  kuaishou:    { name: '快手',     url: 'https://zhaopin.kuaishou.cn/recruit/e/#/official/social/', scroll: 3 },
  baidu:       { name: '百度',     url: 'https://talent.baidu.com/jobs/social-list', scroll: 3 },
  alibaba:     { name: '阿里巴巴', url: 'https://talent.alibaba.com/off-campus/position-list', scroll: 3 },
  xiaohongshu: { name: '小红书',   url: 'https://job.xiaohongshu.com/social/position', scroll: 3 },
  ant:         { name: '蚂蚁',     url: 'https://talent.antgroup.com/off-campus-position', scroll: 3 },
  didi:        { name: '滴滴',     url: 'https://jobs.didiglobal.com/#/job-list', scroll: 3 },
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function httpJson(url, method = 'GET') {
  const r = await fetch(url, { method })
  const t = await r.text()
  try { return JSON.parse(t) } catch { return t }
}

async function waitChrome(timeoutMs = 25000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try {
      const v = await httpJson(`http://127.0.0.1:${PORT}/json/version`)
      if (v && v.webSocketDebuggerUrl) return v
    } catch {}
    await sleep(300)
  }
  throw new Error('chrome devtools not ready')
}

class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.handlers = new Map() }
  async open() {
    this.ws = new WebSocket(this.wsUrl)
    await new Promise((res, rej) => {
      this.ws.onopen = res
      this.ws.onerror = (e) => rej(new Error('ws error'))
    })
    this.ws.onmessage = (ev) => {
      let msg
      try { msg = JSON.parse(ev.data) } catch { return }
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result)
      } else if (msg.method) {
        const hs = this.handlers.get(msg.method)
        if (hs) for (const h of hs) { try { h(msg.params) } catch {} }
      }
    }
  }
  send(method, params = {}) {
    const i = ++this.id
    return new Promise((res, rej) => {
      this.pending.set(i, { res, rej })
      this.ws.send(JSON.stringify({ id: i, method, params }))
      setTimeout(() => { if (this.pending.has(i)) { this.pending.delete(i); rej(new Error('cdp timeout ' + method)) } }, 30000)
    })
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, [])
    this.handlers.get(method).push(fn)
  }
  close() { try { this.ws.close() } catch {} }
}

const CANDIDATE = /(\/api\/|\/job|\/position|\/recruit|\/search|\/list|\/query|\/post|campus|social|career)/i
const STATIC = /\.(js|css|png|jpg|jpeg|gif|svg|woff2?|ttf|map|ico|webp)(\?|$)/i

export async function captureSite(key, cfg) {
  const target = await httpJson(`http://127.0.0.1:${PORT}/json/new?about:blank`, 'PUT')
  if (!target.webSocketDebuggerUrl) throw new Error('no target ws')
  const cdp = new CDP(target.webSocketDebuggerUrl)
  await cdp.open()

  const reqs = new Map()   // requestId -> record
  const bodies = new Map()

  cdp.on('Network.requestWillBeSent', (p) => {
    const type = p.type
    if (type !== 'XHR' && type !== 'Fetch' && type !== 'Document') return
    if (STATIC.test(p.request.url)) return
    reqs.set(p.requestId, {
      id: p.requestId,
      method: p.request.method,
      url: p.request.url,
      type,
      postData: p.request.postData ?? null,
      headers: p.request.headers,
      status: null,
      mime: null,
      bodyPreview: null,
      initiator: p.initiator?.stack?.callFrames?.[0]?.url ?? null,
    })
  })
  cdp.on('Network.responseReceived', (p) => {
    const r = reqs.get(p.requestId)
    if (!r) return
    r.status = p.response.status
    r.mime = p.response.mimeType
  })
  cdp.on('Network.loadingFinished', async (p) => {
    const r = reqs.get(p.requestId)
    if (!r) return
    if (!CANDIDATE.test(r.url) || r.status !== 200) return
    try {
      const b = await cdp.send('Network.getResponseBody', { requestId: p.requestId })
      let text = b.base64Encoded ? Buffer.from(b.body, 'base64').toString('utf8') : b.body
      if (text.length > 400_000) text = text.slice(0, 400_000)
      r.bodyPreview = text
    } catch {}
  })

  await cdp.send('Network.enable', { maxTotalBufferSize: 30_000_000, maxResourceBufferSize: 8_000_000 })
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Network.setUserAgentOverride', { userAgent: UA })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

  await cdp.send('Page.navigate', { url: cfg.url })
  await sleep(6000)

  for (let i = 0; i < (cfg.scroll ?? 2); i++) {
    await cdp.send('Runtime.evaluate', {
      expression: `window.scrollTo(0, document.body.scrollHeight * ${(i + 1) / (cfg.scroll ?? 2)}); 'ok'`,
    })
    await sleep(2500)
  }
  await sleep(2500)

  const list = [...reqs.values()]
  const interesting = list.filter((r) => CANDIDATE.test(r.url) && !STATIC.test(r.url))
  const result = {
    key, name: cfg.name, url: cfg.url, capturedAt: new Date().toISOString(),
    total: list.length,
    requests: interesting.map((r) => ({
      method: r.method, url: r.url, status: r.status, mime: r.mime,
      postData: r.postData, initiator: r.initiator,
      bodySample: r.bodyPreview ? r.bodyPreview.slice(0, 1500) : null,
    })),
  }
  fs.writeFileSync(path.join(OUT, `cdp-${key}.json`), JSON.stringify(result, null, 2))

  console.log(`\n===== ${key} ${cfg.name} | XHR总计 ${list.length} | 疑似接口 ${interesting.length} =====`)
  for (const r of interesting.slice(0, 25)) {
    console.log(`  [${r.method}] ${r.status ?? '-'} ${r.url.slice(0, 140)}`)
  }

  cdp.close()
  await httpJson(`http://127.0.0.1:${PORT}/json/close/${target.id}`)
  return result
}

async function main() {
  const keys = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SITES)
  const userDir = path.join(os.tmpdir(), `cdp-profile-${Date.now()}`)
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--disable-blink-features=AutomationControlled', '--lang=zh-CN',
    '--window-size=1440,900', 'about:blank',
  ], { detached: true, stdio: 'ignore' })
  chrome.unref()

  try {
    await waitChrome()
    for (const k of keys) {
      if (!SITES[k]) { console.log('skip', k); continue }
      try { await captureSite(k, SITES[k]) } catch (e) { console.log(`[FAIL] ${k}: ${e.message}`) }
    }
  } finally {
    try { process.kill(chrome.pid) } catch {}
  }
}

main()
