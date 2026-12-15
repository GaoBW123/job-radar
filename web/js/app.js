/* ============================================================
 * 实习雷达 · 前端逻辑
 * 纯原生 JS，无框架、无构建；数据来自 data/jobs.js
 * ============================================================ */
(function () {
  'use strict';

  // ---------- 常量 ----------
  var PAGE_SIZE = 30;
  var FAV_KEY = 'jobradar.fav.v1';
  var FILTER_KEY = 'jobradar.filter.v1';
  var CLOUD_CACHE_KEY = 'jobradar.cloud.v1';

  // ---------- 运行配置 ----------
  var CFG = window.APP_CONFIG || {};
  var REMOTE_BASE = String(CFG.REMOTE_BASE || '').replace(/\/+$/, '');
  var MIRRORS = (Array.isArray(CFG.REMOTE_MIRRORS) ? CFG.REMOTE_MIRRORS : [])
    .map(function (u) { return String(u || '').replace(/\/+$/, ''); })
    .filter(Boolean);
  var AUTO_MIN = Number(CFG.AUTO_REFRESH_MINUTES || 0);
  var REFRESH_API = String(CFG.REFRESH_API || '');
  var GH = CFG.GITHUB_TRIGGER || {};
  var GH_ON = !!(GH.enabled && GH.owner && GH.repo && GH.token);
  var lastSyncAt = 0;
  var syncing = false;

  var DIRECTIONS = {
    algorithm: '算法',
    backend: '后端',
    frontend: '前端',
    client: '客户端',
    data: '数据',
    test: '测试',
    sre: '运维/基建',
    security: '安全',
    media: '音视频',
    embedded: '嵌入式',
    other: '研发其他'
  };

  var COMPANY_COLORS = {
    kuaishou: '#FF4906',
    meituan: '#FFC300',
    baidu: '#2932E1',
    xiaohongshu: '#FF2442',
    netease: '#E60012',
    bilibili: '#00A1D6',
    alibaba: '#FF6A00',
    didi: '#FF7F41',
    ant: '#1677FF'
  };

  var COMPANY_SHORT = {
    kuaishou: '快',
    meituan: '美',
    baidu: '百',
    xiaohongshu: '红',
    netease: '网',
    bilibili: 'B',
    alibaba: '阿',
    didi: '滴',
    ant: '蚂'
  };

  var TIME_OPTS = [
    { k: 'all', label: '不限' },
    { k: '1', label: '24 小时内' },
    { k: '3', label: '3 天内' },
    { k: '7', label: '7 天内' }
  ];

  // ---------- DOM ----------
  var $ = function (id) { return document.getElementById(id); };
  var listEl = $('list');
  var statLine = $('statLine');
  var searchInput = $('searchInput');
  var searchBox = document.querySelector('.search');
  var detailEl = $('detail');
  var detailBody = $('detailBody');
  var detailFoot = $('detailFoot');
  var sheetEl = $('sheet');
  var sheetBody = $('sheetBody');
  var maskEl = $('mask');
  var toastEl = $('toast');
  var mineEl = $('mine');

  // ---------- 状态 ----------
  var state = {
    all: [],
    meta: {},
    remote: false,
    cached: false,
    sourceBase: '',
    tab: 'list',
    q: '',
    onlyFav: false,
    sort: 'publish',
    filters: { companies: [], cities: [], directions: [], time: 'all' },
    fav: loadFav(),
    visible: [],
    rendered: 0,
    current: null
  };

  // ---------- 工具 ----------
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function loadFav() {
    try {
      var raw = localStorage.getItem(FAV_KEY);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch (e) {
      return new Set();
    }
  }

  function saveFav() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(Array.from(state.fav))); } catch (e) {}
  }

  function loadFilter() {
    try {
      var raw = localStorage.getItem(FILTER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function saveFilter() {
    try { localStorage.setItem(FILTER_KEY, JSON.stringify(state.filters)); } catch (e) {}
  }

  // 上次成功同步到云端的完整数据：重进 App 时先显示它，再后台刷新
  function loadCloudCache() {
    try {
      var raw = localStorage.getItem(CLOUD_CACHE_KEY);
      if (!raw) return null;
      var c = JSON.parse(raw);
      if (c && Array.isArray(c.jobs) && c.jobs.length) return c;
    } catch (e) {}
    return null;
  }

  function saveCloudCache(data) {
    if (!data || !data.jobs || !data.jobs.length || !data.meta || !data.meta.generatedAt) return;
    try {
      localStorage.setItem(CLOUD_CACHE_KEY, JSON.stringify({
        savedAt: Date.now(),
        meta: data.meta,
        jobs: data.jobs
      }));
    } catch (e) {
      console.warn('[cache] ' + e.message);
    }
  }

  function timeAgo(iso) {
    if (!iso) return '';
    var t = new Date(iso).getTime();
    if (isNaN(t)) return '';
    var diff = Date.now() - t;
    if (diff < 0) return '刚刚';
    var m = Math.floor(diff / 60000);
    if (m < 1) return '刚刚';
    if (m < 60) return m + ' 分钟前';
    var h = Math.floor(m / 60);
    if (h < 24) return h + ' 小时前';
    var d = Math.floor(h / 24);
    if (d < 30) return d + ' 天前';
    return fmtDate(iso);
  }

  function fmtDate(iso) {
    if (!iso) return '未知';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '未知';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  // 「新」只标 24 小时内发布的，否则满屏都是 NEW，反而没信息量
  function isNew(job) {
    return daysAgo(job.publishTime || job.firstSeenAt) < 1;
  }

  function daysAgo(iso) {
    if (!iso) return Infinity;
    var t = new Date(iso).getTime();
    if (isNaN(t)) return Infinity;
    return (Date.now() - t) / 86400000;
  }

  function toast(msg, duration) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    requestAnimationFrame(function () { toastEl.classList.add('is-show'); });
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      toastEl.classList.remove('is-show');
      setTimeout(function () { toastEl.hidden = true; }, 220);
    }, duration || 1800);
  }

  function openUrl(url) {
    if (!url) return;
    if (window.plus && window.plus.runtime && window.plus.runtime.openURL) {
      window.plus.runtime.openURL(url);
      return;
    }
    var w = window.open(url, '_blank');
    if (!w) location.href = url;
  }

  // ---------- 数据加载 ----------
  function load(reset) {
    var cached = loadCloudCache();
    var bundledGen = (window.__META__ && window.__META__.generatedAt) || '';
    if (cached && cached.meta && cached.meta.generatedAt && cached.meta.generatedAt > bundledGen) {
      state.all = cached.jobs;
      state.meta = cached.meta;
      state.cached = true;
      return done();
    }
    if (window.__JOBS__ && window.__JOBS__.length) {
      state.all = window.__JOBS__;
      state.meta = window.__META__ || {};
      return done();
    }
    // 兜底：从 json 拉（需要 http 环境）
    fetch('data/jobs.json', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (arr) {
        state.all = arr;
        return fetch('data/meta.json').then(function (r) { return r.json(); }).then(function (m) { state.meta = m; });
      })
      .then(done)
      .catch(function () { done(true); });
  }

  function done(failed) {
    if (failed || !state.all.length) {
      listEl.innerHTML =
        '<div class="empty"><div class="empty__icon">📡</div>' +
        '<div class="empty__title">没有读到数据</div>' +
        '<div class="empty__desc">请确认 data/jobs.js 存在。<br/>在项目根目录运行：<br/><code>node crawler/index.mjs</code></div></div>';
      statLine.textContent = '数据加载失败';
      return;
    }
    var saved = loadFilter();
    if (saved) {
      state.filters = {
        companies: Array.isArray(saved.companies) ? saved.companies : [],
        cities: Array.isArray(saved.cities) ? saved.cities : [],
        directions: Array.isArray(saved.directions) ? saved.directions : [],
        time: saved.time || 'all'
      };
    }

    updateStatLine();
    document.querySelector('[data-quick="new"]').classList.toggle('is-active', state.filters.time === '1');

    applyFilters(true);
    updateFavBadge();

    // 配了云端地址的话：启动后后台静默同步一次，并开启前台定时同步
    if (REMOTE_BASE) {
      silentSync();
      setupAutoSync();
    }
  }

  // ---------- 云端同步 ----------
  // 主地址 + 备用地址，前一个失败就换下一个
  function remoteBases() {
    var list = [REMOTE_BASE].concat(MIRRORS).filter(Boolean);
    var out = [];
    for (var i = 0; i < list.length; i++) if (out.indexOf(list[i]) === -1) out.push(list[i]);
    return out;
  }

  // 带超时的 JSON 请求：raw 在部分网络下会一直挂着，不设超时会把同步和刷新都卡死
  function getJson(base, name, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 20000) : null;
    function done() { if (timer) { clearTimeout(timer); timer = null; } }
    var headers = {};
    // GitHub contents API 需要 raw 媒体类型才会直接返回文件内容，而不是 base64 包装
    if (base.indexOf('api.github.com') !== -1) headers.Accept = 'application/vnd.github.raw';
    return fetch(base + '/' + name + '?t=' + Date.now(), {
      cache: 'no-store',
      headers: headers,
      signal: ctrl ? ctrl.signal : undefined,
    })
      .then(function (r) {
        if (!r.ok) throw new Error(name + ' HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) { done(); return j; }, function (e) { done(); throw e; });
  }

  function fetchRemote() {
    var bases = remoteBases();
    if (!bases.length) return Promise.reject(new Error('未配置云端地址'));

    var idx = 0;
    function attempt() {
      if (idx >= bases.length) return Promise.reject(new Error('所有数据源都不可用'));
      var base = bases[idx++];
      return Promise.all([
        getJson(base, 'jobs.json', 12000),
        getJson(base, 'meta.json', 8000).catch(function () { return null; }),
      ])
        .then(function (res) {
          if (!Array.isArray(res[0]) || !res[0].length) throw new Error('数据为空');
          lastSyncAt = Date.now();
          state.sourceBase = base;
          if (idx > 1) console.info('[sync] 用了备用源:', base);
          saveCloudCache({ jobs: res[0], meta: res[1] });
          return { jobs: res[0], meta: res[1] };
        })
        .catch(function (e) {
          console.warn('[sync] ' + base + ' 失败(' + e.message + ')，换下一个');
          return attempt();
        });
    }
    return attempt();
  }

  function silentSync() {
    if (syncing || !REMOTE_BASE) return;
    syncing = true;
    var before = new Set(state.all.map(function (j) { return j.id; }));
    fetchRemote()
      .then(function (data) {
        state.remote = true;
        var added = applyFetched(data, before);
        if (added > 0) toast('同步到 ' + added + ' 个新岗位', 2600);
      })
      .catch(function (e) {
        console.warn('[sync] ' + e.message);
      })
      .then(function () { syncing = false; });
  }

  var autoTimer = null;

  // ---------- 直接触发 GitHub Actions ----------
  function ghHeaders() {
    return {
      Authorization: 'Bearer ' + GH.token,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    }
  }

  function ghVarName() {
    return GH.pushVariable || 'PUSH_ENABLED'
  }

  function ghVarUrl() {
    return 'https://api.github.com/repos/' + encodeURIComponent(GH.owner) + '/' + encodeURIComponent(GH.repo) + '/actions/variables/' + encodeURIComponent(ghVarName())
  }

  // 读推送开关：变量不存在 = 默认开启（和 workflow 里的判断一致）
  function getPushState() {
    if (!GH_ON) return Promise.reject(new Error('未配置 GitHub token'));
    return fetch(ghVarUrl(), { headers: ghHeaders() }).then(function (r) {
      if (r.status === 404) return { exists: false, on: true };
      if (r.status === 401) throw new Error('token 无效');
      if (r.status === 403) throw new Error('token 缺 Variables 权限');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json().then(function (j) { return { exists: true, on: String(j.value) !== 'false' }; });
    });
  }

  // 写推送开关：有就 PATCH，没有就新建
  function setPushState(on) {
    var value = on ? 'true' : 'false';
    return getPushState().then(function (st) {
      var req = st.exists
        ? fetch(ghVarUrl(), { method: 'PATCH', headers: ghHeaders(), body: JSON.stringify({ name: ghVarName(), value: value }) })
        : fetch('https://api.github.com/repos/' + encodeURIComponent(GH.owner) + '/' + encodeURIComponent(GH.repo) + '/actions/variables', {
            method: 'POST', headers: ghHeaders(), body: JSON.stringify({ name: ghVarName(), value: value }),
          });
      return req.then(function (r) {
        if (r.status === 204 || r.status === 201) return true;
        if (r.status === 401) throw new Error('token 无效');
        if (r.status === 403) throw new Error('token 缺 Variables 写权限');
        throw new Error('HTTP ' + r.status);
      });
    });
  }

  function pushSwitchHtml() {
    return '<button id="pushSwitch" class="switch" role="switch" aria-checked="unknown" aria-label="推送开关"></button>';
  }

  function initPushSwitch() {
    var btn = $('pushSwitch');
    if (!btn) return;

    if (!GH_ON) {
      btn.disabled = true;
      btn.title = '需在 web/js/config.js 里配置 GitHub token';
      return;
    }

    getPushState()
      .then(function (st) {
        btn.classList.toggle('is-on', st.on);
        btn.setAttribute('aria-checked', st.on ? 'true' : 'false');
      })
      .catch(function (e) {
        btn.disabled = true;
        btn.title = e.message;
        console.warn('[push] ' + e.message);
      });

    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      var next = !btn.classList.contains('is-on');
      btn.disabled = true;
      setPushState(next)
        .then(function () {
          btn.classList.toggle('is-on', next);
          btn.setAttribute('aria-checked', next ? 'true' : 'false');
          toast(next ? '已开启推送' : '已关闭推送 · 岗位数据仍会更新', 2600);
        })
        .catch(function (e) {
          toast('设置失败：' + e.message, 3200);
        })
        .then(function () { btn.disabled = false; });
    });
  }

  function triggerGitHub() {
    var url =
      'https://api.github.com/repos/' +
      encodeURIComponent(GH.owner) + '/' +
      encodeURIComponent(GH.repo) + '/actions/workflows/' +
      encodeURIComponent(GH.workflow || 'crawl.yml') + '/dispatches';

    return fetch(url, {
      method: 'POST',
      headers: ghHeaders(),
      body: JSON.stringify({ ref: GH.ref || 'main' }),
    }).then(function (r) {
      if (r.status === 204) return true;
      if (r.status === 401) throw new Error('GitHub token 无效');
      if (r.status === 404) throw new Error('仓库或 workflow 找不到');
      if (r.status === 403) throw new Error('token 权限不足（需 Actions: write）');
      throw new Error('GitHub 返回 ' + r.status);
    });
  }

  // 轮询 meta 时先走 jsDelivr/raw，避免把 GitHub API 每小时 60 次的额度耗在轮询上；失败再试 API
  function fetchMeta() {
    var all = remoteBases();
    // 轮询 meta 时先走 jsDelivr/raw，避免把 GitHub API 每小时 60 次的额度耗在频繁轮询上
    var bases = all.filter(function (b) { return b.indexOf('api.github.com') === -1; })
      .concat(all.filter(function (b) { return b.indexOf('api.github.com') !== -1; }));
    var i = 0;
    function next() {
      if (i >= bases.length) return Promise.reject(new Error('所有数据源都不可用'));
      var base = bases[i++];
      return getJson(base, 'meta.json', 6000).catch(function (e) {
        console.warn('[wait] ' + base + ' 失败(' + e.message + ')，换下一个');
        return next();
      });
    }
    return next();
  }

  // 数据文件里的 generatedAt 变了，说明 Actions 已经跑完并提交
  function waitForFreshData(prevGen, timeoutMs) {
    var deadline = Date.now() + (timeoutMs || 150000);
    return new Promise(function (resolve, reject) {
      (function tick() {
        if (Date.now() > deadline) {
          reject(new Error('150 秒内没等到新数据，可能还在排队或数据源有缓存'));
          return;
        }
        fetchMeta()
          .then(function (m) {
            if (m && m.generatedAt && m.generatedAt !== prevGen) { resolve(m); return; }
            setTimeout(tick, 2500);
          })
          .catch(function () { setTimeout(tick, 4000); });
      })();
    });
  }
  function setupAutoSync() {
    if (!REMOTE_BASE || !AUTO_MIN || autoTimer) return;

    // 前台每 30 秒看一眼，到点了才真的去拉
    autoTimer = setInterval(function () {
      if (document.hidden) return;
      if (Date.now() - lastSyncAt < AUTO_MIN * 60000) return;
      silentSync();
    }, 30000);

    // App 从后台回到前台 / 页面重新可见时补一次
    var onWake = function () {
      if (document.hidden) return;
      if (Date.now() - lastSyncAt > 60000) silentSync();
    };
    document.addEventListener('resume', onWake); // 5+App 生命周期
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('online', onWake);
  }

  function updateStatLine() {
    var gens = state.meta.generatedAt ? timeAgo(state.meta.generatedAt) : '';
    statLine.textContent =
      '共 ' + state.all.length + ' 个在招技术实习 · 近 30 天 · ' + (gens ? '更新于 ' + gens : '');
  }

  // ---------- 刷新 ----------
  // 两种模式：
  //   1) 跑着本地服务（http）→ 先 POST /api/refresh 触发一次真实采集，再重新拉数据
  //   2) 直接双击打开（file://）→ 数据是生成时写死的，只能提示去跑脚本
  function fetchData() {
    var t = Date.now();
    return Promise.all([
      fetch('data/jobs.json?t=' + t, { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }),
      fetch('data/meta.json?t=' + t, { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; }),
    ]).then(function (res) {
      return { jobs: res[0], meta: res[1] };
    });
  }

  function applyFetched(data, before) {
    var arr = data.jobs;
    if (!Array.isArray(arr) || !arr.length) throw new Error('数据为空');
    var added = arr.filter(function (j) { return !before.has(j.id); }).length;
    state.all = arr;
    // 用数据自己的生成时间，别拿刷新时间冒充
    if (data.meta && data.meta.generatedAt) state.meta.generatedAt = data.meta.generatedAt;
    updateStatLine();
    applyFilters(true);
    return added;
  }

  function refreshData() {
    var btn = $('btnRefresh');
    if (btn.classList.contains('is-spinning')) return;
    btn.classList.add('is-spinning');

    var before = new Set(state.all.map(function (j) { return j.id; }));

    function finish(msg, ms) {
      btn.classList.remove('is-spinning');
      if (msg) toast(msg, ms);
    }

    // 0) 配了 GitHub 触发：让 Actions 立刻跑一次，再等数据更新
    if (GH_ON && REMOTE_BASE) {
      var prevGen = state.meta.generatedAt;
      var dispatched = false;
      toast('已请求 GitHub 执行，通常 30~90 秒…', 150000);
      triggerGitHub()
        .then(function () { dispatched = true; return waitForFreshData(prevGen, 150000); })
        .then(fetchRemote)
        .then(function (data) {
          state.remote = true;
          var added = applyFetched(data, before);
          finish(added > 0 ? '发现 ' + added + ' 个新岗位' : '已是最新 · 共 ' + state.all.length + ' 个岗位', 2600);
        })
        .catch(function (e) {
          console.warn('[github] ' + e.message);
          finish((dispatched ? '已触发 GitHub，但' : '触发失败：') + e.message, 4000);
        });
      return;
    }

    // 1) 配了云端：直接拉远端，这是打包成 App 后的主要路径
    if (REMOTE_BASE) {
      // 如果远端还提供了「立刻查一次」的接口，就先触发它再拉数据
      var trigger = REFRESH_API
        ? fetch(REFRESH_API, { method: 'POST' }).catch(function (e) {
            console.warn('[refresh] 触发接口失败，直接拉数据:', e.message);
          })
        : Promise.resolve();

      toast(REFRESH_API ? '正在让服务器查一次…' : '正在同步云端…', 90000);

      trigger
        .then(fetchRemote)
        .then(function (data) {
          state.remote = true;
          var added = applyFetched(data, before);
          finish(added > 0 ? '发现 ' + added + ' 个新岗位' : '已是最新 · 共 ' + state.all.length + ' 个岗位', 2400);
        })
        .catch(function (e) {
          console.warn('[refresh] 云端失败，试本地:', e.message);
          refreshLocal(before, finish);
        });
      return;
    }

    refreshLocal(before, finish);
  }

  // 2) 没配云端：靠本地服务触发一次采集
  function refreshLocal(before, finish) {
    if (location.protocol === 'file:') {
      finish('离线数据：在电脑上运行 node crawler/index.mjs 后重新打开', 3200);
      return;
    }

    toast('正在抓取最新岗位…', 60000);

    // 先让本地服务跑一次采集；没有这个接口（比如纯静态托管）就退化为直接读文件
    fetch('/api/refresh', { method: 'POST' })
      .then(function (r) {
        if (!r.ok) throw new Error('无本地采集服务');
        return r.json();
      })
      .then(function (res) {
        if (!res.ok) throw new Error('采集失败：' + (res.log || '').slice(-80));
        return fetchData();
      })
      .catch(function (err) {
        console.warn('[refresh] 走静态兜底:', err.message);
        return fetchData();
      })
      .then(function (data) {
        var added = applyFetched(data, before);
        finish(added > 0 ? '发现 ' + added + ' 个新岗位' : '已是最新 · 共 ' + state.all.length + ' 个岗位', 2400);
      })
      .catch(function (e) {
        finish('刷新失败：' + e.message, 3000);
      });
  }

  // ---------- 过滤 ----------
  function applyFilters(reset) {
    var f = state.filters;
    var q = state.q.trim().toLowerCase();

    var arr = state.all.filter(function (j) {
      if (f.companies.length && f.companies.indexOf(j.companyId) === -1) return false;
      if (f.directions.length && f.directions.indexOf(j.direction) === -1) return false;
      if (f.cities.length) {
        var ok = j.cities.some(function (c) { return f.cities.indexOf(c) !== -1; });
        if (!ok) return false;
      }
      if (f.time !== 'all' && daysAgo(j.publishTime || j.firstSeenAt) > Number(f.time)) return false;
      if (state.onlyFav && !state.fav.has(j.id)) return false;
      if (q) {
        var hay = (j.title + ' ' + j.company + ' ' + j.cities.join(' ') + ' ' + (j.summary || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    arr.sort(function (a, b) {
      if (state.sort === 'seen') return String(b.firstSeenAt).localeCompare(String(a.firstSeenAt));
      return String(b.publishTime || '').localeCompare(String(a.publishTime || ''));
    });

    state.visible = arr;
    if (reset !== false) {
      state.rendered = 0;
      listEl.innerHTML = '';
    }
    renderMore(true);
    updateFilterBadge();
    $('endCount').textContent = arr.length;
  }

  function renderMore(first) {
    var start = state.rendered;
    var end = Math.min(start + PAGE_SIZE, state.visible.length);
    if (first && start === 0 && state.visible.length === 0) {
      listEl.innerHTML = emptyHtml();
      $('listEnd').hidden = true;
      return;
    }
    var html = '';
    for (var i = start; i < end; i++) html += cardHtml(state.visible[i]);
    listEl.insertAdjacentHTML('beforeend', html);
    state.rendered = end;
    $('listEnd').hidden = end >= state.visible.length;
  }

  function emptyHtml() {
    var t = state.onlyFav ? '还没有收藏' : '没有匹配的岗位';
    var d = state.onlyFav ? '在岗位列表点右上角的星标即可收藏' : '试着放宽筛选条件，或者换个关键词';
    return '<div class="empty"><div class="empty__icon">🔍</div><div class="empty__title">' +
      esc(t) + '</div><div class="empty__desc">' + esc(d) + '</div></div>';
  }

  // ---------- 渲染 ----------
  function cardHtml(j) {
    var color = COMPANY_COLORS[j.companyId] || '#64748b';
    var short = COMPANY_SHORT[j.companyId] || j.company.charAt(0);
    var dir = DIRECTIONS[j.direction] || '研发';
    var cities = j.cities.length ? j.cities.slice(0, 2).join(' · ') : '城市未标注';
    var more = j.cities.length > 2 ? ' +' + (j.cities.length - 2) : '';
    var on = state.fav.has(j.id);

    return '' +
      '<article class="job-card" data-id="' + esc(j.id) + '">' +
        '<div class="job-card__top">' +
          '<div class="logo" style="background:' + color + '">' + esc(short) + '</div>' +
          '<div class="job-card__main">' +
            '<h3 class="job-card__title">' + esc(j.title) + '</h3>' +
            '<div class="job-card__tags">' +
              '<span class="tag tag--dir">' + esc(dir) + '</span>' +
              (isNew(j) ? '<span class="tag tag--new">' + (j.timeKind === 'update' ? '更新' : '新') + '</span>' : '') +
              '<span class="tag">' + esc(j.company) + '</span>' +
              (j.dept ? '<span class="tag">' + esc(String(j.dept).slice(0, 12)) + '</span>' : '') +
            '</div>' +
          '</div>' +
          '<button class="fav-btn' + (on ? ' is-on' : '') + '" data-fav="' + esc(j.id) + '" aria-label="收藏">' +
            starIcon() +
          '</button>' +
        '</div>' +
        '<div class="job-card__foot">' +
          '<span class="job-card__time">' +
            pinIcon() + esc(cities + more) +
          '</span>' +
          '<span>' + esc(timeAgo(j.publishTime || j.firstSeenAt)) + '</span>' +
        '</div>' +
      '</article>';
  }

  function starIcon() {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z"/></svg>';
  }
  function pinIcon() {
    return '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s6.5-6.2 6.5-11a6.5 6.5 0 1 0-13 0C5.5 14.8 12 21 12 21z"/><circle cx="12" cy="10" r="2.3"/></svg>';
  }

  // ---------- 详情 ----------
  function openDetail(id) {
    var j = state.all.filter(function (x) { return x.id === id; })[0];
    if (!j) return;
    state.current = j;
    var color = COMPANY_COLORS[j.companyId] || '#64748b';
    var short = COMPANY_SHORT[j.companyId] || j.company.charAt(0);
    var dir = DIRECTIONS[j.direction] || '研发';

    var html = '' +
      '<div class="detail__head">' +
        '<div class="detail__company">' +
          '<div class="logo" style="background:' + color + ';width:30px;height:30px;border-radius:9px;font-size:13px">' + esc(short) + '</div>' +
          '<span class="detail__companyName">' + esc(j.company) + '</span>' +
          (isNew(j) ? '<span class="tag tag--new">' + (j.timeKind === 'update' ? '最近更新' : '新发布') + '</span>' : '') +
        '</div>' +
        '<h2 class="detail__title">' + esc(j.title) + '</h2>' +
        '<div class="detail__grid">' +
          '<div><div class="detail__k">工作城市</div><div class="detail__v">' + esc(j.cities.length ? j.cities.join(' / ') : '未标注') + '</div></div>' +
          '<div><div class="detail__k">岗位方向</div><div class="detail__v">' + esc(dir) + '</div></div>' +
          '<div><div class="detail__k">' + (j.timeKind === 'update' ? '最近更新' : '发布时间') + '</div><div class="detail__v">' + esc(fmtDate(j.publishTime)) + ' · ' + esc(timeAgo(j.publishTime)) + '</div></div>' +
          '<div><div class="detail__k">首次发现</div><div class="detail__v">' + esc(fmtDate(j.firstSeenAt)) + ' · ' + esc(timeAgo(j.firstSeenAt)) + '</div></div>' +
          (j.dept ? '<div><div class="detail__k">所属部门</div><div class="detail__v">' + esc(j.dept) + '</div></div>' : '') +
          '<div><div class="detail__k">岗位性质</div><div class="detail__v">' + (j.nature === 'summer' ? '暑期实习' : '日常实习') + '</div></div>' +
        '</div>' +
      '</div>' +
      (j.desc ? section('岗位描述', j.desc) : '') +
      (j.req ? section('任职要求', j.req) : '') +
      '<p class="detail__note">以上信息采集自企业官方招聘页面，仅供参考，最终以官方发布为准。<br/>岗位可能随时关闭，建议尽快投递。</p>';

    detailBody.innerHTML = html;
    detailBody.scrollTop = 0;
    detailFoot.innerHTML =
      '<button class="btn btn--fav' + (state.fav.has(j.id) ? ' is-on' : '') + '" id="detailFav" aria-label="收藏">' + starIcon() + '</button>' +
      '<button class="btn btn--primary" id="detailApply">去官网投递 ↗</button>';

    detailEl.classList.add('is-open');
    detailEl.setAttribute('aria-hidden', 'false');
  }

  function section(title, text) {
    return '<div class="section"><h3 class="section__title">' + esc(title) + '</h3><p class="section__text">' + esc(text) + '</p></div>';
  }

  function closeDetail() {
    detailEl.classList.remove('is-open');
    detailEl.setAttribute('aria-hidden', 'true');
    state.current = null;
  }

  // ---------- 收藏 ----------
  function toggleFav(id) {
    if (state.fav.has(id)) {
      state.fav.delete(id);
      toast('已取消收藏');
    } else {
      state.fav.add(id);
      toast('已收藏');
    }
    saveFav();
    updateFavBadge();
    syncCardFav(id);
    if (state.current && state.current.id === id) {
      var b = $('detailFav');
      if (b) b.classList.toggle('is-on', state.fav.has(id));
    }
    if (state.onlyFav) applyFilters(true);
  }

  function syncCardFav(id) {
    var btns = listEl.querySelectorAll('[data-fav="' + cssEscape(id) + '"]');
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('is-on', state.fav.has(id));
  }

  function cssEscape(s) {
    return String(s).replace(/["\\]/g, '\\$&');
  }

  function updateFavBadge() {
    var b = $('favBadge');
    b.textContent = state.fav.size;
    b.hidden = state.fav.size === 0;
  }

  // ---------- 筛选面板 ----------
  var draft = null;

  function buildSheet() {
    draft = {
      companies: state.filters.companies.slice(),
      cities: state.filters.cities.slice(),
      directions: state.filters.directions.slice(),
      time: state.filters.time
    };

    var companyCount = {};
    var cityCount = {};
    state.all.forEach(function (j) {
      companyCount[j.companyId] = (companyCount[j.companyId] || 0) + 1;
      j.cities.forEach(function (c) { cityCount[c] = (cityCount[c] || 0) + 1; });
    });

    var companies = Object.keys(companyCount).sort(function (a, b) { return companyCount[b] - companyCount[a]; });
    var cities = Object.keys(cityCount).sort(function (a, b) { return cityCount[b] - cityCount[a]; }).slice(0, 16);
    var dirs = Object.keys(DIRECTIONS).filter(function (d) {
      return state.all.some(function (j) { return j.direction === d; });
    });

    var html = '';
    html += group('公司', companies.map(function (id) {
      var name = (state.all.filter(function (j) { return j.companyId === id; })[0] || {}).company || id;
      return opt('company', id, name + ' ' + companyCount[id], draft.companies.indexOf(id) !== -1);
    }).join(''));

    html += group('城市', cities.map(function (c) {
      return opt('city', c, c, draft.cities.indexOf(c) !== -1);
    }).join(''));

    html += group('方向', dirs.map(function (d) {
      return opt('direction', d, DIRECTIONS[d], draft.directions.indexOf(d) !== -1);
    }).join(''));

    html += group('时间', TIME_OPTS.map(function (t) {
      return opt('time', t.k, t.label, draft.time === t.k);
    }).join(''));

    sheetBody.innerHTML = html;
    updateApplyCount();
  }

  function group(title, inner) {
    return '<div class="group"><div class="group__title">' + esc(title) + '</div><div class="group__opts">' + inner + '</div></div>';
  }

  function opt(kind, value, label, on) {
    return '<button class="opt' + (on ? ' is-on' : '') + '" data-opt="' + kind + '" data-val="' + esc(value) + '">' + esc(label) + '</button>';
  }

  function countDraft() {
    if (!draft) return 0;
    return state.all.filter(function (j) {
      if (draft.companies.length && draft.companies.indexOf(j.companyId) === -1) return false;
      if (draft.directions.length && draft.directions.indexOf(j.direction) === -1) return false;
      if (draft.cities.length && !j.cities.some(function (c) { return draft.cities.indexOf(c) !== -1; })) return false;
      if (draft.time !== 'all' && daysAgo(j.publishTime || j.firstSeenAt) > Number(draft.time)) return false;
      return true;
    }).length;
  }

  function updateApplyCount() {
    var n = countDraft();
    $('applyCount').textContent = n;
    $('btnApply').disabled = n === 0;
    $('btnApply').style.opacity = n === 0 ? 0.5 : 1;
  }

  function toggleOpt(kind, val) {
    if (kind === 'time') {
      draft.time = val;
    } else {
      var key = kind === 'company' ? 'companies' : kind === 'city' ? 'cities' : 'directions';
      var arr = draft[key];
      var i = arr.indexOf(val);
      if (i === -1) arr.push(val); else arr.splice(i, 1);
    }
    // 重绘选中态
    var nodes = sheetBody.querySelectorAll('[data-opt]');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var k = n.getAttribute('data-opt');
      var v = n.getAttribute('data-val');
      var on = k === 'time' ? draft.time === v
        : (k === 'company' ? draft.companies : k === 'city' ? draft.cities : draft.directions).indexOf(v) !== -1;
      n.classList.toggle('is-on', on);
    }
    updateApplyCount();
  }

  function openSheet() {
    buildSheet();
    maskEl.hidden = false;
    requestAnimationFrame(function () { maskEl.classList.add('is-open'); });
    sheetEl.classList.add('is-open');
    sheetEl.setAttribute('aria-hidden', 'false');
  }

  function closeSheet() {
    sheetEl.classList.remove('is-open');
    sheetEl.setAttribute('aria-hidden', 'true');
    maskEl.classList.remove('is-open');
    setTimeout(function () { maskEl.hidden = true; }, 240);
  }

  function updateFilterBadge() {
    var f = state.filters;
    var n = f.companies.length + f.cities.length + f.directions.length + (f.time !== 'all' ? 1 : 0);
    var b = $('filterCount');
    b.textContent = n;
    b.hidden = n === 0;
    document.querySelector('[data-sheet="filter"]').classList.toggle('is-active', n > 0);
  }

  // ---------- 我的 ----------
  function openMine() {
    var favCount = state.fav.size;
    var companyCount = {};
    state.all.forEach(function (j) { companyCount[j.companyId] = (companyCount[j.companyId] || 0) + 1; });

    var srcRows = Object.keys(companyCount).sort(function (a, b) { return companyCount[b] - companyCount[a]; })
      .map(function (id) {
        var name = (state.all.filter(function (j) { return j.companyId === id; })[0] || {}).company || id;
        var color = COMPANY_COLORS[id] || '#64748b';
        return '<div class="src-row"><span class="src-row__name"><i class="src-dot" style="background:' + color + '"></i>' + esc(name) + '</span>' +
          '<span class="src-row__num">' + companyCount[id] + ' 个</span></div>';
      }).join('');

    var html =
      '<div class="stat-grid">' +
        '<div class="stat"><div class="stat__num">' + state.all.length + '</div><div class="stat__label">在招岗位</div></div>' +
        '<div class="stat"><div class="stat__num">' + favCount + '</div><div class="stat__label">已收藏</div></div>' +
        '<div class="stat"><div class="stat__num">' + Object.keys(companyCount).length + '</div><div class="stat__label">覆盖公司</div></div>' +
      '</div>' +
      '<div class="info-card"><h3>数据来源</h3>' + srcRows +
        '<div class="src-row" style="margin-top:8px"><span class="src-row__name">上次更新</span><span class="src-row__num">' +
        esc(timeAgo(state.meta.generatedAt)) + '</span></div>' +
        '<div class="src-row"><span class="src-row__name">同步方式</span><span class="src-row__num">' +
        esc(syncModeText()) + '</span></div>' +
      '</div>' +
      '<div class="info-card"><h3>推送通知</h3>' +
        '<div class="src-row"><span class="src-row__name">接收新岗位推送</span>' +
        '<span class="src-row__num">' + pushSwitchHtml() + '</span></div>' +
        '<p class="info-card__note">关闭只停推送，岗位数据仍会每 15 分钟更新一次。</p>' +
      '</div>' +
      '<div class="info-card"><h3>关于这个工具</h3>' +
        '<ul>' +
          '<li>只抓取各公司<b>公开招聘页面</b>的岗位列表，不涉及任何个人信息。</li>' +
          '<li>只做“发现”，<b>投递一律跳转官网</b>，不代投、不留资。</li>' +
          '<li>岗位可能随时关闭，看到合适的建议尽快投递。</li>' +
          '<li>数据仅供参考，一切以企业官方发布为准。</li>' +
        '</ul>' +
      '</div>';

    $('mineBody').innerHTML = html;
    initPushSwitch();
    mineEl.classList.add('is-open');
    mineEl.setAttribute('aria-hidden', 'false');
  }

  function closeMine() {
    mineEl.classList.remove('is-open');
    mineEl.setAttribute('aria-hidden', 'true');
  }

  function syncModeText() {
    if (!REMOTE_BASE) return '本地快照';
    if (!state.remote) return state.cached ? '上次云端缓存 · ' + timeAgo(state.meta.generatedAt) : '云端未连上，用本地快照';
    return '云端 · ' + timeAgo(new Date(lastSyncAt).toISOString());
  }

  // ---------- 事件 ----------
  function bind() {
    // 列表点击（事件委托）
    listEl.addEventListener('click', function (e) {
      var favBtn = e.target.closest('[data-fav]');
      if (favBtn) {
        e.stopPropagation();
        toggleFav(favBtn.getAttribute('data-fav'));
        return;
      }
      var card = e.target.closest('.job-card');
      if (card) openDetail(card.getAttribute('data-id'));
    });

    // 详情页
    detailFoot.addEventListener('click', function (e) {
      if (e.target.closest('#detailApply')) {
        if (state.current) openUrl(state.current.url);
        return;
      }
      if (e.target.closest('#detailFav')) {
        if (state.current) toggleFav(state.current.id);
      }
    });

    $('btnBack').addEventListener('click', closeDetail);
    $('btnShare').addEventListener('click', function () {
      if (!state.current) return;
      var text = state.current.title + ' · ' + state.current.company + '\n' + state.current.url;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('已复制岗位链接'); }, function () { toast('复制失败'); });
      } else {
        var ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); toast('已复制岗位链接'); } catch (e) { toast('复制失败'); }
        document.body.removeChild(ta);
      }
    });

    // 搜索
    searchInput.addEventListener('input', function () {
      state.q = searchInput.value;
      searchBox.classList.toggle('has-value', !!state.q);
      applyFilters(true);
    });
    $('searchClear').addEventListener('click', function () {
      searchInput.value = '';
      state.q = '';
      searchBox.classList.remove('has-value');
      applyFilters(true);
      searchInput.focus();
    });

    // 快捷 chip
    $('quickChips').addEventListener('click', function (e) {
      var btn = e.target.closest('button');
      if (!btn) return;
      if (btn.getAttribute('data-sheet') === 'filter') { openSheet(); return; }

      var q = btn.getAttribute('data-quick');
      if (q === 'new') {
        state.filters.time = state.filters.time === '1' ? 'all' : '1';
        btn.classList.toggle('is-active', state.filters.time === '1');
        saveFilter();
        applyFilters(true);
      } else if (q === 'fav') {
        state.onlyFav = !state.onlyFav;
        btn.classList.toggle('is-active', state.onlyFav);
        applyFilters(true);
      } else if (q === 'sort') {
        state.sort = state.sort === 'publish' ? 'seen' : 'publish';
        btn.textContent = state.sort === 'publish' ? '按时间' : '按发现时间';
        applyFilters(true);
      }
    });

    // 底部导航
    document.querySelector('.tabbar').addEventListener('click', function (e) {
      var tab = e.target.closest('.tab');
      if (!tab) return;
      var name = tab.getAttribute('data-tab');
      var tabs = document.querySelectorAll('.tab');
      for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('is-active', tabs[i] === tab);

      if (name === 'mine') { openMine(); return; }
      closeMine();
      if (name === 'fav') {
        state.onlyFav = true;
      } else {
        state.onlyFav = false;
      }
      document.querySelector('[data-quick="fav"]').classList.toggle('is-active', state.onlyFav);
      applyFilters(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    $('btnCloseMine').addEventListener('click', function () {
      closeMine();
      document.querySelectorAll('.tab').forEach(function (t, i) { t.classList.toggle('is-active', i === 0); });
    });

    // 筛选面板
    sheetBody.addEventListener('click', function (e) {
      var o = e.target.closest('[data-opt]');
      if (!o) return;
      toggleOpt(o.getAttribute('data-opt'), o.getAttribute('data-val'));
    });
    $('btnApply').addEventListener('click', function () {
      state.filters = draft;
      saveFilter();
      closeSheet();
      applyFilters(true);
      toast('已筛选出 ' + state.visible.length + ' 个岗位');
    });
    $('btnCancel').addEventListener('click', closeSheet);
    $('btnReset').addEventListener('click', function () {
      draft = { companies: [], cities: [], directions: [], time: 'all' };
      buildSheet();
    });
    maskEl.addEventListener('click', closeSheet);

    // 无限滚动
    window.addEventListener('scroll', function () {
      if (state.tab !== 'list') return;
      if (state.rendered >= state.visible.length) return;
      var rest = document.body.scrollHeight - window.scrollY - window.innerHeight;
      if (rest < 600) renderMore(false);
    }, { passive: true });

    // 顶栏分隔线
    window.addEventListener('scroll', function () {
      $('topbar').classList.toggle('is-stuck', window.scrollY > 4);
    }, { passive: true });

    // 刷新：重新拉一次 data/jobs.json，并统计新增
    $('btnRefresh').addEventListener('click', refreshData);

    // Android 返回键（HBuilderX 打包后）
    if (window.plus) {
      window.plus.key.addEventListener('backbutton', function () {
        if (detailEl.classList.contains('is-open')) { closeDetail(); return; }
        if (mineEl.classList.contains('is-open')) { closeMine(); return; }
        if (sheetEl.classList.contains('is-open')) { closeSheet(); return; }
      });
    }
  }

  // ---------- 启动 ----------
  load();
  bind();
})();
