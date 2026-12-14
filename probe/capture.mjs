// probe/capture.mjs —— 打开指定页面，抓取真实 XHR/Fetch 请求与响应
// 用法: node probe/capture.mjs [key...]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9555
const OUT = path.resolve('probe/out')

export const PAGES = {
  netease: {
    name: '网易',
    url: 'https://hr.163.com/job-list.html?workType=1',
  },
  bilibili: {
    name: 'B站',
    url: 'https://jobs.bilibili.com/campus/positions?code=13,01&practiceTypes=1&type=0',
  },
  meituan: {
    name: '美团',
    url: 'https://zhaopin.meituan.com/web/position?hiringType=4_6&jfJgList=11001_1100109',
  },
  baidu: {
    name: '百度',
    url: 'https://talent.baidu.com/jobs/list?recruitType=INTERN',
  },
  alibaba: {
    name: '阿里',
    url: 'https://campus-talent.alibaba.com/campus/position?batchId=100000560002&filterParams=%7B%22category%22%3A%5B%2211%22%2C%2228%22%2C%2227%22%5D%7D',
  },
  xiaohongshu: {
    name: '小红书',
    url: 'https://job.xiaohongshu.com/campus/intern?positionName=&jobProjects=madang_trainee%2Cother_project&jobTypes=tech',
  },
  kuaishou: {
    name: '快手',
    url: 'https://zhaopin.kuaishou.cn/recruit/e/#/official/trainee/?workLocationCode=domestic&positionCategoryCode=J0012&pageNum=1',
  },
  ksdetail: {
    name: '快手详情',
    url: 'https://zhaopin.kuaishou.cn/recruit/e/#/official/trainee/job-info/33723',
  },
  xhsdetail: {
    name: '小红书详情',
    url: 'https://job.xiaohongshu.com/campus/intern?positionId=21170',
  },
  ncdetail: {
    name: '网易详情',
    url: 'https://hr.163.com/job-detail.html?id=80461&lang=zh',
  },
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const STATIC = /\.(js|css|png|jpg|jpeg|gif|svg|woff2?|ttf|map|ico|webp)(\?|$)/i
const CAND = /(\/api\/|\/position|\/job|\/recruit|\/search|\/list|\/query|\/post|campus|social|trainee|intern)/i
// 埋点、A/B、闲聊机器人之类的噪音，不记录
const NOISE = /log-sdk|ksapisrv|\/rest\/wd\/|fc\.alibaba|_gw\/|\.jsonp|tracert|radar|\/user\/getUser|assistant/i

async function jget(u, m = 'GET') {
  const r = await fetch(u, { method: m })
  const t = await r.text()
  try { return JSON.parse(t) } catch { return t }
}

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.handlers = new Map() }
  async open() {
    this.ws = new WebSocket(this.url)
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('ws fail')) })
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data)
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id); this.pending.delete(m.id)
        m.error ? p.rej(new Error(m.error.message)) : p.res(m.result)
      } else if (m.method) {
        const hs = this.handlers.get(m.method)
        if (hs) for (const h of hs) { try { h(m.params) } catch {} }
      }
    }
  }
  on(ev, fn) { if (!this.handlers.has(ev)) this.handlers.set(ev, []); this.handlers.get(ev).push(fn) }
  send(method, params = {}) {
    const i = ++this.id
    return new Promise((res, rej) => {
      this.pending.set(i, { res, rej })
      this.ws.send(JSON.stringify({ id: i, method, params }))
      setTimeout(() => { if (this.pending.has(i)) { this.pending.delete(i); rej(new Error('timeout ' + method)) } }, 30000)
    })
  }
}

async function capture(key, cfg) {
  const target = await jget(`http://127.0.0.1:${PORT}/json/new?about:blank`, 'PUT')
  const cdp = new CDP(target.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Network.enable', { maxTotalBufferSize: 40_000_000, maxResourceBufferSize: 10_000_000 })
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')

  const reqs = new Map()
  cdp.on('Network.requestWillBeSent', (p) => {
    if (p.type !== 'XHR' && p.type !== 'Fetch') return
    if (STATIC.test(p.request.url) || NOISE.test(p.request.url)) return
    reqs.set(p.requestId, {
      method: p.request.method,
      url: p.request.url,
      postData: p.request.postData ?? null,
      headers: p.request.headers,
      status: null,
      mime: null,
      body: null,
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
    if (!r || !CAND.test(r.url) || r.status !== 200) return
    try {
      const b = await cdp.send('Network.getResponseBody', { requestId: p.requestId })
      const txt = b.base64Encoded ? Buffer.from(b.body, 'base64').toString('utf8') : b.body
      r.body = txt.slice(0, 3000)
      r.bodyLen = txt.length
    } catch {}
  })

  try {
    await cdp.send('Page.navigate', { url: cfg.url })
  } catch (e) {
    // 部分 SPA 会一直挂着加载状态，导航超时不代表页面没起来，继续等
    console.log(`  (navigate slow: ${e.message})`)
  }
  await sleep(6500)
  for (let i = 1; i <= 2; i++) {
    await cdp.send('Runtime.evaluate', { expression: `window.scrollTo(0, document.body.scrollHeight*${i / 2}); 'ok'` })
    await sleep(2500)
  }
  await sleep(1500)

  const list = [...reqs.values()].filter((r) => CAND.test(r.url))
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, `cap-${key}.json`), JSON.stringify({ key, name: cfg.name, url: cfg.url, requests: list }, null, 2))

  console.log(`\n══════ ${key} ${cfg.name} ══════`)
  console.log(`  页面: ${cfg.url.slice(0, 110)}`)
  for (const r of list.slice(0, 8)) {
    const pd = r.postData ? r.postData.replace(/\s+/g, ' ').slice(0, 260) : ''
    console.log(`  [${r.method}] ${r.status} ${r.url.slice(0, 150)}`)
    if (pd) console.log(`       body: ${pd}`)
    if (r.body) console.log(`       resp(${r.bodyLen}): ${r.body.replace(/\s+/g, ' ').slice(0, 220)}`)
  }

  cdp.ws.close()
  await jget(`http://127.0.0.1:${PORT}/json/close/${target.id}`)
}

const userDir = path.join(os.tmpdir(), 'cap-' + Date.now())
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--lang=zh-CN', 'about:blank',
], { detached: true, stdio: 'ignore' })
chrome.unref()

try {
  let ok = false
  for (let i = 0; i < 60; i++) {
    try { const v = await jget(`http://127.0.0.1:${PORT}/json/version`); if (v?.webSocketDebuggerUrl) { ok = true; break } } catch {}
    await sleep(300)
  }
  if (!ok) throw new Error('chrome not ready')
  const keys = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PAGES)
  for (const k of keys) {
    if (!PAGES[k]) { console.log('unknown', k); continue }
    try { await capture(k, PAGES[k]) } catch (e) { console.log(`FAIL ${k}: ${e.message}`) }
  }
} finally {
  try { process.kill(chrome.pid) } catch {}
}
