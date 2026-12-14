// 岗位归一化：方向分类、城市清洗、技术岗判定、摘要

const DIRECTION_RULES = [
  ['algorithm', /算法|机器学习|深度学习|强化学习|大模型|LLM|NLP|自然语言|计算机视觉|多模态|AIGC|Agent|推荐|搜索|广告算法|训练|推理/i],
  ['test', /测试|QA|质量保障|测开/i],
  ['sre', /运维|SRE|DevOps|稳定性|可观测|基础设施|基础架构|云原生|容器|K8s|内核|编译/i],
  ['security', /安全|攻防|渗透|风控|情报|逆向/i],
  ['client', /客户端|iOS|Android|移动端|Flutter|React Native|鸿蒙|HarmonyOS/i],
  ['frontend', /前端|Web|H5|小程序|Node|React|Vue|全栈|跨端|可视化|低代码/i],
  ['data', /数据|数仓|BI|ETL|数据开发|数据治理|指标体系|画像/i],
  ['media', /音视频|图形|渲染|引擎|图像|视频|音频|编解码|3D|游戏客户端/i],
  ['embedded', /嵌入式|硬件|芯片|底层|驱动|FPGA|IC|固件|机器人|感知/i],
  ['backend', /后端|服务端|Java|Golang|Go开发|C\+\+|Python|PHP|架构|中间件|分布式|存储|数据库|微服务|研发工程师/i],
]

const TECH_HINT =
  /研发|开发|工程师|算法|技术|测试|运维|架构|后端|前端|客户端|数据|安全|嵌入式|芯片|硬件|基础架构|SRE|QA|智能体|大模型|多模态|具身|推理|评测|Agent/i
const NON_TECH =
  /产品经理|产品运营|运营|设计|视觉|交互|市场|销售|人力资源|招聘|财务|会计|法务|行政|客服|审核|内容|编辑|公关|品牌|战略|投资|商务|采购|供应链|物流|仓储|合规|培训|薪酬|用户研究|美术|策划|文案|增长|商业化/i

export function classifyDirection(text = '') {
  for (const [dir, re] of DIRECTION_RULES) if (re.test(text)) return dir
  return 'other'
}

/** 是否技术岗：先看来源给的类目，再看标题关键词 */
export function isTech(title = '', sourceCategory = '') {
  const cat = String(sourceCategory)
  if (/技术|研发|工程|算法|测试|运维|安全|数据/i.test(cat)) return true
  if (/非技术|设计类|产品类|运营类|市场类|职能/i.test(cat)) return false
  const t = String(title)
  if (NON_TECH.test(t) && !TECH_HINT.test(t)) return false
  return TECH_HINT.test(t)
}

const CITY_RE =
  /^(北京|上海|深圳|杭州|广州|成都|南京|武汉|西安|苏州|厦门|长沙|天津|重庆|合肥|青岛|济南|郑州|福州|东莞|珠海|香港|新加坡|远程)/

// 部分站点（如快手）城市字段给的是英文
const EN_CITY = {
  beijing: '北京', shanghai: '上海', shenzhen: '深圳', hangzhou: '杭州', guangzhou: '广州',
  chengdu: '成都', nanjing: '南京', wuhan: '武汉', xian: '西安', "xi'an": '西安', suzhou: '苏州',
  xiamen: '厦门', changsha: '长沙', tianjin: '天津', chongqing: '重庆', hefei: '合肥',
  qingdao: '青岛', jinan: '济南', zhengzhou: '郑州', fuzhou: '福州', dongguan: '东莞',
  zhuhai: '珠海', hongkong: '香港', 'hong kong': '香港', singapore: '新加坡', shenyang: '沈阳',
  dalian: '大连', harbin: '哈尔滨', changchun: '长春', kunming: '昆明', nanchang: '南昌',
  guiyang: '贵阳', taiyuan: '太原', shijiazhuang: '石家庄', wuxi: '无锡', ningbo: '宁波',
  foshan: '佛山', remote: '远程',
}

export function normalizeCities(input) {
  const raw = Array.isArray(input) ? input : String(input ?? '').split(/[,，、/|;；\s]+/)
  const out = new Set()
  for (const item of raw) {
    const s = String(item ?? '').trim()
    if (!s) continue
    const en = EN_CITY[s.toLowerCase()]
    if (en) {
      out.add(en)
      continue
    }
    const m = s.match(CITY_RE)
    if (m) out.add(m[1])
    else if (s.length <= 4 && /市$/.test(s)) out.add(s.replace(/市$/, ''))
  }
  return [...out]
}

export function stripHtml(s = '') {
  return String(s)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

export function toISO(v) {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') return new Date(v).toISOString()
  const s = String(v).trim().replace(/\//g, '-')
  if (/^\d{13}$/.test(s)) return new Date(Number(s)).toISOString()
  if (/^\d{10}$/.test(s)) return new Date(Number(s) * 1000).toISOString()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T00:00:00+08:00`).toISOString()
  // 国内招聘站返回的 "2026-12-14 17:51:11" 是北京时间；
  // GitHub Actions 跑在 UTC 时区，直接 new Date() 会把它当成 UTC，整体偏 8 小时
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(s)) {
    return new Date(s.replace(' ', 'T') + '+08:00').toISOString()
  }
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export function truncate(s, n = 220) {
  const t = String(s ?? '')
  return t.length > n ? t.slice(0, n) + '…' : t
}

export function natureOf(title, hint) {
  if (hint) return hint
  return /暑期|summer/i.test(String(title)) ? 'summer' : 'daily'
}
