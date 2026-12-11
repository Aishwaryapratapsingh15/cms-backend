import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CampaignStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { withUnsubscribeUrl } from './campaign-template.util';
import { renderEmail } from './render-email';
import { parseBlocks, parseSettings } from './blocks/blocks.validator';
import { CreateTemplateDto, UpdateTemplateDto } from './dto/template.dto';

const UNIQUE_CONSTRAINT_ERROR = 'P2002';
const MAX_TEMPLATES = 200;

const SAMPLE_CONTENT = `# Your headline here

This is sample content so you can see the template. Replace it with your own text when you write a campaign.

- A point worth making
- Another one

[A link](https://example.com)`;

// The editable text/URL fields. "" means clear, so an edit can remove an image.
const NULLABLE_FIELDS = [
  'description',
  'headerImageUrl',
  'headerImageAlt',
  'headerLinkUrl',
  'contentStarter',
  'footerImageUrl',
  'footerText',
] as const;

function toData(dto: CreateTemplateDto | UpdateTemplateDto) {
  const data: Prisma.NewsletterTemplateUncheckedUpdateInput = {};
  if (dto.name !== undefined) data.name = dto.name;
  if (dto.accentColor !== undefined) data.accentColor = dto.accentColor;
  // blocks: undefined = untouched, null/[] = remove the designer layout.
  if (dto.blocks !== undefined) {
    if (!dto.blocks || dto.blocks.length === 0) {
      data.blocks = Prisma.DbNull;
      data.settings = Prisma.DbNull;
    } else {
      data.blocks = parseBlocks(dto.blocks) as unknown as Prisma.InputJsonValue;
      data.settings = parseSettings(
        dto.settings,
      ) as unknown as Prisma.InputJsonValue;
    }
  } else if (dto.settings !== undefined && dto.settings !== null) {
    data.settings = parseSettings(
      dto.settings,
    ) as unknown as Prisma.InputJsonValue;
  }
  for (const field of NULLABLE_FIELDS) {
    const value = dto[field];
    if (value !== undefined) data[field] = value.trim() === '' ? null : value;
  }
  return data;
}

@Injectable()
export class TemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateTemplateDto) {
    try {
      return await this.prisma.newsletterTemplate.create({
        data: toData(dto) as Prisma.NewsletterTemplateCreateInput,
      });
    } catch (error) {
      this.rethrowDuplicateName(error);
    }
  }

  findAll() {
    return this.prisma.newsletterTemplate.findMany({
      orderBy: { name: 'asc' },
      take: MAX_TEMPLATES,
    });
  }

  async findOne(id: string) {
    const template = await this.prisma.newsletterTemplate.findUnique({
      where: { id },
    });
    if (!template) {
      throw new NotFoundException('Template not found.');
    }
    return template;
  }

  async update(id: string, dto: UpdateTemplateDto) {
    await this.findOne(id);
    try {
      return await this.prisma.newsletterTemplate.update({
        where: { id },
        data: toData(dto),
      });
    } catch (error) {
      this.rethrowDuplicateName(error);
    }
  }

  // Drafts that used it simply fall back to the default layout (FK SET NULL),
  // but a scheduled or in-flight campaign must not change look under its feet.
  async remove(id: string): Promise<void> {
    await this.findOne(id);

    const inUse = await this.prisma.newsletterCampaign.count({
      where: {
        templateId: id,
        status: { in: [CampaignStatus.SCHEDULED, CampaignStatus.SENDING] },
      },
    });
    if (inUse > 0) {
      throw new ConflictException(
        'This template is used by a scheduled or sending campaign. Wait for it to finish, or cancel it first.',
      );
    }

    await this.prisma.newsletterTemplate.delete({ where: { id } });
  }

  async preview(id: string): Promise<{ html: string }> {
    const template = await this.findOne(id);
    const rendered = renderEmail({
      subject: template.name,
      content: template.contentStarter?.trim() || SAMPLE_CONTENT,
      template,
      blocks: template.blocks,
      settings: template.settings,
    });
    // '#' keeps the preview's unsubscribe link inert.
    return { html: withUnsubscribeUrl(rendered, '#').html };
  }

  private rethrowDuplicateName(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === UNIQUE_CONSTRAINT_ERROR
    ) {
      throw new ConflictException('A template with this name already exists.');
    }
    throw error;
  }
}
