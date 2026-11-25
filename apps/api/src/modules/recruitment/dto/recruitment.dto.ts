import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { CreateAddressDto, EmergencyContactDto, EMPLOYMENT_TYPES } from '../../employees/dto/employee.dto';
import {
  APPLICATION_STATUSES,
  CANDIDATE_SOURCES,
  CANDIDATE_STATUSES,
  DECIMAL_MONEY_RE,
  FEEDBACK_RECOMMENDATIONS,
  INTERVIEW_MODES,
  INTERVIEW_STATUSES,
  ISO_DATE_RE,
  ISO_OFFSET_TS_RE,
  OFFER_STATUSES,
  STAGE_CODE_RE,
  STAGE_KINDS,
  VACANCY_STATUSES,
} from '../recruitment.logic';
import type {
  ApplicationStatus,
  CandidateSource,
  CandidateStatus,
  FeedbackRecommendation,
  InterviewMode,
  InterviewStatus,
  OfferStatus,
  StageKind,
  VacancyStatus,
} from '../recruitment.logic';

const DATE_MSG = 'must be a date in YYYY-MM-DD format';
const TS_MSG = 'must be an ISO 8601 timestamp with an explicit timezone offset';
const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;

const toBool = ({ value }: { value: unknown }) =>
  value === true || value === 'true' ? true : value === false || value === 'false' ? false : value;

// --------------------------------------------------------------------------- stages

export class ListStagesDto {
  @IsOptional() @Transform(toBool) @IsBoolean() includeInactive?: boolean;
}

export class CreateStageDto {
  @Matches(STAGE_CODE_RE, { message: 'code must be 2-40 lowercase letters, digits or underscores starting with a letter' })
  code!: string;

  @IsString() @MinLength(1) @MaxLength(80) name!: string;
  @IsOptional() @IsIn(STAGE_KINDS) kind?: StageKind;
  @IsInt() @Min(0) @Max(1000) position!: number;
}

export class UpdateStageDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @IsIn(STAGE_KINDS) kind?: StageKind;
  @IsOptional() @IsInt() @Min(0) @Max(1000) position?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ReorderStageItemDto {
  @IsUUID() id!: string;
  @IsInt() @Min(0) @Max(1000) position!: number;
}

export class ReorderStagesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ReorderStageItemDto)
  items!: ReorderStageItemDto[];
}

// --------------------------------------------------------------------------- vacancies

export class CreateVacancyDto {
  @IsString() @MinLength(2) @MaxLength(160) title!: string;
  @IsUUID() departmentId!: string;
  @IsUUID() designationId!: string;
  @IsUUID() branchId!: string;
  @IsOptional() @IsUUID() hiringManagerId?: string;
  @IsInt() @Min(1) @Max(1000) headcount!: number;
  @IsIn(EMPLOYMENT_TYPES) employmentType!: (typeof EMPLOYMENT_TYPES)[number];
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
}

export class UpdateVacancyDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) title?: string;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() designationId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() hiringManagerId?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(1000) headcount?: number;
  @IsOptional() @IsIn(EMPLOYMENT_TYPES) employmentType?: (typeof EMPLOYMENT_TYPES)[number];
  @IsOptional() @IsString() @MaxLength(5000) description?: string | null;
}

export class VacancyActionDto {
  @IsInt() @Min(1) version!: number;
}

export class CloseVacancyDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class ListVacanciesDto extends PageQueryDto {
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() designationId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() hiringManagerId?: string;
  @IsOptional() @IsIn(VACANCY_STATUSES) status?: VacancyStatus;
  @IsOptional() @IsIn(EMPLOYMENT_TYPES) employmentType?: (typeof EMPLOYMENT_TYPES)[number];
}

// --------------------------------------------------------------------------- candidates

export class CreateCandidateDto {
  @IsString() @MinLength(1) @MaxLength(80) firstName!: string;
  @IsString() @MinLength(1) @MaxLength(80) lastName!: string;
  @IsOptional() @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value)) @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @Matches(PHONE_RE, { message: 'phone must be a valid phone number' }) phone?: string;
  @IsIn(CANDIDATE_SOURCES) source!: CandidateSource;
  @IsOptional() @IsString() @MaxLength(200) sourceDetail?: string;
  @IsOptional() @IsString() @MaxLength(160) currentEmployer?: string;
  @IsOptional() @IsString() @MaxLength(5000) notes?: string;
  @IsOptional() @IsBoolean() consentGiven?: boolean;
}

export class UpdateCandidateDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) lastName?: string;
  @IsOptional() @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value)) @IsEmail() @MaxLength(254) email?: string | null;
  @IsOptional() @Matches(PHONE_RE, { message: 'phone must be a valid phone number' }) phone?: string | null;
  @IsOptional() @IsIn(CANDIDATE_SOURCES) source?: CandidateSource;
  @IsOptional() @IsString() @MaxLength(200) sourceDetail?: string | null;
  @IsOptional() @IsString() @MaxLength(160) currentEmployer?: string | null;
  @IsOptional() @IsString() @MaxLength(5000) notes?: string | null;
  @IsOptional() @IsBoolean() consentGiven?: boolean;
}

export class AnonymiseCandidateDto {
  @IsInt() @Min(1) version!: number;
}

export class ListCandidatesDto extends PageQueryDto {
  @IsOptional() @IsIn(CANDIDATE_STATUSES) status?: CandidateStatus;
  @IsOptional() @IsIn(CANDIDATE_SOURCES) source?: CandidateSource;
  @IsOptional() @Transform(toBool) @IsBoolean() dueForAnonymisation?: boolean;
}

// --------------------------------------------------------------------------- applications

export class CreateApplicationDto {
  @IsUUID() candidateId!: string;
  @IsUUID() vacancyId!: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class MoveApplicationStageDto {
  @IsInt() @Min(1) version!: number;
  @IsUUID() stageId!: string;
}

export class RejectApplicationDto {
  @IsInt() @Min(1) version!: number;
  @IsString() @Length(3, 500) reason!: string;
}

export class ListApplicationsDto extends PageQueryDto {
  @IsOptional() @IsUUID() vacancyId?: string;
  @IsOptional() @IsUUID() candidateId?: string;
  @IsOptional() @IsUUID() stageId?: string;
  @IsOptional() @IsIn(APPLICATION_STATUSES) status?: ApplicationStatus;
}

// --------------------------------------------------------------------------- interviews & feedback

export class CreateInterviewDto {
  @IsUUID() applicationId!: string;
  @Matches(ISO_OFFSET_TS_RE, { message: `scheduledAt ${TS_MSG}` }) scheduledAt!: string;
  @IsInt() @Min(5) @Max(720) durationMinutes!: number;
  @IsIn(INTERVIEW_MODES) mode!: InterviewMode;
  @IsOptional() @IsString() @MaxLength(300) location?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsUUID(undefined, { each: true }) panelEmployeeIds!: string[];
}

export class UpdateInterviewDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @Matches(ISO_OFFSET_TS_RE, { message: `scheduledAt ${TS_MSG}` }) scheduledAt?: string;
  @IsOptional() @IsInt() @Min(5) @Max(720) durationMinutes?: number;
  @IsOptional() @IsIn(INTERVIEW_MODES) mode?: InterviewMode;
  @IsOptional() @IsString() @MaxLength(300) location?: string | null;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsUUID(undefined, { each: true }) panelEmployeeIds?: string[];
}

export class InterviewActionDto {
  @IsInt() @Min(1) version!: number;
}

export class ListInterviewsDto extends PageQueryDto {
  @IsOptional() @IsUUID() applicationId?: string;
  @IsOptional() @IsUUID() vacancyId?: string;
  @IsOptional() @IsIn(INTERVIEW_STATUSES) status?: InterviewStatus;
  @IsOptional() @Matches(ISO_DATE_RE, { message: `from ${DATE_MSG}` }) from?: string;
  @IsOptional() @Matches(ISO_DATE_RE, { message: `to ${DATE_MSG}` }) to?: string;
}

export class SaveFeedbackDto {
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsIn(FEEDBACK_RECOMMENDATIONS) recommendation!: FeedbackRecommendation;
  @IsOptional() @IsString() @MaxLength(5000) comments?: string | null;
}

export class SubmitFeedbackDto {
  @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number;
  @IsOptional() @IsIn(FEEDBACK_RECOMMENDATIONS) recommendation?: FeedbackRecommendation;
  @IsOptional() @IsString() @MaxLength(5000) comments?: string | null;
}

// --------------------------------------------------------------------------- offers & hire

export class CreateOfferDto {
  @IsUUID() applicationId!: string;
  @Matches(DECIMAL_MONEY_RE, { message: 'offeredSalary must be a positive decimal string with up to 4 decimal places' })
  offeredSalary!: string;

  /** ISO 4217 currency code (defaults to the company base currency). */
  @IsOptional() @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter uppercase ISO currency code' })
  currency?: string;

  @Matches(ISO_DATE_RE, { message: `startDate ${DATE_MSG}` }) startDate!: string;
  @Matches(ISO_DATE_RE, { message: `expiryDate ${DATE_MSG}` }) expiryDate!: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class UpdateOfferDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @Matches(DECIMAL_MONEY_RE, { message: 'offeredSalary must be a positive decimal string with up to 4 decimal places' })
  offeredSalary?: string;

  @IsOptional() @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter uppercase ISO currency code' })
  currency?: string;

  @IsOptional() @Matches(ISO_DATE_RE, { message: `startDate ${DATE_MSG}` }) startDate?: string;
  @IsOptional() @Matches(ISO_DATE_RE, { message: `expiryDate ${DATE_MSG}` }) expiryDate?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string | null;
}

export class OfferActionDto {
  @IsInt() @Min(1) version!: number;
}

export class DeclineOfferDto {
  @IsInt() @Min(1) version!: number;
  @IsString() @Length(3, 500) reason!: string;
}

export class HireFromOfferDto {
  @IsInt() @Min(1) version!: number;
  @Matches(ISO_DATE_RE, { message: `dateOfBirth ${DATE_MSG}` }) dateOfBirth!: string;
  @IsOptional() @Matches(ISO_DATE_RE, { message: `hireDate ${DATE_MSG}` }) hireDate?: string;
  @IsOptional() @Matches(ISO_DATE_RE, { message: `confirmationDate ${DATE_MSG}` }) confirmationDate?: string;
  @IsOptional() @IsIn(['male', 'female', 'other']) gender?: string;
  @IsOptional() @IsIn(['single', 'married', 'divorced', 'widowed']) maritalStatus?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9 -]{5,20}$/, { message: 'nationalId must be 5-20 letters or digits' }) nationalId?: string;
  @IsOptional() @IsEmail() @MaxLength(254) personalEmail?: string;
  @IsOptional() @IsEmail() @MaxLength(254) workEmail?: string;
  @IsOptional() @Matches(PHONE_RE, { message: 'phone must be a valid phone number' }) phone?: string;
  @IsOptional() @IsUUID() teamId?: string;
  @IsOptional() @IsUUID() managerId?: string;
  @IsOptional() @IsUUID() userId?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(2) @ValidateNested({ each: true }) @Type(() => CreateAddressDto)
  addresses?: CreateAddressDto[];

  @IsOptional() @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => EmergencyContactDto)
  emergencyContacts?: EmergencyContactDto[];
}

export class ListOffersDto extends PageQueryDto {
  @IsOptional() @IsUUID() applicationId?: string;
  @IsOptional() @IsUUID() vacancyId?: string;
  @IsOptional() @IsIn(OFFER_STATUSES) status?: OfferStatus;
}

// --------------------------------------------------------------------------- reports

export class FunnelReportDto {
  @IsOptional() @IsUUID() vacancyId?: string;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @Matches(ISO_DATE_RE, { message: `from ${DATE_MSG}` }) from?: string;
  @IsOptional() @Matches(ISO_DATE_RE, { message: `to ${DATE_MSG}` }) to?: string;
}
