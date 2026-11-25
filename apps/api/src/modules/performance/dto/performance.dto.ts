import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength,
  Min, MinLength, ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MSG = 'must be a date in YYYY-MM-DD format';
const bool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);
const num = Type(() => Number);
const pct = () => IsNumber({ maxDecimalPlaces: 2 });

export const GOAL_STATUSES = ['not_started', 'in_progress', 'achieved', 'missed', 'cancelled'] as const;
export const TRAINING_STATUSES = ['planned', 'in_progress', 'completed', 'cancelled'] as const;

// ---- rating scale ----
export class RatingLevelDto {
  @IsInt() @Min(1) @Max(10) value!: number;
  @IsString() @MinLength(1) @MaxLength(60) label!: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
}

export class SetRatingScaleDto {
  @IsArray() @ArrayMinSize(3) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => RatingLevelDto) levels!: RatingLevelDto[];
}

// ---- competencies and KPIs ----
export class CreateCompetencyDto {
  @Matches(/^[A-Z0-9_-]{1,20}$/, { message: 'code must be 1-20 upper-case letters, digits, "-" or "_"' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
}

export class UpdateCompetencyDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListCatalogDto extends PageQueryDto {
  @IsOptional() @Transform(bool) @IsBoolean() includeInactive?: boolean;
}

export class CreateKpiDto {
  @Matches(/^[A-Z0-9_-]{1,20}$/, { message: 'code must be 1-20 upper-case letters, digits, "-" or "_"' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsString() @MinLength(1) @MaxLength(30) unit!: string;
  @IsIn(['higher_better', 'lower_better', 'target']) targetType!: 'higher_better' | 'lower_better' | 'target';
  @IsOptional() @IsString() @MaxLength(500) description?: string;
}

export class UpdateKpiDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(30) unit?: string;
  @IsOptional() @IsIn(['higher_better', 'lower_better', 'target']) targetType?: 'higher_better' | 'lower_better' | 'target';
  @IsOptional() @IsString() @MaxLength(500) description?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

// ---- cycles ----
export class CycleScopeDto {
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ArrayUnique() @IsUUID('all', { each: true }) departmentIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ArrayUnique() @IsUUID('all', { each: true }) branchIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ArrayUnique() @IsString({ each: true }) @MaxLength(30, { each: true }) employmentTypes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @ArrayUnique() @IsUUID('all', { each: true }) employeeIds?: string[];
}

export class CycleCompetencyDto {
  @IsUUID() competencyId!: string;
  @pct() @Min(0.01) @Max(100) weight!: number;
}

export class CreateCycleDto {
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @Matches(DATE, { message: `periodStart ${DATE_MSG}` }) periodStart!: string;
  @Matches(DATE, { message: `periodEnd ${DATE_MSG}` }) periodEnd!: string;
  @IsOptional() @Matches(DATE, { message: `selfDueDate ${DATE_MSG}` }) selfDueDate?: string;
  @IsOptional() @Matches(DATE, { message: `managerDueDate ${DATE_MSG}` }) managerDueDate?: string;
  /** Percent of the overall score that comes from goals; the rest comes from competencies. Default 70. */
  @IsOptional() @pct() @Min(0) @Max(100) goalsShare?: number;
  @IsOptional() @ValidateNested() @Type(() => CycleScopeDto) scope?: CycleScopeDto;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => CycleCompetencyDto) competencies?: CycleCompetencyDto[];
}

export class UpdateCycleDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @Matches(DATE, { message: `periodStart ${DATE_MSG}` }) periodStart?: string;
  @IsOptional() @Matches(DATE, { message: `periodEnd ${DATE_MSG}` }) periodEnd?: string;
  @IsOptional() @Matches(DATE, { message: `selfDueDate ${DATE_MSG}` }) selfDueDate?: string | null;
  @IsOptional() @Matches(DATE, { message: `managerDueDate ${DATE_MSG}` }) managerDueDate?: string | null;
  @IsOptional() @pct() @Min(0) @Max(100) goalsShare?: number;
  @IsOptional() @ValidateNested() @Type(() => CycleScopeDto) scope?: CycleScopeDto;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => CycleCompetencyDto) competencies?: CycleCompetencyDto[];
}

export class CloseCycleDto {
  /** Close even though some appraisals are not finalised yet. */
  @IsOptional() @IsBoolean() force?: boolean;
}

export class ListCyclesDto extends PageQueryDto {
  @IsOptional() @IsIn(['draft', 'open', 'closed']) status?: 'draft' | 'open' | 'closed';
}

// ---- goals ----
export class CreateGoalDto {
  @IsUUID() cycleId!: string;
  /** Omit to create a goal for yourself. */
  @IsOptional() @IsUUID() employeeId?: string;
  @IsString() @MinLength(2) @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @pct() @Min(0.01) @Max(100) weight!: number;
  /** Decimal string, e.g. "250000.00". */
  @IsOptional() @Matches(/^-?\d{1,15}(\.\d{1,4})?$/, { message: 'targetValue must be a decimal string with at most 4 decimals' }) targetValue?: string;
  @Matches(DATE, { message: `dueDate ${DATE_MSG}` }) dueDate!: string;
  @IsOptional() @IsUUID() kpiId?: string;
}

export class UpdateGoalDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @pct() @Min(0.01) @Max(100) weight?: number;
  @IsOptional() @Matches(/^-?\d{1,15}(\.\d{1,4})?$/, { message: 'targetValue must be a decimal string with at most 4 decimals' }) targetValue?: string | null;
  @IsOptional() @Matches(DATE, { message: `dueDate ${DATE_MSG}` }) dueDate?: string;
  @IsOptional() @IsUUID() kpiId?: string | null;
}

export class GoalProgressDto {
  @IsInt() @Min(1) version!: number;
  @pct() @Min(0) @Max(100) progressPercent!: number;
  @IsOptional() @IsIn(['not_started', 'in_progress', 'achieved', 'missed']) status?: 'not_started' | 'in_progress' | 'achieved' | 'missed';
}

export class CancelGoalDto {
  @IsInt() @Min(1) version!: number;
}

export class ListGoalsDto extends PageQueryDto {
  @IsOptional() @IsUUID() cycleId?: string;
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsIn(GOAL_STATUSES) status?: (typeof GOAL_STATUSES)[number];
}

// ---- appraisals ----
export class RatingItemDto {
  @IsOptional() @IsUUID() goalId?: string;
  @IsOptional() @IsUUID() competencyId?: string;
  @IsInt() @Min(1) @Max(10) rating!: number;
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

export class SaveAssessmentDto {
  @IsInt() @Min(1) version!: number;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => RatingItemDto) ratings!: RatingItemDto[];
  @IsOptional() @IsString() @MaxLength(4000) comment?: string;
}

export class VersionDto {
  @IsInt() @Min(1) version!: number;
}

export class CalibrateDto {
  @IsInt() @Min(1) version!: number;
  /** Decimal string within the rating scale, e.g. "3.50". Omit to confirm the manager score. */
  @IsOptional() @Matches(/^\d{1,2}(\.\d{1,2})?$/, { message: 'score must be a decimal string with at most 2 decimals' }) score?: string;
  /** Required when the score differs from the manager score. */
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class FinalizeDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MaxLength(4000) summary?: string;
}

export class AcknowledgeDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

export class ListAppraisalsDto extends PageQueryDto {
  @IsOptional() @IsUUID() cycleId?: string;
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsIn(['draft', 'self_submitted', 'manager_submitted', 'calibrated', 'finalized', 'acknowledged']) status?: string;
}

// ---- 360 feedback ----
export class RequestFeedbackDto {
  @IsUUID() cycleId!: string;
  /** Omit to ask for feedback about yourself. */
  @IsOptional() @IsUUID() subjectEmployeeId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ArrayUnique() @IsUUID('all', { each: true }) reviewerEmployeeIds!: string[];
  @IsOptional() @IsBoolean() anonymous?: boolean;
  @IsOptional() @Matches(DATE, { message: `dueDate ${DATE_MSG}` }) dueDate?: string;
}

export class SubmitFeedbackDto {
  @IsOptional() @IsInt() @Min(1) @Max(10) rating?: number;
  @IsOptional() @IsString() @MaxLength(3000) strengths?: string;
  @IsOptional() @IsString() @MaxLength(3000) improvements?: string;
}

export class ListFeedbackDto extends PageQueryDto {
  @IsOptional() @IsUUID() cycleId?: string;
  @IsOptional() @IsUUID() subjectEmployeeId?: string;
}

// ---- training ----
export class CreateTrainingDto {
  /** Omit to record training for yourself (reported by the employee). */
  @IsOptional() @IsUUID() employeeId?: string;
  @IsString() @MinLength(2) @MaxLength(200) course!: string;
  @IsOptional() @IsString() @MaxLength(200) provider?: string;
  @Matches(DATE, { message: `startDate ${DATE_MSG}` }) startDate!: string;
  @IsOptional() @Matches(DATE, { message: `endDate ${DATE_MSG}` }) endDate?: string;
  @IsOptional() @IsIn(TRAINING_STATUSES) status?: (typeof TRAINING_STATUSES)[number];
  @IsOptional() @num @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10000) hours?: number;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class UpdateTrainingDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) course?: string;
  @IsOptional() @IsString() @MaxLength(200) provider?: string | null;
  @IsOptional() @Matches(DATE, { message: `startDate ${DATE_MSG}` }) startDate?: string;
  @IsOptional() @Matches(DATE, { message: `endDate ${DATE_MSG}` }) endDate?: string | null;
  @IsOptional() @IsIn(TRAINING_STATUSES) status?: (typeof TRAINING_STATUSES)[number];
  @IsOptional() @num @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10000) hours?: number | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string | null;
}

export class ListTrainingDto extends PageQueryDto {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsIn(TRAINING_STATUSES) status?: (typeof TRAINING_STATUSES)[number];
}

// ---- reports ----
export class CycleReportDto {
  @IsUUID() cycleId!: string;
}
