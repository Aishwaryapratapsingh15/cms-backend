import {
  Body,
  Controller,
  Get,
  HttpStatus,
  NotFoundException,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { ConfirmSubscriptionDto } from './dto/confirm-subscription.dto';
import { UnsubscribeDto } from './dto/unsubscribe.dto';
import { NewsletterService } from './newsletter.service';
import { isToken, pages } from './newsletter-pages.util';

// HTML for the links in emails, served by the API itself (see the util for why).
// Answers raw HTML via @Res, outside the JSON envelope. The token is in the URL,
// so the page must not leak it through caching or the Referer header.
@ApiExcludeController()
@Public()
@Controller('newsletter')
export class NewsletterPagesController {
  constructor(private readonly newsletter: NewsletterService) {}

  @Get('confirm')
  confirmPage(@Query('token') token: unknown, @Res() res: Response): void {
    this.html(
      res,
      isToken(token) ? HttpStatus.OK : HttpStatus.BAD_REQUEST,
      isToken(token) ? pages.confirmPrompt(token) : pages.invalid(),
    );
  }

  @Get('unsubscribe')
  unsubscribePage(@Query('token') token: unknown, @Res() res: Response): void {
    this.html(
      res,
      isToken(token) ? HttpStatus.OK : HttpStatus.BAD_REQUEST,
      isToken(token) ? pages.unsubscribePrompt(token) : pages.invalid(),
    );
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('confirm-form')
  async confirmForm(
    @Body() dto: ConfirmSubscriptionDto,
    @Res() res: Response,
  ): Promise<void> {
    await this.act(
      res,
      () => this.newsletter.confirm(dto.token),
      pages.confirmed(),
    );
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('unsubscribe-form')
  async unsubscribeForm(
    @Body() dto: UnsubscribeDto,
    @Res() res: Response,
  ): Promise<void> {
    await this.act(
      res,
      () => this.newsletter.unsubscribe(dto.token),
      pages.unsubscribed(),
    );
  }

  private async act(
    res: Response,
    action: () => Promise<void>,
    successHtml: string,
  ): Promise<void> {
    try {
      await action();
      this.html(res, HttpStatus.OK, successHtml);
    } catch (error) {
      if (error instanceof NotFoundException) {
        this.html(res, HttpStatus.NOT_FOUND, pages.invalid());
        return;
      }
      this.html(res, HttpStatus.INTERNAL_SERVER_ERROR, pages.error());
    }
  }

  private html(res: Response, status: number, body: string): void {
    res
      .status(status)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      })
      .send(body);
  }
}
