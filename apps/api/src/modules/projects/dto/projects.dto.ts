import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import {
  MEMBER_ROLES,
  MILESTONE_STATUSES,
  PROJECT_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '../projects.logic';
import { DATE_RE, DECIMAL_HOURS, DECIMAL_MONEY, DECIMAL_PCT } from '../projects.shared';

// ------------------------------------------------------------------ projects

export class CreateProjectDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  name!: string;

  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;

  @IsOptional() @IsString() @MaxLength(200)
  clientName?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'startDate must be YYYY-MM-DD' })
  startDate?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string;

  @IsOptional() @IsUUID()
  managerId?: string;

  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsBoolean()
  isBillable?: boolean;

  @IsOptional() @Matches(DECIMAL_HOURS, { message: 'budgetHours must be a non-negative decimal with up to 2 places' })
  budgetHours?: string;
}

export class UpdateProjectDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200)
  name?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  description?: string | null;

  @IsOptional() @IsString() @MaxLength(200)
  clientName?: string | null;

  @IsOptional() @Matches(DATE_RE, { message: 'startDate must be YYYY-MM-DD' })
  startDate?: string | null;

  @IsOptional() @Matches(DATE_RE, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string | null;

  @IsOptional() @IsUUID()
  managerId?: string | null;

  @IsOptional() @IsUUID()
  branchId?: string | null;

  @IsOptional() @IsBoolean()
  isBillable?: boolean;

  @IsOptional() @Matches(DECIMAL_HOURS, { message: 'budgetHours must be a non-negative decimal with up to 2 places' })
  budgetHours?: string | null;
}

export class TransitionProjectStatusDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsIn(PROJECT_STATUSES)
  status!: (typeof PROJECT_STATUSES)[number];
}

export class ListProjectsDto extends PageQueryDto {
  @IsOptional() @IsIn(PROJECT_STATUSES)
  status?: string;

  @IsOptional() @IsUUID()
  managerId?: string;

  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsString() @IsIn(['true', 'false'])
  isBillable?: string;
}

// ------------------------------------------------------------------- members

export class AddProjectMemberDto {
  @IsUUID()
  employeeId!: string;

  @IsOptional() @IsIn(MEMBER_ROLES)
  role?: (typeof MEMBER_ROLES)[number];

  @IsOptional() @Matches(DECIMAL_MONEY, { message: 'costRate must be a non-negative decimal with up to 4 places' })
  costRate?: string;

  @IsOptional() @Matches(DECIMAL_PCT, { message: 'allocationPct must be a decimal between 0.01 and 100.00' })
  allocationPct?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'joinedOn must be YYYY-MM-DD' })
  joinedOn?: string;
}

export class UpdateProjectMemberDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsIn(MEMBER_ROLES)
  role?: (typeof MEMBER_ROLES)[number];

  @IsOptional() @Matches(DECIMAL_MONEY, { message: 'costRate must be a non-negative decimal with up to 4 places' })
  costRate?: string | null;

  @IsOptional() @Matches(DECIMAL_PCT, { message: 'allocationPct must be a decimal between 0.01 and 100.00' })
  allocationPct?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

// ---------------------------------------------------------------- milestones

export class CreateMilestoneDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  name!: string;

  @IsOptional() @IsString() @MaxLength(1000)
  description?: string;

  @Matches(DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate!: string;
}

export class UpdateMilestoneDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200)
  name?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  description?: string | null;

  @IsOptional() @Matches(DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string;

  @IsOptional() @IsIn(MILESTONE_STATUSES)
  status?: (typeof MILESTONE_STATUSES)[number];
}

// --------------------------------------------------------------------- tasks

export class CreateTaskDto {
  @IsString() @IsNotEmpty() @MaxLength(250)
  title!: string;

  @IsOptional() @IsString() @MaxLength(4000)
  description?: string;

  @IsOptional() @IsUUID()
  milestoneId?: string;

  @IsOptional() @IsIn(TASK_PRIORITIES)
  priority?: (typeof TASK_PRIORITIES)[number];

  @IsOptional() @IsUUID()
  assigneeId?: string;

  @IsOptional() @Matches(DECIMAL_HOURS, { message: 'estimateHours must be a non-negative decimal with up to 2 places' })
  estimateHours?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'startDate must be YYYY-MM-DD' })
  startDate?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string;
}

export class UpdateTaskDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(250)
  title?: string;

  @IsOptional() @IsString() @MaxLength(4000)
  description?: string | null;

  @IsOptional() @IsUUID()
  milestoneId?: string | null;

  @IsOptional() @IsIn(TASK_PRIORITIES)
  priority?: (typeof TASK_PRIORITIES)[number];

  @IsOptional() @IsUUID()
  assigneeId?: string | null;

  @IsOptional() @Matches(DECIMAL_HOURS, { message: 'estimateHours must be a non-negative decimal with up to 2 places' })
  estimateHours?: string | null;

  @IsOptional() @Matches(DATE_RE, { message: 'startDate must be YYYY-MM-DD' })
  startDate?: string | null;

  @IsOptional() @Matches(DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string | null;
}

export class TransitionTaskStatusDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsIn(TASK_STATUSES)
  status!: (typeof TASK_STATUSES)[number];
}

export class ListTasksDto extends PageQueryDto {
  @IsOptional() @IsIn(TASK_STATUSES)
  status?: string;

  @IsOptional() @IsIn(TASK_PRIORITIES)
  priority?: string;

  @IsOptional() @IsUUID()
  assigneeId?: string;

  @IsOptional() @IsUUID()
  milestoneId?: string;
}

export class AddTaskDependencyDto {
  @IsUUID()
  dependsOnTaskId!: string;
}

export class AddTaskCommentDto {
  @IsString() @IsNotEmpty() @MaxLength(2000)
  body!: string;
}
