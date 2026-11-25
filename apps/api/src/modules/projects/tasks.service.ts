import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, PageQueryDto, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import {
  AddTaskCommentDto,
  AddTaskDependencyDto,
  CreateMilestoneDto,
  CreateTaskDto,
  ListTasksDto,
  TransitionTaskStatusDto,
  UpdateMilestoneDto,
  UpdateTaskDto,
} from './dto/projects.dto';
import { calculateProjectProgress, wouldCreateCycle } from './projects.logic';
import {
  assertLiveEmployee,
  D,
  employeeSummary,
  hoursStr,
  invalid,
  isoDate,
  loadManagedProject,
  loadVisibleProject,
  lockProject,
  parseDate,
} from './projects.shared';

const taskInclude = {
  milestone: { select: { id: true, name: true, dueDate: true, status: true } },
  assignee: { select: { id: true, employeeNo: true, firstName: true, lastName: true } },
} satisfies Prisma.ProjectTaskInclude;

type TaskRow = Prisma.ProjectTaskGetPayload<{ include: typeof taskInclude }>;

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private milestoneView(m: Prisma.ProjectMilestoneGetPayload<object>) {
    return {
      id: m.id,
      projectId: m.projectId,
      name: m.name,
      description: m.description,
      dueDate: isoDate(m.dueDate),
      status: m.status,
      achievedAt: m.achievedAt,
      version: m.version,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    };
  }

  private taskView(t: TaskRow, extras?: Record<string, unknown>) {
    return {
      id: t.id,
      projectId: t.projectId,
      taskNo: t.taskNo,
      title: t.title,
      description: t.description,
      status: t.status,
      priority: t.priority,
      milestone: t.milestone
        ? { id: t.milestone.id, name: t.milestone.name, dueDate: isoDate(t.milestone.dueDate), status: t.milestone.status }
        : null,
      assignee: employeeSummary(t.assignee),
      estimateHours: t.estimateHours !== null ? hoursStr(t.estimateHours) : null,
      startDate: isoDate(t.startDate),
      dueDate: isoDate(t.dueDate),
      completedAt: t.completedAt,
      version: t.version,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      ...extras,
    };
  }

  private assertDateOrder(start: Date | null, due: Date | null): void {
    if (start && due && due < start) {
      throw invalid('dueDate', 'dueDate cannot be before startDate');
    }
  }

  // ---------------------------------------------------------------- milestones

  async listMilestones(ctx: RequestContext, projectId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleProject(tx, ctx, projectId);
      const rows = await tx.projectMilestone.findMany({
        where: { projectId, companyId: ctx.companyId },
        orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      });
      return rows.map((m) => this.milestoneView(m));
    });
  }

  async createMilestone(ctx: RequestContext, meta: RequestMetadata, projectId: string, dto: CreateMilestoneDto) {
    const dueDate = parseDate(dto.dueDate, 'dueDate');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const created = await tx.projectMilestone.create({
        data: {
          companyId: ctx.companyId,
          projectId,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          dueDate,
        },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'milestone_create',
          entityType: 'project_milestone',
          entityId: created.id,
          after: { projectId, name: created.name, dueDate: dto.dueDate },
        }),
      );
      return this.milestoneView(created);
    });
  }

  async updateMilestone(
    ctx: RequestContext,
    meta: RequestMetadata,
    projectId: string,
    milestoneId: string,
    dto: UpdateMilestoneDto,
  ) {
    const dueDate = dto.dueDate !== undefined ? parseDate(dto.dueDate, 'dueDate') : undefined;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const existing = await tx.projectMilestone.findFirst({ where: { id: milestoneId, projectId, companyId: ctx.companyId } });
      if (!existing) throw notFound('Milestone');

      const nextStatus = dto.status ?? existing.status;
      const nextAchievedAt = nextStatus === 'achieved' ? (existing.achievedAt ?? new Date()) : null;

      const res = await tx.projectMilestone.updateMany({
        where: { id: milestoneId, projectId, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description ? dto.description.trim() : null } : {}),
          ...(dueDate !== undefined ? { dueDate } : {}),
          status: nextStatus,
          achievedAt: nextAchievedAt,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const updated = await tx.projectMilestone.findUniqueOrThrow({ where: { id: milestoneId } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'milestone_update',
          entityType: 'project_milestone',
          entityId: milestoneId,
          before: { name: existing.name, status: existing.status, dueDate: isoDate(existing.dueDate) },
          after: { name: updated.name, status: updated.status, dueDate: isoDate(updated.dueDate) },
        }),
      );
      return this.milestoneView(updated);
    });
  }

  async deleteMilestone(ctx: RequestContext, meta: RequestMetadata, projectId: string, milestoneId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const existing = await tx.projectMilestone.findFirst({ where: { id: milestoneId, projectId, companyId: ctx.companyId } });
      if (!existing) throw notFound('Milestone');

      await tx.projectMilestone.delete({ where: { id: milestoneId } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'milestone_delete',
          entityType: 'project_milestone',
          entityId: milestoneId,
          before: { projectId, name: existing.name },
        }),
      );
    });
  }

  // --------------------------------------------------------------------- tasks

  async listTasks(ctx: RequestContext, projectId: string, q: ListTasksDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleProject(tx, ctx, projectId);
      const where: Prisma.ProjectTaskWhereInput = {
        companyId: ctx.companyId,
        projectId,
        ...(q.status ? { status: q.status } : {}),
        ...(q.priority ? { priority: q.priority } : {}),
        ...(q.assigneeId ? { assigneeId: q.assigneeId } : {}),
        ...(q.milestoneId ? { milestoneId: q.milestoneId } : {}),
        ...(q.q?.trim() ? { title: { contains: q.q.trim(), mode: 'insensitive' } } : {}),
      };
      const orderBy = buildOrderBy(q.sort, ['taskNo', 'createdAt', 'dueDate', 'priority', 'status', 'title'], 'taskNo');
      const [rows, total] = await Promise.all([
        tx.projectTask.findMany({ where, include: taskInclude, orderBy, ...pageArgs(q) }),
        tx.projectTask.count({ where }),
      ]);
      return toPage(rows.map((t) => this.taskView(t)), total, q);
    });
  }

  async getTask(ctx: RequestContext, projectId: string, taskId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleProject(tx, ctx, projectId);
      const task = await tx.projectTask.findFirst({
        where: { id: taskId, projectId, companyId: ctx.companyId },
        include: {
          ...taskInclude,
          predecessors: { include: { dependsOn: { select: { id: true, taskNo: true, title: true, status: true } } } },
          successors: { include: { task: { select: { id: true, taskNo: true, title: true, status: true } } } },
          _count: { select: { comments: true } },
        },
      });
      if (!task) throw notFound('Task');
      return this.taskView(task, {
        predecessors: task.predecessors.map((d) => d.dependsOn),
        successors: task.successors.map((d) => d.task),
        commentsCount: task._count.comments,
      });
    });
  }

  async createTask(ctx: RequestContext, meta: RequestMetadata, projectId: string, dto: CreateTaskDto) {
    const startDate = dto.startDate ? parseDate(dto.startDate, 'startDate') : null;
    const dueDate = dto.dueDate ? parseDate(dto.dueDate, 'dueDate') : null;
    this.assertDateOrder(startDate, dueDate);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      await lockProject(tx, projectId);

      if (dto.milestoneId) {
        const ms = await tx.projectMilestone.findFirst({ where: { id: dto.milestoneId, projectId, companyId: ctx.companyId }, select: { id: true } });
        if (!ms) throw new BusinessRuleException('MILESTONE_NOT_FOUND', 'Milestone does not belong to this project', 422);
      }
      if (dto.assigneeId) {
        await assertLiveEmployee(tx, ctx, dto.assigneeId, { label: 'Assignee' });
      }

      const maxRow = await tx.projectTask.aggregate({ where: { projectId, companyId: ctx.companyId }, _max: { taskNo: true } });
      const taskNo = (maxRow._max.taskNo ?? 0) + 1;

      const created = await tx.projectTask.create({
        data: {
          companyId: ctx.companyId,
          projectId,
          taskNo,
          milestoneId: dto.milestoneId ?? null,
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          priority: dto.priority ?? 'medium',
          assigneeId: dto.assigneeId ?? null,
          estimateHours: dto.estimateHours !== undefined ? D(dto.estimateHours) : null,
          startDate,
          dueDate,
          createdBy: ctx.userId,
        },
        include: taskInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'task_create',
          entityType: 'project_task',
          entityId: created.id,
          after: { projectId, taskNo, title: created.title, priority: created.priority, assigneeId: created.assigneeId },
        }),
      );
      return this.taskView(created);
    });
  }

  async updateTask(ctx: RequestContext, meta: RequestMetadata, projectId: string, taskId: string, dto: UpdateTaskDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const existing = await tx.projectTask.findFirst({ where: { id: taskId, projectId, companyId: ctx.companyId } });
      if (!existing) throw notFound('Task');

      const startDate =
        dto.startDate === undefined ? existing.startDate : dto.startDate === null ? null : parseDate(dto.startDate, 'startDate');
      const dueDate =
        dto.dueDate === undefined ? existing.dueDate : dto.dueDate === null ? null : parseDate(dto.dueDate, 'dueDate');
      this.assertDateOrder(startDate, dueDate);

      if (dto.milestoneId !== undefined && dto.milestoneId !== null) {
        const ms = await tx.projectMilestone.findFirst({ where: { id: dto.milestoneId, projectId, companyId: ctx.companyId }, select: { id: true } });
        if (!ms) throw new BusinessRuleException('MILESTONE_NOT_FOUND', 'Milestone does not belong to this project', 422);
      }
      if (dto.assigneeId !== undefined && dto.assigneeId !== null) {
        await assertLiveEmployee(tx, ctx, dto.assigneeId, { label: 'Assignee' });
      }

      const res = await tx.projectTask.updateMany({
        where: { id: taskId, projectId, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description ? dto.description.trim() : null } : {}),
          ...(dto.milestoneId !== undefined ? { milestoneId: dto.milestoneId } : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(dto.assigneeId !== undefined ? { assigneeId: dto.assigneeId } : {}),
          ...(dto.estimateHours !== undefined ? { estimateHours: dto.estimateHours !== null ? D(dto.estimateHours) : null } : {}),
          ...(dto.startDate !== undefined ? { startDate } : {}),
          ...(dto.dueDate !== undefined ? { dueDate } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const updated = await tx.projectTask.findUniqueOrThrow({ where: { id: taskId }, include: taskInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'task_update',
          entityType: 'project_task',
          entityId: taskId,
          before: { title: existing.title, priority: existing.priority, assigneeId: existing.assigneeId },
          after: { title: updated.title, priority: updated.priority, assigneeId: updated.assigneeId },
        }),
      );
      return this.taskView(updated);
    });
  }

  async transitionTaskStatus(
    ctx: RequestContext,
    meta: RequestMetadata,
    projectId: string,
    taskId: string,
    dto: TransitionTaskStatusDto,
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const existing = await tx.projectTask.findFirst({ where: { id: taskId, projectId, companyId: ctx.companyId } });
      if (!existing) throw notFound('Task');

      if (dto.status === 'in_progress' || dto.status === 'in_review' || dto.status === 'done') {
        const preds = await tx.projectTaskDependency.findMany({
          where: { taskId, projectId, companyId: ctx.companyId },
          include: { dependsOn: { select: { taskNo: true, title: true, status: true } } },
        });
        const unfinished = preds.find((p) => p.dependsOn.status !== 'done');
        if (unfinished) {
          throw new BusinessRuleException(
            'PREDECESSOR_INCOMPLETE',
            `Task #${unfinished.dependsOn.taskNo} (${unfinished.dependsOn.title}) must be done before this task can move to ${dto.status}`,
            422,
          );
        }
      }

      const res = await tx.projectTask.updateMany({
        where: { id: taskId, projectId, companyId: ctx.companyId, version: dto.version },
        data: {
          status: dto.status,
          completedAt: dto.status === 'done' ? new Date() : null,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const [updated, allStatuses] = await Promise.all([
        tx.projectTask.findUniqueOrThrow({ where: { id: taskId }, include: taskInclude }),
        tx.projectTask.findMany({ where: { projectId, companyId: ctx.companyId }, select: { status: true } }),
      ]);

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'task_status_change',
          entityType: 'project_task',
          entityId: taskId,
          before: { status: existing.status },
          after: { status: updated.status },
        }),
      );

      return this.taskView(updated, {
        projectProgress: calculateProjectProgress(allStatuses.map((s) => s.status)),
      });
    });
  }

  // -------------------------------------------------------------- dependencies

  async listDependencies(ctx: RequestContext, projectId: string, taskId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleProject(tx, ctx, projectId);
      const task = await tx.projectTask.findFirst({ where: { id: taskId, projectId, companyId: ctx.companyId }, select: { id: true } });
      if (!task) throw notFound('Task');

      const [predecessors, successors] = await Promise.all([
        tx.projectTaskDependency.findMany({
          where: { taskId, projectId, companyId: ctx.companyId },
          include: { dependsOn: { select: { id: true, taskNo: true, title: true, status: true } } },
        }),
        tx.projectTaskDependency.findMany({
          where: { dependsOnTaskId: taskId, projectId, companyId: ctx.companyId },
          include: { task: { select: { id: true, taskNo: true, title: true, status: true } } },
        }),
      ]);
      return {
        predecessors: predecessors.map((d) => ({ dependencyId: d.id, ...d.dependsOn })),
        successors: successors.map((d) => ({ dependencyId: d.id, ...d.task })),
      };
    });
  }

  async addDependency(
    ctx: RequestContext,
    meta: RequestMetadata,
    projectId: string,
    taskId: string,
    dto: AddTaskDependencyDto,
  ) {
    if (taskId === dto.dependsOnTaskId) {
      throw new BusinessRuleException('DEPENDENCY_CYCLE', 'A task cannot depend on itself', 422);
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      await lockProject(tx, projectId); // serialise concurrent dependency edits to guarantee DAG invariant

      const tasks = await tx.projectTask.findMany({
        where: { id: { in: [taskId, dto.dependsOnTaskId] }, projectId, companyId: ctx.companyId },
        select: { id: true, taskNo: true },
      });
      if (tasks.length < 2) {
        throw new BusinessRuleException('TASK_NOT_FOUND', 'Both tasks must exist in this project', 404);
      }

      const edges = await tx.projectTaskDependency.findMany({
        where: { projectId, companyId: ctx.companyId },
        select: { taskId: true, dependsOnTaskId: true },
      });
      if (edges.some((e) => e.taskId === taskId && e.dependsOnTaskId === dto.dependsOnTaskId)) {
        throw new BusinessRuleException('DUPLICATE_DEPENDENCY', 'This dependency already exists', 409);
      }
      if (wouldCreateCycle(edges, taskId, dto.dependsOnTaskId)) {
        throw new BusinessRuleException('DEPENDENCY_CYCLE', 'Adding this dependency would create a cycle', 422);
      }

      const created = await tx.projectTaskDependency.create({
        data: {
          companyId: ctx.companyId,
          projectId,
          taskId,
          dependsOnTaskId: dto.dependsOnTaskId,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'task_dependency_add',
          entityType: 'project_task_dependency',
          entityId: created.id,
          after: { projectId, taskId, dependsOnTaskId: dto.dependsOnTaskId },
        }),
      );

      return { id: created.id, projectId, taskId, dependsOnTaskId: created.dependsOnTaskId, createdAt: created.createdAt };
    });
  }

  async removeDependency(
    ctx: RequestContext,
    meta: RequestMetadata,
    projectId: string,
    taskId: string,
    dependsOnTaskId: string,
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const existing = await tx.projectTaskDependency.findFirst({
        where: { projectId, taskId, dependsOnTaskId, companyId: ctx.companyId },
      });
      if (!existing) throw notFound('Task dependency');

      await tx.projectTaskDependency.delete({ where: { id: existing.id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'task_dependency_remove',
          entityType: 'project_task_dependency',
          entityId: existing.id,
          before: { projectId, taskId, dependsOnTaskId },
        }),
      );
    });
  }

  // ------------------------------------------------------------------ comments

  async listComments(ctx: RequestContext, projectId: string, taskId: string, q: PageQueryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleProject(tx, ctx, projectId);
      const task = await tx.projectTask.findFirst({ where: { id: taskId, projectId, companyId: ctx.companyId }, select: { id: true } });
      if (!task) throw notFound('Task');

      const where: Prisma.ProjectTaskCommentWhereInput = { taskId, companyId: ctx.companyId };
      const [rows, total] = await Promise.all([
        tx.projectTaskComment.findMany({ where, orderBy: { createdAt: 'asc' }, ...pageArgs(q) }),
        tx.projectTaskComment.count({ where }),
      ]);

      const authorIds = [...new Set(rows.map((r) => r.authorId))];
      const users = authorIds.length
        ? await tx.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, fullName: true } })
        : [];
      const names = new Map(users.map((u) => [u.id, u.fullName]));

      return toPage(
        rows.map((c) => ({
          id: c.id,
          taskId: c.taskId,
          authorId: c.authorId,
          authorName: names.get(c.authorId) ?? null,
          body: c.body,
          createdAt: c.createdAt,
        })),
        total,
        q,
      );
    });
  }

  async addComment(ctx: RequestContext, meta: RequestMetadata, projectId: string, taskId: string, dto: AddTaskCommentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleProject(tx, ctx, projectId);
      const task = await tx.projectTask.findFirst({ where: { id: taskId, projectId, companyId: ctx.companyId }, select: { id: true } });
      if (!task) throw notFound('Task');

      const created = await tx.projectTaskComment.create({
        data: {
          companyId: ctx.companyId,
          taskId,
          authorId: ctx.userId,
          body: dto.body.trim(),
        },
      });

      const author = await tx.user.findUnique({ where: { id: ctx.userId }, select: { fullName: true } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'task_comment_add',
          entityType: 'project_task_comment',
          entityId: created.id,
          after: { projectId, taskId },
        }),
      );

      return {
        id: created.id,
        taskId: created.taskId,
        authorId: created.authorId,
        authorName: author?.fullName ?? null,
        body: created.body,
        createdAt: created.createdAt,
      };
    });
  }
}
