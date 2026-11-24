import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MSG = 'must be a date in YYYY-MM-DD format';
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIME_MSG = 'must be a 24-hour time in HH:MM format';
const bool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);
const num = Type(() => Number);

export const MAX_IMPORT_ROWS = 1000;

// ---------------------------------------------------------------- shifts
export class CreateShiftDto {
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @Matches(TIME, { message: `startTime ${TIME_MSG}` }) startTime!: string;
  @Matches(TIME, { message: `endTime ${TIME_MSG}` }) endTime!: string;
  @IsOptional() @IsInt() @Min(0) @Max(720) breakMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(720) lateGraceMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(720) earlyGraceMinutes?: number;
  /** Worked minutes after which overtime starts; omit for a shift that never earns overtime. */
  @IsOptional() @IsInt() @Min(0) @Max(1440) overtimeAfterMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1440) minOvertimeMinutes?: number;
  /** Worked minutes below which a present day counts as a half day; omit to never classify half days. */
  @IsOptional() @IsInt() @Min(1) @Max(1440) halfDayBelowMinutes?: number;
  /** 0 = Sunday ... 6 = Saturday. */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(7) @ArrayUnique() @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) workingDays!: number[];
}

export class UpdateShiftDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @Matches(TIME, { message: `startTime ${TIME_MSG}` }) startTime?: string;
  @IsOptional() @Matches(TIME, { message: `endTime ${TIME_MSG}` }) endTime?: string;
  @IsOptional() @IsInt() @Min(0) @Max(720) breakMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(720) lateGraceMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(720) earlyGraceMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1440) overtimeAfterMinutes?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(1440) minOvertimeMinutes?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1440) halfDayBelowMinutes?: number | null;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(7) @ArrayUnique() @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) workingDays?: number[];
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListShiftsDto {
  @IsOptional() @Transform(bool) @IsBoolean() includeInactive?: boolean;
}

// ---------------------------------------------------------------- shift assignments
export class CreateAssignmentDto {
  @IsUUID() employeeId!: string;
  @IsUUID() shiftId!: string;
  @Matches(DATE, { message: `validFrom ${DATE_MSG}` }) validFrom!: string;
  @IsOptional() @Matches(DATE, { message: `validTo ${DATE_MSG}` }) validTo?: string;
}

export class UpdateAssignmentDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsUUID() shiftId?: string;
  @IsOptional() @Matches(DATE, { message: `validFrom ${DATE_MSG}` }) validFrom?: string;
  /** null re-opens the assignment ("until further notice"). */
  @IsOptional() @Matches(DATE, { message: `validTo ${DATE_MSG}` }) validTo?: string | null;
}

export class ListAssignmentsDto extends PageQueryDto {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsUUID() shiftId?: string;
  /** Only assignments in force on this date. */
  @IsOptional() @Matches(DATE, { message: `activeOn ${DATE_MSG}` }) activeOn?: string;
}

// ---------------------------------------------------------------- punches
export class ManualPunchDto {
  @IsUUID() employeeId!: string;
  /** ISO 8601 instant with an explicit offset, e.g. 2026-03-02T08:31:00+05:30. */
  @IsString() @MaxLength(40) timestamp!: string;
  @IsIn(['in', 'out']) direction!: 'in' | 'out';
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

export class ImportRowDto {
  @IsString() @MaxLength(60) employeeNo!: string;
  @IsString() @MaxLength(40) timestamp!: string;
  /** Validated per row so one bad row never rejects the batch. */
  @IsString() @MaxLength(10) direction!: string;
  @IsOptional() @IsString() @MaxLength(80) deviceId?: string;
}

export class ImportPunchesDto {
  /** Default device id for rows that carry none. */
  @IsOptional() @IsString() @MaxLength(80) deviceId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_IMPORT_ROWS) @ValidateNested({ each: true }) @Type(() => ImportRowDto) punches!: ImportRowDto[];
}

export class ListPunchesDto extends PageQueryDto {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @Matches(DATE, { message: `from ${DATE_MSG}` }) from?: string;
  @IsOptional() @Matches(DATE, { message: `to ${DATE_MSG}` }) to?: string;
  @IsOptional() @IsIn(['web', 'manual', 'biometric']) source?: 'web' | 'manual' | 'biometric';
}

// ---------------------------------------------------------------- records, summaries, recompute
const STATUSES = ['present', 'absent', 'late', 'half_day', 'on_leave', 'holiday', 'weekend'] as const;

export class ListRecordsDto extends PageQueryDto {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @Matches(DATE, { message: `from ${DATE_MSG}` }) from?: string;
  @IsOptional() @Matches(DATE, { message: `to ${DATE_MSG}` }) to?: string;
  @IsOptional() @IsIn(STATUSES) status?: (typeof STATUSES)[number];
}

export class ExportRecordsDto {
  @Matches(DATE, { message: `from ${DATE_MSG}` }) from!: string;
  @Matches(DATE, { message: `to ${DATE_MSG}` }) to!: string;
  @IsOptional() @IsUUID() employeeId?: string;
}

export class DailySummaryDto {
  @IsOptional() @Matches(DATE, { message: `date ${DATE_MSG}` }) date?: string;
}

export class MonthlySummaryDto extends PageQueryDto {
  @IsOptional() @num @IsInt() @Min(2000) @Max(2100) year?: number;
  @IsOptional() @num @IsInt() @Min(1) @Max(12) month?: number;
  @IsOptional() @IsUUID() employeeId?: string;
}

export class MissingDto {
  @Matches(DATE, { message: `from ${DATE_MSG}` }) from!: string;
  @Matches(DATE, { message: `to ${DATE_MSG}` }) to!: string;
}

export class RecomputeDto {
  @Matches(DATE, { message: `from ${DATE_MSG}` }) from!: string;
  @Matches(DATE, { message: `to ${DATE_MSG}` }) to!: string;
  /** Omit to recompute everyone in your scope. */
  @IsOptional() @IsUUID() employeeId?: string;
}

// ---------------------------------------------------------------- corrections
export class CreateCorrectionDto {
  @Matches(DATE, { message: `date ${DATE_MSG}` }) date!: string;
  @IsOptional() @IsString() @MaxLength(40) proposedIn?: string;
  @IsOptional() @IsString() @MaxLength(40) proposedOut?: string;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
  /** File on behalf of another employee (needs attendance.manage). Omit to correct your own day. */
  @IsOptional() @IsUUID() employeeId?: string;
}

export class CancelCorrectionDto {
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class ListCorrectionsDto extends PageQueryDto {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsIn(['pending', 'approved', 'rejected', 'cancelled']) status?: 'pending' | 'approved' | 'rejected' | 'cancelled';
  @IsOptional() @Matches(DATE, { message: `from ${DATE_MSG}` }) from?: string;
  @IsOptional() @Matches(DATE, { message: `to ${DATE_MSG}` }) to?: string;
}
