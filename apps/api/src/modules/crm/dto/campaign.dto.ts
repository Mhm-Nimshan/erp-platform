import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { DATE_RE, DECIMAL_MONEY } from '../crm.shared';

export const CAMPAIGN_CHANNELS = ['email', 'sms', 'social', 'event', 'print', 'web', 'other'] as const;
export const CAMPAIGN_STATUSES = ['draft', 'active', 'completed', 'cancelled'] as const;
const MONEY_MSG = 'must be a decimal string with at most 2 decimals, e.g. "50000.00"';
const DATE_MSG = 'must be a date in YYYY-MM-DD format';

export class CreateCampaignDto {
  @IsString() @MinLength(1) @MaxLength(150) name!: string;
  @IsIn(CAMPAIGN_CHANNELS) channel!: (typeof CAMPAIGN_CHANNELS)[number];
  @IsOptional() @Matches(DECIMAL_MONEY, { message: `budget ${MONEY_MSG}` }) budget?: string;
  @IsOptional() @Matches(DATE_RE, { message: `startDate ${DATE_MSG}` }) startDate?: string;
  @IsOptional() @Matches(DATE_RE, { message: `endDate ${DATE_MSG}` }) endDate?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsUUID() ownerId?: string;
}

export class UpdateCampaignDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(150) name?: string;
  @IsOptional() @IsIn(CAMPAIGN_CHANNELS) channel?: (typeof CAMPAIGN_CHANNELS)[number];
  @IsOptional() @Matches(DECIMAL_MONEY, { message: `budget ${MONEY_MSG}` }) budget?: string;
  /** What the campaign actually cost so far; drives the cost-per-lead figure. */
  @IsOptional() @Matches(DECIMAL_MONEY, { message: `actualCost ${MONEY_MSG}` }) actualCost?: string;
  @IsOptional() @Matches(DATE_RE, { message: `startDate ${DATE_MSG}` }) startDate?: string | null;
  @IsOptional() @Matches(DATE_RE, { message: `endDate ${DATE_MSG}` }) endDate?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsUUID() ownerId?: string;
}

export class CampaignStatusDto {
  @IsInt() @Min(1) version!: number;
  @IsIn(CAMPAIGN_STATUSES) status!: (typeof CAMPAIGN_STATUSES)[number];
}

export class AddMembersDto {
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) leadIds?: string[];
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) customerIds?: string[];
}

export class RespondDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ListCampaignsDto extends PageQueryDto {
  @IsOptional() @IsIn(CAMPAIGN_STATUSES) status?: string;
  @IsOptional() @IsIn(CAMPAIGN_CHANNELS) channel?: string;
}

export class ListMembersDto extends PageQueryDto {
  @IsOptional() @IsIn(['lead', 'customer']) kind?: string;
  @IsOptional() @IsIn(['responded', 'pending']) response?: string;
}
