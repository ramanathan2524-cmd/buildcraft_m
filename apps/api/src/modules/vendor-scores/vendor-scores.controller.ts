import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { Trim } from '../../common/validation/text';
import { VendorScoresService } from './vendor-scores.service';

export class RateVendorDto {
  @IsInt() @Min(1) @Max(5) quality!: number;
  @IsInt() @Min(1) @Max(5) timing!: number;
  @IsInt() @Min(1) @Max(5) price!: number;
  @IsInt() @Min(1) @Max(5) service!: number;
  @IsOptional() @Trim() @IsString() @MaxLength(1000) note?: string | null;
}

@Controller('vendor-scores')
export class VendorScoresController {
  constructor(private readonly scores: VendorScoresService) {}

  @Get() @RequirePermission('po:read')
  async list(@CurrentContext() ctx: RequestContext) { return { data: await this.scores.list(ctx) }; }

  @Get(':vendorId/ratings') @RequirePermission('po:read')
  async ratings(@CurrentContext() ctx: RequestContext, @Param('vendorId') id: string) { return { data: await this.scores.ratings(ctx, id) }; }

  // Whoever receives the goods knows how the vendor did.
  @Post(':vendorId/ratings') @RequirePermission('grn:create')
  async rate(@CurrentContext() ctx: RequestContext, @Param('vendorId') id: string, @Body() dto: RateVendorDto) { return { data: await this.scores.rate(ctx, id, dto) }; }

  /** People can take back only their own rating. */
  @Delete('ratings/:id') @RequirePermission('grn:create')
  async remove(@CurrentContext() ctx: RequestContext, @Param('id') id: string) { return { data: await this.scores.remove(ctx, id) }; }
}
