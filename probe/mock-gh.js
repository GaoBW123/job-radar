// 截图用：伪造 GitHub 变量接口，让推送开关显示为"已开启"
window.__FAKE_VAR__ = 'true';
(function () {
  var orig = window.fetch;
  window.fetch = function (url, opts) {
    var u = String(url);
    if (u.indexOf('api.github.com') >= 0 && u.indexOf('/actions/variables') >= 0) {
      opts = opts || {};
      var m = (opts.method || 'GET').toUpperCase();
      if (m === 'GET') {
        return Promise.resolve(new Response(JSON.stringify({ name: 'PUSH_ENABLED', value: window.__FAKE_VAR__ }), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        }));
      }
      if (m === 'PATCH') return Promise.resolve(new Response(null, { status: 204 }));
      if (m === 'POST') return Promise.resolve(new Response('{}', { status: 201 }));
    }
    return orig.apply(window, arguments);
  };
})();
