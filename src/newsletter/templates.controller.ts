import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { TemplatesService } from './templates.service';
import { CreateTemplateDto, UpdateTemplateDto } from './dto/template.dto';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { Audit } from '../audit/decorators/audit.decorator';

@ApiTags('newsletter-templates')
@ApiBearerAuth()
@Controller('newsletter/templates')
export class TemplatesController {
  constructor(private readonly templatesService: TemplatesService) {}

  @Post()
  @Permissions('newsletter:manage')
  @Audit('NewsletterTemplate')
  @ResponseMessage('Template created successfully')
  @ApiOperation({ summary: 'Create a reusable email template' })
  @ApiResponse({ status: 409, description: 'Name already used.' })
  create(@Body() dto: CreateTemplateDto) {
    return this.templatesService.create(dto);
  }

  @Get()
  @Permissions('newsletter:read')
  @ResponseMessage('Templates fetched successfully')
  @ApiOperation({ summary: 'List templates' })
  findAll() {
    return this.templatesService.findAll();
  }

  @Get(':id')
  @Permissions('newsletter:read')
  @ResponseMessage('Template fetched successfully')
  @ApiOperation({ summary: 'Get a template' })
  @ApiResponse({ status: 404, description: 'Template not found.' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.templatesService.findOne(id);
  }

  @Get(':id/preview')
  @Permissions('newsletter:read')
  @ResponseMessage('Template preview rendered')
  @ApiOperation({ summary: 'Render the template around its starter content' })
  preview(@Param('id', ParseUUIDPipe) id: string) {
    return this.templatesService.preview(id);
  }

  @Patch(':id')
  @Permissions('newsletter:manage')
  @Audit('NewsletterTemplate')
  @ResponseMessage('Template updated successfully')
  @ApiOperation({ summary: 'Edit a template' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTemplateDto,
  ) {
    return this.templatesService.update(id, dto);
  }

  @Delete(':id')
  @Permissions('newsletter:manage')
  @Audit('NewsletterTemplate')
  @ResponseMessage('Template deleted successfully')
  @ApiOperation({ summary: 'Delete a template' })
  @ApiResponse({
    status: 409,
    description: 'Used by a scheduled or sending campaign.',
  })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.templatesService.remove(id);
    return {};
  }
}
