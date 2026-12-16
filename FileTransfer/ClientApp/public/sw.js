// Do not cache device details, files or API responses.
const offline = `<!doctype html>
<html lang="ru">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#939cd9">
  <title>Передай</title>
  <style>
    body { margin: 0; min-height: 100vh; min-height: 100svh; display: grid; place-items: center;
      background: linear-gradient(#939cd9, #ffbea0 58%, #76557f); color: #202640; font: 16px/1.5 system-ui, sans-serif }
    main { margin: 18px; max-width: 22rem; padding: 32px; border-radius: 22px; background: #fffbf4;
      box-shadow: 0 24px 60px -16px #28193c55; overflow: hidden }
    main::before { content: ''; display: block; height: 9px; margin: -32px -32px 26px;
      background: repeating-linear-gradient(119deg,#e1523c 0 17px,transparent 17px 30px,#3d598d 30px 47px,transparent 47px 60px) }
    h1 { margin: 0; font-size: 1.65rem; line-height: 1.15; letter-spacing: -.03em }
    p { color: #65677a }
    a { border-radius: 13px; display: block; text-align: center; padding: 14px; color: white;
      text-decoration: none; font-weight: 650; background: #d84026 }
  </style>
  <main>
    <h1>Сервер недоступен</h1>
    <p>Проверь подключение к интернету и попробуй открыть «Передай» ещё раз.</p>
    <a href="/">Повторить</a>
  </main>
</html>`

self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(offline, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })))
})
