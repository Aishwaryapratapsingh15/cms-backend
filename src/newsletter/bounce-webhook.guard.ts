import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import type { Request } from 'express';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

// The webhook is public (the email provider has no user account), so a shared
// secret is its only credential. Unset secret = feature off: the route answers
// 404 rather than being open to anyone.
@Injectable()
export class BounceWebhookGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const secret = this.config.get<string>('BOUNCE_WEBHOOK_SECRET')?.trim();
    if (!secret) {
      throw new NotFoundException();
    }

    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.header('x-webhook-secret') ?? '';

    // Hashing first makes both sides the same length for timingSafeEqual.
    if (!timingSafeEqual(digest(provided), digest(secret))) {
      throw new UnauthorizedException('Invalid webhook secret.');
    }
    return true;
  }
}
