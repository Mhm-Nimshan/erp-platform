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
 * Background schedules on BullMQ (Redis) when REDIS_URL is set, otherwise on in-process timers. Job schedulers are keyed, so several API/worker replicas register the same
 * schedule idempotently and each tick is processed by exactly one of them. Disabled with WORKERS_ENABLED=false
 * (used by tests, and by API replicas when a dedicated worker process runs the schedules).
 */
@Injectable()
export class SchedulerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SchedulerService.name);
  private queue?: Queue;
  private worker?: Worker;
  private readonly timers: NodeJS.Timeout[] = [];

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
    const redisUrl = this.config.get('REDIS_URL', { infer: true });
    if (!redisUrl) {
      this.startInProcess();
      return;
    }
    const u = new URL(redisUrl);
    const connection = { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null as null };

    this.queue = new Queue(QUEUE, { connection });
    this.queue.on('error', (e) => this.logger.error(`Queue error: ${e.message}`));
    for (const job of this.jobs()) {
      await this.queue.upsertJobScheduler(job.name, { every: job.everyMs }, { name: job.name, opts: { removeOnComplete: 20, removeOnFail: 50 } });
    }

    const byName = new Map(this.jobs().map((j) => [j.name, j.run]));
    this.worker = new Worker(QUEUE, async (job) => byName.get(job.name)?.(), { connection, concurrency: 1 });
    this.worker.on('failed', (job, e) => this.logger.error(`Job ${job?.name} failed: ${e.message}`));
    this.worker.on('error', (e) => this.logger.error(`Worker error: ${e.message}`));
    this.logger.log('Background schedulers started on BullMQ (emails every 5s, escalations every 5m)');
  }

  /** The recurring jobs, shared by the BullMQ and in-process schedulers. */
  private jobs(): { name: string; everyMs: number; run: () => Promise<unknown> }[] {
    return [
      { name: JOB_EMAILS, everyMs: 5_000, run: () => this.emails.processPending() },
      { name: JOB_OUTBOX, everyMs: 5_000, run: () => this.outbox.processPending() },
      { name: JOB_LEAVE, everyMs: 6 * 3_600_000, run: async () => ({ accrued: await this.leave.accrueAll() }) },
      { name: JOB_CRM_REMINDERS, everyMs: 60_000, run: async () => ({ reminded: await this.crmActivities.sendDueReminders() }) }, // --- crm ---
      { name: JOB_ESCALATE, everyMs: 5 * 60_000, run: async () => ({ escalated: await this.workflows.escalateAll() }) },
    ];
  }

  /**
   * No Redis (typical on cPanel shared hosting): run the same jobs on timers inside this process. A job never overlaps
   * itself, and email/outbox claiming uses SKIP LOCKED, so an accidental second instance cannot double-send.
   * Run a single instance of the API in this mode.
   */
  private startInProcess(): void {
    for (const job of this.jobs()) {
      let running = false;
      const timer = setInterval(() => {
        if (running) return;
        running = true;
        job.run()
          .catch((e: Error) => this.logger.error(`Job ${job.name} failed: ${e.message}`))
          .finally(() => { running = false; });
      }, job.everyMs);
      timer.unref();
      this.timers.push(timer);
    }
    this.logger.log('Background schedulers started in-process (no REDIS_URL): emails every 5s, escalations every 5m');
  }

  async onApplicationShutdown(): Promise<void> {
    for (const t of this.timers) clearInterval(t);
    await this.worker?.close();
    await this.queue?.close();
  }
}
