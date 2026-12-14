// probe/clickjob.mjs —— 精确点击岗位标题，观察跳转/弹层
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9999
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const CASES = [
  ['kuaishou', 'https://zhaopin.kuaishou.cn/recruit/e/#/official/trainee/?workLocationCode=domestic&positionCategoryCode=J0012&pageNum=1', 'Agent研发实习生'],
  ['netease', 'https://hr.163.com/job-list.html?workType=1', '游戏测试工程师'],
  ['xiaohongshu', 'https://job.xiaohongshu.com/campus/intern?positionName=&jobProjects=madang_trainee%2Cother_project&jobTypes=tech', '实习'],
]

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
    if (r.exceptionDetails) return 'ERR:' + r.exceptionDetails.text
    return r.result?.value
  }
}

const userDir = path.join(os.tmpdir(), 'cj-' + Date.now())
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--disable-gpu', '--hide-scrollbars', '--lang=zh-CN', 'about:blank',
], { detached: true, stdio: 'ignore' })
chrome.unref()

try {
  let ok = false
  for (let i = 0; i < 60; i++) {
    try { const v = await jget(`http://127.0.0.1:${PORT}/json/version`); if (v?.webSocketDebuggerUrl) { ok = true; break } } catch {}
    await sleep(300)
  }
  if (!ok) throw new Error('chrome not ready')

  for (const [key, url, needle] of CASES) {
    const target = await jget(`http://127.0.0.1:${PORT}/json/new?about:blank`, 'PUT')
    const cdp = new CDP(target.webSocketDebuggerUrl)
    await cdp.open()
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    try { await cdp.send('Page.navigate', { url }) } catch {}
    await sleep(7000)

    const before = await cdp.eval('location.href')
    const n1 = await cdp.eval(`(document.body.innerText.match(new RegExp(${JSON.stringify(needle)},'g'))||[]).length`)

    const clicked = await cdp.eval(`(function(){
      var needle = ${JSON.stringify(needle)};
      var els = document.querySelectorAll('div,span,a,p,h3,h4,td');
      var target = null;
      for (var el of els) {
        if (el.children.length > 2) continue;
        var t = (el.innerText||'').trim();
        if (t.indexOf(needle) === 0 && t.length < 60) { target = el; break; }
      }
      if (!target) return 'NOTFOUND';
      var n = target;
      for (var i=0;i<6 && n;i++) {
        if (getComputedStyle(n).cursor === 'pointer') { n.click(); return 'CLICKED:' + n.tagName + '.' + (n.className||'').toString().slice(0,40); }
        n = n.parentElement;
      }
      target.click();
      return 'CLICKED_TARGET';
    })()`)
    await sleep(3000)

    const after = await cdp.eval('location.href')
    const n2 = await cdp.eval(`(document.body.innerText.match(new RegExp(${JSON.stringify(needle)},'g'))||[]).length`)
    const text = await cdp.eval('document.body.innerText.replace(/\\s+/g," ").slice(0,200)')

    console.log(`\n── ${key} ──`)
    console.log('  点击结果:', String(clicked).slice(0, 90))
    console.log('  URL 变化:', before === after ? '无' : after.slice(0, 170))
    console.log('  正文出现次数:', n1, '→', n2)
    console.log('  文本:', String(text).slice(0, 150))

    cdp.ws.close()
    await jget(`http://127.0.0.1:${PORT}/json/close/${target.id}`)
  }
} catch (e) {
  console.error('FAIL', e.message)
} finally {
  try { process.kill(chrome.pid) } catch {}
}
