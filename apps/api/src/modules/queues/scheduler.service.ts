import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker } from 'bullmq';
import type { Env } from '../../config/env';
import { ActivitiesService } from '../crm/activities.service';
import { EmailDispatcher } from '../notifications/email-dispatcher.service';
import { LeaveService } from '../leave/leave.service';
import { OutboxDispatcher } from '../outbox/outbox.dispatcher';
import { WorkflowsService } from '../workflows/workflows.service';

const QUEUE = 'erp-scheduled';
const JOB_EMAILS = 'dispatch-emails';
const JOB_ESCALATE = 'escalate-workflows';
const JOB_OUTBOX = 'dispatch-outbox';
const JOB_LEAVE = 'accrue-leave';
const JOB_CRM_REMINDERS = 'crm-task-reminders'; // --- crm ---

/**
 * Background schedules on BullMQ (Redis). Job schedulers are keyed, so several API/worker replicas register the same
 * schedule idempotently and each tick is processed by exactly one of them. Disabled with WORKERS_ENABLED=false
 * (used by tests, and by API replicas when a dedicated worker process runs the schedules).
 */
@Injectable()
export class SchedulerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SchedulerService.name);
  private queue?: Queue;
  private worker?: Worker;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly emails: EmailDispatcher,
    private readonly outbox: OutboxDispatcher,
    private readonly leave: LeaveService,
    private readonly workflows: WorkflowsService,
    private readonly crmActivities: ActivitiesService, // --- crm ---
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.get('WORKERS_ENABLED', { infer: true })) return;
    const u = new URL(this.config.get('REDIS_URL', { infer: true }));
    const connection = { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null as null };

    this.queue = new Queue(QUEUE, { connection });
    this.queue.on('error', (e) => this.logger.error(`Queue error: ${e.message}`));
    await this.queue.upsertJobScheduler(JOB_EMAILS, { every: 5_000 }, { name: JOB_EMAILS, opts: { removeOnComplete: 20, removeOnFail: 50 } });
    await this.queue.upsertJobScheduler(JOB_OUTBOX, { every: 5_000 }, { name: JOB_OUTBOX, opts: { removeOnComplete: 20, removeOnFail: 50 } });
    await this.queue.upsertJobScheduler(JOB_LEAVE, { every: 6 * 3_600_000 }, { name: JOB_LEAVE, opts: { removeOnComplete: 20, removeOnFail: 50 } });
    await this.queue.upsertJobScheduler(JOB_CRM_REMINDERS, { every: 60_000 }, { name: JOB_CRM_REMINDERS, opts: { removeOnComplete: 20, removeOnFail: 50 } }); // --- crm ---
    await this.queue.upsertJobScheduler(JOB_ESCALATE, { every: 5 * 60_000 }, { name: JOB_ESCALATE, opts: { removeOnComplete: 20, removeOnFail: 50 } });

    this.worker = new Worker(
      QUEUE,
      async (job) => {
        if (job.name === JOB_EMAILS) return this.emails.processPending();
        if (job.name === JOB_OUTBOX) return this.outbox.processPending();
        if (job.name === JOB_LEAVE) return { accrued: await this.leave.accrueAll() };
        if (job.name === JOB_CRM_REMINDERS) return { reminded: await this.crmActivities.sendDueReminders() }; // --- crm ---
        if (job.name === JOB_ESCALATE) return { escalated: await this.workflows.escalateAll() };
        return undefined;
      },
      { connection, concurrency: 1 },
    );
    this.worker.on('failed', (job, e) => this.logger.error(`Job ${job?.name} failed: ${e.message}`));
    this.worker.on('error', (e) => this.logger.error(`Worker error: ${e.message}`));
    this.logger.log('Background schedulers started (emails every 5s, escalations every 5m)');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}
