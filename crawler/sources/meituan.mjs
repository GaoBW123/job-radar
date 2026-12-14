import { http, polite } from '../lib/http.mjs'
import { normalizeCities, stripHtml, toISO } from '../lib/normalize.mjs'

export const meta = { id: 'meituan', name: '美团', color: '#FFC300' }

const API = 'https://zhaopin.meituan.com/api/official/job/getJobList'
const PAGE_SIZE = 100

// 对应官网：/web/position?hiringType=4_6&jfJgList=11001_1100109
//   jobType 4/6        = 日常实习
//   jfJgList 11001     = 技术类（子类：1100101 测试 / 1100102 运维 / 1100105 算法 / 1100106 硬件 / 1100109 软件）
// 只筛「软件」用 subCode: ['1100109']（约 26 个）；技术类全部用 []（约 61 个）
const JF_SUB = []

export async function fetchAll() {
  const rows = []
  let pageNo = 1
  let total = Infinity
  while (rows.length < total && pageNo <= 10) {
    const { json } = await http(API, {
      method: 'POST',
      headers: {
        Referer: 'https://zhaopin.meituan.com/web/position?hiringType=4_6&jfJgList=11001_1100109',
        Origin: 'https://zhaopin.meituan.com',
      },
      body: {
        page: { pageNo, pageSize: PAGE_SIZE },
        jobShareType: '1',
        keywords: '',
        cityList: [],
        department: [],
        jfJgList: [{ code: '11001', subCode: JF_SUB }],
        jobType: [{ code: '4', subCode: ['6'] }],
        typeCode: ['6'],
        specialCode: [],
      },
    })
    const list = json?.data?.list ?? []
    total = Number(json?.data?.page?.totalCount ?? list.length)
    rows.push(...list.map(toJob))
    if (list.length === 0) break
    pageNo++
    await polite()
  }
  return rows
}

function toJob(j) {
  return {
    rawId: String(j.jobUnionId ?? ''),
    title: stripHtml(j.name ?? ''),
    category: j.jobFamily ?? '',
    cities: normalizeCities((j.cityList ?? []).map((c) => c?.name)),
    dept: (j.department ?? []).map((d) => d?.name).filter(Boolean).join(' / '),
    desc: stripHtml(j.jobDuty ?? ''),
    req: stripHtml(j.jobRequirement ?? ''),
    publishTime: toISO(j.firstPostTime ?? j.refreshTime ?? null),
    timeKind: j.firstPostTime ? 'publish' : 'update',
    url: `https://zhaopin.meituan.com/web/position/detail?jobUnionId=${j.jobUnionId}`,
  }
}
