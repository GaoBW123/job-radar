import { http, polite } from '../lib/http.mjs'
import { normalizeCities, stripHtml, toISO } from '../lib/normalize.mjs'

export const meta = { id: 'xiaohongshu', name: '小红书', color: '#FF2442' }

const BASE = 'https://job.xiaohongshu.com'
const REFERER = `${BASE}/campus/intern?positionName=&jobProjects=madang_trainee%2Cother_project&jobTypes=tech`
const PAGE_SIZE = 100

// 对应官网：/campus/intern?...&jobTypes=tech
//   recruitType 'intern' = 实习
//   jobTypes ['tech']    = 技术类；不传是 273 条，传了是 88 条（少的那部分全是产品/运营/设计）
// 注意 jobTypes 必须是数组，传字符串会 400 Bad Request

export async function fetchAll() {
  const rows = []
  let pageNum = 1
  let total = Infinity
  while (rows.length < total && pageNum <= 10) {
    const { json } = await http(`${BASE}/websiterecruit/position/pageQueryPosition`, {
      method: 'POST',
      headers: { Referer: REFERER, Origin: BASE },
      body: {
        recruitType: 'intern',
        positionName: '',
        pageNum,
        pageSize: PAGE_SIZE,
        jobTypes: ['tech'],
      },
    })
    if (json?.statusCode !== 200) throw new Error(`小红书返回 ${json?.statusCode} ${json?.errorMsg ?? ''}`)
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
    rawId: String(j.positionId ?? ''),
    title: stripHtml(j.positionName ?? ''),
    category: j.jobType ?? '',
    cities: normalizeCities(String(j.workplace ?? '').split(/[,，、]/)),
    dept: j.jobProjectName ?? '',
    desc: stripHtml(j.duty ?? ''),
    req: stripHtml(j.qualification ?? ''),
    publishTime: toISO(j.publishTime ?? null),
    url: `${BASE}/campus/intern/position/${j.positionId}`,
    sourceTech: true,
    extra: j.subDirectionName ?? '',
  }
}
