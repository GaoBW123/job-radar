// probe/verify.mjs —— 逐个实测招聘接口，确认可用性与字段
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(label, url, { method = 'GET', headers = {}, body = null } = {}) {
  try {
    const ac = new AbortController()
    const t = setTimeout(() => ac.abort(), 20000)
    const r = await fetch(url, {
      method,
      signal: ac.signal,
      headers: { 'User-Agent': UA, 'Accept': 'application/json, text/plain, */*', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    })
    clearTimeout(t)
    const text = await r.text()
    let json = null
    try { json = JSON.parse(text) } catch {}
    console.log(`\n### ${label}\n  ${method} ${url}\n  status=${r.status} ct=${r.headers.get('content-type')} len=${text.length}`)
    if (!json) console.log('  RAW:', text.slice(0, 400).replace(/\s+/g, ' '))
    return { status: r.status, json, text, headers: r.headers }
  } catch (e) {
    console.log(`\n### ${label}\n  ERR ${e.name} ${e.message}`)
    return null
  }
}

function keys(o, depth = 1) {
  if (!o || typeof o !== 'object') return typeof o
  return Object.keys(o).slice(0, 25).join(',')
}

// ---------- 1. 美团 ----------
for (const [label, jobType, referer] of [['美团-实习(2)', '2', 'https://zhaopin.meituan.com/web/campus']]) {
  const res = await call(label, 'https://zhaopin.meituan.com/api/official/job/getJobList', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: referer, Origin: 'https://zhaopin.meituan.com' },
    body: { page: { pageNo: 1, pageSize: 5 }, jobShareType: '1', keywords: '', cityList: [], department: [], jfJgList: [], jobType: [{ code: jobType, subCode: [] }], typeCode: [], specialCode: [] },
  })
  if (res?.json) {
    console.log('  keys:', keys(res.json), '| data keys:', keys(res.json.data))
    const list = res.json?.data?.list ?? res.json?.data?.records ?? []
    console.log('  total:', res.json?.data?.page?.totalCount, '| list len:', list.length)
    if (list[0]) console.log('  sample:', JSON.stringify(list[0]).slice(0, 900))
  }
  await sleep(1500)
}

// ---------- 2. 网易 ----------
for (const [label, workType] of [['网易-社招/all', ''], ['网易-workType=2', '2'], ['网易-workType=1', '1']]) {
  const res = await call(label, 'https://hr.163.com/api/hr163/position/queryPage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: 'https://hr.163.com/positionList.html', Origin: 'https://hr.163.com' },
    body: { currentPage: 1, pageSize: 5, keyword: '', postType: '', workType },
  })
  if (res?.json) {
    console.log('  keys:', keys(res.json), '| total:', res.json.total, '| list:', res.json.list?.length)
    if (res.json.list?.[0]) console.log('  sample:', JSON.stringify(res.json.list[0]).slice(0, 800))
  }
  await sleep(1200)
}

// ---------- 3. 小红书 ----------
for (const rt of [1, 2, 3]) {
  const res = await call(`小红书-recruitType=${rt}`, 'https://job.xiaohongshu.com/websiterecruit/position/pageQueryPosition', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: 'https://job.xiaohongshu.com/social/position', Origin: 'https://job.xiaohongshu.com' },
    body: { recruitType: rt, positionName: '', pageNum: 1, pageSize: 5 },
  })
  if (res?.json) {
    console.log('  keys:', keys(res.json), '| data:', keys(res.json.data))
    const d = res.json.data ?? res.json
    console.log('  total:', d?.total, '| list:', d?.list?.length)
    if (d?.list?.[0]) console.log('  sample:', JSON.stringify(d.list[0]).slice(0, 700))
  }
  await sleep(1200)
}

// ---------- 4. 滴滴 ----------
for (const rt of [1, 2]) {
  const res = await call(`滴滴-recruitType=${rt}`, `https://talent.didiglobal.com/recruit-portal-service/api/job/front/list?page=1&size=5&recruitType=${rt}&jobName=&workArea=&jobType=`, {
    headers: { Referer: 'https://talent.didiglobal.com/social/list/1', Origin: 'https://talent.didiglobal.com' },
  })
  if (res?.json) {
    console.log('  keys:', keys(res.json), '| data:', keys(res.json.data))
    const d = res.json.data ?? res.json
    console.log('  total:', d?.total, '| list:', d?.list?.length)
    if (d?.list?.[0]) console.log('  sample:', JSON.stringify(d.list[0]).slice(0, 700))
  }
  await sleep(1200)
}

// ---------- 5. 百度 ----------
for (const rt of [1, 2, 3]) {
  const res = await call(`百度-recruitType=${rt}`, 'https://talent.baidu.com/httservice/getPostListNew', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: 'https://talent.baidu.com/jobs/social-list', Origin: 'https://talent.baidu.com' },
    body: { recruitType: rt, pageSize: 5, keyWord: '', curPage: 1, projectType: '', workPlace: '', postType: '' },
  })
  if (res?.json) {
    console.log('  keys:', keys(res.json), '| data:', keys(res.json.data))
    const d = res.json.data ?? res.json
    console.log('  total:', d?.total, '| list:', d?.list?.length)
    if (d?.list?.[0]) console.log('  sample:', JSON.stringify(d.list[0]).slice(0, 700))
  }
  await sleep(1200)
}
