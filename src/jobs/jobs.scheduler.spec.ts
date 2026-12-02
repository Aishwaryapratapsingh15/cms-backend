import { Test, TestingModule } from '@nestjs/testing';
import { JobsScheduler } from './jobs.scheduler';
import { JobsService } from './jobs.service';
import { AuditLogService } from '../audit/audit-log.service';

describe('JobsScheduler', () => {
  let scheduler: JobsScheduler;
  let jobsService: { closeExpiredJobs: jest.Mock };
  let auditLogService: { record: jest.Mock };

  beforeEach(async () => {
    jobsService = { closeExpiredJobs: jest.fn() };
    auditLogService = { record: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JobsScheduler,
        { provide: JobsService, useValue: jobsService },
        { provide: AuditLogService, useValue: auditLogService },
      ],
    }).compile();

    scheduler = module.get(JobsScheduler);
  });

  it('records a system CLOSE audit entry for every job it closes', async () => {
    jobsService.closeExpiredJobs.mockResolvedValue([
      { id: 'a', slug: 'job-a' },
      { id: 'b', slug: 'job-b' },
    ]);

    await scheduler.handleCloseExpiredJobs();

    expect(auditLogService.record).toHaveBeenCalledTimes(2);
    expect(auditLogService.record).toHaveBeenCalledWith({
      action: 'CLOSE',
      entity: 'Job',
      entityId: 'a',
    });
  });

  it('does not audit anything when no job is due', async () => {
    jobsService.closeExpiredJobs.mockResolvedValue([]);

    await scheduler.handleCloseExpiredJobs();

    expect(auditLogService.record).not.toHaveBeenCalled();
  });

  it('swallows errors so the next tick can retry, and releases the lock', async () => {
    jobsService.closeExpiredJobs
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce([]);

    await expect(scheduler.handleCloseExpiredJobs()).resolves.toBeUndefined();
    await scheduler.handleCloseExpiredJobs();

    expect(jobsService.closeExpiredJobs).toHaveBeenCalledTimes(2);
  });

  it('skips a tick while the previous one is still running', async () => {
    let release: (value: { id: string; slug: string }[]) => void = () => {};
    jobsService.closeExpiredJobs.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );

    const first = scheduler.handleCloseExpiredJobs();
    await scheduler.handleCloseExpiredJobs();
    release([]);
    await first;

    expect(jobsService.closeExpiredJobs).toHaveBeenCalledTimes(1);
  });
});
