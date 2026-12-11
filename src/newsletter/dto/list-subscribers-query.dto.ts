import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export const SUBSCRIBER_SORT_FIELDS = ['email', 'createdAt'] as const;
export type SubscriberSortField = (typeof SUBSCRIBER_SORT_FIELDS)[number];

export const SUBSCRIBER_STATUSES = [
  'active',
  'pending',
  'unsubscribed',
  'suppressed',
] as const;
export type SubscriberStatus = (typeof SUBSCRIBER_STATUSES)[number];

export class ListSubscribersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Case-insensitive match on email' })
  @IsOptional()
  @IsString()
  @MaxLength(254)
  search?: string;

  @ApiPropertyOptional({ enum: SUBSCRIBER_STATUSES })
  @IsOptional()
  @IsIn(SUBSCRIBER_STATUSES)
  status?: SubscriberStatus;

  @ApiPropertyOptional({ enum: SUBSCRIBER_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(SUBSCRIBER_SORT_FIELDS)
  sortBy: SubscriberSortField = 'createdAt';
}
