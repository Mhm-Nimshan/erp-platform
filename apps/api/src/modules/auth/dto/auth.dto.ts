import { IsEmail, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // No complexity rules at login: the password policy applies when passwords are set, not when they are checked.
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  password!: string;

  @IsOptional()
  @IsUUID()
  companyId?: string;
}

export class SwitchCompanyDto {
  @IsUUID()
  companyId!: string;
}
