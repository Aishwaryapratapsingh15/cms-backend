import { BadRequestException } from '@nestjs/common';
import { parseBlocks, parseSettings } from './blocks.validator';

describe('parseBlocks', () => {
  it('rejects anything that is not a list, and oversized lists', () => {
    expect(() => parseBlocks('nope')).toThrow(BadRequestException);
    expect(() => parseBlocks(Array(61).fill({ type: 'divider' }))).toThrow(
      /at most 60 blocks/,
    );
  });

  it('rejects an unknown or missing block type, naming the position', () => {
    expect(() => parseBlocks([{ type: 'script' }])).toThrow(
      /blocks\[0\]\.type/,
    );
    expect(() => parseBlocks([{ type: 'divider' }, {}])).toThrow(
      /blocks\[1\]\.type/,
    );
  });

  it('applies defaults and keeps a client id, generating one when absent', () => {
    const [a, b] = parseBlocks([
      { id: 'abc', type: 'spacer' },
      { type: 'card' },
    ]);

    expect(a).toEqual({ id: 'abc', type: 'spacer', height: 24 });
    expect(b).toMatchObject({
      type: 'card',
      variant: 'light',
      imageWidth: 34,
      tags: [],
    });
    expect(b.id).toEqual(expect.any(String));
    expect(b.id.length).toBeGreaterThan(8);
  });

  it('treats blank optional values as absent and trims text', () => {
    const [block] = parseBlocks([
      { type: 'header', logoUrl: '  ', linkText: '  www.example.com  ' },
    ]);

    expect(block).toMatchObject({ linkText: 'www.example.com' });
    expect(block).toHaveProperty('logoUrl', undefined);
  });

  describe('URLs', () => {
    it('only accepts https images', () => {
      for (const bad of [
        'http://cdn.test/a.png',
        'javascript:alert(1)',
        'data:image/png;base64,AAAA',
        '//cdn.test/a.png',
        'https://cdn.test/a b.png',
      ]) {
        expect(() => parseBlocks([{ type: 'image', imageUrl: bad }])).toThrow(
          /imageUrl/,
        );
      }
      expect(
        parseBlocks([{ type: 'image', imageUrl: 'https://cdn.test/a.png' }]),
      ).toHaveLength(1);
    });

    it('lets a half-built layout through: image/button without a URL, blank rows', () => {
      const blocks = parseBlocks([
        { type: 'image' },
        { type: 'button' },
        {
          type: 'stats',
          items: [
            { value: '', label: '' },
            { value: '16+', label: 'Years' },
          ],
        },
        { type: 'footer', socials: [{ iconUrl: '', url: '' }], offices: [{}] },
      ]);

      expect(blocks[2]).toHaveProperty('items', [
        { iconUrl: undefined, value: '16+', label: 'Years' },
      ]);
      expect(blocks[3]).toMatchObject({ socials: [], offices: [] });
    });

    it('still rejects a row that is only half filled in', () => {
      expect(() =>
        parseBlocks([{ type: 'stats', items: [{ value: '16+' }] }]),
      ).toThrow(/items\[0\]\.label is required/);
    });

    it('accepts http(s), mailto and tel links but never script schemes', () => {
      for (const ok of [
        'https://a.test',
        'http://a.test/x?y=1',
        'mailto:hi@a.test',
        'tel:+91 98718 95200',
      ]) {
        expect(
          parseBlocks([{ type: 'button', text: 'Go', url: ok }]),
        ).toHaveLength(1);
      }
      for (const bad of [
        'javascript:alert(1)',
        'vbscript:x',
        'data:text/html,x',
        'ftp://a.test',
      ]) {
        expect(() =>
          parseBlocks([{ type: 'button', text: 'Go', url: bad }]),
        ).toThrow(/url/);
      }
    });
  });

  describe('field rules', () => {
    it('clamps numbers into their allowed range', () => {
      const [spacer, header] = parseBlocks([
        { type: 'spacer', height: 9999 },
        { type: 'header', logoWidth: 1 },
      ]);
      expect(spacer).toHaveProperty('height', 80);
      expect(header).toHaveProperty('logoWidth', 40);
    });

    it('requires a heading title', () => {
      expect(() => parseBlocks([{ type: 'heading' }])).toThrow(
        /title is required/,
      );
    });

    it('rejects an invalid colour and an invalid enum value', () => {
      expect(() =>
        parseBlocks([
          { type: 'stats', backgroundColor: 'red;background:url(x)' },
        ]),
      ).toThrow(/backgroundColor/);
      expect(() =>
        parseBlocks([
          {
            type: 'button',
            text: 'a',
            url: 'https://a.test',
            align: 'diagonal',
          },
        ]),
      ).toThrow(/align/);
    });

    it('limits list sizes and validates nested items with a precise path', () => {
      expect(() =>
        parseBlocks([
          { type: 'stats', items: Array(9).fill({ value: '1', label: 'x' }) },
        ]),
      ).toThrow(/items can have at most 8/);
      expect(() =>
        parseBlocks([{ type: 'stats', items: [{ value: '1' }] }]),
      ).toThrow(/blocks\[0\]\.items\[0\]\.label is required/);
      expect(() =>
        parseBlocks([
          {
            type: 'footer',
            socials: [{ iconUrl: 'https://a.test/i.png', url: 'javascript:x' }],
          },
        ]),
      ).toThrow(/socials\[0\]\.url/);
    });

    it('limits columns to four, drops blank ones and validates their URLs', () => {
      const [block] = parseBlocks([
        { type: 'columns', items: [{}, { title: 'A' }, { title: 'B' }] },
      ]);
      expect(block).toHaveProperty('items', [
        expect.objectContaining({ title: 'A' }),
        expect.objectContaining({ title: 'B' }),
      ]);
      expect(block).toMatchObject({ imageWidth: 120, align: 'center' });

      expect(() =>
        parseBlocks([
          { type: 'columns', items: Array(5).fill({ title: 'x' }) },
        ]),
      ).toThrow(/items can have at most 4/);
      expect(() =>
        parseBlocks([
          { type: 'columns', items: [{ imageUrl: 'http://a.test/x.png' }] },
        ]),
      ).toThrow(/items\[0\]\.imageUrl/);
    });

    it('defaults image alignment to centre and allows small widths', () => {
      const [image] = parseBlocks([{ type: 'image', maxWidth: 10 }]);
      expect(image).toMatchObject({ align: 'center', maxWidth: 40 });
      expect(() => parseBlocks([{ type: 'image', align: 'diagonal' }])).toThrow(
        /align/,
      );
    });

    it('drops empty tags and caps their length', () => {
      const [card] = parseBlocks([
        { type: 'card', tags: ['AI', '  ', ' RAG '] },
      ]);
      expect(card).toHaveProperty('tags', ['AI', 'RAG']);
      expect(() =>
        parseBlocks([{ type: 'card', tags: ['x'.repeat(61)] }]),
      ).toThrow(/tags\[0\]/);
    });

    it('refuses control characters (one is used as an internal placeholder)', () => {
      expect(() =>
        parseBlocks([{ type: 'text', markdown: 'hi\u0001there' }]),
      ).toThrow(/invalid characters/);
      expect(() =>
        parseBlocks([{ type: 'heading', title: 'a\u0001b' }]),
      ).toThrow(/invalid characters/);
    });
  });
});

describe('parseSettings', () => {
  it('defaults when absent and validates colours when given', () => {
    expect(parseSettings(undefined)).toEqual({
      accentColor: '#0EA5E9',
      backgroundColor: '#ffffff',
    });
    expect(parseSettings({ accentColor: '#112233' })).toMatchObject({
      accentColor: '#112233',
    });
    expect(() => parseSettings({ accentColor: 'blue' })).toThrow(/accentColor/);
    expect(() => parseSettings('x')).toThrow(BadRequestException);
  });
});
