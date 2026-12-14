// probe/finddetail.mjs —— 打开列表页，点第一个岗位，看真实详情地址
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9777
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const PAGES = {
  kuaishou: 'https://zhaopin.kuaishou.cn/recruit/e/#/official/trainee/?workLocationCode=domestic&positionCategoryCode=J0012&pageNum=1',
  xiaohongshu: 'https://job.xiaohongshu.com/campus/intern?positionName=&jobProjects=madang_trainee%2Cother_project&jobTypes=tech',
  netease: 'https://hr.163.com/job-list.html?workType=1',
  bilibili: 'https://jobs.bilibili.com/campus/positions?code=13,01&practiceTypes=1&type=0',
}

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
    return r.result?.value
  }
}

const userDir = path.join(os.tmpdir(), 'fd-' + Date.now())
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

  for (const [key, url] of Object.entries(PAGES)) {
    const target = await jget(`http://127.0.0.1:${PORT}/json/new?about:blank`, 'PUT')
    const cdp = new CDP(target.webSocketDebuggerUrl)
    await cdp.open()
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    try { await cdp.send('Page.navigate', { url }) } catch {}
    await sleep(6000)

    const before = await cdp.eval('location.href')

    // 找出像岗位卡片的元素，点第一个
    const clicked = await cdp.eval(`(function(){
      var sels = ['[class*="position-item"]','[class*="job-item"]','[class*="positionItem"]','[class*="jobItem"]','[class*="list"] li','[class*="card"]','[class*="position"]','[class*="job"]'];
      for (var s of sels) {
        var els = document.querySelectorAll(s);
        for (var el of els) {
          var t = (el.innerText||'').trim();
          if (t.length > 8 && t.length < 400) {
            el.scrollIntoView({block:'center'});
            el.click();
            return s + ' :: ' + t.slice(0,40).replace(/\\n/g,' ');
          }
        }
      }
      return 'NOTFOUND';
    })()`)
    await sleep(2500)
    const after = await cdp.eval('location.href')
    const text = await cdp.eval('document.body.innerText.replace(/\\s+/g," ").slice(0,140)')

    console.log(`\n── ${key} ──`)
    console.log('  点击: ' + String(clicked).slice(0, 80))
    console.log('  前: ' + String(before).slice(0, 130))
    console.log('  后: ' + String(after).slice(0, 160))
    console.log('  文本: ' + String(text).slice(0, 140))

    cdp.ws.close()
    await jget(`http://127.0.0.1:${PORT}/json/close/${target.id}`)
  }
} catch (e) {
  console.error('FAIL', e.message)
} finally {
  try { process.kill(chrome.pid) } catch {}
}
