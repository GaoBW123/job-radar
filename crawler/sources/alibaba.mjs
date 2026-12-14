import { http, polite, cookieString } from '../lib/http.mjs'
import { normalizeCities, stripHtml, toISO } from '../lib/normalize.mjs'

export const meta = { id: 'alibaba', name: '阿里巴巴', color: '#FF6A00' }

// 实习岗在校园站 campus-talent.alibaba.com，不在 talent.alibaba.com
const BASE = 'https://campus-talent.alibaba.com'
const BATCH_ID = 100000560002
const PAGE_SIZE = 500

// 对应官网：/campus/position?batchId=100000560002&filterParams={"category":["11","28","27"]}
//   11 技术类 / 28 大模型应用 / 27 AI infra
// ⚠️ 不要用 subCategories 过滤！实测全量 372 条，带上 subCategories 只剩 234 条——
//    因为很多岗位的 categories 字段是 null（如「商品合规算法实习生」），会被直接筛掉。
//    所以这里拉全量，技术与否交给 normalize 按标题判定。
const SUB_CATEGORIES = ''
const LIST_PAGE = `${BASE}/campus/position?batchId=${BATCH_ID}`

async function session() {
  const page = await http(LIST_PAGE, {
    as: 'text',
    headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
  })
  const cookie = cookieString(page.res.headers.getSetCookie?.() ?? [])
  const token =
    page.text.match(/__token__\s*:\s*"([^"]+)"/)?.[1] ||
    cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ||
    null
  if (!token) throw new Error('阿里未取到 CSRF token')
  return { token, cookie }
}

export async function fetchAll() {
  const { token, cookie } = await session()
  const rows = []
  let pageIndex = 1
  let total = Infinity
  while (rows.length < total && pageIndex <= 20) {
    const { json } = await http(`${BASE}/position/search?_csrf=${token}`, {
      method: 'POST',
      headers: { 'X-XSRF-TOKEN': token, Cookie: cookie, Origin: BASE, Referer: LIST_PAGE },
      body: {
        batchId: BATCH_ID,
        pageIndex,
        pageSize: PAGE_SIZE,
        ...(SUB_CATEGORIES ? { subCategories: SUB_CATEGORIES } : {}),
        channel: 'campus_group_official_site',
        language: 'zh',
      },
    })
    if (json?.success !== true) throw new Error(`阿里返回异常: ${JSON.stringify(json).slice(0, 120)}`)
    const content = json.content ?? {}
    const list = Array.isArray(content.datas) ? content.datas : []
    total = Number(content.totalCount ?? list.length)
    rows.push(...list.map(toJob))
    if (list.length === 0) break
    pageIndex++
    await polite(300, 600)
  }
  return rows
}

function toJob(j) {
  const cats = Array.isArray(j.categories) ? j.categories.map((c) => c?.name ?? c).filter(Boolean) : []
  return {
    rawId: String(j.id ?? ''),
    title: stripHtml(j.name ?? ''),
    category: cats.join('/') || j.categoryName || '',
    cities: normalizeCities(j.workLocations ?? []),
    dept: j.department?.name ?? j.department ?? '',
    desc: stripHtml(j.description ?? ''),
    req: stripHtml(j.requirement ?? ''),
    publishTime: toISO(j.publishTime ?? j.modifyTime ?? null),
    timeKind: j.publishTime ? 'publish' : (j.modifyTime ? 'update' : 'publish'),
    url: `${BASE}/campus/position-detail?positionId=${j.id}`,
    extra: j.batchName ?? '',
  }
}
