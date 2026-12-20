function historyHtml({style,script,nonce,cspSource}){
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource}; script-src 'nonce-${nonce}'">
  <title>История Codex</title>
  <link rel="stylesheet" href="${style}">
</head>
<body>
  <main>
    <header class="header">
      <div>
        <h1>История Codex</h1>
        <p id="workspace" class="muted">Правки в рабочей папке</p>
      </div>
      <div class="actions">
        <button id="import" type="button" disabled>Импортировать сессии</button>
        <button id="clear" class="outline" type="button" aria-label="Очистить историю" disabled>Очистить</button>
      </div>
    </header>
    <p id="feedback" role="status" aria-live="polite"></p>
    <div class="layout">
      <section aria-labelledby="sessions-title" class="timeline">
        <h2 id="sessions-title">Сессии</h2>
        <label for="search">Поиск правок</label>
        <input id="search" type="search" placeholder="Файл или пояснение" autocomplete="off">
        <div id="sessions">
          <p class="muted">Загружаем историю…</p>
        </div>
      </section>
      <section id="details" aria-labelledby="details-title">
        <h2 id="details-title" tabindex="-1">Правка</h2>
        <div id="change">
          <p class="muted">Выберите файл в списке сессий.</p>
        </div>
      </section>
    </div>
  </main>
  <script nonce="${nonce}" src="${script}" defer></script>
</body>
</html>`
}

module.exports={historyHtml}
