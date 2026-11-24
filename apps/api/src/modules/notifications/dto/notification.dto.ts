import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

export class ListNotificationsDto extends PageQueryDto {
  @IsOptional() @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value)) @IsBoolean()
  unread?: boolean;
}

export class SetPreferenceDto {
  /** A notification type, or "*" for every type. */
  @IsString() @MaxLength(80)
  type!: string;

  @IsIn(['in_app', 'email'])
  channel!: 'in_app' | 'email';

  @IsBoolean()
  enabled!: boolean;
}

export class UpsertTemplateDto {
  @IsString() @MinLength(1) @MaxLength(200)
  title!: string;

  @IsString() @MinLength(1) @MaxLength(4000)
  body!: string;

  @IsOptional() @IsString() @MaxLength(200)
  emailSubject?: string;
}
