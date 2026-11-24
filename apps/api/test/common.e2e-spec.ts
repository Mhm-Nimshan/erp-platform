import { Body, CanActivate, ConflictException, Controller, ExecutionContext, Get, INestApplication, Injectable, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { IsEmail, IsInt, Min } from 'class-validator';
import request from 'supertest';
import { Public, RequirePermissions } from '../src/common/auth/decorators';
import { PermissionsGuard } from '../src/common/auth/permissions.guard';
import { BusinessRuleException } from '../src/common/errors/business.exception';
import { Paginated, Result } from '../src/common/http/api-response';
import { CommonModule } from '../src/common/common.module';
import { createValidationPipe } from '../src/common/validation/validation.pipe';

class CreateDto {
  @IsEmail() email!: string;
  @IsInt() @Min(1) qty!: number;
}

@Controller('probe')
class ProbeController {
  @Get('public') @Public() pub() { return { x: 1 }; }
  @Get('guarded') @RequirePermissions('employees.view') guarded() { return { ok: true }; }
  @Get('undeclared') undeclared() { return 1; }
  @Post('validate') @RequirePermissions('x.y') validate(@Body() dto: CreateDto) { return new Result(dto, 'Created'); }
  @Get('boom') @Public() boom(): never { throw new Error('secret connection string postgres://user:pw@db'); }
  @Get('conflict') @Public() conflict(): never { throw new ConflictException('dup'); }
  @Get('rule') @Public() rule(): never { throw new BusinessRuleException('PERIOD_CLOSED', 'Period is closed'); }
  @Get('list') @Public() list() { return new Paginated([1, 2], { page: 1, pageSize: 2, total: 5, totalPages: 3 }); }
}

/** Test-only stand-in for the real AuthGuard (next slice): reads the principal from headers. */
@Injectable()
class StubAuthGuard implements CanActivate {
  canActivate(host: ExecutionContext): boolean {
    const req = host.switchToHttp().getRequest();
    const perms = req.headers['x-test-perms'];
    if (typeof perms === 'string') {
      req.ctx = {
        userId: 'u1', sessionId: 's1', companyId: '00000000-0000-7000-8000-000000000001',
        branchIds: null, permissions: new Set(perms.split(',').filter(Boolean)),
      };
    }
    return true;
  }
}

let app: INestApplication;
beforeAll(async () => {
  const mod = await Test.createTestingModule({
    imports: [CommonModule],
    controllers: [ProbeController],
    providers: [
      { provide: APP_GUARD, useClass: StubAuthGuard },
      { provide: APP_GUARD, useClass: PermissionsGuard },
    ],
  }).compile();
  app = mod.createNestApplication();
  app.useGlobalPipes(createValidationPipe());
  await app.init();
});
afterAll(async () => app.close());

const http = () => request(app.getHttpServer());

describe('response envelope', () => {
  it('wraps plain results', async () => {
    const r = await http().get('/probe/public').expect(200);
    expect(r.body).toEqual({ success: true, message: 'OK', data: { x: 1 }, meta: null });
  });
  it('wraps paginated results with meta', async () => {
    const r = await http().get('/probe/list').expect(200);
    expect(r.body.data).toEqual([1, 2]);
    expect(r.body.meta).toMatchObject({ page: 1, total: 5, totalPages: 3 });
  });
});

describe('authorization (default deny)', () => {
  it('401 without a session', async () => {
    const r = await http().get('/probe/guarded').expect(401);
    expect(r.body).toMatchObject({ success: false, error: { code: 'UNAUTHENTICATED' } });
  });
  it('403 when permission missing', async () => {
    const r = await http().get('/probe/guarded').set('x-test-perms', 'employees.create').expect(403);
    expect(r.body.error.code).toBe('FORBIDDEN');
  });
  it('200 when permission held', async () => {
    await http().get('/probe/guarded').set('x-test-perms', 'employees.view').expect(200);
  });
  it('denies a route with no declaration even for a user with many permissions', async () => {
    await http().get('/probe/undeclared').set('x-test-perms', 'employees.view,x.y').expect(403);
  });
});

describe('error handling', () => {
  it('returns structured validation errors and rejects unknown fields', async () => {
    const r = await http().post('/probe/validate').set('x-test-perms', 'x.y')
      .send({ email: 'nope', qty: 0, extra: 1 }).expect(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
    expect(r.body.message).toBe('Validation failed');
    const fields = r.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['email', 'qty', 'extra']));
  });
  it('accepts valid input and uses Result message', async () => {
    const r = await http().post('/probe/validate').set('x-test-perms', 'x.y').send({ email: 'a@b.co', qty: 2 }).expect(201);
    expect(r.body).toMatchObject({ success: true, message: 'Created', data: { email: 'a@b.co', qty: 2 } });
  });
  it('maps 409 and business-rule errors', async () => {
    expect((await http().get('/probe/conflict').expect(409)).body.error.code).toBe('CONFLICT');
    const r = await http().get('/probe/rule').expect(422);
    expect(r.body).toMatchObject({ message: 'Period is closed', error: { code: 'PERIOD_CLOSED' } });
  });
  it('never leaks internals on unexpected errors', async () => {
    const r = await http().get('/probe/boom').expect(500);
    expect(JSON.stringify(r.body)).not.toMatch(/secret|postgres|pw@/);
    expect(r.body).toMatchObject({ success: false, message: 'An unexpected error occurred', error: { code: 'INTERNAL_ERROR' } });
  });
});
