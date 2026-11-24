import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

const CODE = /^[A-Z0-9_-]{1,20}$/;
const CODE_MSG = 'code must be 1-20 upper-case letters, digits, "-" or "_"';
const bool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

// In update DTOs `undefined` means "leave unchanged" and `null` means "clear".

export class CreateJobGradeDto {
  @Matches(CODE, { message: CODE_MSG }) code!: string;
  @IsString() @MinLength(1) @MaxLength(80) name!: string;
  @IsInt() @Min(1) @Max(99) level!: number;
}
export class UpdateJobGradeDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(99) level?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateDesignationDto {
  @Matches(CODE, { message: CODE_MSG }) code!: string;
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsOptional() @IsUUID() jobGradeId?: string;
}
export class UpdateDesignationDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @IsUUID() jobGradeId?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateDepartmentDto {
  @Matches(CODE, { message: CODE_MSG }) code!: string;
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsOptional() @IsUUID() parentId?: string;
  @IsOptional() @IsUUID() headEmployeeId?: string;
}
export class UpdateDepartmentDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @IsUUID() parentId?: string | null;
  @IsOptional() @IsUUID() headEmployeeId?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateTeamDto {
  @IsUUID() departmentId!: string;
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsOptional() @IsUUID() leadEmployeeId?: string;
}
export class UpdateTeamDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @IsUUID() leadEmployeeId?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListOrgDto extends PageQueryDto {
  @IsOptional() @Transform(bool) @IsBoolean() isActive?: boolean;
}
export class ListDepartmentsDto extends ListOrgDto {
  @IsOptional() @IsUUID() parentId?: string;
}
export class ListTeamsDto extends ListOrgDto {
  @IsOptional() @IsUUID() departmentId?: string;
}
