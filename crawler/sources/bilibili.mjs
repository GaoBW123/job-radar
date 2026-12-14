import { http, polite, cookieString } from '../lib/http.mjs'
import { normalizeCities, stripHtml, toISO } from '../lib/normalize.mjs'

export const meta = { id: 'bilibili', name: '哔哩哔哩', color: '#00A1D6' }

const BASE = 'https://jobs.bilibili.com'
const REFERER = `${BASE}/campus/positions?code=13,01&practiceTypes=1&type=0`
const PAGE_SIZE = 200

// 对应官网：?code=13,01&practiceTypes=1&type=0
//   postCode 13/01 = 技术 + AI
//   practiceTypes 1 = 日常实习
// 注意：postCode、workTypeList 这些必须是数组；recruitType 传 null，传 1 会退化成全量校招
const BODY = {
  positionName: '',
  postCode: ['13', '01'],
  postCodeList: ['13', '01'],
  workLocationList: [],
  workTypeList: ['0'],
  positionTypeList: ['0'],
  deptCodeList: [],
  recruitType: null,
  practiceTypes: ['1'],
  onlyHotRecruit: 0,
}

async function getCsrf() {
  const headers = { Origin: BASE, Referer: REFERER, 'X-AppKey': 'ops.ehr-api.auth', 'X-UserType': '2' }
  const { json, res } = await http(`${BASE}/api/auth/v1/csrf/token`, { headers })
  const token = typeof json === 'string' ? json : json?.data
  return { token, cookie: cookieString(res.headers.getSetCookie?.() ?? []) }
}

export async function fetchAll() {
  const { token, cookie } = await getCsrf()
  if (!token) throw new Error('B站 CSRF 获取失败')

  const rows = []
  let pageNum = 1
  let total = Infinity
  while (rows.length < total && pageNum <= 20) {
    const headers = {
      Origin: BASE,
      Referer: REFERER,
      'X-AppKey': 'ops.ehr-api.auth',
      'X-UserType': '2',
      'X-Channel': 'campus',
      'X-CSRF': String(token),
      ...(cookie ? { Cookie: cookie } : {}),
    }
    const { json } = await http(`${BASE}/api/campus/position/positionList`, {
      method: 'POST',
      headers,
      body: { pageSize: PAGE_SIZE, pageNum, ...BODY },
    })
    if (json?.code !== 0) throw new Error(`B站返回 ${json?.code} ${json?.message ?? ''}`)
    const data = json.data ?? {}
    const list = Array.isArray(data.list) ? data.list : []
    total = Number(data.total ?? list.length)
    rows.push(...list.map(toJob))
    if (list.length === 0) break
    pageNum++
    await polite()
  }
  return rows
}

function toJob(j) {
  return {
    rawId: String(j.id ?? ''),
    title: stripHtml(j.positionName ?? ''),
    category: j.postCodeName ?? '技术',
    cities: normalizeCities(String(j.workLocation ?? '').split('/')),
    dept: j.departmentName ?? '',
    desc: stripHtml(j.positionDescription ?? ''),
    req: stripHtml(j.positionRequirement ?? ''),
    publishTime: toISO(j.pushTime ?? null),
    url: `${BASE}/campus/positions/${j.id}?type=0&isTrusted=true`,
    sourceTech: true,
  }
}
