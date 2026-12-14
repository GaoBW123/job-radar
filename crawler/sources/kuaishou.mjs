import crypto from 'node:crypto'
import { http, polite } from '../lib/http.mjs'
import { normalizeCities, stripHtml, toISO } from '../lib/normalize.mjs'

export const meta = { id: 'kuaishou', name: '快手', color: '#FF4906' }

const BASE = 'https://zhaopin.kuaishou.cn'
const SECRET = process.env.KUAISHOU_SIGN_SECRET || '652f962a-0575-4575-98d2-f04e2291bee2'
const PAGE_SIZE = 100

// 对应官网：/recruit/e/#/official/trainee/?workLocationCode=domestic&positionCategoryCode=J0012
//   positionNatureCode C002 = 实习
//   positionCategoryCode J0012 = 工程类，J0011 = 算法类
// 只要工程类就填 'J0012'（约 170 个），技术两类都要填 'J0011,J0012'（约 282 个）
const CATEGORY = 'J0011,J0012'
const CATEGORY_NAME = {
  J0011: '算法类',
  J0012: '工程类',
  J0018: '数据分析类',
  J0019: '测试类',
}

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

async function signedGet(endpoint, params) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null))
  const qs = new URLSearchParams(clean).toString()
  const ts = String(Date.now())
  const sign = crypto.createHmac('sha256', SECRET).update(`${ts}${canonicalQuery(clean)}${SECRET}`).digest('hex')
  const { json } = await http(`${BASE}/recruit/e${endpoint}?${qs}`, {
    headers: { sign, signTimestamp: ts, Referer: `${BASE}/recruit/e/`, Origin: BASE },
  })
  return json
}

export async function fetchAll() {
  const rows = []
  let pageNum = 1
  let total = Infinity
  while (rows.length < total && pageNum <= 10) {
    const json = await signedGet('/api/v1/open/positions/simple', {
      pageNum,
      pageSize: PAGE_SIZE,
      positionCategoryCode: CATEGORY,
      positionNatureCode: 'C002',
      workLocationCode: 'domestic',
    })
    const result = json?.result ?? {}
    const list = Array.isArray(result.list) ? result.list : []
    total = Number(result.total ?? list.length)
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
    title: stripHtml(j.name ?? ''),
    category: CATEGORY_NAME[j.positionCategoryCode] ?? j.positionCategoryCode ?? '',
    cities: normalizeCities([j.workLocationCode].filter(Boolean)),
    dept: j.departmentName ?? '',
    desc: stripHtml(j.description ?? ''),
    req: stripHtml(j.positionDemand ?? ''),
    publishTime: toISO(j.updateTime ?? null),
    // 快手接口只有 updateTime
    timeKind: 'update',
    url: `${BASE}/recruit/e/#/official/trainee/job-info/${j.id}`,
    sourceTech: true,
  }
}
