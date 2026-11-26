import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE = 'buildcraft:public';

/** Marks a route as not requiring authentication (e.g. health checks). */
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);
