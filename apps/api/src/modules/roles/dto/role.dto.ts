import { ArrayMaxSize, ArrayUnique, IsArray, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

export class CreateRoleDto {
  @IsString() @MinLength(2) @MaxLength(80)
  name!: string;

  @IsArray() @ArrayUnique() @ArrayMaxSize(500) @IsString({ each: true })
  permissionKeys!: string[];
}

export class UpdateRoleDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80)
  name?: string;

  /** Replaces the full permission set when provided. */
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(500) @IsString({ each: true })
  permissionKeys?: string[];
}

export class ListRolesDto extends PageQueryDto {}
