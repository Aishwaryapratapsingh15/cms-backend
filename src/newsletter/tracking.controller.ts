import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { NewsletterTrackingService } from './tracking.service';

// 1x1 transparent GIF.
const PIXEL = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

// Hit by mail clients and recipients' browsers, so these answer with a raw image
// / redirect (via @Res) rather than the JSON response envelope, and skip the
// per-IP throttle: a mail client fetching every image of a message at once, or
// a corporate gateway sharing one IP, would otherwise trip it.
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller('newsletter/t')
export class NewsletterTrackingController {
  constructor(private readonly tracking: NewsletterTrackingService) {}

  @Get('o/:deliveryId')
  async open(
    @Param('deliveryId', ParseUUIDPipe) deliveryId: string,
    @Res() res: Response,
  ): Promise<void> {
    await this.tracking.recordOpen(deliveryId);
    res
      .status(200)
      .set({
        'Content-Type': 'image/gif',
        'Content-Length': String(PIXEL.length),
        'Cache-Control': 'no-store, private',
        // Helmet's default (same-origin) would stop webmail from showing it.
        'Cross-Origin-Resource-Policy': 'cross-origin',
      })
      .end(PIXEL);
  }

  @Get('c/:deliveryId')
  async click(
    @Param('deliveryId', ParseUUIDPipe) deliveryId: string,
    @Query('u') url: string | undefined,
    @Query('s') signature: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const target = await this.tracking.resolveClick(
      deliveryId,
      url ?? '',
      signature ?? '',
    );
    res.set('Cache-Control', 'no-store, private').redirect(302, target);
  }
}
