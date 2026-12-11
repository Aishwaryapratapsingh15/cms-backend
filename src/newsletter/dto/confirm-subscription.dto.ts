import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class ConfirmSubscriptionDto {
  @ApiProperty({ description: 'Token from the confirmation email link.' })
  @IsUUID()
  token: string;
}
