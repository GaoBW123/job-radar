// probe/verify2.mjs —— 用正确的枚举值重测
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function req(url, { method = 'GET', headers = {}, body = null } = {}) {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), 20000)
  try {
    const r = await fetch(url, {
      method, signal: ac.signal, redirect: 'follow',
      headers: { 'User-Agent': UA, 'Accept': 'application/json, text/plain, */*', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await r.text()
    let json = null
    try { json = JSON.parse(text) } catch {}
    return { status: r.status, json, text, setCookie: r.headers.getSetCookie?.() ?? [] }
  } finally { clearTimeout(t) }
}

function show(label, r, pickList, pickTotal) {
  console.log(`\n### ${label}  status=${r.status} len=${r.text.length}`)
  if (!r.json) { console.log('  RAW:', r.text.slice(0, 300).replace(/\s+/g, ' ')); return }
  const list = pickList(r.json)
  const total = pickTotal(r.json)
  console.log('  top keys:', Object.keys(r.json).slice(0, 15).join(','), '| total:', total, '| list:', list?.length)
  if (!list?.length) console.log('  BODY:', r.text.slice(0, 400).replace(/\s+/g, ' '))
  else console.log('  sample:', JSON.stringify(list[0]).slice(0, 1000))
}

// ---- 网易：workType=1 就是实习 ----
{
  const r = await req('https://hr.163.com/api/hr163/position/queryPage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: 'https://hr.163.com/positionList.html', Origin: 'https://hr.163.com' },
    body: { currentPage: 1, pageSize: 5, keyword: '', postType: '', workType: '1' },
  })
  show('网易 workType=1', r, (j) => j?.data?.list, (j) => j?.data?.total)
  await sleep(800)
}

// ---- 小红书：recruitType 是字符串 ----
for (const rt of ['intern', 'campus', 'social']) {
  const r = await req('https://job.xiaohongshu.com/websiterecruit/position/pageQueryPosition', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: 'https://job.xiaohongshu.com/social/position', Origin: 'https://job.xiaohongshu.com' },
    body: { recruitType: rt, positionName: '', pageNum: 1, pageSize: 5 },
  })
  show(`小红书 recruitType=${rt}`, r, (j) => j?.data?.list, (j) => j?.data?.total)
  await sleep(800)
}

// ---- 百度：recruitType 是字符串 ----
for (const rt of ['INTERN', 'GRADUATE']) {
  const r = await req('https://talent.baidu.com/httservice/getPostListNew', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: 'https://talent.baidu.com/jobs/social-list', Origin: 'https://talent.baidu.com' },
    body: { recruitType: rt, pageSize: 5, keyWord: '', curPage: 1, projectType: '', workPlace: '', postType: '' },
  })
  show(`百度 recruitType=${rt}`, r, (j) => j?.data?.list, (j) => j?.data?.total)
  await sleep(800)
}

// ---- 滴滴：探测 recruitType ----
for (const rt of [0, 1, 2, 3, 4]) {
  const r = await req(`https://talent.didiglobal.com/recruit-portal-service/api/job/front/list?page=1&size=5&recruitType=${rt}`, {
    headers: { Referer: 'https://talent.didiglobal.com/social/list/1', Origin: 'https://talent.didiglobal.com' },
  })
  show(`滴滴 recruitType=${rt}`, r, (j) => j?.data?.items, (j) => j?.data?.total)
  await sleep(600)
}

// ---- B站：先拿 CSRF ----
{
  const base = 'https://jobs.bilibili.com'
  const H = { Origin: base, Referer: `${base}/social/positions?isTrusted=true`, 'X-AppKey': 'ops.ehr-api.auth', 'X-UserType': '2' }
  const c = await req(`${base}/api/auth/v1/csrf/token`, { headers: H })
  console.log('\n### B站 csrf status=' + c.status + ' body=' + c.text.slice(0, 200) + ' cookies=' + c.setCookie.length)
  const csrf = typeof c.json === 'string' ? c.json : (c.json?.data ?? c.json?.token ?? null)
  console.log('  csrf token =', JSON.stringify(csrf)?.slice(0, 120))
  if (csrf) {
    const r = await req(`${base}/api/srs/position/positionList`, {
      method: 'POST',
      headers: { ...H, 'Content-Type': 'application/json', 'X-CSRF': String(csrf), Referer: `${base}/social/positions?isTrusted=true` },
      body: { pageSize: 5, pageNum: 1, positionName: '', postCode: '', postCodeList: '', workType: 3, recruitType: 0, queryType: '' },
    })
    show('B站 社招列表', r, (j) => j?.data?.list ?? j?.list, (j) => j?.data?.total ?? j?.total)
  }
}
