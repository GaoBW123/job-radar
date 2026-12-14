// probe/verify3.mjs —— 阿里 / 快手 / 百度 / 滴滴 深挖
import crypto from 'node:crypto'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function req(url, { method = 'GET', headers = {}, body = null, raw = null } = {}) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 20000)
  try {
    const r = await fetch(url, {
      method, signal: ac.signal, redirect: 'follow',
      headers: { 'User-Agent': UA, 'Accept': 'application/json, text/plain, */*', ...headers },
      body: raw ?? (body ? JSON.stringify(body) : undefined),
    })
    const text = await r.text()
    let json = null; try { json = JSON.parse(text) } catch {}
    return { status: r.status, json, text, url: r.url, cookies: r.headers.getSetCookie?.() ?? [] }
  } finally { clearTimeout(t) }
}

function brief(label, r, { listPath, totalPath } = {}) {
  console.log(`\n### ${label} status=${r.status} len=${r.text.length}`)
  if (!r.json) { console.log('  RAW:', r.text.slice(0, 260).replace(/\s+/g, ' ')); return null }
  const get = (o, p) => p.split('.').reduce((a, k) => a?.[k], o)
  const list = listPath ? get(r.json, listPath) : null
  const total = totalPath ? get(r.json, totalPath) : null
  console.log('  keys:', Object.keys(r.json).slice(0, 14).join(','), '| total:', total, '| list:', Array.isArray(list) ? list.length : typeof list)
  if (Array.isArray(list) && list[0]) console.log('  sample:', JSON.stringify(list[0]).slice(0, 900))
  else console.log('  BODY:', r.text.slice(0, 300).replace(/\s+/g, ' '))
  return r.json
}

// ================= 1. 快手（签名接口） =================
const KS_SECRET = '652f962a-0575-4575-98d2-f04e2291bee2'
function canonicalQuery(params) {
  const pairs = []
  for (const key of Object.keys(params).sort()) {
    const v = params[key]
    if (v === undefined || v === null || v === '') continue
    const vals = (Array.isArray(v) ? v : [v]).filter((x) => x !== undefined && x !== null && x !== '').map(String).sort()
    if (!vals.length) continue
    pairs.push(`${key}=${vals.map((s) => encodeURIComponent(s).replace(/%20/g, '+')).join(',')}`)
  }
  return pairs.join('&')
}
async function kuaishou(params, label) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null))
  const qs = new URLSearchParams(clean).toString()
  const ts = String(Date.now())
  const sign = crypto.createHmac('sha256', KS_SECRET).update(`${ts}${canonicalQuery(clean)}${KS_SECRET}`).digest('hex')
  const url = `https://zhaopin.kuaishou.cn/recruit/e/api/v1/open/positions/simple?${qs}`
  const r = await req(url, { headers: { sign, signTimestamp: ts, Referer: 'https://zhaopin.kuaishou.cn/', Origin: 'https://zhaopin.kuaishou.cn' } })
  return brief(label, r, { listPath: 'result.list', totalPath: 'result.total' }) || brief(`(retry)${label}`, r)
}
await kuaishou({ pageNum: 1, pageSize: 5, positionNatureCode: 'C002' }, '快手 实习 C002')
await sleep(900)
await kuaishou({ pageNum: 1, pageSize: 5, positionNatureCode: 'C001' }, '快手 全职 C001')

// ================= 2. 百度（多种参数形态） =================
console.log('\n----- 百度 -----')
for (const [label, headers, body, raw] of [
  ['form-urlencoded', { 'Content-Type': 'application/x-www-form-urlencoded' }, null, 'recruitType=INTERN&pageSize=3&keyWord=&curPage=1&projectType=&workPlace=&postType='],
  ['json-lowercase', { 'Content-Type': 'application/json' }, { recruitType: 'intern', pageSize: 3, keyWord: '', curPage: 1, projectType: '', workPlace: '', postType: '' }, null],
  ['json-SOCIAL', { 'Content-Type': 'application/json' }, { recruitType: 'SOCIAL', pageSize: 3, keyWord: '', curPage: 1, projectType: '', workPlace: '', postType: '' }, null],
]) {
  const r = await req('https://talent.baidu.com/httservice/getPostListNew', {
    method: 'POST', headers: { ...headers, Referer: 'https://talent.baidu.com/jobs/social-list', Origin: 'https://talent.baidu.com' }, body, raw,
  })
  brief(`百度 ${label}`, r, { listPath: 'data.list', totalPath: 'data.total' })
  await sleep(600)
}

// ================= 3. 滴滴：社招列表里筛实习 =================
console.log('\n----- 滴滴 -----')
for (const kw of ['实习', '']) {
  const r = await req(`https://talent.didiglobal.com/recruit-portal-service/api/job/front/list?page=1&size=5&jobName=${encodeURIComponent(kw)}`, {
    headers: { Referer: 'https://talent.didiglobal.com/social/list/1', Origin: 'https://talent.didiglobal.com' },
  })
  brief(`滴滴 jobName=${kw || '(空)'}`, r, { listPath: 'data.items', totalPath: 'data.total' })
  await sleep(700)
}

// ================= 4. 阿里巴巴 CPO =================
console.log('\n----- 阿里 -----')
async function aliSearch(label, listUrl, channel, categoryType) {
  const page = await req(listUrl, { headers: { Accept: 'text/html,application/xhtml+xml' } })
  const m = page.text.match(/__token__\s*:\s*"([^"]+)"/)
  console.log(`\n### ${label} page=${page.status} len=${page.text.length} token=${m ? m[1].slice(0, 24) : 'NONE'}`)
  if (!m) return
  const origin = new URL(page.url).origin
  const body = {
    channel, language: 'zh', batchId: '', categories: '', deptCodes: [], key: '',
    pageIndex: 1, pageSize: 5, regions: '', subCategories: '', shareType: '', shareId: '', myReferralShareCode: '',
  }
  if (categoryType) body.categoryType = categoryType
  const r = await req(`${origin}/position/search?_csrf=${m[1]}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': m[1], Origin: origin, Referer: page.url },
    body,
  })
  brief(`${label} search`, r, { listPath: 'content.datas', totalPath: 'content.totalCount' })
}
await aliSearch('阿里社招', 'https://talent.alibaba.com/off-campus/position-list', 'group_official_site', '')
await sleep(900)
await aliSearch('阿里实习', 'https://talent.alibaba.com/campus/position-list', 'campus_group_official_site', 'internship')
