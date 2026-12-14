// 采集入口：node crawler/index.mjs [sourceId...]
import fs from 'node:fs'
import path from 'node:path'
import { classifyDirection, isTech, natureOf, truncate } from './lib/normalize.mjs'
import { readJson, writeJson, writePretty } from './lib/store.mjs'

// 默认抓取已跑通的来源；didi / ant 见 README，需要时单独指定
const SOURCE_MODULES = ['meituan', 'netease', 'bilibili', 'kuaishou', 'baidu', 'xiaohongshu', 'alibaba']

// 超过 30 天的岗位基本已经不招了，不再展示（可用 MAX_AGE_DAYS 环境变量调整）
const MAX_AGE_DAYS = Number(process.env.MAX_AGE_DAYS || 30)

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const shouldNotify = process.argv.includes('--notify')
const wanted = args.length ? args : SOURCE_MODULES

const prevAll = readJson('all-jobs.json', [])
const firstSeen = new Map(prevAll.map((j) => [j.id, j.firstSeenAt]))
const now = new Date().toISOString()

const all = []
const report = []

function toNormalized(r, src) {
  const id = `${src.id}:${r.rawId}`
  const direction = classifyDirection(`${r.title} ${r.category}`)
  const tech = r.sourceTech ?? isTech(r.title, r.category)
  return {
    id,
    companyId: src.id,
    company: src.name,
    title: r.title,
    direction,
    category: tech ? 'tech' : 'non-tech',
    nature: natureOf(r.title, r.natureHint),
    cities: r.cities,
    dept: r.dept || '',
    summary: truncate(r.desc, 240),
    desc: truncate(r.desc, 1200),
    req: truncate(r.req, 1200),
    publishTime: r.publishTime,
    timeKind: r.timeKind === 'update' ? 'update' : 'publish',
    firstSeenAt: firstSeen.get(id) ?? now,
    lastSeenAt: now,
    status: 'open',
    url: r.url,
  }
}

// 各来源之间并行抓取（不同公司站点互不影响），每个来源内部仍逐页 polite 限速
const results = await Promise.all(
  wanted.map(async (id) => {
    let mod
    try {
      mod = await import(`./sources/${id}.mjs`)
    } catch (e) {
      console.error(`  ✗ ${id} 加载失败: ${e.message}`)
      return { report: { id, ok: false, error: 'module load: ' + e.message }, jobs: [] }
    }
    const t0 = Date.now()
    try {
      const rows = await mod.fetchAll()
      const jobs = rows.map((r) => toNormalized(r, mod.meta))
      const tech = jobs.filter((j) => j.category === 'tech').length
      console.log(
        `  ✓ ${mod.meta.name} 抓到 ${String(jobs.length).padStart(4)} 条，技术岗 ${String(tech).padStart(4)} 条 (${Date.now() - t0}ms)`,
      )
      return { report: { id, ok: true, name: mod.meta.name, total: jobs.length, tech, ms: Date.now() - t0 }, jobs }
    } catch (e) {
      console.error(`  ✗ ${id} 失败: ${e.message}`)
      return { report: { id, ok: false, error: e.message }, jobs: [] }
    }
  }),
)
for (const r of results) {
  report.push(r.report)
  all.push(...r.jobs)
}

// 本轮成功抓取的来源：这些来源以本次结果为准（没抓到的视为已下架）
const refreshed = new Set(report.filter((r) => r.ok).map((r) => r.id))
// 未参与本轮抓取的来源，沿用上一次的结果
const carried = prevAll.filter((j) => !refreshed.has(j.companyId))

function tooOld(j) {
  if (!j.publishTime) return false // 没有时间字段就没法判断，保留
  const t = new Date(j.publishTime).getTime()
  if (Number.isNaN(t)) return false
  return Date.now() - t > MAX_AGE_DAYS * 86400000
}

// 去重 + 丢弃不完整记录 + 丢弃超过 30 天的
const byId = new Map()
for (const j of carried) byId.set(j.id, j)
for (const j of all) byId.set(j.id, j)
const jobs = [...byId.values()]
  .filter((j) => j.title && j.url && j.id.split(':')[1])
  .filter((j) => !tooOld(j))
  .sort((a, b) => String(b.publishTime ?? '').localeCompare(String(a.publishTime ?? '')))

const techJobs = jobs.filter((j) => j.category === 'tech')
// 本轮首次发现的岗位 = 真正的新岗位
const newJobs = techJobs.filter((j) => j.firstSeenAt === now)
const added = newJobs.length

writeJson('new-jobs.json', newJobs)

writeJson('jobs.json', techJobs)
writePretty('meta.json', {
  generatedAt: now,
  total: techJobs.length,
  addedThisRun: added,
  sources: report,
  byCompany: Object.fromEntries(
    [...new Set(techJobs.map((j) => j.companyId))].map((c) => [c, techJobs.filter((j) => j.companyId === c).length]),
  ),
  byDirection: Object.fromEntries(
    [...new Set(techJobs.map((j) => j.direction))].map((d) => [d, techJobs.filter((j) => j.direction === d).length]),
  ),
})
writeJson('all-jobs.json', jobs)

// 额外产出一份 JS 版，用 <script> 直接加载，绕开 file:// 与 WebView 的跨域限制
const metaObj = {
  generatedAt: now,
  total: techJobs.length,
  byCompany: Object.fromEntries(
    [...new Set(techJobs.map((j) => j.companyId))].map((c) => [c, techJobs.filter((j) => j.companyId === c).length]),
  ),
}
const webDataDir = path.resolve('web/data')
fs.mkdirSync(webDataDir, { recursive: true })
const jobsJs = `window.__JOBS__=${JSON.stringify(techJobs)};\nwindow.__META__=${JSON.stringify(metaObj)};\n`
fs.writeFileSync(path.join(webDataDir, 'jobs.js'), jobsJs)
fs.writeFileSync(path.join(webDataDir, 'jobs.json'), JSON.stringify(techJobs))
fs.writeFileSync(path.join(webDataDir, 'meta.json'), JSON.stringify(metaObj, null, 2))

console.log(`\n合计 ${jobs.length} 条，技术岗 ${techJobs.length} 条，本轮新增 ${added} 条`)
console.log(`输出: data/jobs.json (${(fs.statSync(path.resolve('data/jobs.json')).size / 1024).toFixed(0)} KB)`)

if (shouldNotify) {
  if (newJobs.length) {
    const { sendAll } = await import('./notify.mjs')
    await sendAll(newJobs, { total: techJobs.length })
  } else {
    console.log('没有新岗位，不推送')
  }
}
