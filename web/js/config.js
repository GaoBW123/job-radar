/* ============================================================
 * 实习雷达 · 运行配置
 *
 * REMOTE_BASE：云端数据目录地址（末尾不要带斜杠）
 *   留空 = 纯离线，只用打包进 App 的 data/jobs.js
 *   填上之后：启动时后台静默同步、下拉可用手动刷新、前台定时自动同步
 *
 * 常见填法：
 *   GitHub raw（推荐，缓存只有几分钟）：
 *     https://raw.githubusercontent.com/<用户名>/<仓库名>/main/web/data
 *   jsDelivr（国内快，但 @main 有 12 小时缓存，数据会"看起来刷不动"）：
 *     https://cdn.jsdelivr.net/gh/<用户名>/<仓库名>@main/web/data
 *   自己的服务器 / 对象存储（最稳）：
 *     https://your-domain.com/job-data
 *
 * AUTO_REFRESH_MINUTES：前台自动同步间隔（分钟），0 = 关闭自动同步
 *
 * REFRESH_API：可选。填了之后，点刷新会先 POST 这个地址让服务端立刻查一次，
 *   再拉取结果。只有当你把 scripts/serve.mjs 跑在一台常开的机器上时才需要填。
 *   例如：https://your-server.com/api/refresh
 *   （GitHub Pages / jsDelivr 这类纯静态托管没有这个接口，留空即可）
 *
 * GITHUB_TRIGGER：可选。填了之后，点刷新会直接调用 GitHub API 触发一次
 *   Actions 的 workflow_dispatch，然后轮询数据直到更新。
 *
 *   ⚠️ token 会随 App 分发出去，任何拆包的人都能拿到。
 *   请只创建 **fine-grained token**，并且只授权给这一个仓库：
 *     - 要触发 Actions（下方 GITHUB_TRIGGER）→ Actions: Read and write
 *     - 要在 App 里开关推送       → Variables: Read and write
 *   两个功能都想要就都勾上。最坏情况也只是"别人能触发你的任务 / 改你的开关"。
 *   更安全的做法是自建一个小代理，把 token 放在服务端（见 README）。
 * ============================================================ */
window.APP_CONFIG = {
  // 主源用 GitHub contents API：api.github.com 在你手机网络可用，直接返回原始文件
  // 注意未登录限 60 次/小时；App 约 10 分钟同步一次 + 手动刷新，够用
  REMOTE_BASE: 'https://api.github.com/repos/GaoBW123/job-radar/contents/web/data',
  // 备用数据源，主地址失败时按顺序重试
  REMOTE_MIRRORS: [
    'https://cdn.jsdelivr.net/gh/GaoBW123/job-radar@main/web/data',
    'https://raw.githubusercontent.com/GaoBW123/job-radar/main/web/data',
  ],
  AUTO_REFRESH_MINUTES: 10,
  REFRESH_API: '',

  GITHUB_TRIGGER: {
    enabled: true,
    owner: 'GaoBW123',
    repo: 'job-radar',
    workflow: 'crawl.yml',
    ref: 'main',
    token: '',        // ← 把 github_pat_xxx 粘到这里；带 token 的版本不要 push
    pushVariable: 'PUSH_ENABLED',   // 对应仓库里的 Actions Variable 名
  },
};
