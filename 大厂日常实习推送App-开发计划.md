# 大厂日常实习岗位实时推送 App —— 开发计划

> 目标：一个能聚合各大厂**日常实习 · 技术类**岗位、并按增量推送提醒的手机 App。
> 技术路线：原生 HTML / CSS / JS 写页面 → HBuilderX 打包成 App。
> 文档版本：v1.0　日期：2026-12-14

---

## 0. 先说三个结论（省得走弯路）

**结论一：这个产品的难点不在前端，在数据。**
前端页面 3 天能出原型，但"数据从哪来、能不能稳定拿到"决定了项目生死。
所以计划里把 **第 1 周设为 Go / No-Go 关卡**：先花 2~3 天只做数据源验证，通了再写 UI。

**结论二：纯 HTML/CSS/JS 直接 fetch 大厂接口，会被浏览器跨域（CORS）拦死。**
哪怕接口是公开的，浏览器也过不去。所以架构上必须有一层"数据层"（自己跑脚本 / 跑服务端 / 用 GitHub Actions 定时生成 JSON），前端只读这一份 JSON。

**结论三："实时推送"要分三级，不要一上来就做真·离线推送。**
- L1 前台轮询 + 本地通知 → **MVP 就做这个，1 天能跑通**
- L2 服务端定时采集 + 客户端增量拉取 → 第 2~3 周
- L3 真·离线推送（App 关了也能收到）→ 需要厂商通道 / 上架，个人项目成本极高，**MVP 阶段不建议做**
- 另有一条"降维打击"路线：推送走 **Bark / Server酱 / 飞书机器人 / 邮件**，App 只负责浏览。零成本、当天可用，非常推荐作为过渡。

---

## 1. 需求定义：先把"日常实习技术岗"说清楚

大厂实习分三种，混在一起会做出一堆噪音：

| 类型 | 特点 | 是否要 |
|---|---|---|
| 暑期实习（Summer Intern） | 有固定开窗时间，集中招聘 | 可选，可单独 tab |
| **日常实习（Rolling）** | 全年滚动、按业务线零散发布、**招满即撤** | ✅ **重点** |
| 校招 / 社招 | 非实习 | ❌ 过滤掉 |

日常实习的特性直接决定了产品设计：
1. **生命周期短** → 需要较高频轮询，"下架"要能感知
2. **发布分散、没规律** → 用户真正怕的是"漏"，所以产品核心是**增量发现**，不是"全量索引"
3. **同岗位在多个城市/多个 BG 重复发** → 需要聚合去重

**筛选规则（写进代码的判定逻辑）**

```
技术岗 = 标题/类别 命中 {后端, 前端, 客户端, 算法, 数据, 测试, 运维/SRE, 安全, 嵌入式, 音视频, 图形, 基础架构}
实习  = 标题或类型 含 "实习" 且不含 {校招, 社招, 应届, 暑期}（暑期单独开关）
有效  = 状态为"在招"，发布时间或首次发现时间在 N 天内
```

**支持公司（首批 8~10 家）**
字节跳动、腾讯、阿里巴巴（淘天/阿里云/通义）、美团、百度、快手、小红书、网易、京东、拼多多、滴滴、蚂蚁、哔哩哔哩、华为。

**支持城市**
北京、上海、深圳、杭州、广州、成都、南京、武汉、西安、苏州、厦门、长沙 + "远程"。

---

## 2. 可行性拆解：三个卡点

### 卡点 A：数据源（决定性）

好消息是：**大部分大厂招聘站用的是无鉴权 JSON 接口，不是必须登录**。已核实过的有：

| 公司 | 接口 | 形态 | 可信度 |
|---|---|---|---|
| 腾讯 | `GET https://careers.tencent.com/tencentcareer/api/post/Query` | 公开 JSON，无鉴权，`pageSize` 支持到 2000 | ✅ 已核实（多个开源项目在用） |
| 美团 | `POST https://zhaopin.meituan.com/api/official/job/getJobList` | 公开 JSON，无鉴权、无特殊 Header；分页参数是**嵌套**的 `{"page":{"pageNo":N,"pageSize":500}}`；有轻微限流，需退避重试 | ✅ 已核实 |
| 字节跳动 | `jobs.bytedance.com` 站内公开搜索接口 | 公开接口，搜索即返回较完整字段 | 🟡 社区经验，需实测 |
| 其余各家 | `talent.alibaba.com` / `talent.baidu.com` / `zhaopin.kuaishou.cn` / `job.xiaohongshu.com` / `hr.163.com` / `zhaopin.jd.com` … | 多为 SPA + JSON 接口，部分需 Cookie/Referer/签名 | 🟡 需逐家实测 |

**调研方法（每家 30 分钟，照做即可）**
1. 打开官网 → F12 → Network → 筛 Fetch/XHR → 清空 → 点"搜索"
2. 找到返回 job 列表的那条请求，右键 **Copy as cURL**
3. 粘到终端跑，逐个删 Header，看**最简可复现请求**是哪几个参数（通常只要 `Referer` + `User-Agent`）
4. 记录：URL / Method / 必要 Header / Body / 响应字段 / 分页方式 / 是否有 sign·timestamp·nonce
5. 用关键词 `实习` + 分页翻到底，看总条数、看"日常"和"暑期"怎么区分
6. 结论写进 `crawler/sources/<公司>.md`，**不要凭记忆**

**评级标准**
- 🟢 无签名、无 Cookie、GET/POST 直连 → 直接写采集器
- 🟡 需要 Cookie 或 Referer 或简单签名 → 写采集器但要处理过期
- 🔴 有滑块/风控/必须登录 → 放弃，改用手动录入或第三方源

### 卡点 B：跨域（CORS）

浏览器里 `fetch('https://careers.tencent.com/...')` 100% 失败。三种解法：

1. **构建期采集**（推荐）：GitHub Actions / 本地 cron 跑 Node 脚本，把结果写成 `jobs.json` 托管到支持 CORS 的地方（jsDelivr CDN、Gitee Pages、自己的服务器）。App 只 fetch 这一个文件。**本项目主推这个。**
2. **自建代理**：Node 起一个 `/api/jobs` 转发。可控但要服务器、要运维、国内域名要备案。
3. **开发期代理**：Vite 的 `server.proxy` 或一个 20 行的 `scripts/dev-proxy.js`，只在本地开发时用。

### 卡点 C：推送

| 级别 | 实现 | 成本 | 送达率 |
|---|---|---|---|
| L1 | 前台 `setInterval` 轮询 + `plus.push.createMessage()` 本地通知 | 0 | 只在 App 打开时有效 |
| L1.5 | 服务端采集后推给 **Bark / Server酱 / PushPlus / 飞书机器人 / 邮件** | 0 | **高，且当天可用** |
| L2 | 后台任务定时拉取（Android 保活困难，会被系统杀） | 低 | 不稳定 |
| L3 | uni-push 2.0 / 个推 / 极光 + 华为·小米·OPPO·vivo 厂商通道 | 高（要各厂商开发者账号 + 应用上架） | 高 |

**建议**：MVP 做 L1 + L1.5。L3 放到"产品验证有价值之后"再说。

---

## 3. 架构总览

```
┌──────────────────────────────────────────────────────────┐
│  采集层（离线跑，不在手机上）                              │
│  crawler/  →  每家一个 source 模块  →  normalize 统一字段   │
│            →  diff 对比上次快照  →  写 data/jobs.json      │
│  运行环境：GitHub Actions（cron 每 15 分钟）/ 本地 Node      │
└───────────────────────┬──────────────────────────────────┘
                        │ 静态 JSON（走 CDN，带 CORS）
┌───────────────────────▼──────────────────────────────────┐
│  前端（HTML/CSS/JS，HBuilderX 打包）                       │
│  api.js 取数 → store.js 存状态 → pages 渲染                │
│  platform.js 抹平 浏览器 / plus 运行时差异                  │
└───────────────────────┬──────────────────────────────────┘
                        │
┌───────────────────────▼──────────────────────────────────┐
│  通知层（可选）  本地通知 / Bark / 飞书机器人               │
└──────────────────────────────────────────────────────────┘
```

**关键设计：`platform.js` 适配层。**
同一套代码，浏览器里能跑（开发调试），HBuilderX 里也能跑（打包成 App）。

```js
// web/js/platform.js
export const isApp = typeof window.plus !== 'undefined'
export const storage = {
  get: (k) => isApp ? plus.storage.getItem(k) : localStorage.getItem(k),
  set: (k, v) => isApp ? plus.storage.setItem(k, v) : localStorage.setItem(k, v),
}
export function notify(title, content) {
  if (isApp) plus.push.createMessage(content, '', { title })   // 本地通知
  else if (window.Notification?.permission === 'granted') new Notification(title, { body: content })
}
```

---

## 4. 数据层设计

### 4.1 统一数据结构（Job Schema）

这是全项目最重要的契约，先定死再写代码。

```jsonc
{
  "id": "tencent:1234567890",        // companyId + 官方岗位 ID，去重主键
  "company": "腾讯",
  "companyId": "tencent",
  "title": "后台开发实习生（深圳）",
  "direction": "backend",             // backend|frontend|client|algorithm|data|test|sre|security|other
  "cities": ["深圳", "北京"],
  "nature": "daily",                  // daily 日常实习 | summer 暑期实习
  "category": "tech",                 // tech | non-tech
  "publishTime": "2026-12-13T10:20:00+08:00",
  "firstSeenAt": "2026-12-13T10:35:12+08:00",  // ★ 我们第一次抓到的时间 = 判断"新"的依据
  "url": "https://careers.tencent.com/...",    // 官方投递页
  "tags": ["Go", "分布式"],
  "summary": "负责……" ,                          // 仅存摘要，不存全文
  "status": "open"                    // open | closed
}
```

**为什么要有 `firstSeenAt`**：官方 `publishTime` 常常不准、或者有更新会变。用"我们第一次看到它的时间"来判断新岗位，最稳。展示上则用 `publishTime` 排序。

### 4.2 采集器骨架

```js
// crawler/sources/tencent.js
export const meta = { id: 'tencent', name: '腾讯', rate: '15m' }

export async function fetchAll() {
  const out = []
  for (let pageIndex = 1; ; pageIndex++) {
    const url = `https://careers.tencent.com/tencentcareer/api/post/Query`
      + `?timestamp=${Date.now()}&countryId=&cityId=&bgIds=&productId=`
      + `&categoryId=&parentCategoryId=&keyword=&pageIndex=${pageIndex}`
      + `&pageSize=200&language=zh-cn&area=cn`
    const res = await fetch(url, { headers: { Referer: 'https://careers.tencent.com/' } })
    const json = await res.json()
    const list = json?.Data?.Posts ?? []
    out.push(...list.map(toRaw))
    if (out.length >= (json?.Data?.Count ?? 0) || list.length === 0) break
    await sleep(800 + Math.random() * 700)   // 必须限速
  }
  return out
}

const toRaw = (p) => ({
  rawId: p.PostId,
  title: p.RecruitPostName,
  city: p.LocationName,
  url: p.PostURL,
  publishTime: p.LastUpdateTime,
  desc: p.Responsibility,
})
```

**通用要求**
- 每站请求间隔 500~1500ms 随机
- 单站失败不影响其他站（`Promise.allSettled`）
- 每次运行记录 `logs/2026-12-14T12-00.json`：各站耗时、条数、错误
- User-Agent 用正常浏览器 UA，不要伪装成爬虫

### 4.3 归一化 + 去重 + 增量

```js
// crawler/normalize.js
export function normalize(raw, meta) {
  return {
    id: `${meta.id}:${raw.rawId}`,
    company: meta.name,
    companyId: meta.id,
    title: clean(raw.title),
    direction: classifyDirection(raw.title + ' ' + (raw.desc ?? '')),
    cities: splitCities(raw.city),
    nature: /暑期/.test(raw.title) ? 'summer' : 'daily',
    category: isTech(raw.title) ? 'tech' : 'non-tech',
    publishTime: toISO(raw.publishTime),
    url: raw.url,
    summary: truncate(stripHtml(raw.desc), 200),
    status: 'open',
  }
}
```

**diff 逻辑**

```js
// crawler/diff.js
export function diff(prevJobs, nextJobs) {
  const prevMap = new Map(prevJobs.map(j => [j.id, j]))
  const added = [], removed = []
  for (const j of nextJobs) {
    if (!prevMap.has(j.id)) { j.firstSeenAt = now(); added.push(j) }
    else { j.firstSeenAt = prevMap.get(j.id).firstSeenAt; prevMap.delete(j.id) }
  }
  for (const j of prevMap.values()) removed.push({ id: j.id, closedAt: now() })
  return { added, removed }
}
```

- **主键**：`companyId:rawId`
- **兜底主键**（后者无 ID 时）：`sha1(company + title + cities + url)`
- **下架判定**：连续 2 次抓取未出现才置 `closed`（避免偶发失败误伤）
- **快照**：`data/snapshot.json` 只存 `{id: {firstSeenAt, lastSeenAt, status}}`，控制体积

### 4.4 托管与分发

| 方案 | 成本 | 优点 | 缺点 |
|---|---|---|---|
| **GitHub Actions + jsDelivr** | 0 | 全自动、CORS 友好、无需服务器 | cron 有 5~20 分钟延迟；国内 jsDelivr 偶发不稳 |
| Gitee Pages / 国内 OSS | ~0~5元/月 | 国内快 | 需实名、可能审核 |
| 自建轻量服务器 | 24~60元/月 | 完全可控，可做 L3 推送、可按用户订阅过滤 | 要运维、域名要备案 |
| 云函数（腾讯云 FC / 阿里 FC） | 免费额度内 0 | 有定时触发器、国内快 | 冷启动、调试麻烦 |

**建议路径**：先用 GitHub Actions 跑通（Week 2），产品验证后再迁自建服务（Week 5+）。因为有 `api.js` 抽象，换 baseURL 即可。

GitHub Actions 最小可用配置：

```yaml
# .github/workflows/crawl.yml
name: crawl
on:
  schedule: [{ cron: '*/15 * * * *' }]
  workflow_dispatch:
jobs:
  run:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { persist-credentials: true }
      - uses: actions/setup-node@v4
        with: { node-version: '20' }
      - run: npm ci --omit=dev
      - run: node crawler/index.js
      - run: |
          git config user.name  "job-bot"
          git config user.email "bot@example.com"
          git add data/
          git commit -m "data: $(date -u +%FT%TZ)" || echo "no change"
          git push
```

> 注意：GitHub 的 cron 在高峰期会延迟，且仓库 60 天无活动会自动停用定时任务 —— 这也是后期要迁到自建服务的理由。

### 4.5 别忘了：可能不需要自己写爬虫

这类需求已有成熟开源实现，可以直接参考接口细节、甚至复用数据：

- [Bynlk/JobHunter](https://github.com/Bynlk/JobHunter) —— 聚合多平台实习/校招，对接 12 家大厂 JSON API
- [haofu794/campus-nav](https://github.com/haofu794/campus-nav) —— 1022 家企业、3 万+ 岗位，GitHub Actions 每天 07:00 更新
- [Enzoding/JobHunt-CLI](https://github.com/enzoding/jobhunt-cli) —— 30+ 家公司的采集 CLI
- [career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) —— 各厂 provider 实现，含接口坑位注释（很值钱）
- [jobsearchradar](https://pypi.org/project/jobsearchradar/1.1.1/) —— 每日更新的中国岗位数据集

**结论**：你的护城河不是爬虫，是"日常实习技术岗"的筛选准确度、去重质量、推送体验。**采集器写 3~5 家就够了**，其余用现成数据兜底。省下的时间全砸在 UI 和筛选逻辑上。

---

## 5. 前端设计

### 5.1 技术选型

| 项 | 选择 | 理由 |
|---|---|---|
| 语言 | 原生 HTML + CSS + ES Module JS | 符合你的想法；零框架心智负担 |
| 构建 | **Vite（可选但推荐）** | 热更新 + 开发代理解决 CORS + build 出静态文件，产物照样丢给 HBuilderX |
| 路由 | 自己写 30 行的 hash 路由 | 页面只有 4 个，不需要 Vue Router |
| 状态 | 一个 50 行的发布订阅 store | 够用 |
| 存储 | `localStorage` / `plus.storage`（经 `platform.js`） | 数据量 < 5MB |
| 样式 | 原生 CSS + CSS 变量 + `prefers-color-scheme` | 深色模式免费 |
| 组件 | 手写（卡片、抽屉、Toast、骨架屏） | 避免引入 UI 库增加打包体积 |

> 如果不用 Vite：直接写 `index.html` + `<script type="module">`，用 `scripts/dev-proxy.js` 代理，`npx serve` 起本地服务。效果差不太多。

### 5.2 目录结构

```
job/
├─ app/                        # HBuilderX 打包工程（最终产物在这）
│  ├─ manifest.json
│  ├─ index.html
│  └─ static/                  # 由 web/ 构建而来
├─ web/                        # 开发源码
│  ├─ index.html
│  ├─ css/{base,theme,layout,card}.css
│  ├─ js/
│  │  ├─ main.js               # 入口
│  │  ├─ router.js             # hash 路由
│  │  ├─ store.js              # 全局状态
│  │  ├─ api.js                # 取数 + 缓存 + 增量
│  │  ├─ platform.js           # plus / browser 适配
│  │  ├─ pages/{list,detail,filter,mine}.js
│  │  ├─ components/{job-card,drawer,toast,skeleton,empty}.js
│  │  └─ utils/{date,text,storage}.js
│  └─ mock/jobs.json           # 前端先行开发用的假数据
├─ crawler/
│  ├─ index.js
│  ├─ sources/{tencent,meituan,bytedance}.js
│  ├─ normalize.js
│  ├─ diff.js
│  └─ store.js
├─ data/{jobs.json,snapshot.json}
├─ scripts/dev-proxy.js
└─ .github/workflows/crawl.yml
```

### 5.3 页面清单与交互

**① 岗位列表（首页）**
```
┌─────────────────────────────┐
│ 🔍 搜索岗位/公司        ⚙️   │
│ [全部城市▾][全部方向▾][最新▾] │
├─────────────────────────────┤
│ 🎉 今日新增 23 个岗位         │
├─────────────────────────────┤
│ [字节] 后端开发实习生          │
│ 北京·上海 | Go 分布式 | 2小时前│
│                        ☆  ✕  │
├─────────────────────────────┤
│ ...                          │
└─────────────────────────────┘
```
- 骨架屏 → 数据到位后替换
- 下拉刷新（`touchstart/move` 手写，或 `plus` 下拉）
- 上拉加载更多（每页 20 条）
- 卡片左滑/按钮："忽略"；点星："收藏"
- 冷启动先渲染本地缓存，再静默请求增量（秒开）

**② 筛选抽屉（底部弹出）**
公司多选 · 城市多选 · 方向多选 · 时间范围（24h / 3天 / 7天 / 全部）· 只看未读 · 只看收藏 · 重置 / 确定

**③ 岗位详情**
标题 / 公司 / 城市 / 发布时间 + **首次发现时间** / 标签 / JD 摘要 /
主按钮：**「去官网投递」**（`window.open` 或 `plus.runtime.openURL`）/
次按钮：收藏 · 标记已投 · 忽略 · 复制链接

> 「去官网投递」必须是主按钮。既是产品价值，也是合规护城河——你只做发现，不做代理。

**④ 我的**
统计（累计发现 / 已收藏 / 已投递）/ 我的订阅关键词 / 通知开关 / 刷新频率 / 数据来源与免责声明 / 版本号

**⑤ 订阅（可并入"我的"）**
关键词 + 城市 + 方向 → 命中即通知。MVP 只做 1 条订阅，够用。

### 5.4 数据流

```
启动
 ├─ 读 localStorage 缓存 → 立即渲染（<100ms）
 ├─ fetch jobs.json（带 If-None-Match / 版本号）→ 合并
 ├─ diff：firstSeenAt > lastOpenAt 的算"新" → 红点 + 本地通知
 └─ 写入缓存 + 更新 lastOpenAt
```

**`api.js` 关键实现**

```js
const BASE = 'https://cdn.jsdelivr.net/gh/<user>/<repo>@data'  // 换服务器只改这一行

export async function fetchJobs({ timeout = 8000 } = {}) {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), timeout)
  try {
    const r = await fetch(`${BASE}/jobs.json?v=${Date.now()}`, { signal: ac.signal })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.json()
  } finally { clearTimeout(t) }
}
```

---

## 6. HBuilderX 打包与推送

### 6.1 建工程

1. HBuilderX → 文件 → 新建 → 项目 → 选 **5+App**（HTML5+）
   - 如果你的版本已隐藏该模板：建 **普通项目**，手动放一个 `manifest.json`，HBuilderX 会自动识别为 5+App
2. 把 `web/` 构建产物拷进工程根目录
3. `manifest.json` 填：
   - 应用名称 / 版本号 / 包名（`com.yourname.jobpush`）
   - **AppID**：点"重新获取"需登录 DCloud 账号（免费）
   - 图标（1024×1024 + 各尺寸，用 `icon.png` 自动生成）
   - 启动图 / 启动背景色
   - 权限：`Network`（必须）、`Push`（若做通知）、`Storage`
4. 调试：手机连 USB → 运行 → 运行到手机或模拟器（**免打包，秒级热更新**）
5. 打包：发行 → 原生App-云打包 → Android → 用 DCloud 公共测试证书 → 生成 APK
6. iOS：需要 Apple 开发者账号（￥688/年）+ 证书 + Profile，**建议放最后**

### 6.2 打包前检查清单

- [ ] 所有网络请求走 `https`
- [ ] 冷启动有缓存兜底，无网也能看到上次数据
- [ ] 弱网/超时/500 都有明确提示和重试按钮
- [ ] 手机返回键行为正确（`plus.key.addEventListener('backbutton')`）
- [ ] 状态栏、安全区适配（`env(safe-area-inset-bottom)`）
- [ ] 深色模式
- [ ] 首次启动有引导（"点这里进入官网投递"）
- [ ] 免责声明可访问

### 6.3 推送落地顺序

1. **先做 L1**：`plus.push.createMessage()` 本地通知，验证通知栏能弹
2. **再做 L1.5**：采集脚本跑完若有新增，POST 给 Bark / 飞书机器人 —— 当天下班前就能"真推送"
3. L3 只在确认产品有用后再碰；届时建议整体迁移到 **uni-app**（换 uni-push，配置厂商通道）

---

## 7. 合规与风控

个人项目也要守住底线，否则随时被掐断：

1. **只抓公开列表页**，不碰任何简历、用户信息、登录态内容
2. **只存摘要 + 官方链接**，不存 JD 全文，不镜像整站
3. **控制频率**：单站 ≥ 15 分钟一次，串行 + 随机延迟
4. **尊重 robots.txt** 与站点条款；遇到 403/验证码立刻停，不要硬刚
5. **导流回官方投递页** —— 这是最有力的合规理由
6. App 内放**免责声明**：数据来自公开招聘页面，仅供个人学习参考，不构成任何保证，以官网为准
7. **不商用、不收费、不做简历代投**
8. 数据源随时可能失效 → 架构上要能"某站挂掉不影响整体"（`allSettled` + 降级读旧快照）

---

## 8. 排期（4 周 / 约 20 个工作日）

| 周 | 目标 | 交付物 | 验收标准 |
|---|---|---|---|
| **W0**（2~3天） | **🔥 Go/No-Go 关卡** | `crawler/sources/*.md` 调研笔记 + 一个能跑的 `probe.js` | **至少 3 家能拿到"日常实习技术岗"的完整列表**（含标题/城市/时间/链接） |
| W1 | 前端骨架 | 列表页 + 筛选 + 详情 + mock 数据，浏览器可跑 | 手机浏览器打开体验流畅，滚动 60fps |
| W2 | 数据打通 | 采集器 3 家 + GitHub Actions + 前端接真数据 | App 里看到真实的、去重后的岗位 |
| W3 | 产品完整 | 收藏/已投/忽略 + 订阅 + 本地通知 + 设置 + 缓存 | 关网能用，有新增能弹通知 |
| W4 | 打包上线 | HBuilderX 云打包 APK + 图标 + 引导 + 免责 | 装到真机，连续用 3 天不崩 |

**如果 W0 不过关**（比如大厂全上风控），立刻切 Plan B：
→ 只做"聚合展示 + 手动/半自动录入 + 关键词高亮"，或者直接消费开源数据集。
**不要在拿不到数据的情况下继续写 UI**，这是这个项目最常见的死法。

---

## 9. 里程碑验收

- **M1（W1 末）**：`web/` 用 mock 数据跑通 4 个页面，能装进 HBuilderX 出 APK
- **M2（W2 末）**：`jobs.json` 每 15 分钟自动更新，App 能展示真实岗位
- **M3（W3 末）**：增量识别准确 —— 手动造一个"新岗位"，App 5 分钟内弹通知
- **M4（W4 末）**：真机 3 天稳定，冷启动 < 1s，无崩溃

---

## 10. 风险清单

| 风险 | 概率 | 影响 | 应对 |
|---|---|---|---|
| 大厂接口加签名/风控 | 高 | 致命 | W0 先验证；多源冗余；降级读旧数据 |
| GitHub Actions 定时不准/被停 | 中 | 中 | 后期迁自建服务或云函数；加 `workflow_dispatch` 手动触发 |
| jsDelivr 国内访问不稳 | 中 | 中 | 换 Gitee / 国内 OSS / 自建 |
| 岗位分类不准，噪音多 | 高 | 中 | 分类规则外置成 JSON，边用边调；加"忽略/误报"反馈 |
| 后台保活失败，推送不准 | 高 | 中 | 用 L1.5（Bark/飞书）兜底 |
| 打包体积大 | 低 | 低 | 不引框架、不引 UI 库 |
| iOS 上架门槛 | 高 | 低 | 先只做 Android |

---

## 11. 立刻可执行的 Day 1 清单

1. 装 Node 20 + HBuilderX，新建 `5+App` 空工程，跑通"Hello"到手机
2. 写 `crawler/probe.js`：只打**腾讯**和**美团**两个接口，打印前 5 条
3. 打开 3 家官网，F12 找接口，把最简 cURL 记进笔记
4. 手写 `web/index.html` + `job-card` + mock `jobs.json`，把列表页跑起来
5. 定死 `Job` Schema（本文 4.1），后面所有代码都对着它写

---

## 附：一句话总结

> 用 **GitHub Actions 定时采集 → 静态 JSON → 前端增量 diff → 本地/IM 通知** 这条链，
> 4 周能做出一个真的能用的日常实习雷达；
> 而"真·离线推送"和"12 家全自研爬虫"是最容易把人拖死的两个坑，先绕开。
