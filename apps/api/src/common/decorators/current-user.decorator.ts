import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthedRequest, RequestContext } from '../tenant/tenant-context';

/** Injects the resolved RequestContext ({ userId, orgId, token }) from the request. */
export const CurrentContext = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestContext | undefined => {
    return context.switchToHttp().getRequest<AuthedRequest>().ctx;
  },
);
