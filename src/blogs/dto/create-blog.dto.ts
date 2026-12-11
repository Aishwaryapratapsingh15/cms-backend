import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BlogStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { BlogFaqDto } from './blog-faq.dto';

export class CreateBlogDto {
  @ApiProperty({ example: 'How to build a CMS backend', maxLength: 255 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;

  @ApiPropertyOptional({
    description:
      'URL-friendly identifier. Auto-generated from title if omitted.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(280)
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  excerpt?: string;

  @ApiPropertyOptional({
    description:
      'Post body (Markdown). May be left blank while drafting — required (non-empty) to publish or schedule.',
  })
  @IsOptional()
  @IsString()
  content?: string;

  @ApiPropertyOptional({ enum: BlogStatus, default: BlogStatus.DRAFT })
  @IsOptional()
  @IsEnum(BlogStatus)
  status?: BlogStatus;

  @ApiPropertyOptional({
    description:
      'Required (and must be in the future) when status is SCHEDULED.',
  })
  @IsOptional()
  @IsISO8601()
  scheduledAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  seoTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  seoDescription?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl()
  canonicalUrl?: string;

  @ApiPropertyOptional({
    description:
      'Post-content CTA card heading. Falls back to default site copy if omitted.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  ctaHeading?: string;

  @ApiPropertyOptional({ description: 'Post-content CTA card description.' })
  @IsOptional()
  @IsString()
  ctaDescription?: string;

  @ApiPropertyOptional({
    description: 'Primary CTA button label, e.g. "Request a Demo".',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  ctaPrimaryText?: string;

  @ApiPropertyOptional({ description: 'Primary CTA button link.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  ctaPrimaryUrl?: string;

  @ApiPropertyOptional({
    description: 'Secondary CTA button label, e.g. "Talk to Sales".',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  ctaSecondaryText?: string;

  @ApiPropertyOptional({ description: 'Secondary CTA button link.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  ctaSecondaryUrl?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowComments?: boolean;

  @ApiPropertyOptional({
    default: false,
    description:
      'Email this post to the newsletter subscribers once it is published (sent once). Requires newsletter:send.',
  })
  @IsOptional()
  @IsBoolean()
  notifySubscribers?: boolean;

  @ApiPropertyOptional({
    description: 'Id of an already-uploaded Media record.',
  })
  @IsOptional()
  @IsUUID()
  featuredMediaId?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID(4, { each: true })
  categoryIds?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID(4, { each: true })
  tagIds?: string[];

  @ApiPropertyOptional({
    type: [BlogFaqDto],
    description:
      'Optional FAQ Q&A pairs, rendered on the post and emitted as FAQPage schema.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => BlogFaqDto)
  faqs?: BlogFaqDto[];
}
