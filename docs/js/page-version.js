const PAGE_VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$/;

/** Read the deployed page version from its meta tag; malformed values are ignored. */
export function getPageVersion(doc = globalThis.document) {
  const meta = doc?.querySelector?.('meta[name="wf-nexus-version"]');
  const version = String(meta?.content ?? meta?.getAttribute?.('content') ?? '').trim();
  return PAGE_VERSION_PATTERN.test(version) ? version : '';
}

/** Add the optional statistics version without changing the request's origin or path. */
export function withPageVersion(url, doc = globalThis.document) {
  const version = getPageVersion(doc);
  if (!version) return url;
  const next = new URL(url?.href ?? String(url), doc?.baseURI);
  next.searchParams.set('v', version);
  return next;
}
