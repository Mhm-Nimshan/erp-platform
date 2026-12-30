import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsEmail, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

export class CreateUserDto {
  @IsEmail() @MaxLength(254)
  email!: string;

  @IsString() @MinLength(2) @MaxLength(120)
  fullName!: string;

  /** Initial password (policy-checked in the service). Replaced by an emailed invite once notifications exist. */
  @IsString() @MaxLength(128)
  password!: string;

  @IsUUID()
  roleId!: string;

  /** Omit for access to all branches. */
  @IsOptional() @IsUUID()
  branchId?: string;
}

export class UpdateUserDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(2) @MaxLength(120)
  fullName?: string;
}

export class AssignRoleDto {
  @IsUUID()
  roleId!: string;

  @IsOptional() @IsUUID()
  branchId?: string;
}

/** Replaces all of the user's individual exceptions in the active company. */
export class SetUserPermissionsDto {
  @IsInt() @Min(1)
  version!: number;

  /** Permissions the user has in addition to their roles. */
  @IsArray() @ArrayUnique() @ArrayMaxSize(500) @IsString({ each: true })
  grant!: string[];

  /** Permissions the user does not have even though a role includes them. */
  @IsArray() @ArrayUnique() @ArrayMaxSize(500) @IsString({ each: true })
  deny!: string[];
}

export class ListUsersDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  roleId?: string;

  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value)) @IsString()
  status?: 'active' | 'disabled';
}
