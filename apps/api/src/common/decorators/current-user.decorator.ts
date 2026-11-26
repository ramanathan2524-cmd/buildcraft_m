import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { TenantContext } from '../tenant/tenant-context';

/** Injects the resolved RequestContext ({ userId, orgId, token }). */
export const CurrentContext = createParamDecorator((_data: unknown, _ctx: ExecutionContext) => {
  return TenantContext.get();
});
