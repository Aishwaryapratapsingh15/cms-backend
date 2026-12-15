import { isToken, pages } from './newsletter-pages.util';

const TOKEN = '3f2b8c1e-9d4a-4e6b-8a17-0c5d2e9f4b60';

describe('newsletter pages', () => {
  it('only accepts a real UUID as a token', () => {
    expect(isToken(TOKEN)).toBe(true);
    for (const bad of ['', 'abc', undefined, ['x'], `${TOKEN}"><script>`, 42]) {
      expect(isToken(bad)).toBe(false);
    }
  });

  it('the prompts hold a POST form with the token, never act on their own', () => {
    for (const [html, action] of [
      [pages.unsubscribePrompt(TOKEN), 'unsubscribe-form'],
      [pages.confirmPrompt(TOKEN), 'confirm-form'],
    ] as const) {
      expect(html).toContain('<form method="post" action="' + action + '">');
      expect(html).toContain(`name="token" value="${TOKEN}"`);
      expect(html).toContain('noindex');
      // no links anywhere that could leak the token through Referer
      expect(html).not.toMatch(/<a\s/i);
      expect(html).not.toMatch(/<script/i);
    }
  });

  it('escapes the token even though callers validate it', () => {
    expect(pages.unsubscribePrompt('"><b>x</b>')).not.toContain('<b>x</b>');
  });

  it('has a distinct outcome page for each result', () => {
    expect(pages.confirmed()).toContain("You're subscribed");
    expect(pages.unsubscribed()).toContain("You're unsubscribed");
    expect(pages.invalid()).toContain("isn't valid");
    expect(pages.error()).toContain('Something went wrong');
  });
});
