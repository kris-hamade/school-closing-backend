const express = require('express');
const path = require('node:path');
const axios = require('axios');
const { ClosureStore } = require('../store');
const { extractClosureEntries, fetchClosureHtml } = require('../scraper');
const { directory, generateRound } = require('./generator');
const { renderPage } = require('./page');

const intervalMs = 5000;

function createSimulation({ logger, getNumbers }) {
  const router = express.Router();
  const store = new ClosureStore({ schools: directory, publicSource: '/simulation' });
  const controller = new AbortController();
  const { signal } = controller;
  const local = axios.create({ proxy: false, maxRedirects: 0 });
  let round;
  let timer;
  let running = false;
  let published;

  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow',
      'X-School-Simulation': 'true', 'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'" });
    next();
  });
  router.use('/assets', express.static(path.join(__dirname, 'public'), { cacheControl: false }));
  router.get('/', (req, res) => {
    if (!round) return res.status(503).set('Refresh', '2').send('Starting the fictional school simulation…');
    res.send(renderPage(round, published?.round === round.id, intervalMs));
  });
  router.get('/api/closures', (req, res) => {
    return sendSnapshot(res);
  });

  function sendSnapshot(res) {
    if (!published || store.getData().metadata.fetchError) {
      return res.status(503).json({ simulated: true, error: 'Simulation snapshot unavailable' });
    }
    const data = store.getData();
    res.json({ ...data, metadata: { ...data.metadata, simulated: true, ...published } });
  }

  // Fetch the actual rendered page through the same scraper as the station.
  // No client request, proxy setting or Host header selects the internal URL.
  async function tick(url) {
    if (running || signal.aborted) return;
    running = true;
    try {
      const next = await generateRound(signal, getNumbers);
      if (signal.aborted) return;
      round = { ...next, id: (round?.id || 0) + 1, created: new Date() };
      await store.refresh(async () => {
        const html = await fetchClosureHtml(url, { requester: local.get, signal, timeoutMs: 1500, retries: 0 });
        const parsed = extractClosureEntries(html, { simulation: true });
        if (parsed.entries.length !== round.entries.length) throw new Error('Incomplete simulation snapshot');
        return parsed;
      });
      published = { round: round.id, randomSource: round.randomSource };
    } catch (error) {
      if (!signal.aborted) logger.error('School simulation refresh failed', { error: error.message });
    } finally {
      running = false;
    }
  }

  return {
    router, sendSnapshot,
    start({ address, port }) {
      const host = address === '0.0.0.0' ? '127.0.0.1' : address === '::' ? '::1' : address;
      const url = `http://${host.includes(':') ? '[' + host + ']' : host}:${port}/simulation`;
      timer = setInterval(tick, intervalMs, url);
      void tick(url);
    },
    stop() {
      clearInterval(timer);
      controller.abort();
    }
  };
}

module.exports = { createSimulation };
