import { Transform } from 'class-transformer';
import { IsEmail, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';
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

export class ListUsersDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  roleId?: string;

  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value)) @IsString()
  status?: 'active' | 'disabled';
}
