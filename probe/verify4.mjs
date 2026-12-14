// probe/verify4.mjs —— 阿里带 Cookie 重试 + 蚂蚁接口探测
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function cookieHeader(setCookies) {
  return setCookies.map((c) => c.split(';')[0]).join('; ')
}

async function raw(url, opts = {}) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 20000)
  try {
    const r = await fetch(url, {
      method: opts.method ?? 'GET', signal: ac.signal, redirect: 'follow',
      headers: { 'User-Agent': UA, ...(opts.headers ?? {}) },
      body: opts.body,
    })
    const text = await r.text()
    let json = null; try { json = JSON.parse(text) } catch {}
    return { status: r.status, text, json, url: r.url, cookies: r.headers.getSetCookie?.() ?? [] }
  } finally { clearTimeout(t) }
}

// ============ 阿里：抓页面 Cookie + CSRF ============
for (const [label, listUrl, channel, categoryType, apiOrigin] of [
  ['阿里社招', 'https://talent.alibaba.com/off-campus/position-list', 'group_official_site', '', 'https://talent.alibaba.com'],
  ['阿里实习', 'https://talent.alibaba.com/campus/position-list', 'campus_group_official_site', 'internship', 'https://talent.alibaba.com'],
]) {
  const page = await raw(listUrl, { headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'zh-CN,zh;q=0.9' } })
  const tok = page.text.match(/__token__\s*:\s*"([^"]+)"/)?.[1]
  const cookie = cookieHeader(page.cookies)
  console.log(`\n### ${label} page=${page.status} cookies=${page.cookies.length} token=${tok ? 'yes' : 'no'}`)
  console.log('  cookie:', cookie.slice(0, 160))
  await sleep(800)
  if (!tok) continue

  const body = {
    channel, language: 'zh', batchId: '', categories: '', deptCodes: [], key: '',
    pageIndex: 1, pageSize: 5, regions: '', subCategories: '', shareType: '', shareId: '', myReferralShareCode: '',
  }
  if (categoryType) body.categoryType = categoryType

  const variants = [
    ['cookie+csrf-header', { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': tok, Cookie: cookie, Origin: apiOrigin, Referer: page.url }],
    ['cookie-only', { 'Content-Type': 'application/json', Cookie: cookie, Origin: apiOrigin, Referer: page.url }],
    ['csrf-cookie-name', { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': tok, Cookie: `${cookie}; XSRF-TOKEN=${tok}`, Origin: apiOrigin, Referer: page.url }],
  ]
  for (const [name, headers] of variants) {
    const r = await raw(`${apiOrigin}/position/search?_csrf=${tok}`, { method: 'POST', headers, body: JSON.stringify(body) })
    console.log(`  [${name}] status=${r.status} len=${r.text.length} :: ${r.text.slice(0, 220).replace(/\s+/g, ' ')}`)
    if (r.status === 200) {
      const d = r.json?.content
      console.log('   total=', d?.totalCount, 'list=', d?.datas?.length)
      if (d?.datas?.[0]) console.log('   sample:', JSON.stringify(d.datas[0]).slice(0, 800))
      break
    }
    await sleep(1000)
  }
}

// ============ 蚂蚁：找接口 ============
console.log('\n\n================ 蚂蚁 ================')
const antPage = await raw('https://talent.antgroup.com/off-campus-position', { headers: { Accept: 'text/html' } })
const html = antPage.text
console.log('page', antPage.status, 'len', html.length, 'cookies', antPage.cookies.length)

const hits = new Set()
for (const re of [
  /"(\/[a-zA-Z0-9_\-/]{4,60})"/g,
  /'(\/[a-zA-Z0-9_\-/]{4,60})'/g,
]) {
  let m
  while ((m = re.exec(html))) {
    if (/position|job|search|list|query|career/i.test(m[1])) hits.add(m[1])
  }
}
console.log('inline paths:', [...hits].slice(0, 30).join(' | ') || 'none')

// 抓主应用 JS
const appJs = "https://gw.alipayobjects.com/render/p/yuyan/180020010000012660/main-e4b360a8.js"
const js = await raw(appJs, { headers: { Accept: '*/*', Referer: 'https://talent.antgroup.com/' } })
console.log('app js', js.status, js.text.length)
const found = new Set()
for (const re of [/["'`](\/[a-zA-Z0-9_\-]+(?:\/[a-zA-Z0-9_\-]+){1,4})["'`]/g, /["'`](https?:\/\/[a-z0-9.\-]+\/[a-zA-Z0-9_\-/]{3,60})["'`]/g]) {
  let m
  while ((m = re.exec(js.text))) {
    const p = m[1]
    if (/position|job|career|recruit|search|list|query/i.test(p) && !/\.(js|css|png|svg|jpg)/.test(p)) found.add(p)
  }
}
console.log('js paths:\n' + [...found].slice(0, 60).join('\n'))
