import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCampaignDto {
  @ApiProperty({ example: 'Our December roundup', maxLength: 150 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  subject: string;

  @ApiPropertyOptional({
    description: 'Short preview text shown next to the subject in inboxes.',
    maxLength: 200,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  preheader?: string;

  @ApiPropertyOptional({
    description:
      'Markdown body. Required unless the campaign is built from blocks.',
    maxLength: 100000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100000)
  content?: string;

  @ApiPropertyOptional({
    description:
      'Designer layout: an ordered list of typed blocks (validated server-side). null clears it.',
    nullable: true,
    type: 'array',
    items: { type: 'object' },
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  blocks?: unknown[] | null;

  @ApiPropertyOptional({
    description: 'Layout colours for a designer campaign.',
    nullable: true,
  })
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown> | null;

  @ApiPropertyOptional({
    description:
      'Template giving the email its images, colour and footer. Empty/null = default layout.',
    nullable: true,
  })
  @ValidateIf(
    (_object, value: unknown) =>
      value !== undefined && value !== null && value !== '',
  )
  @IsUUID()
  templateId?: string | null;
}
