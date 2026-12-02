import {
  Body,
  Controller,
  Delete,
  Get,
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
import { JobsService } from './jobs.service';
import { CreateJobDto } from './dto/create-job.dto';
import { UpdateJobDto } from './dto/update-job.dto';
import {
  ListJobsQueryDto,
  ListPublicJobsQueryDto,
} from './dto/list-jobs-query.dto';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { Audit } from '../audit/decorators/audit.decorator';

@ApiTags('jobs')
@Controller('jobs')
export class JobsController {
  constructor(private readonly jobsService: JobsService) {}

  @Post()
  @Permissions('jobs:create')
  @Audit('Job')
  @ApiBearerAuth()
  @ResponseMessage('Job created successfully')
  @ApiOperation({ summary: 'Create a job posting' })
  @ApiResponse({ status: 201, description: 'Job created.' })
  @ApiResponse({
    status: 400,
    description: 'Invalid experience range or closing date.',
  })
  @ApiResponse({ status: 409, description: 'Slug already in use.' })
  create(@Body() dto: CreateJobDto, @CurrentUser() user: AuthenticatedUser) {
    return this.jobsService.create(dto, user);
  }

  @Get()
  @Permissions('jobs:read')
  @ApiBearerAuth()
  @ResponseMessage('Jobs fetched successfully')
  @ApiOperation({
    summary: 'List jobs (any status) with filters, search, and pagination',
  })
  @ApiResponse({ status: 200, description: 'Paginated jobs.' })
  findAll(@Query() query: ListJobsQueryDto) {
    return this.jobsService.findAll(query);
  }

  // `public` and `slug/:slug` are declared before `:id` so they are not
  // swallowed (and rejected by ParseUUIDPipe) as an id.
  @Public()
  @Get('public')
  @ResponseMessage('Open jobs fetched successfully')
  @ApiOperation({
    summary: 'Publicly list open (published, not yet closed) jobs',
  })
  @ApiResponse({ status: 200, description: 'Paginated open jobs.' })
  findPublished(@Query() query: ListPublicJobsQueryDto) {
    return this.jobsService.findPublished(query);
  }

  @Public()
  @Get('slug/:slug')
  @ResponseMessage('Job fetched successfully')
  @ApiOperation({ summary: 'Publicly fetch an open job by its slug' })
  @ApiResponse({ status: 200, description: 'Open job.' })
  @ApiResponse({ status: 404, description: 'Not found, closed, or draft.' })
  findBySlug(@Param('slug') slug: string) {
    return this.jobsService.findBySlug(slug);
  }

  @Get(':id')
  @Permissions('jobs:read')
  @ApiBearerAuth()
  @ResponseMessage('Job fetched successfully')
  @ApiOperation({ summary: 'Get a single job by id (any status)' })
  @ApiResponse({ status: 200, description: 'Job.' })
  @ApiResponse({ status: 404, description: 'Job not found.' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.jobsService.findOne(id);
  }

  @Patch(':id')
  @Permissions('jobs:update')
  @Audit('Job')
  @ApiBearerAuth()
  @ResponseMessage('Job updated successfully')
  @ApiOperation({
    summary: 'Update a job, including publishing, closing and reopening it',
  })
  @ApiResponse({ status: 200, description: 'Updated job.' })
  @ApiResponse({
    status: 400,
    description: 'Invalid experience range or closing date.',
  })
  @ApiResponse({ status: 404, description: 'Job not found.' })
  @ApiResponse({ status: 409, description: 'Slug already in use.' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateJobDto) {
    return this.jobsService.update(id, dto);
  }

  @Delete(':id')
  @Permissions('jobs:delete')
  @Audit('Job')
  @ApiBearerAuth()
  @ResponseMessage('Job deleted successfully')
  @ApiOperation({ summary: 'Soft-delete a job' })
  @ApiResponse({ status: 200, description: 'Job deleted.' })
  @ApiResponse({ status: 404, description: 'Job not found.' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.jobsService.remove(id);
    return {};
  }
}
