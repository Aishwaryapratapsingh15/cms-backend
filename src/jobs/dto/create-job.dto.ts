import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  JobDepartment,
  JobEmploymentType,
  JobStatus,
  JobWorkMode,
} from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const MAX_EXPERIENCE_YEARS = 50;

export class CreateJobDto {
  @ApiProperty({ example: 'Senior React Developer', maxLength: 255 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;

  @ApiPropertyOptional({
    description:
      'URL-friendly identifier (the careers page URL). Auto-generated from title if omitted.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(280)
  slug?: string;

  @ApiProperty({ enum: JobDepartment })
  @IsEnum(JobDepartment)
  department: JobDepartment;

  @ApiProperty({
    example: 'Lucknow, India',
    description: 'A single location per job.',
    maxLength: 200,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  location: string;

  @ApiProperty({ enum: JobWorkMode })
  @IsEnum(JobWorkMode)
  workMode: JobWorkMode;

  @ApiProperty({ enum: JobEmploymentType })
  @IsEnum(JobEmploymentType)
  employmentType: JobEmploymentType;

  @ApiProperty({
    example: 3,
    description: 'Minimum years of experience. 0 means freshers are welcome.',
    minimum: 0,
    maximum: MAX_EXPERIENCE_YEARS,
  })
  @IsInt()
  @Min(0)
  @Max(MAX_EXPERIENCE_YEARS)
  experienceMin: number;

  @ApiPropertyOptional({
    example: 5,
    nullable: true,
    description:
      'Maximum years of experience. Omit/null for open-ended ("3+ years"). Must be >= experienceMin.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_EXPERIENCE_YEARS)
  experienceMax?: number | null;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 1000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  openings?: number;

  @ApiProperty({ description: 'Job description (Markdown).' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  description: string;

  @ApiPropertyOptional({ type: [String], description: 'One bullet per item.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  responsibilities?: string[];

  @ApiPropertyOptional({ type: [String], description: 'One bullet per item.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  requirements?: string[];

  @ApiPropertyOptional({
    type: [String],
    description:
      'Nice-to-have extras, separate from the must-have requirements. One bullet per item.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  goodToHave?: string[];

  @ApiPropertyOptional({
    nullable: true,
    example: 'Send your CV to **hr@example.com**',
    description:
      'Note for applicants, e.g. where to send the CV or a contact number. **text** marks bold. Blank or null clears it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @ApiPropertyOptional({
    type: [String],
    example: ['React', 'Node.js', 'AWS'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  skills?: string[];

  @ApiPropertyOptional({ enum: JobStatus, default: JobStatus.DRAFT })
  @IsOptional()
  @IsEnum(JobStatus)
  status?: JobStatus;

  @ApiPropertyOptional({
    nullable: true,
    example: '2026-12-31',
    description:
      'Last day applications are accepted. A date-only value (YYYY-MM-DD) means the end of that day (UTC); a full ISO timestamp is used as given. After it passes the job closes automatically. Null clears it.',
  })
  @IsOptional()
  @IsISO8601()
  closingDate?: string | null;
}
