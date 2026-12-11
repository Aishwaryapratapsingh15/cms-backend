import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  ValidateNested,
} from 'class-validator';

export const BOUNCE_EVENT_TYPES = ['bounce', 'complaint'] as const;

export class BounceEventDto {
  @ApiProperty({ example: 'gone@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({
    enum: BOUNCE_EVENT_TYPES,
    description:
      '"bounce" means a hard (permanent) bounce; soft bounces must not be sent.',
  })
  @IsIn(BOUNCE_EVENT_TYPES)
  type: (typeof BOUNCE_EVENT_TYPES)[number];
}

export class BounceWebhookDto {
  @ApiProperty({ type: [BounceEventDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => BounceEventDto)
  events: BounceEventDto[];
}
