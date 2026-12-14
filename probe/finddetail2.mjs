// probe/finddetail2.mjs —— 从 DOM 里找详情跳转方式，并逐个试地址
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9888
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
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) return 'ERR: ' + r.exceptionDetails.text
    return r.result?.value
  }
}

const LISTS = {
  kuaishou: 'https://zhaopin.kuaishou.cn/recruit/e/#/official/trainee/?workLocationCode=domestic&positionCategoryCode=J0012&pageNum=1',
  netease: 'https://hr.163.com/job-list.html?workType=1',
  xiaohongshu: 'https://job.xiaohongshu.com/campus/intern?positionName=&jobProjects=madang_trainee%2Cother_project&jobTypes=tech',
}

const userDir = path.join(os.tmpdir(), 'fd2-' + Date.now())
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--disable-gpu', '--hide-scrollbars', '--lang=zh-CN', '--window-size=1440,900', 'about:blank',
], { detached: true, stdio: 'ignore' })
chrome.unref()

try {
  let ok = false
  for (let i = 0; i < 60; i++) {
    try { const v = await jget(`http://127.0.0.1:${PORT}/json/version`); if (v?.webSocketDebuggerUrl) { ok = true; break } } catch {}
    await sleep(300)
  }
  if (!ok) throw new Error('chrome not ready')

  for (const [key, url] of Object.entries(LISTS)) {
    const target = await jget(`http://127.0.0.1:${PORT}/json/new?about:blank`, 'PUT')
    const cdp = new CDP(target.webSocketDebuggerUrl)
    await cdp.open()
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    try { await cdp.send('Page.navigate', { url }) } catch {}
    await sleep(6500)

    const info = await cdp.eval(`(function(){
      // 找到包含「实习」的最深卡片节点，往上取 3 层看属性
      var all = document.querySelectorAll('div,li,a,tr');
      var best = null;
      for (var el of all) {
        var t = el.innerText || '';
        if (t.length > 10 && t.length < 300 && /实习/.test(t)) { best = el; break; }
      }
      if (!best) return { found:false, hrefs:[], anchors: [] };
      var chain = [];
      var n = best;
      for (var i=0; i<4 && n; i++) { chain.push(n.tagName + '.' + (n.className||'').toString().slice(0,60)); n = n.parentElement; }
      var anchors = Array.from(best.querySelectorAll('a')).slice(0,3).map(a=>a.getAttribute('href'));
      return { found:true, chain, html: best.outerHTML.slice(0,300), anchors };
    })()`)
    console.log(`\n── ${key} ──`)
    console.log(JSON.stringify(info, null, 1).slice(0, 900))

    cdp.ws.close()
    await jget(`http://127.0.0.1:${PORT}/json/close/${target.id}`)
  }
} catch (e) {
  console.error('FAIL', e.message)
} finally {
  try { process.kill(chrome.pid) } catch {}
}
