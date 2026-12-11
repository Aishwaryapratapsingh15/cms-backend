import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Optional https URL where an empty string means "clear it" (so an edit can
// remove an image). https only: mail clients block or flag insecure images.
function OptionalHttpsUrl(description: string) {
  return applyDecorators(
    ApiPropertyOptional({ description }),
    Transform(trim),
    ValidateIf(
      (_object, value: unknown) =>
        value !== undefined && value !== null && value !== '',
    ),
    IsUrl({ protocols: ['https'], require_protocol: true }),
    MaxLength(2000),
  );
}

function OptionalText(description: string, max: number) {
  return applyDecorators(
    ApiPropertyOptional({ description, maxLength: max }),
    IsOptional(),
    Transform(trim),
    IsString(),
    MaxLength(max),
  );
}

export class CreateTemplateDto {
  @ApiProperty({ example: 'Monthly roundup', maxLength: 100 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @OptionalText('What this template is for (admin-only note).', 300)
  description?: string;

  @OptionalHttpsUrl('Banner shown at the top of every email.')
  headerImageUrl?: string;

  @OptionalText('Alt text for the header image.', 200)
  headerImageAlt?: string;

  @OptionalHttpsUrl('Where a click on the header image goes.')
  headerLinkUrl?: string;

  @ApiPropertyOptional({
    example: '#0f62fe',
    description: 'Hex colour (#rrggbb).',
  })
  @IsOptional()
  @Transform(trim)
  @Matches(/^#[0-9a-fA-F]{6}$/, {
    message: 'accentColor must be a hex colour like #0f62fe',
  })
  accentColor?: string;

  @ApiPropertyOptional({
    description: 'Markdown pre-filled into the editor for new campaigns.',
    maxLength: 20000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  contentStarter?: string;

  @OptionalHttpsUrl('Banner shown above the footer of every email.')
  footerImageUrl?: string;

  @ApiPropertyOptional({
    description: 'Optional designer layout (typed blocks). null clears it.',
    nullable: true,
    type: 'array',
    items: { type: 'object' },
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  blocks?: unknown[] | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown> | null;

  @OptionalText(
    'Plain text under the unsubscribe link (company name, address...).',
    500,
  )
  footerText?: string;
}

export class UpdateTemplateDto extends PartialType(CreateTemplateDto) {}
