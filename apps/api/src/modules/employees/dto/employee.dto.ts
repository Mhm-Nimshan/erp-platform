import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, Min,
  MinLength, ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

export const EMPLOYMENT_TYPES = ['permanent', 'contract', 'probation', 'intern', 'part_time'] as const;
export const EMPLOYEE_STATUSES = ['active', 'suspended', 'resigned', 'terminated'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MSG = 'must be a date in YYYY-MM-DD format';

export class AddressDto {
  @IsString() @MinLength(1) @MaxLength(200) line1!: string;
  @IsOptional() @IsString() @MaxLength(200) line2?: string;
  @IsString() @MinLength(1) @MaxLength(100) city!: string;
  @IsOptional() @IsString() @MaxLength(100) district?: string;
  @IsOptional() @IsString() @MaxLength(20) postalCode?: string;
  /** ISO 3166-1 alpha-2, e.g. LK */
  @IsOptional() @Matches(/^[A-Z]{2}$/, { message: 'country must be a 2-letter ISO code such as LK' }) country?: string;
}

export class CreateAddressDto extends AddressDto {
  @IsIn(['permanent', 'current']) type!: 'permanent' | 'current';
}

export class EmergencyContactDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsString() @MinLength(2) @MaxLength(60) relationship!: string;
  @Matches(/^\+?[0-9 ()-]{7,20}$/, { message: 'phone must be a valid phone number' }) phone!: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
}

export class CreateEmployeeDto {
  @IsString() @MinLength(1) @MaxLength(80) firstName!: string;
  @IsString() @MinLength(1) @MaxLength(80) lastName!: string;
  @IsOptional() @IsString() @MaxLength(80) preferredName?: string;
  @Matches(DATE, { message: `dateOfBirth ${DATE_MSG}` }) dateOfBirth!: string;
  @IsOptional() @IsIn(['male', 'female', 'other']) gender?: string;
  @IsOptional() @IsIn(['single', 'married', 'divorced', 'widowed']) maritalStatus?: string;
  /** National identity number (stored encrypted). */
  @IsOptional() @Matches(/^[A-Za-z0-9 -]{5,20}$/, { message: 'nationalId must be 5-20 letters or digits' }) nationalId?: string;
  @IsOptional() @IsEmail() @MaxLength(254) personalEmail?: string;
  @IsOptional() @IsEmail() @MaxLength(254) workEmail?: string;
  @IsOptional() @Matches(/^\+?[0-9 ()-]{7,20}$/, { message: 'phone must be a valid phone number' }) phone?: string;

  @IsUUID() departmentId!: string;
  @IsOptional() @IsUUID() teamId?: string;
  @IsUUID() designationId!: string;
  @IsUUID() branchId!: string;
  @IsOptional() @IsUUID() managerId?: string;
  @IsIn(EMPLOYMENT_TYPES) employmentType!: (typeof EMPLOYMENT_TYPES)[number];
  @Matches(DATE, { message: `hireDate ${DATE_MSG}` }) hireDate!: string;
  @IsOptional() @Matches(DATE, { message: `confirmationDate ${DATE_MSG}` }) confirmationDate?: string;

  /** Link to an existing login that already has a role in this company (for self-service). */
  @IsOptional() @IsUUID() userId?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(2) @ValidateNested({ each: true }) @Type(() => CreateAddressDto)
  addresses?: CreateAddressDto[];

  @IsOptional() @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => EmergencyContactDto)
  emergencyContacts?: EmergencyContactDto[];
}

export class UpdateEmployeeDto {
  /** Optimistic lock: the version the client last read. */
  @IsInt() @Min(1) version!: number;
  /** Date the organisational change takes effect, recorded in the history (default: today). */
  @IsOptional() @Matches(DATE, { message: `effectiveDate ${DATE_MSG}` }) effectiveDate?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) lastName?: string;
  @IsOptional() @IsString() @MaxLength(80) preferredName?: string | null;
  @IsOptional() @Matches(DATE, { message: `dateOfBirth ${DATE_MSG}` }) dateOfBirth?: string;
  @IsOptional() @IsIn(['male', 'female', 'other']) gender?: string | null;
  @IsOptional() @IsIn(['single', 'married', 'divorced', 'widowed']) maritalStatus?: string | null;
  @IsOptional() @Matches(/^[A-Za-z0-9 -]{5,20}$/, { message: 'nationalId must be 5-20 letters or digits' }) nationalId?: string | null;
  @IsOptional() @IsEmail() @MaxLength(254) personalEmail?: string | null;
  @IsOptional() @IsEmail() @MaxLength(254) workEmail?: string | null;
  @IsOptional() @Matches(/^\+?[0-9 ()-]{7,20}$/, { message: 'phone must be a valid phone number' }) phone?: string | null;

  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() teamId?: string | null;
  @IsOptional() @IsUUID() designationId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() managerId?: string | null;
  @IsOptional() @IsIn(EMPLOYMENT_TYPES) employmentType?: (typeof EMPLOYMENT_TYPES)[number];
  @IsOptional() @Matches(DATE, { message: `confirmationDate ${DATE_MSG}` }) confirmationDate?: string | null;
}

export class TerminateEmployeeDto {
  @IsInt() @Min(1) version!: number;
  @IsIn(['resigned', 'terminated']) type!: 'resigned' | 'terminated';
  /** Must be today or earlier. */
  @Matches(DATE, { message: `terminationDate ${DATE_MSG}` }) terminationDate!: string;
  @IsString() @Length(3, 500) reason!: string;
  /** Required when the employee still has active direct reports. */
  @IsOptional() @IsUUID() reassignReportsTo?: string;
  /** Remove the person's login access to this company (default true). */
  @IsOptional() @IsBoolean() revokeAccess?: boolean;
}

export class ListEmployeesDto extends PageQueryDto {
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() teamId?: string;
  @IsOptional() @IsUUID() designationId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() managerId?: string;
  @IsOptional() @IsIn(EMPLOYEE_STATUSES) status?: (typeof EMPLOYEE_STATUSES)[number];
  @IsOptional() @IsIn(EMPLOYMENT_TYPES) employmentType?: (typeof EMPLOYMENT_TYPES)[number];
}

/** What employees may change about themselves. */
export class SelfUpdateDto {
  @IsOptional() @IsString() @MaxLength(80) preferredName?: string | null;
  @IsOptional() @IsEmail() @MaxLength(254) personalEmail?: string | null;
  @IsOptional() @Matches(/^\+?[0-9 ()-]{7,20}$/, { message: 'phone must be a valid phone number' }) phone?: string | null;
}
