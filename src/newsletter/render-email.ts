import { Block, LayoutSettings } from './blocks/block.types';
import { parseBlocks, parseSettings } from './blocks/blocks.validator';
import { renderBlocks } from './blocks/blocks.renderer';
import {
  renderCampaign,
  type RenderedCampaign,
  type RenderTemplate,
} from './campaign-template.util';

export interface EmailInput {
  subject: string;
  preheader?: string | null;
  content: string;
  template?: RenderTemplate | null;
  // Stored JSON from the database; re-validated here because this is the last
  // step before the markup goes to the whole list.
  blocks?: unknown;
  settings?: unknown;
}

export function hasBlocks(blocks: unknown): blocks is unknown[] {
  return Array.isArray(blocks) && blocks.length > 0;
}

// One entry point for every render: a designer layout when the campaign has
// blocks, otherwise the markdown layout (optionally wrapped in a template).
export function renderEmail(input: EmailInput): RenderedCampaign {
  if (hasBlocks(input.blocks)) {
    const blocks: Block[] = parseBlocks(input.blocks);
    const settings: LayoutSettings = parseSettings(input.settings);
    return renderBlocks({
      subject: input.subject,
      preheader: input.preheader,
      blocks,
      settings,
    });
  }
  return renderCampaign(input);
}
