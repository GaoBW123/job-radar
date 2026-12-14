// probe/testpush.mjs —— 验证推送开关 PUSH_ENABLED 与真实推送
import http from 'node:http'
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const jobs = JSON.parse(fs.readFileSync('data/jobs.json', 'utf8')).slice(0, 2)
fs.writeFileSync('data/new-jobs.json', JSON.stringify(jobs))

let hits = 0
const server = http.createServer((req, res) => {
  req.on('data', () => {})
  req.on('end', () => { hits++; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"code":0}') })
})
await new Promise((r) => server.listen(8097, '127.0.0.1', r))

function runNode(args, extraEnv) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, args, { env: { ...process.env, ...extraEnv }, stdio: 'inherit' })
    p.on('close', (code) => resolve(code))
  })
}

console.log('\n===== 场景 1：PUSH_ENABLED=false（关掉推送）=====')
hits = 0
await runNode(['crawler/notify.mjs'], {
  PUSH_ENABLED: 'false',
  FEISHU_WEBHOOK: 'http://127.0.0.1:8097/hook',
  DINGTALK_WEBHOOK: '',
  WECHAT_WEBHOOK: '',
  BARK_URL: '',
})
console.log(`→ 实际发出请求：${hits} 次（期望 0）`)

console.log('\n===== 场景 2：PUSH_ENABLED 未设置（默认开启）=====')
hits = 0
await runNode(['crawler/notify.mjs'], {
  PUSH_ENABLED: '',
  FEISHU_WEBHOOK: 'http://127.0.0.1:8097/hook',
  DINGTALK_WEBHOOK: '',
  WECHAT_WEBHOOK: '',
  BARK_URL: '',
})
console.log(`→ 实际发出请求：${hits} 次（期望 1）`)

server.close()
fs.writeFileSync('data/new-jobs.json', '[]')
console.log('\n已清理 data/new-jobs.json')
