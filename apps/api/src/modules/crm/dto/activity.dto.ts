import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

const bool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export const ACTIVITY_TYPES = ['call', 'email', 'meeting', 'note', 'task'] as const;
export const TIMELINE_ENTITIES = ['lead', 'customer', 'opportunity', 'ticket'] as const;

export class CreateActivityDto {
  @IsIn(ACTIVITY_TYPES) type!: (typeof ACTIVITY_TYPES)[number];
  @IsString() @MinLength(1) @MaxLength(200) subject!: string;
  @IsOptional() @IsString() @MaxLength(4000) body?: string;
  @IsOptional() @IsUUID() leadId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() opportunityId?: string;
  @IsOptional() @IsUUID() ticketId?: string;
  /** Task owner / assignee. Default: the caller. */
  @IsOptional() @IsUUID() ownerId?: string;
  /** When the call/meeting/e-mail happened (ISO 8601 with offset). Default: now. */
  @IsOptional() @IsDateString({ strict: true }) occurredAt?: string;
  /** Tasks only. */
  @IsOptional() @IsDateString({ strict: true }) dueAt?: string;
  /** Tasks only; must not be after the due date. A notification is sent once, when the reminder time passes. */
  @IsOptional() @IsDateString({ strict: true }) reminderAt?: string;
}

export class UpdateActivityDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) subject?: string;
  @IsOptional() @IsString() @MaxLength(4000) body?: string | null;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsDateString({ strict: true }) dueAt?: string | null;
  @IsOptional() @IsDateString({ strict: true }) reminderAt?: string | null;
}

export class CompleteActivityDto {
  @IsInt() @Min(1) version!: number;
}

export class ListActivitiesDto extends PageQueryDto {
  @IsOptional() @IsIn(ACTIVITY_TYPES) type?: string;
  @IsOptional() @IsUUID() leadId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() opportunityId?: string;
  @IsOptional() @IsUUID() ticketId?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @Transform(bool) @IsBoolean() completed?: boolean;
}

export class MyTasksDto extends PageQueryDto {
  /** open (default) | overdue | done | all */
  @IsOptional() @IsIn(['open', 'overdue', 'done', 'all']) state?: 'open' | 'overdue' | 'done' | 'all';
}

export class TimelineDto extends PageQueryDto {
  @IsIn(TIMELINE_ENTITIES) entityType!: (typeof TIMELINE_ENTITIES)[number];
  @IsUUID() entityId!: string;
}
