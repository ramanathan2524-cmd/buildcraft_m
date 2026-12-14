import { SetMetadata } from '@nestjs/common';

export const REQUIRE_FEATURE = 'buildcraft:feature';

/**
 * Declares that a route needs a plan feature flag unlocked for the active org.
 * Enforced by FeatureGuard: a locked feature (or an inactive subscription) => 402.
 */
export const RequireFeature = (feature: string) => SetMetadata(REQUIRE_FEATURE, feature);
