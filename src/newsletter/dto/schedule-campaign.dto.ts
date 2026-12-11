import { ApiProperty } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';

export class ScheduleCampaignDto {
  @ApiProperty({
    example: '2026-12-20T09:00:00.000Z',
    description: 'Must be in the future.',
  })
  @IsDateString()
  scheduledAt: string;
}
