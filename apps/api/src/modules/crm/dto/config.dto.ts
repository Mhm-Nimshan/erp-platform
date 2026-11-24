import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { SCORING_FIELDS, SCORING_OPERATORS } from '../crm.logic';

const CODE = /^[A-Za-z0-9_-]{1,30}$/;
const CODE_MSG = 'code must be 1-30 letters, digits, "_" or "-"';

const bool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export class CreateCodeNameDto {
  @Matches(CODE, { message: CODE_MSG }) code!: string;
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
}

export class UpdateCodeNameDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateScoringRuleDto {
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsIn(SCORING_FIELDS) field!: (typeof SCORING_FIELDS)[number];
  @IsIn(SCORING_OPERATORS) operator!: (typeof SCORING_OPERATORS)[number];
  /** Comparison value; for "in" a comma separated list; ignored by is_set / is_empty. */
  @IsOptional() @IsString() @MaxLength(200) value?: string;
  @IsInt() @Min(-1000) @Max(1000) points!: number;
}

export class UpdateScoringRuleDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @IsIn(SCORING_FIELDS) field?: (typeof SCORING_FIELDS)[number];
  @IsOptional() @IsIn(SCORING_OPERATORS) operator?: (typeof SCORING_OPERATORS)[number];
  @IsOptional() @IsString() @MaxLength(200) value?: string | null;
  @IsOptional() @IsInt() @Min(-1000) @Max(1000) points?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class StageInputDto {
  @IsString() @MinLength(1) @MaxLength(60) name!: string;
  /** Win probability in percent, 0-100. */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) probability!: number;
}

export class CreatePipelineDto {
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsOptional() @IsBoolean() isDefault?: boolean;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => StageInputDto) stages!: StageInputDto[];
}

export class UpdatePipelineDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @IsBoolean() isDefault?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class AddStageDto extends StageInputDto {
  /** 1-based position; default: the end. */
  @IsOptional() @IsInt() @Min(1) @Max(50) position?: number;
}

export class UpdateStageDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(60) name?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) probability?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ReorderStagesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsUUID('all', { each: true }) stageIds!: string[];
}

export class ListConfigDto extends PageQueryDto {
  @IsOptional() @Transform(bool) @IsBoolean() includeInactive?: boolean;
}
