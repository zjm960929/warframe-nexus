import assert from 'node:assert/strict';
import test from 'node:test';
import {
  configuredCloudflareTrust,
  configuredTrustProxyHops,
  resolveClientIp,
} from '../src/client-ip.mjs';

test('Render trusts Cloudflare by default unless explicitly configured', () => {
  assert.equal(configuredCloudflareTrust({}), false);
  assert.equal(configuredCloudflareTrust({ RENDER: 'true' }), true);
  assert.equal(configuredCloudflareTrust({ RENDER: 'true', WF_TRUST_CLOUDFLARE: '0' }), false);
  assert.equal(configuredCloudflareTrust({ WF_TRUST_CLOUDFLARE: '1' }), true);
});

test('trusted proxy hops accept an explicit zero and cap configured values', () => {
  assert.equal(configuredTrustProxyHops({}), 0);
  assert.equal(configuredTrustProxyHops({ RENDER: 'true' }), 1);
  assert.equal(configuredTrustProxyHops({ RENDER: 'true', WF_TRUST_PROXY_HOPS: '0' }), 0);
  assert.equal(configuredTrustProxyHops({ WF_TRUST_PROXY_HOPS: '3' }), 3);
  assert.equal(configuredTrustProxyHops({ WF_TRUST_PROXY_HOPS: '99' }), 8);
  assert.equal(configuredTrustProxyHops({ RENDER: 'true', WF_TRUST_PROXY_HOPS: 'invalid' }), 1);
});

test('Render and Cloudflare headers resolve the visitor instead of the internal proxy', () => {
  const request = {
    socket: { remoteAddress: '10.19.6.53' },
    headers: {
      'cf-connecting-ip': '203.0.113.10',
      'x-forwarded-for': '198.51.100.99, 172.70.247.28, 10.19.6.53',
    },
  };
  assert.equal(resolveClientIp(request, {
    trustProxyHops: 1,
    trustCloudflare: true,
  }), '203.0.113.10');
  assert.equal(resolveClientIp(request, {
    trustProxyHops: 0,
    trustCloudflare: true,
  }), '10.19.6.53');
  assert.equal(resolveClientIp(request, {
    trustProxyHops: 3,
    trustCloudflare: false,
  }), '198.51.100.99');
  assert.equal(resolveClientIp(request, {
    trustProxyHops: 1,
    trustCloudflare: false,
  }), '10.19.6.53');
});

test('a missing or invalid Cloudflare header falls back to the forwarded chain or socket', () => {
  const request = {
    socket: { remoteAddress: '10.19.6.53' },
    headers: {
      'cf-connecting-ip': 'not-an-ip',
      'x-forwarded-for': '198.51.100.99, 172.70.247.28, 10.19.6.53',
    },
  };
  assert.equal(resolveClientIp(request, {
    trustProxyHops: 1,
    trustCloudflare: true,
  }), '10.19.6.53');
  assert.equal(resolveClientIp({
    socket: { remoteAddress: '198.51.100.7' },
    headers: {},
  }, {
    trustProxyHops: 2,
    trustCloudflare: true,
  }), '198.51.100.7');
});
