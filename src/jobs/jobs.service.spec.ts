import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  JobDepartment,
  JobEmploymentType,
  JobStatus,
  JobWorkMode,
} from '@prisma/client';
import { JobsService } from './jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateJobDto } from './dto/create-job.dto';
import {
  ListJobsQueryDto,
  ListPublicJobsQueryDto,
} from './dto/list-jobs-query.dto';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';

describe('JobsService', () => {
  let service: JobsService;
  let prisma: {
    job: {
      create: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      findUnique: jest.Mock;
      count: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
  };

  const actor = { id: 'hr-user-id' } as AuthenticatedUser;
  const DAY_MS = 24 * 60 * 60 * 1000;

  const baseDto = (overrides: Partial<CreateJobDto> = {}): CreateJobDto => ({
    title: 'Senior React Developer',
    department: JobDepartment.AI_ML,
    location: 'Lucknow, India',
    workMode: JobWorkMode.HYBRID,
    employmentType: JobEmploymentType.FULL_TIME,
    experienceMin: 3,
    experienceMax: 5,
    description: 'Build great things.',
    ...overrides,
  });

  const existingJob = (overrides: Record<string, unknown> = {}) => ({
    id: 'job-id',
    createdById: actor.id,
    title: 'Senior React Developer',
    slug: 'senior-react-developer',
    department: JobDepartment.AI_ML,
    location: 'Lucknow, India',
    workMode: JobWorkMode.HYBRID,
    employmentType: JobEmploymentType.FULL_TIME,
    experienceMin: 3,
    experienceMax: 5,
    openings: 1,
    description: 'Build great things.',
    responsibilities: [],
    requirements: [],
    goodToHave: [],
    skills: [],
    note: null,
    status: JobStatus.DRAFT,
    publishedAt: null,
    closingDate: null,
    closedAt: null,
    deletedAt: null,
    createdBy: { id: actor.id, fullName: 'Hira HR', email: 'hr@example.com' },
    ...overrides,
  });

  const listQuery = <T extends ListJobsQueryDto | ListPublicJobsQueryDto>(
    overrides: Partial<T> = {},
  ) => ({ page: 1, limit: 10, sortOrder: 'desc', ...overrides }) as T;

  beforeEach(async () => {
    prisma = {
      job: {
        create: jest
          .fn()
          .mockImplementation(
            ({ data }: { data: Record<string, unknown> }) => ({
              id: 'job-id',
              createdBy: { id: actor.id },
              deletedAt: null,
              ...data,
            }),
          ),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        update: jest
          .fn()
          .mockImplementation(
            ({ data }: { data: Record<string, unknown> }) => ({
              ...existingJob(),
              ...data,
            }),
          ),
        updateMany: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [JobsService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get(JobsService);
  });

  describe('create', () => {
    it('creates a draft by default, attributed to the actor, with a generated slug', async () => {
      await service.create(baseDto(), actor);

      const { data } = prisma.job.create.mock.calls[0][0];
      expect(data).toMatchObject({
        createdById: actor.id,
        slug: 'senior-react-developer',
        status: JobStatus.DRAFT,
        publishedAt: null,
        closedAt: null,
      });
    });

    it('de-duplicates a generated slug', async () => {
      prisma.job.findUnique
        .mockResolvedValueOnce({ id: 'other' })
        .mockResolvedValueOnce(null);

      await service.create(baseDto(), actor);

      expect(prisma.job.create.mock.calls[0][0].data.slug).toBe(
        'senior-react-developer-2',
      );
    });

    it('rejects an explicit slug that is already taken', async () => {
      prisma.job.findUnique.mockResolvedValue({ id: 'other' });

      await expect(
        service.create(baseDto({ slug: 'taken' }), actor),
      ).rejects.toThrow(ConflictException);
      expect(prisma.job.create).not.toHaveBeenCalled();
    });

    it('rejects experienceMax below experienceMin', async () => {
      await expect(
        service.create(baseDto({ experienceMin: 5, experienceMax: 2 }), actor),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts an open-ended experience range (no max)', async () => {
      await service.create(baseDto({ experienceMax: undefined }), actor);

      expect(prisma.job.create.mock.calls[0][0].data.experienceMax).toBeNull();
    });

    it('rejects a blank (whitespace-only) description', async () => {
      await expect(
        service.create(baseDto({ description: '   ' }), actor),
      ).rejects.toThrow(BadRequestException);
    });

    it('trims lists, drops blanks and removes case-insensitive duplicates', async () => {
      await service.create(
        baseDto({
          skills: [' React ', 'react', '', 'Node.js'],
          responsibilities: ['  Lead the team  ', '   '],
          goodToHave: [' Kubernetes ', 'kubernetes', ''],
        }),
        actor,
      );

      const { data } = prisma.job.create.mock.calls[0][0];
      expect(data.skills).toEqual(['React', 'Node.js']);
      expect(data.responsibilities).toEqual(['Lead the team']);
      expect(data.requirements).toEqual([]);
      expect(data.goodToHave).toEqual(['Kubernetes']);
    });

    it('saves a trimmed note, keeping its line breaks', async () => {
      await service.create(
        baseDto({
          note: '  Send your CV to **hr@example.com**\nCall 98765 43210  ',
        }),
        actor,
      );

      expect(prisma.job.create.mock.calls[0][0].data.note).toBe(
        'Send your CV to **hr@example.com**\nCall 98765 43210',
      );
    });

    it('stores a missing or blank note as null', async () => {
      await service.create(baseDto(), actor);
      await service.create(baseDto({ note: '   ' }), actor);

      expect(prisma.job.create.mock.calls[0][0].data.note).toBeNull();
      expect(prisma.job.create.mock.calls[1][0].data.note).toBeNull();
    });

    it('stamps publishedAt when created as PUBLISHED', async () => {
      await service.create(baseDto({ status: JobStatus.PUBLISHED }), actor);

      const { data } = prisma.job.create.mock.calls[0][0];
      expect(data.status).toBe(JobStatus.PUBLISHED);
      expect(data.publishedAt).toBeInstanceOf(Date);
    });

    it('treats a date-only closing date as the end of that day (UTC)', async () => {
      const future = new Date(Date.now() + 30 * DAY_MS)
        .toISOString()
        .slice(0, 10);

      await service.create(baseDto({ closingDate: future }), actor);

      const { data } = prisma.job.create.mock.calls[0][0];
      expect((data.closingDate as Date).toISOString()).toBe(
        `${future}T23:59:59.999Z`,
      );
    });

    it('rejects publishing with a closing date in the past', async () => {
      await expect(
        service.create(
          baseDto({
            status: JobStatus.PUBLISHED,
            closingDate: '2000-01-01',
          }),
          actor,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.job.create).not.toHaveBeenCalled();
    });

    it('allows a past closing date on a draft', async () => {
      await expect(
        service.create(baseDto({ closingDate: '2000-01-01' }), actor),
      ).resolves.toBeDefined();
    });
  });

  describe('update', () => {
    it('throws when the job does not exist or is deleted', async () => {
      prisma.job.findFirst.mockResolvedValue(null);

      await expect(service.update('missing', { title: 'x' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('does not touch status fields on a plain edit', async () => {
      prisma.job.findFirst.mockResolvedValue(
        existingJob({ status: JobStatus.PUBLISHED, publishedAt: new Date() }),
      );

      await service.update('job-id', { location: 'Remote' });

      const { data } = prisma.job.update.mock.calls[0][0];
      expect(data.location).toBe('Remote');
      expect(data).not.toHaveProperty('status');
      expect(data).not.toHaveProperty('publishedAt');
    });

    it('publishes a draft, stamping publishedAt', async () => {
      prisma.job.findFirst.mockResolvedValue(existingJob());

      await service.update('job-id', { status: JobStatus.PUBLISHED });

      const { data } = prisma.job.update.mock.calls[0][0];
      expect(data.status).toBe(JobStatus.PUBLISHED);
      expect(data.publishedAt).toBeInstanceOf(Date);
      expect(data.closedAt).toBeNull();
    });

    it('keeps the original publishedAt when a closed job is reopened', async () => {
      const originallyPublished = new Date('2026-01-01T00:00:00Z');
      prisma.job.findFirst.mockResolvedValue(
        existingJob({
          status: JobStatus.CLOSED,
          publishedAt: originallyPublished,
          closedAt: new Date('2026-02-01T00:00:00Z'),
        }),
      );

      await service.update('job-id', { status: JobStatus.PUBLISHED });

      const { data } = prisma.job.update.mock.calls[0][0];
      expect(data.publishedAt).toBe(originallyPublished);
      expect(data.closedAt).toBeNull();
    });

    it('cannot reopen a job whose closing date has already passed', async () => {
      prisma.job.findFirst.mockResolvedValue(
        existingJob({
          status: JobStatus.CLOSED,
          closingDate: new Date('2000-01-01T00:00:00Z'),
          closedAt: new Date('2000-01-02T00:00:00Z'),
        }),
      );

      await expect(
        service.update('job-id', { status: JobStatus.PUBLISHED }),
      ).rejects.toThrow(BadRequestException);
    });

    it('can reopen an expired job when the closing date is extended in the same request', async () => {
      prisma.job.findFirst.mockResolvedValue(
        existingJob({
          status: JobStatus.CLOSED,
          closingDate: new Date('2000-01-01T00:00:00Z'),
          closedAt: new Date('2000-01-02T00:00:00Z'),
        }),
      );
      const future = new Date(Date.now() + 30 * DAY_MS)
        .toISOString()
        .slice(0, 10);

      await service.update('job-id', {
        status: JobStatus.PUBLISHED,
        closingDate: future,
      });

      expect(prisma.job.update.mock.calls[0][0].data.status).toBe(
        JobStatus.PUBLISHED,
      );
    });

    it('stamps closedAt once when closing a published job', async () => {
      prisma.job.findFirst.mockResolvedValue(
        existingJob({ status: JobStatus.PUBLISHED, publishedAt: new Date() }),
      );

      await service.update('job-id', { status: JobStatus.CLOSED });

      const { data } = prisma.job.update.mock.calls[0][0];
      expect(data.status).toBe(JobStatus.CLOSED);
      expect(data.closedAt).toBeInstanceOf(Date);
    });

    it('rejects a past closing date on an already-published job', async () => {
      prisma.job.findFirst.mockResolvedValue(
        existingJob({ status: JobStatus.PUBLISHED, publishedAt: new Date() }),
      );

      await expect(
        service.update('job-id', { closingDate: '2000-01-01' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('clears the closing date when null is sent', async () => {
      prisma.job.findFirst.mockResolvedValue(
        existingJob({
          status: JobStatus.PUBLISHED,
          closingDate: new Date(Date.now() + DAY_MS),
        }),
      );

      await service.update('job-id', { closingDate: null });

      expect(prisma.job.update.mock.calls[0][0].data.closingDate).toBeNull();
    });

    it('leaves the note alone when it is not sent, and clears it on null', async () => {
      prisma.job.findFirst.mockResolvedValue(existingJob({ note: 'Send CV' }));

      await service.update('job-id', { title: 'New title' });
      await service.update('job-id', { note: null });

      expect(prisma.job.update.mock.calls[0][0].data.note).toBeUndefined();
      expect(prisma.job.update.mock.calls[1][0].data.note).toBeNull();
    });

    it('validates the experience range against the stored values', async () => {
      prisma.job.findFirst.mockResolvedValue(
        existingJob({ experienceMin: 3, experienceMax: 5 }),
      );

      await expect(
        service.update('job-id', { experienceMax: 1 }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update('job-id', { experienceMin: 9 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('lets experienceMax be cleared to open-ended', async () => {
      prisma.job.findFirst.mockResolvedValue(existingJob());

      await service.update('job-id', { experienceMax: null });

      expect(prisma.job.update.mock.calls[0][0].data.experienceMax).toBeNull();
    });

    it('rejects a slug that belongs to a different job, but allows keeping its own', async () => {
      prisma.job.findFirst.mockResolvedValue(existingJob());
      prisma.job.findUnique.mockResolvedValueOnce({ id: 'someone-else' });

      await expect(service.update('job-id', { slug: 'taken' })).rejects.toThrow(
        ConflictException,
      );

      prisma.job.findUnique.mockResolvedValueOnce({ id: 'job-id' });
      await expect(
        service.update('job-id', { slug: 'senior-react-developer' }),
      ).resolves.toBeDefined();
    });
  });

  describe('remove', () => {
    it('soft-deletes and frees the slug for reuse', async () => {
      prisma.job.findFirst.mockResolvedValue(existingJob());

      await service.remove('job-id');

      const { data } = prisma.job.update.mock.calls[0][0];
      expect(data.deletedAt).toBeInstanceOf(Date);
      expect(data.slug).toMatch(/^deleted-\d+-senior-react-developer$/);
    });

    it('throws when the job does not exist', async () => {
      prisma.job.findFirst.mockResolvedValue(null);

      await expect(service.remove('missing')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('findOne', () => {
    it('throws when missing', async () => {
      prisma.job.findFirst.mockResolvedValue(null);

      await expect(service.findOne('missing')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns internal fields for the admin view', async () => {
      prisma.job.findFirst.mockResolvedValue(existingJob());

      const job = await service.findOne('job-id');

      expect(job).toMatchObject({ status: JobStatus.DRAFT });
      expect(job.createdBy).toBeDefined();
    });
  });

  describe('findAll (admin)', () => {
    it('excludes deleted jobs, applies filters, and paginates', async () => {
      prisma.job.findMany.mockResolvedValue([existingJob()]);
      prisma.job.count.mockResolvedValue(25);

      const result = await service.findAll(
        listQuery<ListJobsQueryDto>({
          page: 2,
          limit: 10,
          status: JobStatus.DRAFT,
          department: JobDepartment.DEVOPS,
          workMode: JobWorkMode.REMOTE,
          employmentType: JobEmploymentType.CONTRACT,
        }),
      );

      const args = prisma.job.findMany.mock.calls[0][0];
      expect(args.where).toEqual({
        AND: [
          { deletedAt: null, status: JobStatus.DRAFT },
          {
            department: JobDepartment.DEVOPS,
            workMode: JobWorkMode.REMOTE,
            employmentType: JobEmploymentType.CONTRACT,
          },
        ],
      });
      expect(args.skip).toBe(10);
      expect(args.take).toBe(10);
      expect(args.orderBy).toEqual({ createdAt: 'desc' });
      expect(result.meta).toEqual({
        total: 25,
        page: 2,
        limit: 10,
        totalPages: 3,
      });
    });
  });

  describe('public access', () => {
    it('lists only published, undeleted, not-yet-closed jobs, newest first', async () => {
      await service.findPublished(listQuery<ListPublicJobsQueryDto>());

      const args = prisma.job.findMany.mock.calls[0][0];
      const [visibility] = args.where.AND;
      expect(visibility).toMatchObject({
        status: JobStatus.PUBLISHED,
        deletedAt: null,
      });
      expect(visibility.OR).toEqual([
        { closingDate: null },
        { closingDate: { gt: expect.any(Date) } },
      ]);
      expect(args.orderBy).toEqual({ publishedAt: 'desc' });
    });

    it('keeps the visibility rule when a search term is also given', async () => {
      await service.findPublished(
        listQuery<ListPublicJobsQueryDto>({ search: 'react' }),
      );

      const [visibility, filters] =
        prisma.job.findMany.mock.calls[0][0].where.AND;
      // Both use `OR`; they must not overwrite each other.
      expect(visibility.OR).toHaveLength(2);
      expect(filters.OR).toHaveLength(3);
    });

    it('does not leak internal fields on the public list', async () => {
      prisma.job.findMany.mockResolvedValue([
        existingJob({ status: JobStatus.PUBLISHED }),
      ]);

      const { items } =
        await service.findPublished(listQuery<ListPublicJobsQueryDto>());

      expect(items[0]).not.toHaveProperty('createdBy');
      expect(items[0]).not.toHaveProperty('status');
      expect(items[0]).not.toHaveProperty('createdById');
      expect(items[0]).toMatchObject({
        slug: 'senior-react-developer',
        note: null,
      });
    });

    it('finds a job by slug only while it is open', async () => {
      prisma.job.findFirst.mockResolvedValue(
        existingJob({ status: JobStatus.PUBLISHED }),
      );

      const job = await service.findBySlug('senior-react-developer');

      expect(prisma.job.findFirst.mock.calls[0][0].where).toMatchObject({
        slug: 'senior-react-developer',
        status: JobStatus.PUBLISHED,
        deletedAt: null,
      });
      expect(job).not.toHaveProperty('createdBy');
    });

    it('404s for a draft, closed, expired or unknown slug', async () => {
      prisma.job.findFirst.mockResolvedValue(null);

      await expect(service.findBySlug('nope')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('closeExpiredJobs', () => {
    it('closes published jobs whose closing date has passed', async () => {
      const closingDate = new Date('2026-01-01T00:00:00Z');
      prisma.job.findMany.mockResolvedValue([
        { id: 'a', slug: 'job-a', closingDate },
      ]);
      prisma.job.updateMany.mockResolvedValue({ count: 1 });

      const closed = await service.closeExpiredJobs();

      expect(prisma.job.findMany.mock.calls[0][0].where).toMatchObject({
        status: JobStatus.PUBLISHED,
        deletedAt: null,
      });
      expect(prisma.job.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'a',
          status: JobStatus.PUBLISHED,
          closingDate,
          deletedAt: null,
        },
        data: { status: JobStatus.CLOSED, closedAt: expect.any(Date) },
      });
      expect(closed).toEqual([{ id: 'a', slug: 'job-a' }]);
    });

    it('skips a job that was edited concurrently (claim matched nothing)', async () => {
      prisma.job.findMany.mockResolvedValue([
        { id: 'a', slug: 'job-a', closingDate: new Date() },
      ]);
      prisma.job.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.closeExpiredJobs()).resolves.toEqual([]);
    });

    it('keeps going when one job fails', async () => {
      prisma.job.findMany.mockResolvedValue([
        { id: 'a', slug: 'job-a', closingDate: new Date() },
        { id: 'b', slug: 'job-b', closingDate: new Date() },
      ]);
      prisma.job.updateMany
        .mockRejectedValueOnce(new Error('db down'))
        .mockResolvedValueOnce({ count: 1 });

      await expect(service.closeExpiredJobs()).resolves.toEqual([
        { id: 'b', slug: 'job-b' },
      ]);
    });
  });
});
