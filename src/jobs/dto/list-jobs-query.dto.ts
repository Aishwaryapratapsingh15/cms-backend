import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  JobDepartment,
  JobEmploymentType,
  JobStatus,
  JobWorkMode,
} from '@prisma/client';
import { IsEnum, IsIn, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export const JOB_SORT_FIELDS = [
  'title',
  'createdAt',
  'publishedAt',
  'closingDate',
] as const;
export type JobSortField = (typeof JOB_SORT_FIELDS)[number];

// Filters shared by the admin list and the public careers list.
export class JobFiltersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Case-insensitive match on title/location/description',
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: JobDepartment })
  @IsOptional()
  @IsEnum(JobDepartment)
  department?: JobDepartment;

  @ApiPropertyOptional({ enum: JobWorkMode })
  @IsOptional()
  @IsEnum(JobWorkMode)
  workMode?: JobWorkMode;

  @ApiPropertyOptional({ enum: JobEmploymentType })
  @IsOptional()
  @IsEnum(JobEmploymentType)
  employmentType?: JobEmploymentType;

  @ApiPropertyOptional({
    enum: JOB_SORT_FIELDS,
    description:
      'Defaults to createdAt for the admin list and publishedAt for the public list.',
  })
  @IsOptional()
  @IsIn(JOB_SORT_FIELDS)
  sortBy?: JobSortField;
}

// Admin list: HR also filters by status. The public list has no `status`
// parameter at all — it only ever returns open, published jobs.
export class ListJobsQueryDto extends JobFiltersQueryDto {
  @ApiPropertyOptional({ enum: JobStatus })
  @IsOptional()
  @IsEnum(JobStatus)
  status?: JobStatus;
}

export class ListPublicJobsQueryDto extends JobFiltersQueryDto {}
