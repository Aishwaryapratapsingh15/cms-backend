import { parseBlocks, parseSettings } from './blocks.validator';
import { renderBlocks } from './blocks.renderer';
import { renderEmail } from '../render-email';
import {
  UNSUBSCRIBE_URL_PLACEHOLDER,
  withUnsubscribeUrl,
} from '../campaign-template.util';

function render(raw: unknown[], settings: unknown = undefined) {
  return renderBlocks({
    subject: 'Subj <1>',
    preheader: 'Pre "view"',
    blocks: parseBlocks(raw),
    settings: parseSettings(settings),
  });
}

describe('renderBlocks', () => {
  it('always ends with an unsubscribe link, even for an empty layout', () => {
    for (const blocks of [[], [{ type: 'divider' }]]) {
      const { html, text } = render(blocks);
      expect(html).toContain(UNSUBSCRIBE_URL_PLACEHOLDER);
      expect(html.lastIndexOf(UNSUBSCRIBE_URL_PLACEHOLDER)).toBeGreaterThan(
        html.lastIndexOf('<tr>') - 1,
      );
      expect(text).toContain(`Unsubscribe: ${UNSUBSCRIBE_URL_PLACEHOLDER}`);
    }
  });

  it('keeps blocks in the order they were given', () => {
    const { html } = render([
      { type: 'text', markdown: 'FIRST' },
      { type: 'heading', title: 'SECOND' },
      { type: 'button', text: 'THIRD', url: 'https://a.test' },
    ]);

    expect(html.indexOf('FIRST')).toBeLessThan(html.indexOf('SECOND'));
    expect(html.indexOf('SECOND')).toBeLessThan(html.indexOf('THIRD'));
  });

  it('escapes every piece of editor-supplied text', () => {
    const evil = '<script>alert(1)</script>"\'&';
    const { html } = render([
      {
        type: 'heading',
        title: evil,
        linkText: evil,
        linkUrl: 'https://a.test',
      },
      {
        type: 'card',
        title: evil,
        description: evil,
        tags: [evil],
        imageUrl: 'https://cdn.test/i.png',
        imageAlt: evil,
      },
      { type: 'stats', title: evil, items: [{ value: evil, label: evil }] },
      {
        type: 'footer',
        email: 'a@b.test',
        offices: [{ name: evil, address: evil }],
      },
    ]);

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('renders markdown text safely (no raw html, no javascript: links)', () => {
    const { html } = render([
      {
        type: 'text',
        markdown:
          'Hi **there** <img src=x onerror=alert(1)> [x](javascript:alert(1))',
      },
    ]);

    expect(html).toContain('<strong>there</strong>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('href="javascript:');
  });

  it('uses the accent colour for links and the default button', () => {
    const { html } = render(
      [
        { type: 'button', text: 'Go', url: 'https://a.test' },
        {
          type: 'heading',
          title: 'T',
          linkText: 'All',
          linkUrl: 'https://a.test',
        },
      ],
      { accentColor: '#ff0066' },
    );

    expect(html).toContain('background-color:#ff0066');
    expect(html).toContain('color:#ff0066');
    expect(html).not.toContain('\u0001');
  });

  it('is not confused by editor text that looks like the internal placeholder', () => {
    const { html } = render(
      [{ type: 'card', tags: ['accent'], description: 'ACCENT' }],
      { accentColor: '#ff0066' },
    );

    // The word ACCENT in content is content, not a colour slot.
    expect(html).toContain('>ACCENT</p>');
    expect(html).toContain('>ACCENT</span>');
  });

  it('only emits https images and skips a card image that was not supplied', () => {
    const { html } = render([
      { type: 'card', title: 'No image', description: 'd' },
      { type: 'header', logoUrl: 'https://cdn.test/logo.png', logoAlt: 'EICE' },
    ]);

    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).toContain('src="https://cdn.test/logo.png"');
  });

  it('lays out a card with its image, link, badge, description and tags', () => {
    const { html, text } = render([
      {
        type: 'card',
        title: 'Cloud Services',
        linkText: 'Learn more',
        linkUrl: 'https://a.test/cloud',
        imageUrl: 'https://cdn.test/i.png',
        badgeImageUrl: 'https://cdn.test/yt.png',
        badgeLinkUrl: 'https://youtube.test/x',
        description: 'Secure and scalable',
        tags: ['cloud migration', 'devops'],
      },
    ]);

    expect(html).toContain('Cloud Services');
    expect(html).toContain('href="https://a.test/cloud"');
    expect(html).toContain('href="https://youtube.test/x"');
    expect(html).toContain('CLOUD MIGRATION');
    expect(text).toContain('Cloud Services');
    expect(text).toContain('Learn more: https://a.test/cloud');
  });

  it('pairs stats two per row, and uses the footer block contents', () => {
    const { html } = render([
      {
        type: 'stats',
        title: 'By the Numbers',
        items: [
          { value: '16+', label: 'Years' },
          { value: '60+', label: 'Clients' },
          { value: '180+', label: 'Projects' },
        ],
      },
      {
        type: 'footer',
        email: 'info@a.test',
        phones: ['+1 555'],
        socials: [{ iconUrl: 'https://cdn.test/x.png', url: 'https://x.test' }],
        offices: [{ name: 'India', address: 'Noida' }],
      },
    ]);

    expect(html.match(/<td width="50%" valign="middle"/g)).toHaveLength(3);
    expect(html).toContain('mailto:info@a.test');
    expect(html).toContain('INDIA');
    expect(html).toContain('href="https://x.test"');
  });

  it('puts a card image on top in a single column when asked, left/right otherwise', () => {
    const base = {
      type: 'card',
      title: 'T',
      description: 'D',
      imageUrl: 'https://cdn.test/i.png',
    };
    const side = render([base]).html;
    const top = render([{ ...base, imagePosition: 'top' }]).html;

    expect(side).toContain('width="150"');
    expect(side).toContain('border-left');
    expect(top).not.toContain('width="150"');
    expect(top).not.toContain('border-left');
    // Stacked order: image, then title, then description.
    expect(top.indexOf('i.png')).toBeLessThan(top.indexOf('>T</p>'));
    expect(top.indexOf('>T</p>')).toBeLessThan(top.indexOf('>D</p>'));
  });

  it('lays images out side by side as columns, one cell per item', () => {
    const { html, text } = render([
      {
        type: 'columns',
        imageWidth: 90,
        items: [
          {
            imageUrl: 'https://cdn.test/a.png',
            imageAlt: 'A',
            title: 'First',
            text: 'one',
          },
          {
            imageUrl: 'https://cdn.test/b.png',
            imageAlt: 'B',
            title: 'Second',
            linkText: 'More',
            linkUrl: 'https://x.test/b',
          },
          { imageUrl: 'https://cdn.test/c.png', imageAlt: 'C', title: 'Third' },
        ],
      },
    ]);

    expect(html.match(/<td class="col" width="33%"/g)).toHaveLength(3);
    // All three in one table row, in order.
    const row = html.slice(
      html.indexOf('class="col"'),
      html.lastIndexOf('</tr>'),
    );
    expect(row.indexOf('a.png')).toBeLessThan(row.indexOf('b.png'));
    expect(row.indexOf('b.png')).toBeLessThan(row.indexOf('c.png'));
    expect(html).toContain('width:90px');
    expect(html).toContain('href="https://x.test/b"');
    expect(text).toContain('First');
    expect(text).toContain('More: https://x.test/b');
  });

  it('renders nothing for an empty columns block and escapes its text', () => {
    expect(render([{ type: 'columns', items: [{}] }]).html).not.toContain(
      'class="col"',
    );
    const { html } = render([
      {
        type: 'columns',
        items: [{ title: '<script>x</script>', text: '"<b>"' }],
      },
    ]);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('aligns an image block left, centre or right and respects a small width', () => {
    const left = render([
      {
        type: 'image',
        imageUrl: 'https://cdn.test/a.png',
        maxWidth: 120,
        align: 'left',
      },
    ]).html;
    const right = render([
      {
        type: 'image',
        imageUrl: 'https://cdn.test/a.png',
        maxWidth: 120,
        align: 'right',
      },
    ]).html;
    const centre = render([
      { type: 'image', imageUrl: 'https://cdn.test/a.png', maxWidth: 120 },
    ]).html;

    expect(left).toContain('<div align="left">');
    expect(left).toContain('width:120px');
    expect(right).toContain('<div align="right">');
    expect(right).toContain('margin:0 0 0 auto');
    expect(centre).toContain('<div align="center">');
    expect(centre).toContain('margin:0 auto');
  });

  it('puts the preheader and escaped subject in place', () => {
    const { html } = render([]);

    expect(html).toContain('Pre &quot;view&quot;');
    expect(html).toContain('<title>Subj &lt;1&gt;</title>');
  });

  it('survives the unsubscribe substitution used at send time', () => {
    const rendered = render([{ type: 'text', markdown: 'Hello' }]);
    const personal = withUnsubscribeUrl(rendered, 'https://s.test/u?t=1&x=2');

    expect(personal.html).toContain('href="https://s.test/u?t=1&amp;x=2"');
    expect(personal.html).not.toContain(UNSUBSCRIBE_URL_PLACEHOLDER);
    expect(personal.text).toContain('https://s.test/u?t=1&x=2');
  });
});

describe('renderEmail', () => {
  const base = { subject: 'S', content: 'Plain body' };

  it('uses blocks when there are any, otherwise the markdown layout', () => {
    const designer = renderEmail({
      ...base,
      blocks: [{ type: 'text', markdown: 'From blocks' }],
    });
    const simple = renderEmail({ ...base, blocks: null });
    const emptyBlocks = renderEmail({ ...base, blocks: [] });

    expect(designer.html).toContain('From blocks');
    expect(designer.html).not.toContain('Plain body');
    expect(simple.html).toContain('Plain body');
    expect(emptyBlocks.html).toContain('Plain body');
  });

  it('re-validates stored blocks instead of trusting the database', () => {
    expect(() =>
      renderEmail({
        ...base,
        blocks: [{ type: 'image', imageUrl: 'javascript:alert(1)' }],
      }),
    ).toThrow(/imageUrl/);
  });
});
