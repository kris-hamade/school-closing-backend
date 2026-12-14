const button = document.querySelector('#pause');
const warning = document.querySelector('#warning');
let snapshot = document.querySelector('#snapshot');
let paused = false;
let timer;
let pending = false;

function schedule(ms) {
  clearTimeout(timer);
  if (!paused && !document.hidden) timer = setTimeout(update, ms);
}

async function update() {
  if (pending || paused || document.hidden) return;
  pending = true;
  let delay = 1000;
  try {
    const response = await fetch('/simulation', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error('Unavailable');
    const next = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('#snapshot');
    if (!next) throw new Error('Missing board');
    if (paused) return;
    if (next.dataset.round !== snapshot.dataset.round ||
      next.querySelector('time').dateTime !== snapshot.querySelector('time').dateTime ||
      snapshot.querySelector('.pending')) {
      snapshot.replaceWith(next);
      snapshot = next;
      delay = next.querySelector('.pending') ? 500 : Number(next.dataset.interval);
    } else {
      delay = 500;
    }
    warning.hidden = true;
  } catch {
    warning.hidden = false;
  } finally {
    pending = false;
    schedule(delay);
  }
}

button.hidden = false;
button.addEventListener('click', () => {
  paused = !paused;
  button.querySelector('span').textContent = paused ? 'Resume' : 'Pause';
  document.body.classList.toggle('paused', paused);
  schedule(0);
});
document.addEventListener('visibilitychange', () => schedule(0));
schedule(snapshot.querySelector('.pending') ? 500 : Number(snapshot.dataset.interval));
