import { http, polite } from '../lib/http.mjs'
import { normalizeCities, stripHtml, toISO } from '../lib/normalize.mjs'

export const meta = { id: 'didi', name: '滴滴', color: '#FF7F41' }

const BASE = 'https://talent.didiglobal.com'
const API = `${BASE}/recruit-portal-service/api/job/front/list`
const PAGE_SIZE = 50

export async function fetchAll() {
  const rows = []
  let page = 1
  let total = Infinity
  while (rows.length < total && page <= 30) {
    // 这个接口的 recruitType / jobName 过滤不区分实习岗，只能拉全量再按标题筛
    const qs = new URLSearchParams({ page: String(page), size: String(PAGE_SIZE) })
    const { json } = await http(`${API}?${qs}`, {
      headers: { Referer: `${BASE}/social/list/1`, Origin: BASE },
    })
    const data = json?.data ?? {}
    const list = Array.isArray(data.items) ? data.items : []
    total = Number(data.total ?? list.length)
    rows.push(...list.map(toJob))
    if (!list.length) break
    page++
    await polite()
  }
  return rows.filter((j) => /实习/.test(j.title))
}

function toJob(j) {
  return {
    rawId: String(j.jdId ?? j.id ?? ''),
    title: stripHtml(j.jobName ?? ''),
    category: j.jobTypeName ?? '',
    cities: normalizeCities(String(j.workArea ?? '').split(/[,，、]/)),
    dept: j.deptName ?? '',
    desc: stripHtml(j.jobDuty ?? ''),
    req: stripHtml(j.jobQualification ?? ''),
    publishTime: toISO(j.createTime ?? j.refreshTime ?? null),
    timeKind: j.createTime ? 'publish' : 'update',
    url: `${BASE}/social/p/${j.jdId}`,
  }
}
