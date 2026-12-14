import { http, polite } from '../lib/http.mjs'
import { normalizeCities, stripHtml, toISO } from '../lib/normalize.mjs'

export const meta = { id: 'baidu', name: '百度', color: '#2932E1' }

const API = 'https://talent.baidu.com/httservice/getPostListNew'
const REFFER = 'https://talent.baidu.com/jobs/list?recruitType=INTERN'
const PAGE_SIZE = 20 // 该接口上限就是 20，再大会报 Illegal argument : pageSize

// 对应官网：/jobs/list?recruitType=INTERN
//   recruitType INTERN = 实习
//   postType 1        = 技术类（不传的话 454 条里一大半是产品/运营）

export async function fetchAll() {
  const rows = []
  let curPage = 1
  let total = Infinity
  while (rows.length < total && curPage <= 30) {
    // 只认 form-urlencoded，传 JSON 会报 Illegal argument : recruitType
    const { json } = await http(API, {
      method: 'POST',
      form: {
        recruitType: 'INTERN',
        pageSize: PAGE_SIZE,
        keyWord: '',
        curPage,
        projectType: '',
        workPlace: '',
        postType: '1',
      },
      headers: { Referer: REFFER, Origin: 'https://talent.baidu.com' },
    })
    if (!json?.data) throw new Error(`百度返回异常: ${JSON.stringify(json).slice(0, 120)}`)
    const data = json.data
    const list = Array.isArray(data.list) ? data.list : []
    total = Number(data.total ?? list.length)
    rows.push(...list.map(toJob))
    if (list.length === 0) break
    curPage++
    await polite()
  }
  return rows
}

function toJob(j) {
  return {
    rawId: String(j.postId ?? j.jobId ?? ''),
    title: stripHtml(j.name ?? ''),
    category: j.postType ?? '',
    cities: normalizeCities(String(j.workPlace ?? '').split(/[,，、]/)),
    dept: j.bgShortName ?? '',
    desc: stripHtml(j.workContent ?? ''),
    req: stripHtml(j.serviceCondition ?? ''),
    publishTime: toISO(j.publishDate ?? null),
    url: `https://talent.baidu.com/jobs/detail/INTERN/${j.postId}?dev=0`,
    natureHint: /暑期/.test(String(j.projectType ?? '')) ? 'summer' : 'daily',
    sourceTech: true,
    extra: j.projectType ?? '',
  }
}
