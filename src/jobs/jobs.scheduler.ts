import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AuditLogService } from '../audit/audit-log.service';
import { JobsService } from './jobs.service';

@Injectable()
export class JobsScheduler {
  private readonly logger = new Logger(JobsScheduler.name);
  private isRunning = false;

  constructor(
    private readonly jobsService: JobsService,
    private readonly auditLogService: AuditLogService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'close-expired-jobs' })
  async handleCloseExpiredJobs() {
    // A slow tick must not overlap the next one in this process.
    if (this.isRunning) {
      this.logger.warn('Previous close run still in progress; skipping tick.');
      return;
    }

    this.isRunning = true;
    try {
      const closed = await this.jobsService.closeExpiredJobs();

      if (closed.length === 0) {
        return;
      }

      this.logger.log(
        `Closed ${closed.length} expired job(s): ${closed
          .map((job) => job.slug)
          .join(', ')}`,
      );

      // No request/user exists for a timer-driven close, so userId is
      // intentionally left unset (system action).
      await Promise.all(
        closed.map((job) =>
          this.auditLogService.record({
            action: 'CLOSE',
            entity: 'Job',
            entityId: job.id,
          }),
        ),
      );
    } catch (error) {
      this.logger.error(
        'Closing expired jobs failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.isRunning = false;
    }
  }
}
