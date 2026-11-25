import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

const toBool = ({ value }: { value: unknown }) => value === 'true' || value === true;

export class ListWarehousesDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  includeInactive?: boolean;
}

export class CreateWarehouseDto {
  @IsString() @MinLength(1) @MaxLength(32)
  code!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsString() @MaxLength(500)
  address?: string;
}

export class UpdateWarehouseDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsUUID()
  branchId?: string | null;

  @IsOptional() @IsString() @MaxLength(500)
  address?: string | null;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class ListLocationsDto extends PageQueryDto {
  @IsOptional() @Transform(toBool) @IsBoolean()
  includeInactive?: boolean;
}

export class CreateLocationDto {
  @IsString() @MinLength(1) @MaxLength(32)
  code!: string;

  @IsOptional() @IsString() @MaxLength(120)
  name?: string;
}

export class UpdateLocationDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MaxLength(120)
  name?: string | null;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}
