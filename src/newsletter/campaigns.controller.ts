import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CampaignsService } from './campaigns.service';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import { ScheduleCampaignDto } from './dto/schedule-campaign.dto';
import { SendTestDto } from './dto/send-test.dto';
import { PreviewCampaignDto } from './dto/preview-campaign.dto';
import { ListCampaignsQueryDto } from './dto/list-campaigns-query.dto';
import { ListDeliveriesQueryDto } from './dto/list-deliveries-query.dto';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Audit } from '../audit/decorators/audit.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';

@ApiTags('newsletter-campaigns')
@ApiBearerAuth()
@Controller('newsletter/campaigns')
export class CampaignsController {
  constructor(private readonly campaignsService: CampaignsService) {}

  @Post()
  @Permissions('newsletter:manage')
  @Audit('NewsletterCampaign')
  @ResponseMessage('Campaign created successfully')
  @ApiOperation({ summary: 'Create a draft campaign' })
  create(
    @Body() dto: CreateCampaignDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.campaignsService.create(dto, user.id);
  }

  @Get()
  @Permissions('newsletter:read')
  @ResponseMessage('Campaigns fetched successfully')
  @ApiOperation({ summary: 'List campaigns with delivery stats' })
  findAll(@Query() query: ListCampaignsQueryDto) {
    return this.campaignsService.findAll(query);
  }

  @Post('preview')
  @HttpCode(200)
  @Permissions('newsletter:read')
  @ResponseMessage('Preview rendered')
  @ApiOperation({
    summary: 'Render unsaved work (blocks or markdown) as a recipient sees it',
  })
  previewDraft(@Body() dto: PreviewCampaignDto) {
    return this.campaignsService.previewDraft(dto);
  }

  @Get(':id')
  @Permissions('newsletter:read')
  @ResponseMessage('Campaign fetched successfully')
  @ApiOperation({ summary: 'Get a campaign with its delivery stats' })
  @ApiResponse({ status: 404, description: 'Campaign not found.' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.findOne(id);
  }

  @Get(':id/deliveries')
  @Permissions('newsletter:read')
  @ResponseMessage('Deliveries fetched successfully')
  @ApiOperation({ summary: 'List per-recipient delivery results' })
  findDeliveries(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListDeliveriesQueryDto,
  ) {
    return this.campaignsService.findDeliveries(id, query);
  }

  @Get(':id/preview')
  @Permissions('newsletter:read')
  @ResponseMessage('Preview rendered')
  @ApiOperation({ summary: 'Render the email as a recipient will see it' })
  preview(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.preview(id);
  }

  @Patch(':id')
  @Permissions('newsletter:manage')
  @Audit('NewsletterCampaign')
  @ResponseMessage('Campaign updated successfully')
  @ApiOperation({ summary: 'Edit a draft campaign' })
  @ApiResponse({ status: 409, description: 'Campaign is not a draft.' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCampaignDto,
  ) {
    return this.campaignsService.update(id, dto);
  }

  @Delete(':id')
  @Permissions('newsletter:manage')
  @Audit('NewsletterCampaign')
  @ResponseMessage('Campaign deleted successfully')
  @ApiOperation({ summary: 'Delete a draft or cancelled campaign' })
  @ApiResponse({ status: 409, description: 'Campaign was sent or is sending.' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.campaignsService.remove(id);
    return {};
  }

  @Post(':id/test')
  @HttpCode(200)
  @Permissions('newsletter:send')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ResponseMessage('Test email sent')
  @ApiOperation({ summary: 'Send this campaign to one address as a [TEST]' })
  async sendTest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendTestDto,
  ) {
    await this.campaignsService.sendTest(id, dto.email);
    return {};
  }

  @Post(':id/send')
  @HttpCode(200)
  @Permissions('newsletter:send')
  @Audit('NewsletterCampaign', 'SEND')
  @ResponseMessage('Campaign is sending')
  @ApiOperation({
    summary: 'Queue the campaign to every active subscriber now',
  })
  @ApiResponse({ status: 400, description: 'No active subscribers.' })
  @ApiResponse({ status: 409, description: 'Campaign is not a draft.' })
  @ApiResponse({ status: 503, description: 'Email is not configured.' })
  send(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.send(id);
  }

  @Post(':id/schedule')
  @HttpCode(200)
  @Permissions('newsletter:send')
  @Audit('NewsletterCampaign', 'SCHEDULE')
  @ResponseMessage('Campaign scheduled')
  @ApiOperation({ summary: 'Schedule a draft to send at a future time' })
  schedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ScheduleCampaignDto,
  ) {
    return this.campaignsService.schedule(id, dto);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Permissions('newsletter:send')
  @Audit('NewsletterCampaign', 'CANCEL')
  @ResponseMessage('Campaign cancelled')
  @ApiOperation({
    summary: 'Unschedule a scheduled campaign, or stop one that is sending',
  })
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.cancel(id);
  }
}
