const axios = require('axios');
const { parseDocument, DomUtils } = require('htmlparser2');

function withClasses(...required) {
  return (element) => {
    const classes = element.attribs.class?.split(/\s+/);
    return classes && required.every((name) => classes.includes(name));
  };
}

function childText(parent, ...classes) {
  const element = parent && DomUtils.findOne(withClasses(...classes), parent.children);
  return element ? DomUtils.textContent(element).replace(/\s+/g, ' ').trim() : '';
}

function extractClosureEntries(html, { simulation = false } = {}) {
  if (typeof html !== 'string' || !html.trim()) throw new Error('Upstream returned an empty response');
  const document = parseDocument(html);
  const marked = DomUtils.findOne((element) => Object.hasOwn(element.attribs, 'data-school-simulation'), document.children);
  if (Boolean(marked) !== simulation) throw new Error('Unexpected simulation or live source');
  const elements = DomUtils.findAll(withClasses('closing'), document.children);
  if (!elements.length) {
    const module = DomUtils.findOne(withClasses('module--closings'), document.children);
    const message = childText(module, 'inner');
    if (/^There are currently no active closings or delays\.?$/i.test(message)) {
      return { entries: [], diagnostics: { sourceElementCount: 0, malformedEntries: [] } };
    }
    throw new Error('Upstream HTML did not contain expected closure elements');
  }

  const entries = [];
  const malformed = [];
  for (const element of elements) {
    const schoolName = childText(element, 'text--primary', 'js-sort-value');
    const closureStatus = childText(element, 'text--secondary');
    // The station also uses text--secondary for an ISO timestamp.
    if (!schoolName || !closureStatus || /^\d{4}-\d\d-\d\dT/.test(closureStatus)) {
      malformed.push({ schoolName: schoolName || null, closureStatus: closureStatus || null });
    } else {
      entries.push({ schoolName, closureStatus });
    }
  }
  if (malformed.length === elements.length) throw new Error('All upstream closure elements were malformed');

  const deduplicated = [...new Map(entries.map((entry) => [`${entry.schoolName}\0${entry.closureStatus}`, entry])).values()];
  return { entries: deduplicated, diagnostics: { sourceElementCount: elements.length, malformedEntries: malformed } };
}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function retryable(error) {
  const status = error.response?.status;
  return !status || status === 408 || status === 429 || status >= 500;
}

async function fetchClosureHtml(url, options = {}) {
  const {
    timeoutMs = 10000, retries = 2, retryBaseDelayMs = 250,
    requester = axios.get, sleep = wait, signal
  } = options;
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await requester(url, {
        timeout: timeoutMs,
        signal,
        responseType: 'text',
        maxContentLength: 5 * 1024 * 1024,
        headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': 'school-closing-backend/2.0' },
        validateStatus: (status) => status >= 200 && status < 300
      });
      return response.data;
    } catch (error) {
      lastError = error;
      if (attempt === retries || !retryable(error) || signal?.aborted) break;
      await sleep(retryBaseDelayMs * (2 ** attempt));
    }
  }
  const status = lastError?.response?.status;
  throw new Error(status ? `Upstream request failed with HTTP ${status}` : `Upstream request failed: ${lastError?.message || 'unknown error'}`);
}

module.exports = { extractClosureEntries, fetchClosureHtml, retryable };
