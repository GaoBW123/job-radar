# 实习雷达 · 大厂日常实习技术岗

把各家大厂官网在招的**日常实习技术岗**聚合成一个列表，点进去直接跳官网投递。

当前状态：**7 家公司、296 个在招技术实习岗位，全部按官方筛选条件抓取，链接逐个验证可打开。**

![列表页](probe/shots/01-list.png)

---

## 架构（最终形态）

**采集只发生在 GitHub，App 只负责展示和一个开关。**

```
GitHub Actions（每 15 分钟）
   ├─ 1. 抓取  ──> data/jobs.json ──> 3. 提交回仓库
   ├─ 2. 推送（受 PUSH_ENABLED 控制，失败不阻塞）
   │
   └─> 仓库 / CDN
          ├─> App 拉取（启动静默 + 前台定时 + 手动同步）
          └─> App 上改 PUSH_ENABLED -> 影响下一次第 2 步
```

三件事互不干扰：

| 关掉什么 | 结果 |
|---|---|
| 推送 | 数据照常更新，App 照常能看到新岗位 |
| App | 推送照常到达手机 |
| 手动刷新 | 只是少了个入口，Actions 照常跑 |

---

## 一、现在就能跑

```bash
# 1. 看页面（不需要起服务，双击也行）
双击 web/index.html

# 2. 或起个本地服务，手机同 Wi-Fi 访问
node scripts/serve.mjs        # http://127.0.0.1:8080

# 3. 手动查一次（Windows 下双击 手动刷新.cmd 也行）
node crawler/index.mjs        # 抓全部，会生成 new-jobs.json
node crawler/index.mjs --notify   # 抓完后按推送开关决定推不推
node crawler/index.mjs baidu      # 只抓某一家
```

---

## 二、数据源（按你给的筛选条件实现）

| 公司 | 接口 | 关键参数 | 抓到 |
|---|---|---|---|
| 阿里巴巴 | `POST campus-talent.alibaba.com/position/search` | `batchId=100000560002`、`channel=campus_group_official_site`，**不要传 subCategories** | **69** |
| 小红书 | `POST job.xiaohongshu.com/websiterecruit/position/pageQueryPosition` | `recruitType=intern`、`jobTypes=["tech"]` | **61** |
| 快手 | `GET zhaopin.kuaishou.cn/recruit/e/api/v1/open/positions/simple` | `positionNatureCode=C002`、`positionCategoryCode=J0011,J0012`、`workLocationCode=domestic`（HMAC 签名） | **50** |
| 网易 | `POST hr.163.com/api/hr163/position/queryPage` | `workType=1`、`postType ∈ {01,03,05,07}` | **42** |
| 哔哩哔哩 | `POST jobs.bilibili.com/api/campus/position/positionList` | `postCode=["13","01"]`、`practiceTypes=["1"]`、`workTypeList=["0"]`、`recruitType=null`（需 CSRF+Cookie） | **32** |
| 百度 | `POST talent.baidu.com/httservice/getPostListNew` | `recruitType=INTERN`、`postType=1`，**必须 form 编码** | **25** |
| 美团 | `POST zhaopin.meituan.com/api/official/job/getJobList` | `jobType=[{code:"4",subCode:["6"]}]`（日常实习）、`jfJgList=[{code:"11001"}]`（技术类） | **17** |
| 滴滴 | Moka 通道，返回加密串 | — | 未接入 |
| 蚂蚁 | 纯前端 SPA，接口在网关后 | — | 未接入 |

### 两条可切换的开关

你给的 URL 里有两处是「子类」而不是「大类」，我按大类抓的，想严格按 URL 改一行即可：

| 公司 | 当前 | 严格按你给的 URL |
|---|---|---|
| 美团 | `crawler/sources/meituan.mjs` → `JF_SUB = []`（技术类全部） | `JF_SUB = ['1100109']`（只软件，约 26 个） |
| 快手 | `CATEGORY = 'J0011,J0012'`（算法+工程） | `CATEGORY = 'J0012'`（只工程类，约 170 个） |

### 踩过的坑

1. **百度**只认 `application/x-www-form-urlencoded`，传 JSON 报 `Illegal argument : recruitType`；`pageSize` 上限 20。
2. **B站**的 `postCode`/`workTypeList` 必须是**数组**，`recruitType` 要传 `null`；传 `1` 会退化成全量校招。它还有 CSRF（`/api/auth/v1/csrf/token` + `X-CSRF` 头 + Cookie）。
3. **快手**要签名：`HMAC-SHA256(时间戳 + 排序后的 query + 密钥)`，头里带 `sign`、`signTimestamp`。
4. **阿里**实习在 `campus-talent.alibaba.com`（不是 `talent.alibaba.com`），要页面里的 `__token__` + `set-cookie` + `X-XSRF-TOKEN`；参数叫 `subCategories` 不是 `categories`。
5. **小红书**详情页路由是 `/campus/intern/position/:id`（路径参数），不是 `?positionId=`。
6. **滴滴**的实习岗在 Moka，接口返回前端加密串；**蚂蚁**是阿里云 yuyan 框架 SPA，两个都需要真浏览器抓包才能继续。
7. **阿里的 `subCategories` 是个坑**：全量 372 条，带上 `subCategories="11,28,27"` 只剩 234 条——因为大量岗位的 `categories` 字段是 `null`（比如「商品合规算法实习生」），会被直接筛掉。所以现在拉全量、按标题判技术岗（372 → 241 → 过 30 天剩 69）。

### 刷新按钮

- **跑着本地服务时**（`node scripts/serve.mjs` 后访问 http 地址）：点刷新会 `POST /api/refresh` → 真的跑一次采集（约 20 秒）→ 重新拉数据，有新增会提示「发现 N 个新岗位」。
- **直接双击 html（file://）时**：数据是生成时写死的，刷新只会提示去电脑上跑 `node crawler/index.mjs`。

这是纯静态页面的固有限制：要真正做到"随时打开都是新的"，得有一个定时跑采集的地方（见下一节）。

---

## 自动检查 + 推送

每隔一段时间自动跑采集，发现**新岗位**就推到手机。推送走 IM 机器人，不依赖 App、不需要上架、不需要厂商通道。

### 第一步：配一个推送通道（选一个就行）

| 通道 | 适合 | 怎么拿 |
|---|---|---|
| **飞书群机器人** | 最推荐，免费无条数限制，通知及时 | 群设置 → 群机器人 → 添加 → 自定义机器人 → 复制 Webhook |
| 企业微信群机器人 | 公司用企微 | 群设置 → 群机器人 → 复制 Webhook |
| 钉钉群机器人 | 公司用钉钉 | 群设置 → 智能群助手 → 添加机器人 |
| **Bark** | iOS，最省事 | App Store 装 Bark → 复制 URL |
| Server酱 | 推到微信服务号 | sct.ftqq.com 登录拿 SendKey（免费版每天 5 条） |
| PushPlus | 推到微信公众号 | pushplus.plus 登录拿 token |

配置方式：复制 `.env.example`，把对应变量填上；或直接设系统环境变量（GitHub Actions 里设成 Secrets）。

配好后先验证：

```bash
node crawler/notify.mjs --test      # 发一条测试消息
```

### 第二步：选一种运行方式

**方式 A：本地守护进程（建议先跑这个）**

```bash
node scripts/watch.mjs                    # 每 15 分钟一轮
INTERVAL_MINUTES=30 node scripts/watch.mjs
```

关掉终端就停。想开机自启可以用 Windows 任务计划程序：触发器设为「登录时」，操作填 `node D:\...\scripts\watch.mjs`。

**方式 B：GitHub Actions（电脑关机也能跑）**

1. 把整个项目推到 GitHub 仓库
2. Settings → Secrets and variables → Actions → 新建 Secrets，名字和 `.env.example` 里一致
3. `.github/workflows/crawl.yml` 已配好 `7,22,37,52 * * * *`（每 15 分钟，错开整点高峰），推上去自动开始
4. 也可手动触发：Actions → crawl-and-notify → Run workflow

它每轮会把 `data/` 和 `web/data/` 提交回仓库，前端数据也跟着更新。

> ⚠️ GitHub 的 cron 高峰期会延迟几分钟，最小粒度 5 分钟；而且 runner 在国外，抓国内这些站点**可能变慢或被限流**，建议先本地跑一轮看耗时再决定。

### 推送开关（开着才推，关掉只更新数据）

推送与否是**采集端**的决定，所以开关落在 GitHub 仓库的一个 Variable 上（`PUSH_ENABLED`）。
App 里的开关只是去改这个变量，不参与实际判断——这样即使 App 关着，判断也依然生效。

三种改法，效果一样：

| 方式 | 操作 |
|---|---|
| **App 里点开关**（最方便） | 「我的 → 推送通知」，需要 `config.js` 里配好 GitHub token |
| GitHub 网页 | Settings → Secrets and variables → **Variables** → `PUSH_ENABLED` = `true` / `false` |
| 仓库里没有这个变量 | 视为**开启**（默认推） |

**关掉之后**：抓取和提交照常跑，只是不发消息——数据照样是新的，App 打开就能看到，只是手机不响。

这件事靠 workflow 里的三处设计保证：

```yaml
- name: 抓取岗位                 # 永远跑
- name: 推送新岗位
  if: vars.PUSH_ENABLED != 'false'
  continue-on-error: true        # 推送失败也不拖累后面
- name: 提交数据
  if: always()                   # 就算推送挂了，数据也要更新
```

`continue-on-error` + `if: always()` 这两个是重点：少了任何一个，"推送出问题"都会连带导致"App 数据不更新"。

### 推送长什么样

```
发现 3 个新岗位

【阿里巴巴】
· 商品合规算法实习生｜杭州
  https://campus-talent.alibaba.com/campus/position-detail?positionId=199910980001

【快手】
· Agent研发实习生-【电商】｜杭州
  https://zhaopin.kuaishou.cn/recruit/e/#/official/trainee/job-info/33723

当前在招 296 个 · 2026/12/14 14:04:33
```

「新岗位」的判定是 `firstSeenAt == 本轮时间`，即**第一次被抓到**，不是按官网发布时间算——所以哪怕官网排序很乱（比如百度），也不会漏。

### 30 天规则

超过 **30 天**没更新过的岗位不再展示（`crawler/index.mjs` 里的 `MAX_AGE_DAYS`）。
时间字段用的是各站自己的「更新时间 / 刷新时间」，当前数据里最老的岗位是 29 天。

想放宽：

```bash
MAX_AGE_DAYS=60 node crawler/index.mjs      # PowerShell: $env:MAX_AGE_DAYS=60; node crawler/index.mjs
```

---

## 三、链接验证

`node probe/checkurl.mjs` 会真的用无头浏览器逐个打开详情页，确认页面里出现了对应岗位标题：

```
alibaba      ✅ 命中  智多星-工业制造数据实习生
kuaishou     ✅ 命中  Agent研发实习生-【电商】
meituan      ✅ 命中  软件交付决策规划实习生
xiaohongshu  ✅ 命中  【28/29届】国际化全栈实习生（转正机会）
netease      ✅ 命中  游戏测试工程师（模拟生活类）
baidu        ✅ 命中  AI通信互联研发工程师（J107858）
bilibili     ✅ 命中  视频多模态大模型算法实习生
```

---

## 四、目录结构

```
job/
├─ web/                    ← HBuilderX 打包工程（也是可直接打开的网页）
│  ├─ index.html
│  ├─ manifest.json        5+App 配置
│  ├─ css/app.css
│  ├─ js/config.js         云端地址 / 自动同步间隔
│  ├─ js/app.js
│  └─ data/jobs.js         由爬虫生成，前端直接 <script> 引入
├─ crawler/
│  ├─ index.mjs            采集入口
│  ├─ lib/{http,normalize,store}.mjs
│  ├─ notify.mjs           推送（飞书/钉钉/企微/Bark/Server酱/PushPlus）
│  └─ sources/*.mjs        每家一个模块
├─ data/                   原始采集结果
├─ scripts/
│  ├─ serve.mjs            本地静态服务（带 /api/refresh）
│  └─ watch.mjs            本地定时守护进程
├─ .github/workflows/crawl.yml   GitHub Actions 定时任务
├─ .env.example            推送通道配置模板
└─ probe/                  接口探测 / 链接校验 / 截图工具（开发用，可删）
```

---

## 五、HBuilderX 打包

### 打包前必读：三条数据路径

App 里的数据从哪来，取决于 `web/js/config.js` 里的 `REMOTE_BASE`：

| 场景 | REMOTE_BASE | 行为 |
|---|---|---|
| 双击 html / 打包后没配 | 空 | 只读打包进去的 `data/jobs.js`，刷新会提示去跑脚本 |
| 本地开发 | 空 + `node scripts/serve.mjs` | 刷新会触发一次真实采集（约 20 秒） |
| **打包成 App（推荐）** | 填 CDN 地址 | 启动时后台静默同步、手动刷新拉云端、前台定时自动同步 |

填法：

```js
// web/js/config.js
window.APP_CONFIG = {
  REMOTE_BASE: 'https://raw.githubusercontent.com/<用户名>/<仓库名>/main/web/data',
  AUTO_REFRESH_MINUTES: 10,
};
```

> ⚠️ **别用 jsDelivr 的 `@main` 存这份数据**。实测它的 `cache-control` 是
> `s-maxage=43200`（12 小时），我拉了一个刚更新的文件，返回的 `age` 已经是 39535 秒。
> 也就是说 Actions 跑完了，你点刷新可能还是拿到十几小时前的旧数据——"刷了个寂寞"。
>
> 要实时就用 GitHub raw（缓存几分钟），或者自己的服务器。

**点一下让 GitHub 立刻查**（可选）：

```js
GITHUB_TRIGGER: {
  enabled: true,
  owner: 'yourname',
  repo: 'job-radar',
  workflow: 'crawl.yml',
  ref: 'main',
  token: 'github_pat_xxx',   // 只勾 Actions: Read and write
},
```

填了之后点刷新会：调 `workflow_dispatch` → 轮询 `meta.json` 的 `generatedAt` → 变了就拉新数据。

> 这条路技术上完全可行（GitHub API 的 CORS 我验过：preflight 204，`allow-headers` 含 `Authorization`），
> 但有两个代价：
> 1. **token 会随 App 分发出去**，拆包就能拿到。缓解办法是只给 `Actions: write`、只授权单仓库；
>    更稳妥是自己搭个小代理把 token 放服务端。
> 2. **延迟 30~150 秒**：GitHub 要排队 + 起容器 + 抓 20 秒，不是点完就出来。
>
> 日常用其实不需要它——Actions 每 15 分钟自己会跑，你点刷新只是"拉一下最新"，1 秒就完事。
> 这个功能适合"我刚在官网看到个岗，想立刻确认雷达里有没有"。

**自动刷新有三层**：

1. 启动时后台静默同步一次（先秒开本地快照，再无缝换成云端数据）
2. 前台每 `AUTO_REFRESH_MINUTES` 分钟拉一次（页面不可见时自动跳过）
3. 从后台切回前台 / 网络恢复时补拉一次（监听 `resume` 与 `visibilitychange`）

想在「我的」页确认状态：会显示「云端 · 刚刚」或「本地快照」。

> 打包后 WebView 仍然受 CORS 限制，但 jsDelivr 和 GitHub raw 都返回 `Access-Control-Allow-Origin: *`，所以能直接拉。

### 刷新与推送的关系

**两条独立链路，只共享同一份 `jobs.json`：**

```
              ┌─→ CDN(jobs.json) ─→ App 刷新（自动/手动）
采集程序(cron) ─┤
              └─→ notify 模块 ──→ IM 机器人 ─→ 手机通知
```

- App 关着、后台被杀，**照样收推送**（推送走的是 IM，不经过 App）
- App 刷新失败、断网，也**不影响推送**
- 推送发出来了但你没点开，App 下次同步时那几个岗位照样在列表里，还会标「新」

所以不需要为了推送去做 uni-push / 厂商通道，也不用担心 Android 后台保活——那是"App 自己推送"才要解决的问题。

### 为什么 App 不能自己查

不是设计取舍，是浏览器内核的限制。这三个坑在调试时都真实遇到过：

| 障碍 | 具体表现 |
|---|---|
| 同源策略 | 这些接口都不返回 `Access-Control-Allow-Origin`，WebView 里 `fetch` 直接被拦 |
| 签名 | 快手要 `HMAC-SHA256(时间戳 + query + 密钥)`，密钥只能打进客户端，拆包就能拿 |
| CSRF / Cookie | B站要先取 token 再带 Cookie，阿里同理，跨域下拿不到对方 Cookie |

所以「查」必须由一个不受同源策略约束的程序做——也就是 `crawler/`。它在你电脑上跑（手动 / watch），或在 GitHub 上跑（Actions），本质是同一份代码。

### CDN 是什么，必须要吗

CDN = 只存静态文件、离你近的缓存服务器。jsDelivr 能直接托管 GitHub 仓库里的文件，所以填一个 URL 就够了。

**不是必须的**：`REMOTE_BASE` 也可以填：

- GitHub raw：`https://raw.githubusercontent.com/<用户>/<仓库>/main/web/data`（能下，但国内慢）
- 你自己的服务器 / 对象存储（最稳，需要备案的话另说）

只要那个地址能返回 `jobs.json` 且带 `Access-Control-Allow-Origin: *`，App 就能拉。

---

1. HBuilderX → 文件 → 新建 → 项目 → **5+App**（模板隐藏了就用「普通项目」，保留 `manifest.json` 也会被识别）
2. 把 `web/` 整个目录作为工程根目录导入
3. `manifest.json` 里点「重新获取」拿 AppID（登录 DCloud 账号，免费），填包名、图标
4. 真机调试：运行 → 运行到手机（免打包、秒级刷新）
5. 发行 → 原生 App-云打包 → Android → DCloud 公共测试证书 → 出 APK

iOS 需要 Apple 开发者账号（￥688/年），建议最后再做。

---

## 六、下一步

- [ ] 滴滴（Moka 加密）与蚂蚁：需要浏览器端解密/抓包
- [ ] 接 GitHub Actions，每 15 分钟自动跑
- [ ] 真·离线推送（uni-push / 厂商通道）
- [ ] 方向分类基于关键词，个别会误判，边用边调 `crawler/lib/normalize.mjs`

---

## 七、合规说明

- 只抓各公司**公开**招聘页面的岗位列表，不涉及任何个人信息
- 只做「发现」，**投递一律跳官网**，不代投、不留存简历
- 串行 + 随机延迟，不做高频轮询
- 数据仅供参考，一切以企业官方发布为准
