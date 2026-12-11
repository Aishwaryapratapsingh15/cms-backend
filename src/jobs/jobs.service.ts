import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { JobStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateJobDto } from './dto/create-job.dto';
import { UpdateJobDto } from './dto/update-job.dto';
import {
  JobFiltersQueryDto,
  JobSortField,
  ListJobsQueryDto,
  ListPublicJobsQueryDto,
} from './dto/list-jobs-query.dto';
import { generateUniqueSlug, slugify } from '../common/utils/slug.util';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';

// Upper bound per scheduler tick; anything beyond it is picked up next minute.
const EXPIRED_CLOSE_BATCH_SIZE = 100;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const JOB_INCLUDE = {
  createdBy: { select: { id: true, fullName: true, email: true } },
} satisfies Prisma.JobInclude;

type JobWithRelations = Prisma.JobGetPayload<{ include: typeof JOB_INCLUDE }>;

interface StatusFields {
  status: JobStatus;
  publishedAt: Date | null;
  closedAt: Date | null;
}

// Trim, drop blanks and (case-insensitively) repeated entries so HR can paste
// a list without cleaning it by hand.
function cleanList(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const value = raw.trim();
    const key = value.toLowerCase();
    if (value && !seen.has(key)) {
      seen.add(key);
      result.push(value);
    }
  }
  return result;
}

// undefined = not sent (leave the stored note alone on update); blank or null
// = no note. Inner line breaks are kept: HR writes one detail per line.
function cleanNote(note: string | null | undefined): string | null | undefined {
  if (note === undefined) return undefined;
  const trimmed = note?.trim();
  return trimmed ? trimmed : null;
}

// A bare date means "applications accepted through that day", so it resolves to
// the end of the day (UTC) rather than midnight at the start of it.
function parseClosingDate(value: string): Date {
  return DATE_ONLY_PATTERN.test(value)
    ? new Date(`${value}T23:59:59.999Z`)
    : new Date(value);
}

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateJobDto, actor: AuthenticatedUser) {
    const description = this.requireDescription(dto.description);
    this.assertExperienceRange(dto.experienceMin, dto.experienceMax ?? null);

    const closingDate = dto.closingDate
      ? parseClosingDate(dto.closingDate)
      : null;
    const slug = await this.resolveSlug(dto.title, dto.slug);

    const statusFields = this.resolveStatusFields(
      dto.status ?? JobStatus.DRAFT,
      { status: JobStatus.DRAFT, publishedAt: null, closedAt: null },
      closingDate,
    );

    const job = await this.prisma.job.create({
      data: {
        createdById: actor.id,
        title: dto.title.trim(),
        slug,
        department: dto.department,
        location: dto.location.trim(),
        workMode: dto.workMode,
        employmentType: dto.employmentType,
        experienceMin: dto.experienceMin,
        experienceMax: dto.experienceMax ?? null,
        openings: dto.openings,
        description,
        responsibilities: cleanList(dto.responsibilities ?? []),
        requirements: cleanList(dto.requirements ?? []),
        goodToHave: cleanList(dto.goodToHave ?? []),
        skills: cleanList(dto.skills ?? []),
        note: cleanNote(dto.note) ?? null,
        closingDate,
        ...statusFields,
      },
      include: JOB_INCLUDE,
    });

    return this.mapJob(job);
  }

  async findAll(query: ListJobsQueryDto) {
    return this.list(
      { deletedAt: null, ...(query.status && { status: query.status }) },
      query,
      query.sortBy ?? 'createdAt',
      (job) => this.mapJob(job),
    );
  }

  // Public careers list. Visibility is decided at read time (not only by the
  // scheduler) so a job whose closing date has just passed disappears
  // immediately instead of lingering until the next tick.
  async findPublished(query: ListPublicJobsQueryDto) {
    return this.list(
      this.publicVisibilityFilter(),
      query,
      query.sortBy ?? 'publishedAt',
      (job) => this.mapPublicJob(job),
    );
  }

  async findBySlug(slug: string) {
    const job = await this.prisma.job.findFirst({
      where: { slug, ...this.publicVisibilityFilter() },
      include: JOB_INCLUDE,
    });
    if (!job) {
      throw new NotFoundException('Job not found.');
    }
    return this.mapPublicJob(job);
  }

  async findOne(id: string) {
    const job = await this.prisma.job.findFirst({
      where: { id, deletedAt: null },
      include: JOB_INCLUDE,
    });
    if (!job) {
      throw new NotFoundException('Job not found.');
    }
    return this.mapJob(job);
  }

  async update(id: string, dto: UpdateJobDto) {
    const existing = await this.prisma.job.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Job not found.');
    }

    const experienceMin = dto.experienceMin ?? existing.experienceMin;
    const experienceMax =
      dto.experienceMax === undefined
        ? existing.experienceMax
        : dto.experienceMax;
    this.assertExperienceRange(experienceMin, experienceMax);

    // undefined = leave untouched, null = clear it.
    let closingDate: Date | null | undefined;
    if (dto.closingDate === null) {
      closingDate = null;
    } else if (dto.closingDate !== undefined) {
      closingDate = parseClosingDate(dto.closingDate);
    }
    const effectiveClosingDate =
      closingDate === undefined ? existing.closingDate : closingDate;

    const statusChanged =
      dto.status !== undefined && dto.status !== existing.status;
    // Re-resolve when the status changes, and also when a new closing date is
    // set on an already-published job (so a past date is rejected up front).
    const needsStatusResolution =
      statusChanged ||
      (closingDate != null && existing.status === JobStatus.PUBLISHED);
    const statusFields = needsStatusResolution
      ? this.resolveStatusFields(
          dto.status ?? existing.status,
          existing,
          effectiveClosingDate,
        )
      : undefined;

    const slug =
      dto.slug !== undefined
        ? await this.resolveSlug(dto.title ?? existing.title, dto.slug, id)
        : undefined;

    const job = await this.prisma.job.update({
      where: { id },
      data: {
        title: dto.title?.trim(),
        slug,
        department: dto.department,
        location: dto.location?.trim(),
        workMode: dto.workMode,
        employmentType: dto.employmentType,
        experienceMin: dto.experienceMin,
        experienceMax: dto.experienceMax,
        openings: dto.openings,
        description:
          dto.description === undefined
            ? undefined
            : this.requireDescription(dto.description),
        responsibilities: dto.responsibilities
          ? cleanList(dto.responsibilities)
          : undefined,
        requirements: dto.requirements
          ? cleanList(dto.requirements)
          : undefined,
        goodToHave: dto.goodToHave ? cleanList(dto.goodToHave) : undefined,
        skills: dto.skills ? cleanList(dto.skills) : undefined,
        note: cleanNote(dto.note),
        closingDate,
        ...statusFields,
      },
      include: JOB_INCLUDE,
    });

    return this.mapJob(job);
  }

  async remove(id: string): Promise<void> {
    const existing = await this.prisma.job.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Job not found.');
    }

    // `slug` is a hard unique constraint and this is a soft delete — the row
    // stays forever, so mangle the slug or it would be unusable for a new job.
    await this.prisma.job.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        slug: `deleted-${Date.now()}-${existing.slug}`,
      },
    });
  }

  // Called on a timer (see JobsScheduler). Each job is claimed with a
  // conditional updateMany (status/closingDate re-checked in the WHERE), so a
  // concurrent edit — HR extending the closing date, another app instance
  // running the same tick — turns the claim into a no-op instead of closing a
  // job that should stay open. A failure on one job is logged and retried on
  // the next tick without blocking the others.
  async closeExpiredJobs(): Promise<{ id: string; slug: string }[]> {
    const due = await this.prisma.job.findMany({
      where: {
        status: JobStatus.PUBLISHED,
        closingDate: { lte: new Date() },
        deletedAt: null,
      },
      select: { id: true, slug: true, closingDate: true },
      orderBy: { closingDate: 'asc' },
      take: EXPIRED_CLOSE_BATCH_SIZE,
    });

    const closed: { id: string; slug: string }[] = [];

    for (const job of due) {
      try {
        const { count } = await this.prisma.job.updateMany({
          where: {
            id: job.id,
            status: JobStatus.PUBLISHED,
            closingDate: job.closingDate,
            deletedAt: null,
          },
          data: { status: JobStatus.CLOSED, closedAt: new Date() },
        });

        if (count > 0) {
          closed.push({ id: job.id, slug: job.slug });
        }
      } catch (error) {
        this.logger.error(
          `Failed to close expired job ${job.id} (${job.slug})`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    return closed;
  }

  private publicVisibilityFilter(): Prisma.JobWhereInput {
    return {
      status: JobStatus.PUBLISHED,
      deletedAt: null,
      OR: [{ closingDate: null }, { closingDate: { gt: new Date() } }],
    };
  }

  private async list<T>(
    baseWhere: Prisma.JobWhereInput,
    query: JobFiltersQueryDto,
    sortBy: JobSortField,
    map: (job: JobWithRelations) => T,
  ) {
    const { page, limit, search, department, workMode, employmentType } = query;
    const skip = (page - 1) * limit;

    const filters: Prisma.JobWhereInput = {
      ...(department && { department }),
      ...(workMode && { workMode }),
      ...(employmentType && { employmentType }),
      ...(search && {
        OR: [
          { title: { contains: search, mode: 'insensitive' } },
          { location: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };
    // AND, not a spread: baseWhere (public visibility) and the search filter
    // both use `OR`, and spreading would let one silently overwrite the other.
    const where: Prisma.JobWhereInput = { AND: [baseWhere, filters] };

    const [items, total] = await Promise.all([
      this.prisma.job.findMany({
        where,
        include: JOB_INCLUDE,
        skip,
        take: limit,
        orderBy: { [sortBy]: query.sortOrder },
      }),
      this.prisma.job.count({ where }),
    ]);

    return {
      items: items.map(map),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  private requireDescription(description: string): string {
    const trimmed = description.trim();
    if (!trimmed) {
      throw new BadRequestException('Job description cannot be blank.');
    }
    return trimmed;
  }

  private assertExperienceRange(min: number, max: number | null) {
    if (max !== null && max < min) {
      throw new BadRequestException(
        'experienceMax cannot be less than experienceMin.',
      );
    }
  }

  // Status side effects, kept in one place:
  // - PUBLISHED: publishedAt is set only the first time (re-saving, or
  //   closing and reopening, must not move the "posted on" date); closedAt
  //   is cleared; a closing date already in the past is rejected, since the
  //   job would be closed again on the next scheduler tick.
  // - CLOSED: closedAt is stamped once.
  // - DRAFT: closedAt is cleared; publishedAt is kept.
  private resolveStatusFields(
    target: JobStatus,
    current: StatusFields,
    closingDate: Date | null,
  ): StatusFields {
    const now = new Date();

    switch (target) {
      case JobStatus.PUBLISHED:
        if (closingDate && closingDate <= now) {
          throw new BadRequestException(
            'Closing date must be in the future to publish a job.',
          );
        }
        return {
          status: JobStatus.PUBLISHED,
          publishedAt: current.publishedAt ?? now,
          closedAt: null,
        };
      case JobStatus.CLOSED:
        return {
          status: JobStatus.CLOSED,
          publishedAt: current.publishedAt,
          closedAt:
            current.status === JobStatus.CLOSED && current.closedAt
              ? current.closedAt
              : now,
        };
      default:
        return {
          status: JobStatus.DRAFT,
          publishedAt: current.publishedAt,
          closedAt: null,
        };
    }
  }

  private async resolveSlug(
    title: string,
    explicitSlug?: string,
    excludeId?: string,
  ): Promise<string> {
    const isTaken = async (candidate: string) => {
      const found = await this.prisma.job.findUnique({
        where: { slug: candidate },
      });
      return Boolean(found && found.id !== excludeId);
    };

    if (explicitSlug) {
      const normalized = slugify(explicitSlug);
      if (!normalized) {
        throw new BadRequestException('Slug must contain letters or numbers.');
      }
      if (await isTaken(normalized)) {
        throw new ConflictException('Slug already in use.');
      }
      return normalized;
    }

    return generateUniqueSlug(title, isTaken);
  }

  // Everything the public site needs and nothing internal (no createdBy,
  // status, or audit timestamps).
  private mapPublicJob(job: JobWithRelations) {
    return {
      id: job.id,
      slug: job.slug,
      title: job.title,
      department: job.department,
      location: job.location,
      workMode: job.workMode,
      employmentType: job.employmentType,
      experienceMin: job.experienceMin,
      experienceMax: job.experienceMax,
      openings: job.openings,
      description: job.description,
      responsibilities: job.responsibilities,
      requirements: job.requirements,
      goodToHave: job.goodToHave,
      skills: job.skills,
      note: job.note,
      publishedAt: job.publishedAt,
      closingDate: job.closingDate,
    };
  }

  // Admin view: every column plus who created it. (deletedAt is always null
  // here — deleted jobs are filtered out of every query.)
  private mapJob(job: JobWithRelations) {
    return job;
  }
}
