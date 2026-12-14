const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Detroit', timeStyle: 'medium' });

function renderPage(round, verified, intervalMs) {
  const closed = round.entries.filter((entry) => entry.closureStatus === 'Closed').length;
  // All names and statuses are from the local fictional vocabulary. Only numbers
  // from the entropy API are used, never external text or real school names.
  const rows = round.entries.map(({ schoolName, closureStatus }) => `
    <li class="closing">
      <svg class="school" aria-hidden="true"><use href="#building"/></svg>
      <strong class="text--primary js-sort-value">${schoolName}</strong>
      <span class="text--secondary ${closureStatus === 'Closed' ? 'closed' : 'delay'}">${closureStatus}</span>
    </li>`).join('');
  return `<!doctype html>
<html lang="en" data-school-simulation="true">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Snow day simulator · ChatGPT School Closings</title>
  <link rel="stylesheet" href="/simulation/assets/board.css">
  <script defer src="/simulation/assets/board.js"></script>
</head>
<body>
  <svg width="0" height="0" class="symbols" aria-hidden="true">
    <symbol id="building" viewBox="0 0 24 24">
      <path d="M2 21h20M4 21V10l8-5 8 5v11M12 5V1h5v2h-5M10 21v-6h4v6M7 13v2m10-2v2"/>
      <circle cx="12" cy="10.5" r="1.3"/>
    </symbol>
  </svg>
  <header><div class="wrap">
    <strong class="brand"><svg viewBox="0 0 32 32" aria-hidden="true">
      <g id="flake"><path d="M16 2v28M12 5l4 4 4-4M12 27l4-4 4 4"/></g>
      <use href="#flake" transform="rotate(60 16 16)"/><use href="#flake" transform="rotate(120 16 16)"/>
    </svg>ChatGPT School Closings</strong>
    <a href="/simulation/api/closures" target="_blank" rel="noopener">Test API <span aria-hidden="true">↗</span></a>
  </div></header>
  <main class="wrap">
    <section class="scene">
      <div class="tag">Test data only</div>
      <h1>Snow day simulator</h1>
      <p>Fictional schools and notices.<br>A new list every five seconds.</p>
    </section>
    <section class="board">
      <div class="toolbar">
        <h2>School notices</h2>
        <button id="pause" type="button" hidden><i></i><span>Pause</span></button>
      </div>
      <p id="warning" role="status" hidden>Updates interrupted. Retrying…</p>
      <div id="snapshot" data-interval="${intervalMs}" data-round="${round.id}">
        <div class="details">
          <span><b>${closed}</b> closed <em>·</em> <b>${round.entries.length - closed}</b> delayed</span>
          <span>Updated <time datetime="${round.created.toISOString()}">${clock.format(round.created)} ET</time></span>
        </div>
        <div class="track"></div>
        <ul>${rows}</ul>
        <footer>
          <span class="${verified ? 'verified' : 'pending'}">${verified ? 'Read by test API' : 'Awaiting test API'}</span>
          <span>Round ${round.id} <em>·</em> ${round.randomSource === 'local' ? 'Local randomness' : 'pg.hamy.app'}</span>
        </footer>
      </div>
    </section>
  </main>
</body>
</html>`;
}

module.exports = { renderPage };
