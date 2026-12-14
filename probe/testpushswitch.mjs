// probe/testpushswitch.mjs —— 用假的 GitHub API 验证「推送开关」UI 与逻辑
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9144
const URL = 'file:///C:/Users/dell/Desktop/job/web/index.html'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const FAKE = `
window.__FAKE_VAR__ = null;
(function () {
  var orig = window.fetch;
  window.fetch = function (url, opts) {
    var u = String(url);
    if (u.indexOf('api.github.com') >= 0 && u.indexOf('/actions/variables') >= 0) {
      opts = opts || {};
      var m = (opts.method || 'GET').toUpperCase();
      if (m === 'GET') {
        if (window.__FAKE_VAR__ === null) {
          return Promise.resolve(new Response('{"message":"Not Found"}', { status: 404, headers: { 'Content-Type': 'application/json' } }));
        }
        return Promise.resolve(new Response(JSON.stringify({ name: 'PUSH_ENABLED', value: window.__FAKE_VAR__ }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      if (m === 'POST' || m === 'PATCH') {
        try { window.__FAKE_VAR__ = JSON.parse(opts.body || '{}').value; } catch (e) {}
        return m === 'POST'
          ? Promise.resolve(new Response('{}', { status: 201, headers: { 'Content-Type': 'application/json' } }))
          : Promise.resolve(new Response(null, { status: 204 }));
      }
    }
    return orig.apply(window, arguments);
  };
})();
`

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
      setTimeout(() => { if (this.p.has(i)) { this.p.delete(i); rej(new Error('timeout')) } }, 20000)
    })
  }
  async ev(e) {
    const r = await this.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })
    return r.result?.value
  }
}

const dir = path.join(os.tmpdir(), 'ps-' + Date.now())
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

  const t = await jget(`http://127.0.0.1:${PORT}/json/new?about:blank`, 'PUT')
  const c = new CDP(t.webSocketDebuggerUrl)
  await c.open()
  await c.send('Page.enable')
  await c.send('Runtime.enable')
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE })
  await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  try { await c.send('Page.navigate', { url: URL }) } catch {}
  await sleep(2500)

  await c.ev("document.querySelector('.tab[data-tab=\"mine\"]').click()")
  await sleep(900)

  const s1 = await c.ev("(function(){var b=document.getElementById('pushSwitch');return b?{cls:b.className,dis:b.disabled,title:b.title}:null})()")
  console.log('初始状态:', JSON.stringify(s1), '（变量不存在 = 默认开启）')

  await c.ev("document.getElementById('pushSwitch').click()")
  await sleep(900)
  const s2 = await c.ev("(function(){var b=document.getElementById('pushSwitch');return {cls:b.className,dis:b.disabled}})()")
  const toast1 = await c.ev("(document.getElementById('toast').textContent||'').trim()")
  const v1 = await c.ev('window.__FAKE_VAR__')
  console.log('点一次后:', JSON.stringify(s2), '| 仓库变量 =', v1, '| toast =', toast1)

  await c.ev("document.getElementById('pushSwitch').click()")
  await sleep(900)
  const s3 = await c.ev("(function(){var b=document.getElementById('pushSwitch');return {cls:b.className,dis:b.disabled}})()")
  const toast2 = await c.ev("(document.getElementById('toast').textContent||'').trim()")
  const v2 = await c.ev('window.__FAKE_VAR__')
  console.log('再点一次:', JSON.stringify(s3), '| 仓库变量 =', v2, '| toast =', toast2)

  c.w.close()
  await jget(`http://127.0.0.1:${PORT}/json/close/${t.id}`)
} catch (e) {
  console.error('FAIL', e.message)
} finally {
  try { process.kill(ch.pid) } catch {}
}
