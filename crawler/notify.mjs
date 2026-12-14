// crawler/notify.mjs —— 把新岗位推送到 IM / 手机
// 支持：飞书、钉钉、企业微信机器人、Server酱、PushPlus、Bark
// 全部通过环境变量配置，配了哪个就用哪个，一个都没配就只打日志。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const TIMEOUT = 15000

async function post(url, body, asJson = true) {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), TIMEOUT)
  try {
    const r = await fetch(url, {
      method: 'POST',
      signal: ac.signal,
      headers: asJson ? { 'Content-Type': 'application/json' } : { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: asJson ? JSON.stringify(body) : body,
    })
    const text = await r.text()
    return { ok: r.ok, status: r.status, text: text.slice(0, 200) }
  } finally {
    clearTimeout(t)
  }
}

async function get(url) {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), TIMEOUT)
  try {
    const r = await fetch(url, { signal: ac.signal })
    const text = await r.text()
    return { ok: r.ok, status: r.status, text: text.slice(0, 200) }
  } finally {
    clearTimeout(t)
  }
}

/** 拼一条纯文本 + 一条 markdown */
export function buildMessage(jobs, meta = {}) {
  const byCompany = new Map()
  for (const j of jobs) {
    if (!byCompany.has(j.company)) byCompany.set(j.company, [])
    byCompany.get(j.company).push(j)
  }

  const MAX = 20
  const shown = jobs.slice(0, MAX)

  const lines = []
  lines.push(`发现 ${jobs.length} 个新岗位`)
  lines.push('')

  const plainByCompany = new Map()
  for (const j of shown) {
    if (!plainByCompany.has(j.company)) plainByCompany.set(j.company, [])
    plainByCompany.get(j.company).push(j)
  }
  for (const [company, list] of plainByCompany) {
    lines.push(`【${company}】`)
    for (const j of list) {
      const city = j.cities && j.cities.length ? `｜${j.cities.join('/')}` : ''
      lines.push(`· ${j.title}${city}`)
      lines.push(`  ${j.url}`)
    }
    lines.push('')
  }
  if (jobs.length > MAX) lines.push(`…还有 ${jobs.length - MAX} 个，去 App 里看`)
  lines.push(`当前在招 ${meta.total ?? '—'} 个 · ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`)

  const text = lines.join('\n')
  const md = text.replace(/^【(.+)】$/gm, '**$1**')
  return { text, md, title: `实习雷达 · ${jobs.length} 个新岗位` }
}

function channels() {
  const out = []
  if (process.env.FEISHU_WEBHOOK) out.push('飞书')
  if (process.env.DINGTALK_WEBHOOK) out.push('钉钉')
  if (process.env.WECHAT_WEBHOOK) out.push('企业微信')
  if (process.env.SERVERCHAN_KEY) out.push('Server酱')
  if (process.env.PUSHPLUS_TOKEN) out.push('PushPlus')
  if (process.env.BARK_URL) out.push('Bark')
  return out
}

/** 推送总开关：PUSH_ENABLED=false 时一律不推 */
export function pushEnabled() {
  return String(process.env.PUSH_ENABLED || '').toLowerCase() !== 'false'
}

export async function sendAll(jobs, meta = {}, options = {}) {
  if (!options.force && !pushEnabled()) {
    console.log('  [notify] 推送开关已关闭（PUSH_ENABLED=false），跳过')
    return { sent: [], skipped: true, text: '' }
  }

  const { text, md, title } = buildMessage(jobs, meta)
  const configured = channels()

  if (!configured.length) {
    console.log('  [notify] 没有配置任何推送通道，跳过（消息预览如下）')
    console.log(text.split('\n').slice(0, 8).map((l) => '    ' + l).join('\n'))
    return { sent: [], skipped: true, text }
  }

  const results = []
  const tasks = []

  if (process.env.FEISHU_WEBHOOK) {
    tasks.push(['飞书', () => post(process.env.FEISHU_WEBHOOK, { msg_type: 'text', content: { text } })])
  }
  if (process.env.DINGTALK_WEBHOOK) {
    tasks.push(['钉钉', () => post(process.env.DINGTALK_WEBHOOK, { msgtype: 'markdown', markdown: { title, text: md } })])
  }
  if (process.env.WECHAT_WEBHOOK) {
    tasks.push(['企业微信', () => post(process.env.WECHAT_WEBHOOK, { msgtype: 'markdown', markdown: { content: md } })])
  }
  if (process.env.SERVERCHAN_KEY) {
    const body = new URLSearchParams({ title, desp: md }).toString()
    tasks.push(['Server酱', () => post(`https://sctapi.ftqq.com/${process.env.SERVERCHAN_KEY}.send`, body, false)])
  }
  if (process.env.PUSHPLUS_TOKEN) {
    tasks.push(['PushPlus', () => post('https://www.pushplus.plus/send', {
      token: process.env.PUSHPLUS_TOKEN, title, content: md, template: 'markdown',
    })])
  }
  if (process.env.BARK_URL) {
    const base = process.env.BARK_URL.replace(/\/$/, '')
    const u = `${base}/${encodeURIComponent(title)}/${encodeURIComponent(text.slice(0, 800))}?group=实习雷达`
    tasks.push(['Bark', () => get(u)])
  }

  for (const [name, fn] of tasks) {
    try {
      const r = await fn()
      const ok = r.ok && !/"code":(?!0)\d/.test(r.text)
      results.push({ name, ok, detail: r.text.slice(0, 80) })
      console.log(`  [notify] ${name} ${ok ? '✓' : '✗'} ${r.status} ${r.text.slice(0, 60)}`)
    } catch (e) {
      results.push({ name, ok: false, detail: e.message })
      console.log(`  [notify] ${name} ✗ ${e.message}`)
    }
  }

  return { sent: results, skipped: false, text }
}

// ---------------- CLI ----------------
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])

if (isMain) {
  if (process.argv.includes('--test')) {
    console.log('发送测试消息到:', channels().join('、') || '(未配置任何通道)')
    const sample = [{
      company: '测试公司', title: '这是一条测试岗位', cities: ['杭州'],
      url: 'https://example.com/job/1', direction: 'backend', publishTime: new Date().toISOString(),
    }]
    await sendAll(sample, { total: 296 }, { force: true })
    process.exit(0)
  }

  const file = path.resolve('data/new-jobs.json')
  let jobs = []
  try {
    jobs = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    console.log('没有 data/new-jobs.json，先跑一次 crawler')
    process.exit(0)
  }
  if (!jobs.length) {
    console.log('没有新岗位，不推送')
    process.exit(0)
  }
  let total = null
  try { total = JSON.parse(fs.readFileSync(path.resolve('data/meta.json'), 'utf8')).total } catch {}
  await sendAll(jobs, { total })
}
