// 统一的 HTTP 封装：超时、重试、限速、UA
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 每次请求之间随机停顿，避免把对方站点打疼 */
export async function polite(min = 350, max = 800) {
  await sleep(min + Math.random() * (max - min))
}

export async function http(url, opts = {}) {
  const {
    method = 'GET',
    headers = {},
    body = null,
    form = null,
    timeout = 25000,
    retries = 2,
    as = 'json',
  } = opts

  const init = {
    method,
    headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', ...headers },
    redirect: 'follow',
  }
  if (form) {
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
    init.body = new URLSearchParams(form).toString()
  } else if (body !== null) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }

  let lastErr
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), timeout)
    try {
      const res = await fetch(url, { ...init, signal: ac.signal })
      const text = await res.text()
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url.slice(0, 90)} :: ${text.slice(0, 120)}`)
      if (as === 'text') return { text, res }
      let json
      try {
        json = JSON.parse(text)
      } catch {
        throw new Error(`非 JSON 响应 ${url.slice(0, 90)} :: ${text.slice(0, 120)}`)
      }
      return { json, res, text }
    } catch (e) {
      lastErr = e
      if (attempt < retries) await sleep(1200 * (attempt + 1))
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastErr
}

/** 简易 cookie 串拼接 */
export function cookieString(setCookies = []) {
  return setCookies.map((c) => c.split(';')[0]).join('; ')
}
