import { http, polite } from '../lib/http.mjs'
import { normalizeCities, stripHtml, toISO } from '../lib/normalize.mjs'

export const meta = { id: 'baidu', name: '百度', color: '#2932E1' }

const API = 'https://talent.baidu.com/httservice/getPostListNew'
const REFFER = 'https://talent.baidu.com/jobs/list?recruitType=INTERN'
const PAGE_SIZE = 20 // 该接口上限就是 20，再大会报 Illegal argument : pageSize

// 对应官网：/jobs/list?recruitType=INTERN
//   recruitType INTERN = 实习
//   postType 1        = 技术类（不传的话 454 条里一大半是产品/运营）

async function fetchPage(curPage) {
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
  return { list, total: Number(data.total ?? list.length) }
}

export async function fetchAll() {
  // 接口每页最多 20 条：先拿第一页的总数，剩余页 3 路并发（每页之间仍稍作停顿）
  const first = await fetchPage(1)
  const pageCount = Math.min(Math.max(1, Math.ceil(first.total / PAGE_SIZE)), 30)
  const pages = [first.list]
  let next = 2
  async function worker() {
    while (next <= pageCount) {
      const p = next++
      await polite(150, 350)
      const r = await fetchPage(p)
      if (r.list.length) pages[p - 1] = r.list
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, Math.max(0, pageCount - 1)) }, () => worker()))
  const rows = []
  for (let i = 1; i <= pageCount; i++) {
    const list = pages[i - 1] || []
    if (list.length) rows.push(...list.map(toJob))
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
