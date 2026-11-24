/**
 * CI route audit (docs/api-standards.md section 6): every route in the real AppModule must declare
 * either @Public() or @RequirePermissions(...). Fails the build when someone forgets.
 */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { DiscoveryModule, DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { PATH_METADATA } from '@nestjs/common/constants';
import { AppModule } from '../src/app.module';
import { AUTH_ONLY, IS_PUBLIC, PERMISSIONS } from '../src/common/auth/decorators';

it('every route declares @Public or @RequirePermissions', async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule, DiscoveryModule] }).compile();
  const discovery = mod.get(DiscoveryService);
  const scanner = new MetadataScanner();
  const reflector = mod.get(Reflector);

  const offenders: string[] = [];
  let routes = 0;
  for (const wrapper of discovery.getControllers()) {
    const { instance } = wrapper;
    if (!instance) continue;
    const proto = Object.getPrototypeOf(instance);
    for (const name of scanner.getAllMethodNames(proto)) {
      const handler = proto[name];
      if (Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue; // not a route
      routes++;
      const targets = [handler, instance.constructor];
      const isPublic = reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets);
      const authOnly = reflector.getAllAndOverride<boolean>(AUTH_ONLY, targets);
      const perms = reflector.getAllAndOverride<string[]>(PERMISSIONS, targets);
      if (!isPublic && !authOnly && !(perms && perms.length)) offenders.push(`${instance.constructor.name}.${name}`);
    }
  }
  expect(routes).toBeGreaterThan(0);
  expect(offenders).toEqual([]);
  await mod.close();
});
