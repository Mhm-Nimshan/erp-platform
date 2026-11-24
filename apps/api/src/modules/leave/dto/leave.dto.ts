import { Transform, Type } from 'class-transformer';
import {
  IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MSG = 'must be a date in YYYY-MM-DD format';
const bool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);
const num = Type(() => Number);

// ---- leave types ----
export class CreateLeaveTypeDto {
  @Matches(/^[A-Z0-9_-]{1,20}$/, { message: 'code must be 1-20 upper-case letters, digits, "-" or "_"' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @IsOptional() @IsBoolean() isPaid?: boolean;
  /** Days granted per year; 0 = not limited by a balance (e.g. unpaid leave). */
  @IsOptional() @num @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(366) annualDays?: number;
  @IsOptional() @IsIn(['upfront', 'monthly']) accrualMethod?: 'upfront' | 'monthly';
  @IsOptional() @num @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(366) carryForwardMax?: number;
  @IsOptional() @IsBoolean() allowHalfDay?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(366) maxConsecutiveDays?: number;
  @IsOptional() @IsBoolean() requiresApproval?: boolean;
}

export class UpdateLeaveTypeDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsBoolean() isPaid?: boolean;
  @IsOptional() @num @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(366) annualDays?: number;
  @IsOptional() @IsIn(['upfront', 'monthly']) accrualMethod?: 'upfront' | 'monthly';
  @IsOptional() @num @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(366) carryForwardMax?: number;
  @IsOptional() @IsBoolean() allowHalfDay?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(366) maxConsecutiveDays?: number | null;
  @IsOptional() @IsBoolean() requiresApproval?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListLeaveTypesDto {
  @IsOptional() @Transform(bool) @IsBoolean() includeInactive?: boolean;
}

// ---- holidays ----
export class CreateHolidayDto {
  @Matches(DATE, { message: `date ${DATE_MSG}` }) date!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsOptional() @IsIn(['public', 'company']) kind?: 'public' | 'company';
}

export class ListHolidaysDto {
  @IsOptional() @num @IsInt() @Min(2000) @Max(2100) year?: number;
}

// ---- requests ----
export class ApplyLeaveDto {
  @IsUUID() leaveTypeId!: string;
  @Matches(DATE, { message: `startDate ${DATE_MSG}` }) startDate!: string;
  @Matches(DATE, { message: `endDate ${DATE_MSG}` }) endDate!: string;
  /** Half-day request (single day only). */
  @IsOptional() @IsIn(['morning', 'afternoon']) halfDay?: 'morning' | 'afternoon';
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
  /** File on behalf of another employee (needs leave.manage). Omit to apply for yourself. */
  @IsOptional() @IsUUID() employeeId?: string;
}

export class CancelLeaveDto {
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class ListLeaveRequestsDto extends PageQueryDto {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsUUID() leaveTypeId?: string;
  @IsOptional() @IsIn(['pending', 'approved', 'rejected', 'cancelled']) status?: 'pending' | 'approved' | 'rejected' | 'cancelled';
  @IsOptional() @Matches(DATE, { message: `from ${DATE_MSG}` }) from?: string;
  @IsOptional() @Matches(DATE, { message: `to ${DATE_MSG}` }) to?: string;
}

export class CalendarDto {
  @Matches(DATE, { message: `from ${DATE_MSG}` }) from!: string;
  @Matches(DATE, { message: `to ${DATE_MSG}` }) to!: string;
}

export class BalancesDto {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @num @IsInt() @Min(2000) @Max(2100) year?: number;
}

// ---- entitlements ----
export class AdjustLeaveDto {
  @IsUUID() employeeId!: string;
  @IsUUID() leaveTypeId!: string;
  @IsInt() @Min(2000) @Max(2100) year!: number;
  /** Positive grants days, negative removes them. Never zero. */
  @IsNumber({ maxDecimalPlaces: 2 }) days!: number;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

export class AccrueDto {
  @IsOptional() @IsInt() @Min(2000) @Max(2100) year?: number;
}

export class RolloverDto {
  @IsInt() @Min(2000) @Max(2100) fromYear!: number;
}
