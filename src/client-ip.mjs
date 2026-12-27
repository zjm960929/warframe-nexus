import { normalizeStatsIp } from './request-stats.mjs';

const MAX_TRUSTED_PROXY_HOPS = 8;

/** Read the configured X-Forwarded-For hop count, including an explicit zero. */
export function configuredTrustProxyHops(env = process.env) {
  const value = env.WF_TRUST_PROXY_HOPS;
  if (value != null && String(value).trim() !== '') {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed) && parsed >= 0) return Math.min(MAX_TRUSTED_PROXY_HOPS, parsed);
  }
  return env.RENDER ? 1 : 0;
}

/**
 * Render routes all public web services through Cloudflare. Cloudflare's
 * CF-Connecting-IP is therefore the visitor address on Render unless the
 * operator explicitly opts out.
 */
export function configuredCloudflareTrust(env = process.env) {
  const value = env.WF_TRUST_CLOUDFLARE;
  if (value != null && String(value).trim() !== '') return value === '1';
  return Boolean(env.RENDER);
}

export function resolveClientIp(request, {
  trustProxyHops = 0,
  trustCloudflare = false,
} = {}) {
  const remote = normalizeStatsIp(request.socket?.remoteAddress);
  if (!(trustProxyHops > 0)) return remote;
  if (trustCloudflare) {
    const connecting = normalizeStatsIp(request.headers?.['cf-connecting-ip']);
    if (connecting !== 'unknown') return connecting;
  }
  const forwarded = request.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    const hops = forwarded
      .split(',')
      .map((hop) => normalizeStatsIp(hop))
      .filter((hop) => hop !== 'unknown');
    if (hops.length) return hops[Math.max(0, hops.length - trustProxyHops)];
  }
  return remote;
}
