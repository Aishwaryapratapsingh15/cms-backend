import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { NewsletterService } from './newsletter.service';
import { SubscribeDto } from './dto/subscribe.dto';
import { UnsubscribeDto } from './dto/unsubscribe.dto';
import { ConfirmSubscriptionDto } from './dto/confirm-subscription.dto';
import { BounceWebhookDto } from './dto/bounce-webhook.dto';
import { BounceWebhookGuard } from './bounce-webhook.guard';
import { ListSubscribersQueryDto } from './dto/list-subscribers-query.dto';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { Audit } from '../audit/decorators/audit.decorator';

@ApiTags('newsletter')
@Controller('newsletter')
export class NewsletterController {
  constructor(private readonly newsletterService: NewsletterService) {}

  // Open endpoints that write rows get a tighter limit than the global one so
  // the form can't be used to flood the table.
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('subscribe')
  @ResponseMessage('Check your inbox to confirm your subscription')
  @ApiOperation({
    summary:
      'Publicly request a subscription; a confirmation email follows (double opt-in)',
  })
  @ApiResponse({ status: 201, description: 'Request accepted.' })
  @ApiResponse({ status: 400, description: 'Invalid email.' })
  subscribe(@Body() dto: SubscribeDto) {
    return this.newsletterService.subscribe(dto);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('confirm')
  @ResponseMessage('Subscription confirmed')
  @ApiOperation({ summary: 'Confirm a subscription using the emailed token' })
  @ApiResponse({ status: 201, description: 'Confirmed (or already was).' })
  @ApiResponse({ status: 404, description: 'Invalid confirmation link.' })
  async confirm(@Body() dto: ConfirmSubscriptionDto) {
    await this.newsletterService.confirm(dto.token);
    return {};
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('unsubscribe')
  @ResponseMessage('Unsubscribed successfully')
  @ApiOperation({ summary: 'Unsubscribe using the token from an email link' })
  @ApiResponse({ status: 201, description: 'Unsubscribed (or already was).' })
  @ApiResponse({ status: 404, description: 'Invalid unsubscribe link.' })
  async unsubscribe(@Body() dto: UnsubscribeDto) {
    await this.newsletterService.unsubscribe(dto.token);
    return {};
  }

  // RFC 8058 one-click: mail clients POST here (form body "List-Unsubscribe=
  // One-Click") from the List-Unsubscribe header. The token is in the path
  // because that body carries nothing else.
  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('unsubscribe/:token')
  @ResponseMessage('Unsubscribed successfully')
  @ApiOperation({
    summary: 'One-click unsubscribe (used by the List-Unsubscribe header)',
  })
  @ApiResponse({ status: 200, description: 'Unsubscribed (or already was).' })
  async unsubscribeOneClick(@Param('token', ParseUUIDPipe) token: string) {
    await this.newsletterService.unsubscribe(token);
    return {};
  }

  // Provider-agnostic: a small relay (or the provider's own webhook template)
  // posts normalised events here, authenticated by BOUNCE_WEBHOOK_SECRET in the
  // x-webhook-secret header. Not throttled: a provider may batch many events.
  @Public()
  @SkipThrottle()
  @UseGuards(BounceWebhookGuard)
  @HttpCode(200)
  @Post('webhooks/bounce')
  @ResponseMessage('Events processed')
  @ApiOperation({
    summary: 'Suppress addresses that hard-bounced or complained (webhook)',
  })
  @ApiResponse({ status: 200, description: 'Events processed.' })
  @ApiResponse({ status: 401, description: 'Wrong webhook secret.' })
  @ApiResponse({ status: 404, description: 'Webhook not enabled.' })
  bounceWebhook(@Body() dto: BounceWebhookDto) {
    return this.newsletterService.suppress(dto.events);
  }

  @ApiBearerAuth()
  @Get('subscribers')
  @Permissions('newsletter:read')
  @ResponseMessage('Subscribers fetched successfully')
  @ApiOperation({
    summary: 'List subscribers with pagination, search, status filter, sorting',
  })
  @ApiResponse({ status: 200, description: 'Paginated subscribers.' })
  findAll(@Query() query: ListSubscribersQueryDto) {
    return this.newsletterService.findAll(query);
  }

  @ApiBearerAuth()
  @Delete('subscribers/:id')
  @Permissions('newsletter:delete')
  @Audit('NewsletterSubscriber')
  @ResponseMessage('Subscriber deleted successfully')
  @ApiOperation({ summary: 'Permanently delete a subscriber' })
  @ApiResponse({ status: 200, description: 'Subscriber deleted.' })
  @ApiResponse({ status: 404, description: 'Subscriber not found.' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.newsletterService.remove(id);
    return {};
  }
}
