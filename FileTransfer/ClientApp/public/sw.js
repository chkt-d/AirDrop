// Do not cache device details, files or API responses.
const offline = `<!doctype html>
<html lang="ru">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#eef5ff">
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0c111c">
  <title>Передай</title>
  <style>
    body { margin: 0; min-height: 100vh; min-height: 100svh; display: grid; place-items: center;
      background: linear-gradient(140deg,#eef5ff,#cbdfff); color: #12213c; font: 16px/1.5 system-ui, sans-serif }
    main { margin: 18px; max-width: 22rem; padding: 32px; border-radius: 32px; background: #ffffff8c;
      box-shadow: 0 20px 60px -16px #33579844; border: 1px solid white; text-align: center }
    h1 { margin: 0; font-size: 1.65rem; line-height: 1.15; letter-spacing: -.03em }
    p { color: #52657e }
    a { border-radius: 30px; display: block; text-align: center; padding: 14px; color: white;
      text-decoration: none; font-weight: 650; background: linear-gradient(#2979fa,#1056d5) }
    @media (prefers-color-scheme: dark) {
      body { background: linear-gradient(140deg,#0c111c,#20354f); color: #edf4ff }
      main { background: #192437dc; border-color: #c5deff29; box-shadow: 0 20px 60px -16px #000a }
      p { color: #a7b8cf }
      a { background: linear-gradient(#1b66d8,#12489e) }
    }
  </style>
  <main>
    <h1>Сервер недоступен</h1>
    <p>Проверь подключение к интернету и попробуй открыть «Передай» ещё раз.</p>
    <a href="/">Повторить</a>
  </main>
</html>`

self.addEventListener('fetch', event => {
  const { pathname } = new URL(event.request.url)
  if (event.request.mode !== 'navigate' || pathname !== '/') return
  event.respondWith(fetch(event.request).catch(() => new Response(offline, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })))
})
