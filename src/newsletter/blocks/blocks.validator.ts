import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  Block,
  BLOCK_TYPES,
  BlockType,
  DEFAULT_LAYOUT_SETTINGS,
  LayoutSettings,
  MAX_BLOCKS,
} from './block.types';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const HTTPS_URL = /^https:\/\/[^\s"'<>]+$/i;
// Links may also be mailto:/tel:, since a footer or button commonly uses them.
const LINK_URL =
  /^(https?:\/\/[^\s"'<>]+|mailto:[^\s"'<>]+|tel:[+0-9()\-\s.]+)$/i;

// Control characters have no place in email copy, and one of them is used
// internally by the renderer as a placeholder.
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F]/;

type Raw = Record<string, unknown>;

class Reader {
  constructor(
    private readonly raw: Raw,
    private readonly path: string,
  ) {}

  private fail(key: string, message: string): never {
    throw new BadRequestException(`${this.path}.${key} ${message}`);
  }

  text(key: string, max: number, required = false): string | undefined {
    const value = this.raw[key];
    if (value === undefined || value === null || value === '') {
      if (required) this.fail(key, 'is required.');
      return undefined;
    }
    if (typeof value !== 'string') this.fail(key, 'must be text.');
    const trimmed = value.trim();
    if (trimmed === '') {
      if (required) this.fail(key, 'is required.');
      return undefined;
    }
    if (trimmed.length > max)
      this.fail(key, `must be at most ${max} characters.`);
    if (CONTROL_CHARS.test(trimmed))
      this.fail(key, 'contains invalid characters.');
    return trimmed;
  }

  // Markdown keeps its inner whitespace/newlines; only the ends are trimmed.
  markdown(key: string, max: number): string {
    const value = this.raw[key];
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') this.fail(key, 'must be text.');
    if (value.length > max)
      this.fail(key, `must be at most ${max} characters.`);
    if (CONTROL_CHARS.test(value))
      this.fail(key, 'contains invalid characters.');
    return value.trim();
  }

  imageUrl(key: string, required = false): string | undefined {
    const value = this.text(key, 2000, required);
    if (value !== undefined && !HTTPS_URL.test(value)) {
      this.fail(key, 'must be an https:// image URL.');
    }
    return value;
  }

  linkUrl(key: string, required = false): string | undefined {
    const value = this.text(key, 2000, required);
    if (value !== undefined && !LINK_URL.test(value)) {
      this.fail(key, 'must be an http(s), mailto: or tel: link.');
    }
    return value;
  }

  color(key: string, fallback: string): string {
    const value = this.text(key, 7);
    if (value === undefined) return fallback;
    if (!HEX_COLOR.test(value))
      this.fail(key, 'must be a hex colour like #0f62fe.');
    return value;
  }

  optionalColor(key: string): string | undefined {
    const value = this.text(key, 7);
    if (value !== undefined && !HEX_COLOR.test(value)) {
      this.fail(key, 'must be a hex colour like #0f62fe.');
    }
    return value;
  }

  int(key: string, min: number, max: number, fallback: number): number {
    const value = this.raw[key];
    if (value === undefined || value === null || value === '') return fallback;
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) this.fail(key, 'must be a number.');
    return Math.min(max, Math.max(min, Math.round(n)));
  }

  oneOf<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
    const value = this.raw[key];
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value !== 'string' || !allowed.includes(value as T)) {
      this.fail(key, `must be one of: ${allowed.join(', ')}.`);
    }
    return value as T;
  }

  list(key: string, max: number): Raw[] {
    const value = this.raw[key];
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) this.fail(key, 'must be a list.');
    if (value.length > max) this.fail(key, `can have at most ${max} entries.`);
    return value.map((item, index) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        this.fail(`${key}[${index}]`, 'must be an object.');
      }
      return item as Raw;
    });
  }

  // A row the editor added but hasn't typed in yet is dropped rather than
  // rejected, so a half-built layout can still be previewed and saved.
  filledList(key: string, max: number): Raw[] {
    return this.list(key, max).filter((item) =>
      Object.values(item).some(
        (value) => typeof value === 'string' && value.trim() !== '',
      ),
    );
  }

  strings(key: string, max: number, maxLength: number): string[] {
    const value = this.raw[key];
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) this.fail(key, 'must be a list.');
    if (value.length > max) this.fail(key, `can have at most ${max} entries.`);
    return value
      .map((item, index) => {
        if (typeof item !== 'string')
          this.fail(`${key}[${index}]`, 'must be text.');
        const trimmed = item.trim();
        if (trimmed.length > maxLength) {
          this.fail(
            `${key}[${index}]`,
            `must be at most ${maxLength} characters.`,
          );
        }
        if (CONTROL_CHARS.test(trimmed)) {
          this.fail(`${key}[${index}]`, 'contains invalid characters.');
        }
        return trimmed;
      })
      .filter((item) => item !== '');
  }
}

function isType(value: unknown): value is BlockType {
  return (
    typeof value === 'string' &&
    (BLOCK_TYPES as readonly string[]).includes(value)
  );
}

function parseBlock(raw: unknown, index: number): Block {
  const path = `blocks[${index}]`;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new BadRequestException(`${path} must be an object.`);
  }
  const obj = raw as Raw;
  if (!isType(obj.type)) {
    throw new BadRequestException(
      `${path}.type must be one of: ${BLOCK_TYPES.join(', ')}.`,
    );
  }
  const r = new Reader(obj, path);
  const id =
    typeof obj.id === 'string' && obj.id.length > 0 && obj.id.length <= 64
      ? obj.id
      : randomUUID();

  switch (obj.type) {
    case 'header':
      return {
        id,
        type: 'header',
        logoUrl: r.imageUrl('logoUrl'),
        logoAlt: r.text('logoAlt', 200),
        logoWidth: r.int('logoWidth', 40, 400, 150),
        linkText: r.text('linkText', 100),
        linkUrl: r.linkUrl('linkUrl'),
      };
    case 'text':
      return { id, type: 'text', markdown: r.markdown('markdown', 20000) };
    case 'heading':
      return {
        id,
        type: 'heading',
        title: r.text('title', 150, true) as string,
        linkText: r.text('linkText', 60),
        linkUrl: r.linkUrl('linkUrl'),
      };
    case 'card':
      return {
        id,
        type: 'card',
        variant: r.oneOf('variant', ['light', 'white'] as const, 'light'),
        imagePosition: r.oneOf(
          'imagePosition',
          ['left', 'top'] as const,
          'left',
        ),
        imageUrl: r.imageUrl('imageUrl'),
        imageAlt: r.text('imageAlt', 200),
        imageWidth: r.int('imageWidth', 16, 140, 34),
        imageLinkUrl: r.linkUrl('imageLinkUrl'),
        title: r.text('title', 150),
        linkText: r.text('linkText', 60),
        linkUrl: r.linkUrl('linkUrl'),
        badgeImageUrl: r.imageUrl('badgeImageUrl'),
        badgeImageAlt: r.text('badgeImageAlt', 200),
        badgeLinkUrl: r.linkUrl('badgeLinkUrl'),
        description: r.text('description', 1000),
        tags: r.strings('tags', 12, 60),
      };
    case 'stats': {
      const items = r.filledList('items', 8).map((item, i) => {
        const ir = new Reader(item, `${path}.items[${i}]`);
        return {
          iconUrl: ir.imageUrl('iconUrl'),
          value: ir.text('value', 30, true) as string,
          label: ir.text('label', 80, true) as string,
        };
      });
      return {
        id,
        type: 'stats',
        title: r.text('title', 150),
        subtitle: r.text('subtitle', 300),
        items,
        footerHeading: r.text('footerHeading', 100),
        footerText: r.text('footerText', 500),
        backgroundColor: r.color('backgroundColor', '#09162A'),
        backgroundImageUrl: r.imageUrl('backgroundImageUrl'),
      };
    }
    case 'image':
      return {
        id,
        type: 'image',
        imageUrl: r.imageUrl('imageUrl'),
        alt: r.text('alt', 300),
        linkUrl: r.linkUrl('linkUrl'),
        title: r.text('title', 150),
        maxWidth: r.int('maxWidth', 40, 536, 536),
        align: r.oneOf('align', ['left', 'center', 'right'] as const, 'center'),
      };
    case 'columns':
      return {
        id,
        type: 'columns',
        items: r.filledList('items', 4).map((item, i) => {
          const ir = new Reader(item, `${path}.items[${i}]`);
          return {
            imageUrl: ir.imageUrl('imageUrl'),
            imageAlt: ir.text('imageAlt', 200),
            imageLinkUrl: ir.linkUrl('imageLinkUrl'),
            title: ir.text('title', 150),
            text: ir.text('text', 600),
            linkText: ir.text('linkText', 60),
            linkUrl: ir.linkUrl('linkUrl'),
          };
        }),
        imageWidth: r.int('imageWidth', 40, 280, 120),
        align: r.oneOf('align', ['left', 'center'] as const, 'center'),
      };
    case 'button':
      return {
        id,
        type: 'button',
        text: r.text('text', 60),
        url: r.linkUrl('url'),
        align: r.oneOf('align', ['left', 'center', 'right'] as const, 'center'),
        color: r.optionalColor('color'),
      };
    case 'divider':
      return { id, type: 'divider' };
    case 'spacer':
      return { id, type: 'spacer', height: r.int('height', 8, 80, 24) };
    case 'footer': {
      const socials = r.filledList('socials', 8).map((item, i) => {
        const sr = new Reader(item, `${path}.socials[${i}]`);
        return {
          iconUrl: sr.imageUrl('iconUrl', true) as string,
          url: sr.linkUrl('url', true) as string,
          label: sr.text('label', 40),
        };
      });
      const offices = r.filledList('offices', 6).map((item, i) => {
        const or = new Reader(item, `${path}.offices[${i}]`);
        return {
          name: or.text('name', 60, true) as string,
          address: or.text('address', 300, true) as string,
        };
      });
      return {
        id,
        type: 'footer',
        socialHeading: r.text('socialHeading', 60),
        socials,
        contactHeading: r.text('contactHeading', 60),
        email: r.text('email', 254),
        phones: r.strings('phones', 4, 40),
        officesHeading: r.text('officesHeading', 60),
        offices,
        backgroundColor: r.color('backgroundColor', '#09162A'),
        backgroundImageUrl: r.imageUrl('backgroundImageUrl'),
      };
    }
  }
}

// Turns untrusted JSON into a clean block list (or throws a 400 naming the bad
// field). The renderer only ever sees the output of this function.
export function parseBlocks(input: unknown): Block[] {
  if (!Array.isArray(input)) {
    throw new BadRequestException('blocks must be a list.');
  }
  if (input.length > MAX_BLOCKS) {
    throw new BadRequestException(
      `A layout can have at most ${MAX_BLOCKS} blocks.`,
    );
  }
  return input.map((raw, index) => parseBlock(raw, index));
}

export function parseSettings(input: unknown): LayoutSettings {
  if (input === undefined || input === null) {
    return { ...DEFAULT_LAYOUT_SETTINGS };
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException('settings must be an object.');
  }
  const r = new Reader(input as Raw, 'settings');
  return {
    accentColor: r.color('accentColor', DEFAULT_LAYOUT_SETTINGS.accentColor),
    backgroundColor: r.color(
      'backgroundColor',
      DEFAULT_LAYOUT_SETTINGS.backgroundColor,
    ),
  };
}
