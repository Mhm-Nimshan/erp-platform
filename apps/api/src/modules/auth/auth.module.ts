import { Module } from '@nestjs/common';
import { RbacModule } from '../rbac/rbac.module';
import { AuthCookieService } from './auth-cookie.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';

@Module({
  imports: [RbacModule],
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, PasswordService, TokenService, AuthCookieService],
  exports: [AuthGuard, PasswordService],
})
export class AuthModule {}
