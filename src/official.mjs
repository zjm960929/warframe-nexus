import 'reflect-metadata';
import { Worker } from 'node:worker_threads';
import { attachWeeklyVault } from './weekly-vault.mjs';
import { readResponseTextLimited } from './response-limit.mjs';

/**
 * Official DE worldstate feed. This is the raw feed used by the official
 * Warframe app; it is not a community API.
 */
export const OFFICIAL_WORLDSTATE_URL = 'https://api.warframe.com/cdn/worldState.php';
export const CN_WORLDSTATE_URL = 'https://content-zhpt.wf.qq.com/dynamic/worldState.php';

export const WORLDSTATE_URLS = {
  global: OFFICIAL_WORLDSTATE_URL,
  cn: CN_WORLDSTATE_URL,
};

export function worldstateUrl(region = 'global') {
  return WORLDSTATE_URLS[region] || OFFICIAL_WORLDSTATE_URL;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_PARSE_TIMEOUT_MS = 30_000;
const MAX_WORLDSTATE_BYTES = 4 * 1024 * 1024;

export async function fetchOfficialRaw({ region = 'global', timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
  const upstream = worldstateUrl(region);
  {
    const response = await fetch(upstream, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'warframe-nexus/1.0.0 (community fan utility)',
      },
      signal: AbortSignal.timeout(timeout),
      cache: 'no-store',
    });
    if (!response.ok) {
      const error = new Error(`official worldstate returned HTTP ${response.status}`);
      error.status = response.status;
      error.retryAfter = response.headers.get('retry-after') || '';
      throw error;
    }
    let rawText = await readResponseTextLimited(
      response,
      MAX_WORLDSTATE_BYTES,
      'official worldstate response was unexpectedly large',
    );
    let raw;
    try {
      raw = JSON.parse(rawText);
    } catch {
      throw new Error('official worldstate was not valid JSON');
    }
    if (!raw || typeof raw !== 'object' || !raw.Time) {
      throw new Error('official worldstate had an unexpected shape');
    }
    if (region === 'cn') {
      // The China feed omits Tmp.pgr/Tmp.sfn from the global payload.
      // Fill them so warframe-worldstate-parser can build the same model.
      let tmp = {};
      try {
        tmp = raw.Tmp ? JSON.parse(raw.Tmp) : {};
      } catch {
        tmp = {};
      }
      tmp.pgr ||= { ts: raw.Time, en: '' };
      tmp.sfn ||= {};
      raw.Tmp = JSON.stringify(tmp);
      rawText = JSON.stringify(raw);
    }
    return { raw, rawText, upstream };
  }
}

let parseQueue = Promise.resolve();

/**
 * Parsing runs in an isolated worker: the upstream parser may try to enrich
 * bounty jobs through a community drop-table API. The worker answers every
 * non-official request with an empty local 404, so the parent process never
 * mutates global fetch and concurrent app requests keep using the real one.
 */
export function parseOfficialWorldstate(rawText, options = {}) {
  const task = parseQueue.then(() => parseOfficialWorldstateInternal(rawText, options));
  parseQueue = task.catch(() => {});
  return task;
}

/**
 * warframe-worldstate-parser discards the SyndicateMissions Seed field.
 * Keep it on the parsed entries so deterministic bounty generation can use it.
 */
export function attachSyndicateSeeds(raw, data) {
  const rawMissions = Array.isArray(raw?.SyndicateMissions)
    ? raw.SyndicateMissions
    : [];
  if (!rawMissions.length || !Array.isArray(data?.syndicateMissions)) return data;

  for (const mission of data.syndicateMissions) {
    const id = String(mission?.id || '');
    const source = rawMissions.find((entry) => (
      typeof entry?.Tag === 'string'
      && id.endsWith(entry.Tag)
      && Number.isFinite(Number(entry.Seed))
    ));
    if (source) mission.seed = Number(source.Seed);
  }
  return data;
}

function createParserWorker(rawText) {
  return new Worker(new URL('./official-parse-worker.mjs', import.meta.url), {
    workerData: { rawText },
  });
}

function parseInWorker(rawText, {
  timeoutMs = DEFAULT_PARSE_TIMEOUT_MS,
  workerFactory = createParserWorker,
} = {}) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = workerFactory(rawText);
    } catch (error) {
      reject(error);
      return;
    }
    let settled = false;
    let timer = 0;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.removeListener('message', onMessage);
      callback(value);
    };
    function onMessage(message) {
      if (message.ok) finish(resolve, message);
      else {
        const error = new Error(message.error?.message || 'worldstate parser failed');
        if (message.error?.stack) error.stack = message.error.stack;
        finish(reject, error);
      }
    }
    worker.once('message', onMessage);
    worker.once('error', (error) => finish(reject, error));
    worker.once('exit', (code) => {
      if (!settled) finish(reject, new Error(`worldstate parser worker exited with code ${code}`));
    });
    const effectiveTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : DEFAULT_PARSE_TIMEOUT_MS;
    timer = setTimeout(() => {
      const error = new Error(`worldstate parser worker timed out after ${effectiveTimeout}ms`);
      error.code = 'WORLDSTATE_PARSE_TIMEOUT';
      finish(reject, error);
      Promise.resolve(worker.terminate()).catch(() => {});
    }, effectiveTimeout);
  });
}

async function parseOfficialWorldstateInternal(rawText, options = {}) {
  const { data, blockedRequests } = await parseInWorker(rawText, options);
  const raw = JSON.parse(rawText);
  attachSyndicateSeeds(raw, data);
  attachWeeklyVault(raw, data);
  if (blockedRequests > 0 && process.env.WF_DEBUG === '1') {
    console.info(`[official] blocked ${blockedRequests} non-official lookup request(s)`);
  }
  return sanitizeWorldstateData(data);
}

/**
 * Remove data that is not needed by this UI and any community CDN links that
 * the parser may attach to news/reward objects. The official feed remains the
 * only source of truth for the payload.
 */
export function sanitizeWorldstateData(data) {
  const clone = structuredClone(data);
  delete clone.news;
  delete clone.simaris;
  // Bounty reward pools are not part of the official feed. The parser can
  // normally fill them from a community API, but that lookup is disabled here.
  for (const mission of clone.syndicateMissions || []) {
    for (const job of mission.jobs || []) {
      job.rewardPool = [];
      job.rewardPoolDrops = [];
    }
  }
  const walk = (value) => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const key of Object.keys(value)) {
      const child = value[key];
      if (key === 'imageLink' || key === 'thumbnail') {
        delete value[key];
        continue;
      }
      if (typeof child === 'string' && /^https?:\/\//i.test(child)) {
        let trusted = false;
        try {
          const host = new URL(child).hostname.toLowerCase();
          trusted = host === 'warframe.com' || host.endsWith('.warframe.com');
        } catch {
          trusted = false;
        }
        if (!trusted) {
          delete value[key];
          continue;
        }
      }
      walk(child);
    }
  };
  walk(clone);
  return clone;
}

export async function loadOfficialWorldstate({ region = 'global' } = {}) {
  const { rawText, upstream } = await fetchOfficialRaw({ region });
  const data = await parseOfficialWorldstate(rawText);
  if (!data || !data.timestamp) {
    throw new Error('official worldstate parser returned no timestamp');
  }
  return { data, upstream, region };
}
