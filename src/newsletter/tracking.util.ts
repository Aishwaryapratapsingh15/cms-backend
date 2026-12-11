import { createHmac, timingSafeEqual } from 'crypto';

// Click links are signed so /newsletter/t/c can never be used as an open
// redirect: only a URL this server wrote into an email will be followed.
export function signClick(
  secret: string,
  deliveryId: string,
  url: string,
): string {
  return createHmac('sha256', `newsletter-click:${secret}`)
    .update(`${deliveryId}\n${url}`)
    .digest('base64url');
}

export function verifyClick(
  secret: string,
  deliveryId: string,
  url: string,
  signature: string,
): boolean {
  const expected = Buffer.from(signClick(secret, deliveryId, url));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeAttr(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

// Rewrites every external http(s) link through the click tracker and appends the
// open pixel. Runs before the unsubscribe placeholder is filled in, so the
// unsubscribe link is deliberately never wrapped.
export function applyTracking(
  html: string,
  opts: {
    apiUrl: string;
    deliveryId: string;
    sign: (url: string) => string;
  },
): string {
  const { apiUrl, deliveryId, sign } = opts;

  const rewritten = html.replace(
    /href="(https?:\/\/[^"]+)"/gi,
    (_match, rawHref: string) => {
      const url = unescapeAttr(rawHref);
      const tracked = `${apiUrl}/newsletter/t/c/${deliveryId}?u=${encodeURIComponent(url)}&s=${sign(url)}`;
      return `href="${escapeAttr(tracked)}"`;
    },
  );

  const pixel = `<img src="${escapeAttr(`${apiUrl}/newsletter/t/o/${deliveryId}`)}" width="1" height="1" alt="" style="display:none;border:0;">`;
  return rewritten.includes('</body>')
    ? rewritten.replace('</body>', `${pixel}\n</body>`)
    : rewritten + pixel;
}
