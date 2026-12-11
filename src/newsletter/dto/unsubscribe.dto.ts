import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class UnsubscribeDto {
  @ApiProperty({ description: 'Token from the unsubscribe link.' })
  @IsUUID()
  token: string;
}
