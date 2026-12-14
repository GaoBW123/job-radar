// 本地静态服务：node scripts/serve.mjs（默认 http://127.0.0.1:8080）
// 额外提供 POST /api/refresh：触发一次真实采集，前端刷新按钮会调它
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const ROOT = path.resolve('web')
const PROJECT = path.resolve('.')
const PORT = Number(process.env.PORT || 8080)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}

let running = null
function runCrawl() {
  if (running) return running
  running = new Promise((resolve) => {
    const started = Date.now()
    const p = spawn(process.execPath, [path.join(PROJECT, 'crawler', 'index.mjs')], {
      cwd: PROJECT,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    p.stdout.on('data', (d) => { out += d })
    p.stderr.on('data', (d) => { out += d })
    p.on('close', (code) => {
      running = null
      resolve({ ok: code === 0, code, ms: Date.now() - started, log: out })
    })
    p.on('error', (e) => {
      running = null
      resolve({ ok: false, code: -1, ms: Date.now() - started, log: String(e.message) })
    })
  })
  return running
}

function readMeta() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'meta.json'), 'utf8'))
  } catch {
    return null
  }
}

http
  .createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0])

    // ---- 触发采集 ----
    if (req.method === 'POST' && url === '/api/refresh') {
      runCrawl().then((r) => {
        const meta = readMeta()
        const body = JSON.stringify({
          ok: r.ok,
          ms: r.ms,
          total: meta?.total ?? null,
          generatedAt: meta?.generatedAt ?? null,
          log: r.ok ? undefined : r.log.slice(-1200),
        })
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(body)
      })
      return
    }

    // ---- 静态文件 ----
    let file = path.join(ROOT, url === '/' ? 'index.html' : url)
    if (!file.startsWith(ROOT)) {
      res.writeHead(403).end('forbidden')
      return
    }
    fs.stat(file, (err, st) => {
      if (err || st.isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404')
        return
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      })
      fs.createReadStream(file).pipe(res)
    })
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log(`实习雷达 → http://127.0.0.1:${PORT}`)
    console.log('刷新按钮会调用 POST /api/refresh 触发一次真实采集')
  })
