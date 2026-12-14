import { http, polite } from '../lib/http.mjs'
import { normalizeCities, stripHtml, toISO } from '../lib/normalize.mjs'

export const meta = { id: 'netease', name: '网易', color: '#E60012' }

const API = 'https://hr.163.com/api/hr163/position/queryPage'
const PAGE_SIZE = 50

// 对应官网：/job-list.html?workType=1（workType=1 即实习）
// 网易的岗位类目是分层的，技术相关要同时抓这四类，光靠标题关键词会漏
//   01 技术 / 03 游戏程序 / 05 游戏测试 / 07 人工智能
const TECH_POST_TYPES = ['01', '03', '05', '07']

export async function fetchAll() {
  const rows = []
  for (const postType of TECH_POST_TYPES) {
    let page = 1
    let total = Infinity
    while (rows.length < 9999 && page <= 10) {
      const { json } = await http(API, {
        method: 'POST',
        headers: { Referer: 'https://hr.163.com/job-list.html?workType=1', Origin: 'https://hr.163.com' },
        body: { currentPage: page, pageSize: PAGE_SIZE, workType: '1', postType },
      })
      const data = json?.data ?? {}
      const list = Array.isArray(data.list) ? data.list : []
      if (page === 1) total = Number(data.total ?? list.length)
      rows.push(...list.map(toJob))
      if (list.length === 0 || page * PAGE_SIZE >= total) break
      page++
      await polite()
    }
    await polite()
  }
  return rows
}

function toJob(j) {
  return {
    rawId: String(j.id ?? ''),
    title: stripHtml(j.name ?? ''),
    category: j.firstPostTypeName ?? '',
    cities: normalizeCities(j.workPlaceNameList ?? []),
    dept: j.firstDepName ?? '',
    desc: stripHtml(j.description ?? ''),
    req: stripHtml(j.requirement ?? ''),
    publishTime: toISO(j.updateTime ?? null),
    // 网易接口只给了 updateTime（最近更新时间），没有原始发布时间
    timeKind: 'update',
    url: `https://hr.163.com/job-detail.html?id=${j.id}&lang=zh`,
    sourceTech: true,
    extra: j.productName ?? '',
  }
}
