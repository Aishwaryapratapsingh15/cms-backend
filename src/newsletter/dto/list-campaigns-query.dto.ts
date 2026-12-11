import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CampaignStatus } from '@prisma/client';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export const CAMPAIGN_SORT_FIELDS = [
  'createdAt',
  'subject',
  'scheduledAt',
] as const;
export type CampaignSortField = (typeof CAMPAIGN_SORT_FIELDS)[number];

export class ListCampaignsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Case-insensitive match on subject' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  search?: string;

  @ApiPropertyOptional({ enum: CampaignStatus })
  @IsOptional()
  @IsEnum(CampaignStatus)
  status?: CampaignStatus;

  @ApiPropertyOptional({ enum: CAMPAIGN_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(CAMPAIGN_SORT_FIELDS)
  sortBy: CampaignSortField = 'createdAt';
}
