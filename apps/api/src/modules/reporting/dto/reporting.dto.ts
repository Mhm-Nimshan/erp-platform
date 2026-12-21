import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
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
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import {
  REPORT_CADENCES,
  REPORT_FORMATS,
  REPORT_TYPES,
  type ReportCadence,
  type ReportFormat,
  type ReportType,
} from '../reporting.logic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MSG = 'must be a YYYY-MM-DD date';

const toBool = ({ value }: { value: unknown }) =>
  value === 'true' || value === true ? true : value === 'false' || value === false ? false : value;

export class DashboardQueryDto {
  @IsOptional() @Matches(DATE_RE, { message: DATE_MSG })
  from?: string;

  @IsOptional() @Matches(DATE_RE, { message: DATE_MSG })
  to?: string;

  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsUUID()
  departmentId?: string;

  /** Bypass the short server-side cache and recompute the figures now. */
  @IsOptional() @Transform(toBool) @IsBoolean()
  refresh?: boolean;
}

export class ReportQueryDto {
  @IsOptional() @Matches(DATE_RE, { message: DATE_MSG })
  from?: string;

  @IsOptional() @Matches(DATE_RE, { message: DATE_MSG })
  to?: string;

  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsUUID()
  departmentId?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100)
  year?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12)
  month?: number;

  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  pipelineId?: string;

  @IsOptional() @IsUUID()
  projectId?: string;

  @IsOptional() @IsString() @MaxLength(50)
  status?: string;
}

export class ExportReportQueryDto extends ReportQueryDto {
  @IsOptional() @IsIn(REPORT_FORMATS)
  format?: ReportFormat = 'csv';
}

export class ScheduledReportFiltersDto {
  @IsOptional() @Matches(DATE_RE, { message: DATE_MSG })
  from?: string;

  @IsOptional() @Matches(DATE_RE, { message: DATE_MSG })
  to?: string;

  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsUUID()
  departmentId?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100)
  year?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12)
  month?: number;

  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  pipelineId?: string;

  @IsOptional() @IsUUID()
  projectId?: string;

  @IsOptional() @IsString() @MaxLength(50)
  status?: string;
}

export class CreateScheduledReportDto {
  @IsString() @MinLength(2) @MaxLength(120)
  name!: string;

  @IsIn(REPORT_TYPES)
  reportType!: ReportType;

  @IsOptional() @IsIn(REPORT_FORMATS)
  format?: ReportFormat = 'csv';

  @IsOptional() @IsIn(REPORT_CADENCES)
  cadence?: ReportCadence = 'weekly';

  @IsOptional() @ValidateNested() @Type(() => ScheduledReportFiltersDto)
  filters?: ScheduledReportFiltersDto;

  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsEmail({}, { each: true })
  recipients?: string[];

  @IsOptional() @IsBoolean()
  isActive?: boolean = true;
}

export class UpdateScheduledReportDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(2) @MaxLength(120)
  name?: string;

  @IsOptional() @IsIn(REPORT_TYPES)
  reportType?: ReportType;

  @IsOptional() @IsIn(REPORT_FORMATS)
  format?: ReportFormat;

  @IsOptional() @IsIn(REPORT_CADENCES)
  cadence?: ReportCadence;

  @IsOptional() @ValidateNested() @Type(() => ScheduledReportFiltersDto)
  filters?: ScheduledReportFiltersDto;

  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsEmail({}, { each: true })
  recipients?: string[];

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class ListScheduledReportsDto extends PageQueryDto {
  @IsOptional() @IsIn(REPORT_TYPES)
  reportType?: ReportType;

  @IsOptional() @Transform(toBool) @IsBoolean()
  isActive?: boolean;
}

export class ListReportExecutionsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  scheduledReportId?: string;

  @IsOptional() @IsIn(REPORT_TYPES)
  reportType?: ReportType;

  @IsOptional() @IsIn(['running', 'completed', 'failed'])
  status?: 'running' | 'completed' | 'failed';

  @IsOptional() @Matches(DATE_RE, { message: DATE_MSG })
  from?: string;

  @IsOptional() @Matches(DATE_RE, { message: DATE_MSG })
  to?: string;
}
