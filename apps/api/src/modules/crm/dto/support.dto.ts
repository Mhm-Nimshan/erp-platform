import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

const bool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const TICKET_STATUSES = ['open', 'in_progress', 'waiting', 'resolved', 'closed'] as const;

export class CreateTicketDto {
  @IsUUID() customerId!: string;
  @IsString() @MinLength(1) @MaxLength(200) subject!: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsIn(TICKET_PRIORITIES) priority!: (typeof TICKET_PRIORITIES)[number];
  @IsOptional() @IsBoolean() isComplaint?: boolean;
  @IsOptional() @IsUUID() assigneeId?: string;
  @IsOptional() @IsUUID() branchId?: string;
}

export class UpdateTicketDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) subject?: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string | null;
  /** Changing the priority re-derives the SLA due time from the ticket's creation time. */
  @IsOptional() @IsIn(TICKET_PRIORITIES) priority?: (typeof TICKET_PRIORITIES)[number];
  @IsOptional() @IsBoolean() isComplaint?: boolean;
  @IsOptional() @IsUUID() assigneeId?: string | null;
  @IsOptional() @IsUUID() branchId?: string | null;
}

export class TicketStatusDto {
  @IsInt() @Min(1) version!: number;
  @IsIn(TICKET_STATUSES) status!: (typeof TICKET_STATUSES)[number];
  /** Required when resolving. */
  @IsOptional() @IsString() @MinLength(2) @MaxLength(4000) resolution?: string;
}

export class CreateCommentDto {
  @IsString() @MinLength(1) @MaxLength(4000) body!: string;
  /** Internal comments are for staff only (the ticket has no customer-facing channel yet, but the flag is kept for it). */
  @IsOptional() @IsBoolean() isInternal?: boolean;
}

export class ListTicketsDto extends PageQueryDto {
  @IsOptional() @IsIn(TICKET_STATUSES) status?: string;
  @IsOptional() @IsIn(TICKET_PRIORITIES) priority?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() assigneeId?: string;
  @IsOptional() @Transform(bool) @IsBoolean() isComplaint?: boolean;
  /** Only tickets past their SLA due time that are still not resolved. */
  @IsOptional() @Transform(bool) @IsBoolean() overdue?: boolean;
}
