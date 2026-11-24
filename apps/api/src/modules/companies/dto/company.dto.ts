import { IsOptional, IsString, Matches, MaxLength, MinLength, Validate, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

@ValidatorConstraint({ name: 'ianaTimezone', async: false })
class IanaTimezone implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }
  defaultMessage(): string {
    return 'timezone must be a valid IANA time zone, e.g. Asia/Colombo';
  }
}

export class CreateCompanyDto {
  @IsString() @MinLength(2) @MaxLength(150)
  name!: string;

  @IsOptional() @Matches(/^[A-Z]{3}$/, { message: 'baseCurrency must be an ISO 4217 code such as LKR' })
  baseCurrency?: string;

  @IsOptional() @Validate(IanaTimezone)
  timezone?: string;
}

export class UpdateCompanyDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150)
  name?: string;

  @IsOptional() @Validate(IanaTimezone)
  timezone?: string;
}

export class ListCompaniesDto extends PageQueryDto {}
