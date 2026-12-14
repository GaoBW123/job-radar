// probe/testnotify2.mjs —— 用 data/new-jobs.json 里的真实岗位，验证推送消息格式
import http from 'node:http'
import { spawn } from 'node:child_process'

let got = ''
const server = http.createServer((req, res) => {
  let b = ''
  req.on('data', (d) => { b += d })
  req.on('end', () => {
    got = b
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{"code":0,"msg":"ok"}')
  })
})

await new Promise((r) => server.listen(8098, '127.0.0.1', r))

await new Promise((resolve) => {
  const p = spawn(process.execPath, ['crawler/notify.mjs'], {
    env: { ...process.env, FEISHU_WEBHOOK: 'http://127.0.0.1:8098/hook' },
    stdio: 'inherit',
  })
  p.on('close', resolve)
})

console.log('\n──────── 飞书实际收到的消息 ────────')
try {
  console.log(JSON.parse(got).content.text)
} catch {
  console.log(got || '(没有收到请求)')
}

server.close()
