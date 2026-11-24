import { IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { DATE_RE, DECIMAL_MONEY } from '../crm.shared';

const MONEY_MSG = 'must be a decimal string with at most 2 decimals, e.g. "250000.00"';
const DATE_MSG = 'must be a date in YYYY-MM-DD format';

export class CreateOpportunityDto {
  @IsString() @MinLength(1) @MaxLength(150) name!: string;
  /** At least one of customerId / leadId is required. */
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() leadId?: string;
  /** Default: the company's default pipeline. */
  @IsOptional() @IsUUID() pipelineId?: string;
  /** Default: the first active stage of the pipeline. */
  @IsOptional() @IsUUID() stageId?: string;
  @Matches(DECIMAL_MONEY, { message: `value ${MONEY_MSG}` }) value!: string;
  @IsOptional() @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter ISO code such as LKR' }) currency?: string;
  @IsOptional() @Matches(DATE_RE, { message: `expectedCloseDate ${DATE_MSG}` }) expectedCloseDate?: string;
  /** Win probability in percent. Default: the stage's probability. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) probability?: number;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsUUID() branchId?: string;
}

export class UpdateOpportunityDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(150) name?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @Matches(DECIMAL_MONEY, { message: `value ${MONEY_MSG}` }) value?: string;
  @IsOptional() @Matches(DATE_RE, { message: `expectedCloseDate ${DATE_MSG}` }) expectedCloseDate?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) probability?: number;
  @IsOptional() @IsUUID() ownerId?: string;
}

export class MoveStageDto {
  @IsInt() @Min(1) version!: number;
  @IsUUID() stageId!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class WinOpportunityDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class LoseOpportunityDto {
  @IsInt() @Min(1) version!: number;
  @IsString() @MinLength(2) @MaxLength(500) reason!: string;
}

export class ListOpportunitiesDto extends PageQueryDto {
  @IsOptional() @IsIn(['open', 'won', 'lost']) status?: string;
  @IsOptional() @IsUUID() pipelineId?: string;
  @IsOptional() @IsUUID() stageId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() leadId?: string;
  @IsOptional() @IsUUID() ownerId?: string;
}

export class PipelineReportDto {
  @IsOptional() @IsUUID() pipelineId?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  /** Closed-deal window by closing date (inclusive). */
  @IsOptional() @Matches(DATE_RE, { message: `from ${DATE_MSG}` }) from?: string;
  @IsOptional() @Matches(DATE_RE, { message: `to ${DATE_MSG}` }) to?: string;
}

export class ForecastDto {
  @IsOptional() @IsUUID() pipelineId?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  /** Expected close date window (inclusive). */
  @IsOptional() @Matches(DATE_RE, { message: `from ${DATE_MSG}` }) from?: string;
  @IsOptional() @Matches(DATE_RE, { message: `to ${DATE_MSG}` }) to?: string;
}
