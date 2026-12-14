// Email layout as data: an ordered list of typed blocks the admin can add,
// reorder and fill in. Deliberately structured fields (never raw HTML) so a
// layout can't put markup into mail sent to the whole list; the validator and
// the renderer both enforce that.

export const BLOCK_TYPES = [
  'header',
  'text',
  'heading',
  'card',
  'stats',
  'image',
  'columns',
  'button',
  'divider',
  'spacer',
  'footer',
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

interface BlockBase {
  // Client-side key (React list identity); not meaningful to the renderer.
  id: string;
}

export interface HeaderBlock extends BlockBase {
  type: 'header';
  logoUrl?: string;
  logoAlt?: string;
  logoWidth: number;
  linkText?: string;
  linkUrl?: string;
}

export interface TextBlock extends BlockBase {
  type: 'text';
  // Markdown, rendered with the same safe renderer as simple campaigns.
  markdown: string;
}

export interface HeadingBlock extends BlockBase {
  type: 'heading';
  title: string;
  linkText?: string;
  linkUrl?: string;
}

export interface CardBlock extends BlockBase {
  type: 'card';
  variant: 'light' | 'white';
  imageUrl?: string;
  imageAlt?: string;
  imageWidth: number;
  imageLinkUrl?: string;
  // 'left': image + title in a narrow left column, text on the right.
  // 'top': a single column with the image above everything.
  imagePosition: 'left' | 'top';
  title?: string;
  linkText?: string;
  linkUrl?: string;
  // A small second image under the left column, e.g. a "Watch on YouTube" badge.
  badgeImageUrl?: string;
  badgeImageAlt?: string;
  badgeLinkUrl?: string;
  description?: string;
  tags: string[];
}

export interface StatItem {
  iconUrl?: string;
  value: string;
  label: string;
}

export interface StatsBlock extends BlockBase {
  type: 'stats';
  title?: string;
  subtitle?: string;
  items: StatItem[];
  footerHeading?: string;
  footerText?: string;
  backgroundColor: string;
  backgroundImageUrl?: string;
}

export interface ImageBlock extends BlockBase {
  type: 'image';
  // Optional while drafting: a block without an image just shows its title.
  imageUrl?: string;
  alt?: string;
  linkUrl?: string;
  title?: string;
  maxWidth: number;
  align: 'left' | 'center' | 'right';
}

export interface ColumnItem {
  imageUrl?: string;
  imageAlt?: string;
  imageLinkUrl?: string;
  title?: string;
  text?: string;
  linkText?: string;
  linkUrl?: string;
}

// 2-4 side-by-side columns, each an optional image with a title, text and link.
// Stacks into one column on narrow screens.
export interface ColumnsBlock extends BlockBase {
  type: 'columns';
  items: ColumnItem[];
  // Max width of each image in px (it never exceeds its column).
  imageWidth: number;
  align: 'left' | 'center';
}

export interface ButtonBlock extends BlockBase {
  type: 'button';
  // A button needs both to be shown; until then it is skipped.
  text?: string;
  url?: string;
  align: 'left' | 'center' | 'right';
  color?: string;
}

export interface DividerBlock extends BlockBase {
  type: 'divider';
}

export interface SpacerBlock extends BlockBase {
  type: 'spacer';
  height: number;
}

export interface SocialLink {
  iconUrl: string;
  url: string;
  label?: string;
}

export interface OfficeItem {
  name: string;
  address: string;
}

export interface FooterBlock extends BlockBase {
  type: 'footer';
  socialHeading?: string;
  socials: SocialLink[];
  contactHeading?: string;
  email?: string;
  phones: string[];
  officesHeading?: string;
  offices: OfficeItem[];
  backgroundColor: string;
  backgroundImageUrl?: string;
}

export type Block =
  | HeaderBlock
  | TextBlock
  | HeadingBlock
  | CardBlock
  | StatsBlock
  | ImageBlock
  | ColumnsBlock
  | ButtonBlock
  | DividerBlock
  | SpacerBlock
  | FooterBlock;

export interface LayoutSettings {
  accentColor: string;
  backgroundColor: string;
}

export const DEFAULT_LAYOUT_SETTINGS: LayoutSettings = {
  accentColor: '#0EA5E9',
  backgroundColor: '#ffffff',
};

export const MAX_BLOCKS = 60;
