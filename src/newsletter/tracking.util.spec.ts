import { applyTracking, signClick, verifyClick } from './tracking.util';

describe('tracking.util', () => {
  const secret = 'test-secret';

  describe('signClick / verifyClick', () => {
    it('accepts the signature it produced', () => {
      const sig = signClick(secret, 'd1', 'https://example.com/a');
      expect(verifyClick(secret, 'd1', 'https://example.com/a', sig)).toBe(
        true,
      );
    });

    it('rejects a changed url, delivery, secret or malformed signature', () => {
      const sig = signClick(secret, 'd1', 'https://example.com/a');
      expect(verifyClick(secret, 'd1', 'https://evil.example/a', sig)).toBe(
        false,
      );
      expect(verifyClick(secret, 'd2', 'https://example.com/a', sig)).toBe(
        false,
      );
      expect(verifyClick('other', 'd1', 'https://example.com/a', sig)).toBe(
        false,
      );
      expect(verifyClick(secret, 'd1', 'https://example.com/a', 'x')).toBe(
        false,
      );
      expect(verifyClick(secret, 'd1', 'https://example.com/a', '')).toBe(
        false,
      );
    });
  });

  describe('applyTracking', () => {
    const opts = {
      apiUrl: 'https://api.test/api/v1',
      deliveryId: 'd1',
      sign: (url: string) => `sig(${url.length})`,
    };

    it('wraps external links, keeping the real destination decodable', () => {
      const html =
        '<body><a href="https://example.com/p?a=1&amp;b=2">x</a></body>';
      const out = applyTracking(html, opts);

      const href = /href="([^"]+)"/.exec(out)![1].replace(/&amp;/g, '&');
      const url = new URL(href);
      expect(url.origin + url.pathname).toBe(
        'https://api.test/api/v1/newsletter/t/c/d1',
      );
      expect(url.searchParams.get('u')).toBe('https://example.com/p?a=1&b=2');
      expect(url.searchParams.get('s')).toBe(
        `sig(${'https://example.com/p?a=1&b=2'.length})`,
      );
    });

    it('leaves the unsubscribe placeholder and mailto links alone', () => {
      const html =
        '<body><a href="{{UNSUBSCRIBE_URL}}">u</a><a href="mailto:a@b.test">m</a></body>';
      const out = applyTracking(html, opts);

      expect(out).toContain('href="{{UNSUBSCRIBE_URL}}"');
      expect(out).toContain('href="mailto:a@b.test"');
    });

    it('adds the open pixel before </body>', () => {
      const out = applyTracking('<body><p>hi</p></body>', opts);

      expect(out).toMatch(
        /<img src="https:\/\/api\.test\/api\/v1\/newsletter\/t\/o\/d1"[^>]*>\s*<\/body>$/,
      );
    });
  });
});
