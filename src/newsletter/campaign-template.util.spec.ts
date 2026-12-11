import {
  markdownToPlainText,
  markdownToSafeHtml,
  renderCampaign,
  UNSUBSCRIBE_URL_PLACEHOLDER,
  withUnsubscribeUrl,
} from './campaign-template.util';

describe('markdownToSafeHtml', () => {
  it('renders markdown', () => {
    const html = markdownToSafeHtml('# Title\n\n**bold** text');
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>bold</strong>');
  });

  it('escapes raw HTML instead of emitting it', () => {
    const html = markdownToSafeHtml(
      'hi <script>alert(1)</script> <img src="https://x.test/a.png" onerror="alert(1)">',
    );
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
  });

  it('refuses javascript: links but keeps https links', () => {
    const html = markdownToSafeHtml(
      '[bad](javascript:alert(1)) [ok](https://example.com)',
    );
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('only renders https images, falling back to the alt text', () => {
    expect(markdownToSafeHtml('![logo](https://x.test/a.png)')).toContain(
      '<img src="https://x.test/a.png"',
    );
    const insecure = markdownToSafeHtml('![logo](http://insecure.test/a.png)');
    expect(insecure).not.toContain('<img');
    expect(insecure).not.toContain('insecure.test');
    expect(insecure).toContain('logo');
  });
});

describe('markdownToPlainText', () => {
  it('keeps paragraph breaks and shows link targets', () => {
    const text = markdownToPlainText(
      '# Hello\n\nRead [the post](https://x.test/p) **now**.',
    );
    expect(text).toBe('Hello\n\nRead the post (https://x.test/p) now.');
  });
});

describe('renderCampaign', () => {
  const input = {
    subject: 'A <b> subject',
    preheader: 'Preview "text"',
    content: 'Body',
  };

  it('contains the unsubscribe placeholder in both bodies', () => {
    const { html, text } = renderCampaign(input);
    expect(html).toContain(UNSUBSCRIBE_URL_PLACEHOLDER);
    expect(text).toContain(UNSUBSCRIBE_URL_PLACEHOLDER);
  });

  it('escapes the subject and preheader', () => {
    const { html } = renderCampaign(input);
    expect(html).toContain('A &lt;b&gt; subject');
    expect(html).toContain('Preview &quot;text&quot;');
  });

  it('substitutes the per-recipient unsubscribe url everywhere', () => {
    const url = 'https://site.test/newsletter/unsubscribe?token=a&b=c';
    const { html, text } = withUnsubscribeUrl(renderCampaign(input), url);

    expect(html).not.toContain(UNSUBSCRIBE_URL_PLACEHOLDER);
    expect(html).toContain('token=a&amp;b=c');
    expect(text).toContain(url);
    expect(text).not.toContain(UNSUBSCRIBE_URL_PLACEHOLDER);
  });
});

describe('renderCampaign with a template', () => {
  const base = { subject: 'S', content: 'Body text' };
  const template = {
    headerImageUrl: 'https://cdn.test/header.png',
    headerImageAlt: 'Acme "banner"',
    headerLinkUrl: 'https://acme.test/',
    accentColor: '#0f62fe',
    footerImageUrl: 'https://cdn.test/footer.png',
    footerText: 'Acme GmbH\nBerlin <Germany>',
  };

  it('renders the fixed images, accent colour and footer around the content', () => {
    const { html, text } = renderCampaign({ ...base, template });

    expect(html).toContain('src="https://cdn.test/header.png"');
    expect(html).toContain('<a href="https://acme.test/">');
    expect(html).toContain('alt="Acme &quot;banner&quot;"');
    expect(html).toContain('src="https://cdn.test/footer.png"');
    expect(html).toContain('#0f62fe');
    expect(html).toContain('Acme GmbH<br>Berlin &lt;Germany&gt;');
    expect(html).toContain('Body text');
    expect(text).toContain('Acme GmbH\nBerlin <Germany>');
  });

  it('puts the header above the content and the footer image below it', () => {
    const { html } = renderCampaign({ ...base, template });

    expect(html.indexOf('header.png')).toBeLessThan(html.indexOf('Body text'));
    expect(html.indexOf('Body text')).toBeLessThan(html.indexOf('footer.png'));
  });

  it('renders the plain layout without a template, or with a bare one', () => {
    for (const t of [undefined, null, {}]) {
      const { html } = renderCampaign({ ...base, template: t });
      expect(html).not.toContain('<img');
      expect(html).toContain('#18181b');
    }
  });

  it('refuses non-https images and malformed colours even if stored', () => {
    const { html } = renderCampaign({
      ...base,
      template: {
        headerImageUrl: 'http://cdn.test/insecure.png',
        footerImageUrl: 'javascript:alert(1)',
        accentColor: 'red;background:url(x)',
        headerLinkUrl: 'http://acme.test',
      },
    });

    expect(html).not.toContain('insecure.png');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('background:url');
    expect(html).toContain('#18181b');
  });

  it('still carries the unsubscribe placeholder', () => {
    expect(renderCampaign({ ...base, template }).html).toContain(
      UNSUBSCRIBE_URL_PLACEHOLDER,
    );
  });
});
