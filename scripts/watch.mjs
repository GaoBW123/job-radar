// scripts/watch.mjs —— 本地守护进程：每隔 N 分钟跑一次采集，有新岗位就推送
// 用法：
//   node scripts/watch.mjs                 # 默认 15 分钟
//   INTERVAL_MINUTES=30 node scripts/watch.mjs
// 需要先在环境变量里配好推送通道（见 .env.example）
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const MINUTES = Number(process.env.INTERVAL_MINUTES || 15)
const INTERVAL = Math.max(5, MINUTES) * 60 * 1000
const ROOT = path.resolve('.')

const pushOn = String(process.env.PUSH_ENABLED || '').toLowerCase() !== 'false'

console.log(`⏱  实习雷达守护进程启动：每 ${INTERVAL / 60000} 分钟检查一次（Ctrl+C 退出）`)
console.log(`🔔 推送开关：${pushOn ? '开启' : '关闭（只更新数据，不推送）'}`)

let round = 0
let stopping = false

process.on('SIGINT', () => {
  stopping = true
  console.log('\n已停止。')
  process.exit(0)
})

while (!stopping) {
  round++
  const started = Date.now()
  console.log(`\n──────── 第 ${round} 轮 · ${new Date().toLocaleString('zh-CN')} ────────`)

  const r = spawnSync(process.execPath, [path.join(ROOT, 'crawler', 'index.mjs'), '--notify'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  })

  if (r.status !== 0) console.error(`本轮采集失败（exit ${r.status}），${INTERVAL / 60000} 分钟后重试`)

  const spent = Date.now() - started
  const wait = Math.max(1000, INTERVAL - spent)
  console.log(`\n💤 ${Math.round(wait / 60000)} 分钟后进行下一轮…`)
  await new Promise((res) => setTimeout(res, wait))
}
