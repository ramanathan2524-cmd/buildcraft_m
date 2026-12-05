import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { PoAcknowledgeDto } from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

/**
 * Unauthenticated vendor-portal endpoints for a supplier holding a share link.
 * Every route is @Public() (skips the auth/tenant/permission chain) with no
 * @RequirePermission — the opaque token is the only credential. The service
 * resolves it (SECURITY DEFINER) and operates with org context only, returning
 * a safe, whitelisted projection, so a token reveals exactly one PO.
 */
@Controller('public/purchase-orders')
export class PublicPoController {
  constructor(private readonly inventory: InventoryService) {}

  @Public()
  @Get(':token')
  async view(@Param('token') token: string) {
    return { data: await this.inventory.publicPoView(token) };
  }

  @Public()
  @Post(':token/acknowledge')
  async acknowledge(@Param('token') token: string, @Body() dto: PoAcknowledgeDto) {
    return { data: await this.inventory.publicPoAcknowledge(token, dto) };
  }
}

/** Unauthenticated vendor-wide portal: one link lists all of a vendor's POs. */
@Controller('public/vendors')
export class PublicVendorController {
  constructor(private readonly inventory: InventoryService) {}

  @Public()
  @Get(':token')
  async view(@Param('token') token: string) {
    return { data: await this.inventory.publicVendorView(token) };
  }

  // Drill into one of this vendor's POs for the full order (line items).
  @Public()
  @Get(':token/purchase-orders/:poId')
  async viewPo(@Param('token') token: string, @Param('poId') poId: string) {
    return { data: await this.inventory.publicVendorPoView(token, poId) };
  }
}
