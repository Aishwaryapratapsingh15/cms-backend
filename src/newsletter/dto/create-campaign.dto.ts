import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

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

  @ApiProperty({ description: 'Markdown body.', maxLength: 100000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100000)
  content: string;
}
