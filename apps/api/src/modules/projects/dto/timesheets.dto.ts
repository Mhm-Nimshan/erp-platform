import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { BUDGET_CATEGORIES, EXPENSE_CATEGORIES, TIMESHEET_STATUSES } from '../projects.logic';
import { DATE_RE, DECIMAL_HOURS, DECIMAL_MONEY } from '../projects.shared';

// -------------------------------------------------------------- budget lines

export class UpsertBudgetLineDto {
  @IsIn(BUDGET_CATEGORIES)
  category!: (typeof BUDGET_CATEGORIES)[number];

  @Matches(DECIMAL_MONEY, { message: 'amount must be a non-negative decimal with up to 4 places' })
  amount!: string;
}

// ---------------------------------------------------------------- cost rates

export class CreateCostRateDto {
  @IsUUID()
  employeeId!: string;

  @Matches(DECIMAL_MONEY, { message: 'hourlyRate must be a non-negative decimal with up to 4 places' })
  hourlyRate!: string;

  @Matches(DATE_RE, { message: 'effectiveFrom must be YYYY-MM-DD' })
  effectiveFrom!: string;
}

export class ListCostRatesDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  employeeId?: string;
}

// ---------------------------------------------------------- project expenses

export class CreateProjectExpenseDto {
  @IsIn(EXPENSE_CATEGORIES)
  category!: (typeof EXPENSE_CATEGORIES)[number];

  @Matches(DATE_RE, { message: 'expenseDate must be YYYY-MM-DD' })
  expenseDate!: string;

  @IsString() @IsNotEmpty() @MaxLength(500)
  description!: string;

  @Matches(DECIMAL_MONEY, { message: 'amount must be a positive decimal with up to 4 places' })
  amount!: string;

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string;
}

export class VoidProjectExpenseDto {
  @IsString() @IsNotEmpty() @MaxLength(500)
  reason!: string;
}

export class ListProjectExpensesDto extends PageQueryDto {
  @IsOptional() @IsIn(EXPENSE_CATEGORIES)
  category?: string;

  @IsOptional() @IsIn(['recorded', 'voided'])
  status?: string;
}

export class ListCostEntriesDto extends PageQueryDto {
  @IsOptional() @IsIn(BUDGET_CATEGORIES)
  category?: string;

  @IsOptional() @IsIn(['posting', 'reversal'])
  kind?: string;

  @IsOptional() @IsIn(['time_entry', 'expense'])
  sourceType?: string;
}

// ---------------------------------------------------------------- timesheets

export class TimeEntryInputDto {
  @IsUUID()
  projectId!: string;

  @IsOptional() @IsUUID()
  taskId?: string;

  @Matches(DATE_RE, { message: 'workDate must be YYYY-MM-DD' })
  workDate!: string;

  @Matches(DECIMAL_HOURS, { message: 'hours must be a positive decimal with up to 2 places' })
  hours!: string;

  @IsOptional() @IsBoolean()
  isBillable?: boolean;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;
}

export class CreateTimesheetDto {
  @IsOptional() @IsUUID()
  employeeId?: string;

  @Matches(DATE_RE, { message: 'periodStart must be YYYY-MM-DD' })
  periodStart!: string;

  @IsOptional() @Matches(DATE_RE, { message: 'periodEnd must be YYYY-MM-DD' })
  periodEnd?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => TimeEntryInputDto)
  entries?: TimeEntryInputDto[];
}

export class UpdateTimesheetDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => TimeEntryInputDto)
  entries!: TimeEntryInputDto[];
}

export class SubmitTimesheetDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  version?: number;
}

export class RejectTimesheetDto {
  @IsString() @IsNotEmpty() @MaxLength(500)
  reason!: string;
}

export class CancelTimesheetDto {
  @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}

export class ReverseTimesheetDto {
  @IsString() @IsNotEmpty() @MaxLength(500)
  reason!: string;
}

export class ListTimesheetsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  employeeId?: string;

  @IsOptional() @IsIn(TIMESHEET_STATUSES)
  status?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'to must be YYYY-MM-DD' })
  to?: string;
}
