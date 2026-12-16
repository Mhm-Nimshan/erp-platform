import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { CODE_RE, CURRENCY_RE, DATE_RE, DECIMAL_MONEY_RE, DECIMAL_RATE_RE } from '../payroll.logic';

const DATE_MSG = 'must be a date in YYYY-MM-DD format';
const MONEY_MSG = 'must be a non-negative decimal string with up to 4 decimal places';
const RATE_MSG = 'must be a non-negative percentage decimal string with up to 6 decimal places';
const bool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);
const num = Type(() => Number);

export const COMPONENT_KINDS = ['earning', 'deduction', 'employer_contribution'] as const;
export const CALC_TYPES = ['fixed', 'percent_of_basic'] as const;
export const STATUTORY_RULE_TYPES = ['percentage_employee', 'percentage_employer', 'progressive_tax'] as const;
export const STATUTORY_BASE_TYPES = ['gross', 'basic', 'statutory_base', 'taxable'] as const;
export const RUN_STATUSES = ['draft', 'pending_approval', 'approved', 'paid', 'cancelled'] as const;
export const PAY_TYPES = ['monthly', 'daily'] as const;

// ---------------------------------------------------------------- salary components

export class CreateSalaryComponentDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(CODE_RE, { message: 'code must be 2-40 uppercase letters, digits, underscores or hyphens' })
  code!: string;

  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsIn(COMPONENT_KINDS) kind!: (typeof COMPONENT_KINDS)[number];
  @IsOptional() @IsIn(CALC_TYPES) calcType?: (typeof CALC_TYPES)[number];
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `defaultValue ${MONEY_MSG}` }) defaultValue?: string;
  @IsOptional() @IsBoolean() isTaxable?: boolean;
  @IsOptional() @IsBoolean() isStatutoryBase?: boolean;
}

export class UpdateSalaryComponentDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsIn(COMPONENT_KINDS) kind?: (typeof COMPONENT_KINDS)[number];
  @IsOptional() @IsIn(CALC_TYPES) calcType?: (typeof CALC_TYPES)[number];
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `defaultValue ${MONEY_MSG}` }) defaultValue?: string;
  @IsOptional() @IsBoolean() isTaxable?: boolean;
  @IsOptional() @IsBoolean() isStatutoryBase?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListSalaryComponentsDto extends PageQueryDto {
  @IsOptional() @IsIn(COMPONENT_KINDS) kind?: (typeof COMPONENT_KINDS)[number];
  @IsOptional() @Transform(bool) @IsBoolean() includeInactive?: boolean;
}

// ---------------------------------------------------------------- salary structures

export class StructureLineDto {
  @IsUUID() componentId!: string;
  @IsString() @Matches(DECIMAL_MONEY_RE, { message: `amount ${MONEY_MSG}` }) amount!: string;
}

export class CreateSalaryStructureDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(CODE_RE, { message: 'code must be 2-40 uppercase letters, digits, underscores or hyphens' })
  code!: string;

  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => StructureLineDto)
  lines?: StructureLineDto[];
}

export class UpdateSalaryStructureDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => StructureLineDto)
  lines?: StructureLineDto[];
}

export class ListSalaryStructuresDto extends PageQueryDto {
  @IsOptional() @Transform(bool) @IsBoolean() includeInactive?: boolean;
}

// ---------------------------------------------------------------- employee salaries

export class SalaryOverrideDto {
  @IsUUID() componentId!: string;
  @IsString() @Matches(DECIMAL_MONEY_RE, { message: `amount ${MONEY_MSG}` }) amount!: string;
}

export class CreateEmployeeSalaryDto {
  @IsUUID() employeeId!: string;
  @IsUUID() structureId!: string;
  @IsString() @Matches(DECIMAL_MONEY_RE, { message: `basicSalary ${MONEY_MSG}` }) basicSalary!: string;

  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter uppercase ISO code' })
  currency!: string;

  @Matches(DATE_RE, { message: `effectiveFrom ${DATE_MSG}` }) effectiveFrom!: string;
  @IsOptional() @Matches(DATE_RE, { message: `effectiveTo ${DATE_MSG}` }) effectiveTo?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SalaryOverrideDto)
  overrides?: SalaryOverrideDto[];

  @IsOptional() @IsString() @MaxLength(500) reason?: string;

  // Extended factory / daily payroll profile fields
  @IsOptional() @IsIn(PAY_TYPES) payType?: (typeof PAY_TYPES)[number];
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @Matches(DECIMAL_MONEY_RE, { message: `leaveSalaryRate ${MONEY_MSG}` }) leaveSalaryRate?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(40) epfNo?: string | null;
  @IsOptional() @IsBoolean() epfEnabled?: boolean;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @Matches(DECIMAL_MONEY_RE, { message: `epfDailyRate ${MONEY_MSG}` }) epfDailyRate?: string | null;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `epfAllowance ${MONEY_MSG}` }) epfAllowance?: string;
}

export class UpdateEmployeeSalaryDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsUUID() structureId?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `basicSalary ${MONEY_MSG}` }) basicSalary?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter uppercase ISO code' })
  currency?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(DATE_RE, { message: `effectiveTo ${DATE_MSG}` })
  effectiveTo?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SalaryOverrideDto)
  overrides?: SalaryOverrideDto[];

  @IsOptional() @IsString() @MaxLength(500) reason?: string | null;

  // Extended factory / daily payroll profile fields
  @IsOptional() @IsIn(PAY_TYPES) payType?: (typeof PAY_TYPES)[number];
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @Matches(DECIMAL_MONEY_RE, { message: `leaveSalaryRate ${MONEY_MSG}` }) leaveSalaryRate?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(40) epfNo?: string | null;
  @IsOptional() @IsBoolean() epfEnabled?: boolean;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @Matches(DECIMAL_MONEY_RE, { message: `epfDailyRate ${MONEY_MSG}` }) epfDailyRate?: string | null;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `epfAllowance ${MONEY_MSG}` }) epfAllowance?: string;
}

export class ListEmployeeSalariesDto extends PageQueryDto {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @Matches(DATE_RE, { message: `activeOn ${DATE_MSG}` }) activeOn?: string;
}

// ---------------------------------------------------------------- statutory rules

export class TaxBracketDto {
  @IsString() @Matches(DECIMAL_MONEY_RE, { message: `min ${MONEY_MSG}` }) min!: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Matches(DECIMAL_MONEY_RE, { message: `max ${MONEY_MSG}` })
  max?: string | null;

  @IsString() @Matches(DECIMAL_RATE_RE, { message: `ratePercent ${RATE_MSG}` }) ratePercent!: string;
}

export class CreateStatutoryRuleDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(CODE_RE, { message: 'code must be 2-40 uppercase letters, digits, underscores or hyphens' })
  code!: string;

  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsIn(STATUTORY_RULE_TYPES) ruleType!: (typeof STATUTORY_RULE_TYPES)[number];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Matches(DECIMAL_RATE_RE, { message: `ratePercent ${RATE_MSG}` })
  ratePercent?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => TaxBracketDto)
  brackets?: TaxBracketDto[];

  @IsOptional() @IsIn(STATUTORY_BASE_TYPES) baseType?: (typeof STATUTORY_BASE_TYPES)[number];
  @Matches(DATE_RE, { message: `effectiveFrom ${DATE_MSG}` }) effectiveFrom!: string;
  @IsOptional() @Matches(DATE_RE, { message: `effectiveTo ${DATE_MSG}` }) effectiveTo?: string;
  @IsOptional() @IsBoolean() isDemoSeed?: boolean;
}

export class UpdateStatutoryRuleDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Matches(DECIMAL_RATE_RE, { message: `ratePercent ${RATE_MSG}` })
  ratePercent?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => TaxBracketDto)
  brackets?: TaxBracketDto[];

  @IsOptional() @IsIn(STATUTORY_BASE_TYPES) baseType?: (typeof STATUTORY_BASE_TYPES)[number];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(DATE_RE, { message: `effectiveTo ${DATE_MSG}` })
  effectiveTo?: string | null;

  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListStatutoryRulesDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(40) code?: string;
  @IsOptional() @IsIn(STATUTORY_RULE_TYPES) ruleType?: (typeof STATUTORY_RULE_TYPES)[number];
  @IsOptional() @Matches(DATE_RE, { message: `activeOn ${DATE_MSG}` }) activeOn?: string;
  @IsOptional() @Transform(bool) @IsBoolean() includeInactive?: boolean;
}

// ---------------------------------------------------------------- payroll runs & payslips

export class EmployeeBonusDto {
  @IsUUID() employeeId!: string;
  @IsString() @Matches(DECIMAL_MONEY_RE, { message: `amount ${MONEY_MSG}` }) amount!: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class CreatePayrollRunDto {
  @IsInt() @Min(2000) @Max(2100) year!: number;
  @IsInt() @Min(1) @Max(12) month!: number;
  @Matches(DATE_RE, { message: `payDate ${DATE_MSG}` }) payDate!: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter uppercase ISO code' })
  currency?: string;

  @IsOptional() @IsUUID() branchId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => EmployeeBonusDto)
  bonuses?: EmployeeBonusDto[];
}

export class RecalculatePayrollRunDto {
  @IsInt() @Min(1) version!: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => EmployeeBonusDto)
  bonuses?: EmployeeBonusDto[];
}

export class UpdatePayrollItemSheetDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `daysWorked ${MONEY_MSG}` }) daysWorked?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `approvedLeaveDays ${MONEY_MSG}` }) approvedLeaveDays?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `targetBonus ${MONEY_MSG}` }) targetBonus?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `salaryAdvance1 ${MONEY_MSG}` }) salaryAdvance1?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `salaryAdvance2 ${MONEY_MSG}` }) salaryAdvance2?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `salaryAdvance3 ${MONEY_MSG}` }) salaryAdvance3?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `recovery ${MONEY_MSG}` }) recovery?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `overpaid ${MONEY_MSG}` }) overpaid?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `otHours ${MONEY_MSG}` }) otHours?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `attendanceBonus ${MONEY_MSG}` }) attendanceBonus?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `loanOpenBalance ${MONEY_MSG}` }) loanOpenBalance?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `loanDeduct ${MONEY_MSG}` }) loanDeduct?: string;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `epfAllowance ${MONEY_MSG}` }) epfAllowance?: string;
}

export class SubmitPayrollRunDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
}

export class ApprovePayrollRunDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
}

export class MarkPaidPayrollRunDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MaxLength(120) paymentReference?: string;
}

export class CancelPayrollRunDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;

  // Extended factory / daily payroll profile fields
  @IsOptional() @IsIn(PAY_TYPES) payType?: (typeof PAY_TYPES)[number];
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @Matches(DECIMAL_MONEY_RE, { message: `leaveSalaryRate ${MONEY_MSG}` }) leaveSalaryRate?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(40) epfNo?: string | null;
  @IsOptional() @IsBoolean() epfEnabled?: boolean;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @Matches(DECIMAL_MONEY_RE, { message: `epfDailyRate ${MONEY_MSG}` }) epfDailyRate?: string | null;
  @IsOptional() @IsString() @Matches(DECIMAL_MONEY_RE, { message: `epfAllowance ${MONEY_MSG}` }) epfAllowance?: string;
}

export class ListPayrollRunsDto extends PageQueryDto {
  @IsOptional() @num @IsInt() @Min(2000) @Max(2100) year?: number;
  @IsOptional() @num @IsInt() @Min(1) @Max(12) month?: number;
  @IsOptional() @IsIn(RUN_STATUSES) status?: (typeof RUN_STATUSES)[number];
  @IsOptional() @IsUUID() branchId?: string;
}

export class ListPayslipsDto extends PageQueryDto {
  @IsOptional() @IsUUID() runId?: string;
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @num @IsInt() @Min(2000) @Max(2100) year?: number;
  @IsOptional() @num @IsInt() @Min(1) @Max(12) month?: number;
}

export class MyPayslipsDto extends PageQueryDto {
  @IsOptional() @num @IsInt() @Min(2000) @Max(2100) year?: number;
  @IsOptional() @num @IsInt() @Min(1) @Max(12) month?: number;
}
