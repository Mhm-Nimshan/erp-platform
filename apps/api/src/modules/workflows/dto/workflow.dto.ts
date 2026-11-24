import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsBoolean, IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Matches,
  Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

export class StepDto {
  @IsString() @MinLength(1) @MaxLength(100)
  name!: string;

  /** "manager" resolves to the requester's line manager when the step activates (no approverId needed). */
  @IsIn(['user', 'role', 'manager'])
  approverType!: 'user' | 'role' | 'manager';

  /** A user id, or a role id (system role or one of this company's roles). Ignored for "manager". */
  @ValidateIf((o: StepDto) => o.approverType !== 'manager')
  @IsUUID()
  approverId?: string;

  /** Restricted JSON-logic; the step is skipped when it evaluates to false. Omit for "always". */
  @IsOptional() @IsObject()
  condition?: Record<string, unknown>;

  /** Hours before an unanswered step is escalated. Requires escalateToUserId. */
  @IsOptional() @IsInt() @Min(1) @Max(720)
  slaHours?: number;

  @IsOptional() @IsUUID()
  escalateToUserId?: string;

  @IsOptional() @IsBoolean()
  allowSelfApproval?: boolean;
}

export class CreateDefinitionDto {
  @IsString() @Matches(/^[a-z][a-z0-9_.]{1,60}$/, { message: 'entityType must be lower-case letters, digits, "_" or "."' })
  entityType!: string;

  @IsString() @MinLength(2) @MaxLength(120)
  name!: string;

  @ValidateNested({ each: true }) @Type(() => StepDto) @ArrayMinSize(1) @ArrayMaxSize(10)
  steps!: StepDto[];
}

export class ActDto {
  @IsIn(['approve', 'reject'])
  decision!: 'approve' | 'reject';

  /** Required when rejecting. */
  @IsOptional() @IsString() @MaxLength(2000)
  comment?: string;
}

export class ResubmitDto {
  /** New facts for conditions (e.g. a lower amount). Replaces the previous context when given. */
  @IsOptional() @IsObject()
  context?: Record<string, unknown>;

  @IsOptional() @IsString() @MaxLength(2000)
  comment?: string;
}

export class CancelDto {
  @IsOptional() @IsString() @MaxLength(2000)
  comment?: string;
}

export class DelegateDto {
  @IsUUID()
  toUserId!: string;

  @IsOptional() @IsString() @MaxLength(2000)
  comment?: string;
}

export class CommentDto {
  @IsString() @MinLength(1) @MaxLength(2000)
  comment!: string;
}

export class CreateDelegationDto {
  @IsUUID()
  toUserId!: string;

  @IsDateString()
  validFrom!: string;

  @IsDateString()
  validTo!: string;
}

export class ListInstancesDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(80)
  entityType?: string;

  @IsOptional() @IsString() @MaxLength(100)
  entityId?: string;

  @IsOptional() @IsIn(['pending', 'approved', 'rejected', 'cancelled'])
  status?: 'pending' | 'approved' | 'rejected' | 'cancelled';

  /** Only instances I requested. */
  @IsOptional() @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value)) @IsBoolean()
  mine?: boolean;
}
