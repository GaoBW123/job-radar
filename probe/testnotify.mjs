// probe/testnotify.mjs —— 起个本地 echo 服务，验证推送 payload 是否合法
import http from 'node:http'
import { spawn } from 'node:child_process'

const received = []
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (d) => { body += d })
  req.on('end', () => {
    received.push({ method: req.method, url: req.url, ct: req.headers['content-type'] || '', body })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ code: 0, msg: 'ok' }))
  })
})

await new Promise((r) => server.listen(8099, '127.0.0.1', r))
console.log('echo server on 8099')

const env = {
  ...process.env,
  FEISHU_WEBHOOK: 'http://127.0.0.1:8099/feishu',
  DINGTALK_WEBHOOK: 'http://127.0.0.1:8099/dingtalk',
  WECHAT_WEBHOOK: 'http://127.0.0.1:8099/wechat',
  BARK_URL: 'http://127.0.0.1:8099/bark',
  SERVERCHAN_KEY: '',
  PUSHPLUS_TOKEN: '',
}

await new Promise((resolve) => {
  const p = spawn(process.execPath, ['crawler/notify.mjs', '--test'], { env, stdio: 'inherit' })
  p.on('close', resolve)
})

console.log('\n──────── 收到的请求 ────────')
for (const r of received) {
  console.log(`\n[${r.method}] ${r.url}`)
  console.log('  content-type:', r.ct)
  let pretty = r.body
  try { pretty = JSON.stringify(JSON.parse(decodeURIComponent(r.body)), null, 1) } catch {}
  console.log('  ' + String(pretty).slice(0, 500).replace(/\n/g, '\n  '))
}

server.close()
