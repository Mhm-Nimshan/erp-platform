import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

export class CreateBranchDto {
  @IsString() @Matches(/^[A-Z0-9_-]{1,20}$/, { message: 'code must be 1-20 upper-case letters, digits, - or _' })
  code!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;
}

export class UpdateBranchDto {
  /** Optimistic lock: the version the client last read. */
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class ListBranchesDto extends PageQueryDto {
  @IsOptional() @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value)) @IsBoolean()
  isActive?: boolean;
}
