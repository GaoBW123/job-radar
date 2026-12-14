// probe/discover.mjs —— 探测招聘站的前端接口
// 用法: node probe/discover.mjs [siteKey...]
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.resolve('probe/out')
fs.mkdirSync(OUT, { recursive: true })

export const SITES = {
  meituan:     { name: '美团',   url: 'https://zhaopin.meituan.com/web/home' },
  netease:     { name: '网易',   url: 'https://hr.163.com/' },
  bilibili:    { name: '哔哩哔哩', url: 'https://jobs.bilibili.com/' },
  kuaishou:    { name: '快手',   url: 'https://zhaopin.kuaishou.cn/' },
  baidu:       { name: '百度',   url: 'https://talent.baidu.com/' },
  alibaba:     { name: '阿里巴巴', url: 'https://talent.alibaba.com/' },
  xiaohongshu: { name: '小红书', url: 'https://job.xiaohongshu.com/' },
  ant:         { name: '蚂蚁',   url: 'https://talent.antgroup.com/' },
  didi:        { name: '滴滴',   url: 'https://jobs.didiglobal.com/' },
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

async function get(url, opts = {}) {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), opts.timeout ?? 15000)
  try {
    const r = await fetch(url, {
      signal: ac.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': UA,
        'Accept': opts.accept ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        ...(opts.headers ?? {}),
      },
    })
    const body = await r.text()
    return { ok: r.ok, status: r.status, url: r.url, ct: r.headers.get('content-type') ?? '', body }
  } finally { clearTimeout(t) }
}

function pickScripts(html, base) {
  const out = new Set()
  const re = /<script[^>]+src=["']([^"']+)["']/gi
  let m
  while ((m = re.exec(html))) {
    try { out.add(new URL(m[1], base).href) } catch {}
  }
  return [...out]
}

const API_RE = /["'`]((?:https?:\/\/[^"'`\s]{0,80})?\/[a-zA-Z0-9_\-./]*(?:api|Api|API|service|Service)[a-zA-Z0-9_\-./]*)["'`]/g
const FN_RE = /(?:fetch|axios(?:\.(?:get|post|request))?|\.open)\s*\(\s*["'`]([^"'`]{4,200})["'`]/g

function extract(text, re) {
  const out = new Set()
  let m
  while ((m = re.exec(text))) {
    const v = m[1]
    if (!v || v.length > 200) continue
    if (/\.(js|css|png|jpg|jpeg|svg|gif|woff2?|map|ico)(\?|$)/i.test(v)) continue
    if (/^(https?:)?\/\/(www\.w3\.org|schema)/i.test(v)) continue
    out.add(v)
  }
  return [...out]
}

async function probe(key, cfg) {
  const log = []
  const push = (s) => { log.push(s); console.log(s) }
  push(`\n========== ${key} (${cfg.name}) ${cfg.url} ==========`)
  let page
  try { page = await get(cfg.url) } catch (e) { push(`  [ERR] page: ${e.message}`); fs.writeFileSync(path.join(OUT, `${key}.txt`), log.join('\n')); return }

  push(`  status=${page.status} final=${page.url} ct=${page.ct} len=${page.body.length}`)

  // 页面内联线索
  const inline = extract(page.body, API_RE)
  if (inline.length) push(`  [inline api] ${inline.slice(0, 40).join(' | ')}`)

  const scripts = pickScripts(page.body, page.url).filter(u => !/\.css($|\?)/.test(u))
  push(`  [scripts] ${scripts.length}: ${scripts.slice(0, 12).join('\n            ')}`)

  // 抓 JS 包
  const targets = scripts.slice(0, 12)
  const found = new Map()
  for (const s of targets) {
    if (!/^https?:/.test(s)) continue
    try {
      const js = await get(s, { accept: '*/*', timeout: 20000 })
      if (!js.ok || js.body.length > 6_000_000) continue
      const apis = extract(js.body, API_RE)
      const calls = extract(js.body, FN_RE)
      for (const a of apis) {
        if (!found.has(a)) found.set(a, new Set())
        found.get(a).add(s.split('/').pop().slice(0, 40))
      }
      for (const c of calls) {
        if (!found.has('[call] ' + c)) found.set('[call] ' + c, new Set())
        found.get('[call] ' + c).add(s.split('/').pop().slice(0, 40))
      }
      push(`  [js] ${s.split('/').pop().slice(0, 60)} ${js.status} ${js.body.length}`)
    } catch (e) { push(`  [js ERR] ${s.slice(0, 80)} ${e.message}`) }
  }

  push(`  ---------- candidates (${found.size}) ----------`)
  const interesting = [...found.entries()]
    .filter(([k]) => /job|position|recruit|search|list|query|post|career|social|campus/i.test(k))
    .sort((a, b) => a[0].length - b[0].length)
  for (const [k] of interesting.slice(0, 120)) push('   * ' + k)
  push(`  ---------- others (${found.size - interesting.length}) ----------`)
  for (const [k] of [...found.keys()].filter(k => !interesting.some(([i]) => i === k)).slice(0, 60)) push('   - ' + k)

  fs.writeFileSync(path.join(OUT, `${key}.txt`), log.join('\n'))
}

const args = process.argv.slice(2)
const keys = args.length ? args : Object.keys(SITES)
for (const k of keys) {
  if (!SITES[k]) { console.error('unknown site', k); continue }
  await probe(k, SITES[k])
}
console.log('\ndone ->', OUT)
