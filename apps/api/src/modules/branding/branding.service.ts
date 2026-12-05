import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service';
import { UpdateBrandingDto } from './dto/branding.dto';
import {
  BrandingRow,
  DEFAULT_BRAND_COLOR,
  normalizeHexColor,
  readableTextColor,
} from './branding.util';

export interface BrandingView {
  displayName: string | null;
  /** The raw stored colour (null = the org is using the default). */
  brandColor: string | null;
  supportEmail: string | null;
  supportUrl: string | null;
  /** The colour actually applied on client pages (stored, or the default). */
  effectiveColor: string;
  /** A legible foreground for `effectiveColor`. */
  textColor: '#000000' | '#ffffff';
}

interface Ctx {
  orgId: string | null;
  userId: string;
}

const COLS = 'display_name, brand_color, support_email, support_url';
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

@Injectable()
export class BrandingService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private toView(row: BrandingRow | undefined): BrandingView {
    const effectiveColor = normalizeHexColor(row?.brand_color) ?? DEFAULT_BRAND_COLOR;
    return {
      displayName: row?.display_name ?? null,
      brandColor: row?.brand_color ?? null,
      supportEmail: row?.support_email ?? null,
      supportUrl: row?.support_url ?? null,
      effectiveColor,
      textColor: readableTextColor(effectiveColor),
    };
  }

  async get(ctx: Ctx): Promise<BrandingView> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (await client.query(`select ${COLS} from org_branding limit 1`)).rows[0] as BrandingRow | undefined;
      return this.toView(row);
    });
  }

  async update(ctx: Ctx, dto: UpdateBrandingDto): Promise<BrandingView> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select ${COLS} from org_branding limit 1`)).rows[0] as BrandingRow | undefined;

      // undefined ⇒ keep current; '' / whitespace ⇒ clear (null); else validate.
      const displayName = this.resolveText(dto.displayName, cur?.display_name ?? null);
      const brandColor = this.resolveColor(dto.brandColor, cur?.brand_color ?? null);
      const supportEmail = this.resolveEmail(dto.supportEmail, cur?.support_email ?? null);
      const supportUrl = this.resolveUrl(dto.supportUrl, cur?.support_url ?? null);

      const next = (
        await client.query(
          `insert into org_branding (org_id, display_name, brand_color, support_email, support_url, updated_by)
             values (current_org_id(), $1, $2, $3, $4, current_user_id())
           on conflict (org_id) do update set
             display_name = excluded.display_name,
             brand_color = excluded.brand_color,
             support_email = excluded.support_email,
             support_url = excluded.support_url,
             updated_by = current_user_id(),
             version = org_branding.version + 1
           returning ${COLS}`,
          [displayName, brandColor, supportEmail, supportUrl],
        )
      ).rows[0] as BrandingRow;

      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'branding.configure', 'organization', current_org_id(), $1::jsonb)`,
        [JSON.stringify({ displayName, brandColor, supportEmail, supportUrl })],
      );
      return this.toView(next);
    });
  }

  private resolveText(input: string | undefined, current: string | null): string | null {
    if (input === undefined) return current;
    const v = input.trim();
    return v === '' ? null : v;
  }

  private resolveColor(input: string | undefined, current: string | null): string | null {
    if (input === undefined) return current;
    if (input.trim() === '') return null;
    const norm = normalizeHexColor(input);
    if (!norm) throw new BadRequestException('brandColor must be a hex colour like #1f5fa8');
    return norm;
  }

  private resolveEmail(input: string | undefined, current: string | null): string | null {
    if (input === undefined) return current;
    const v = input.trim();
    if (v === '') return null;
    if (!EMAIL_RE.test(v)) throw new BadRequestException('supportEmail is not a valid email address');
    return v;
  }

  private resolveUrl(input: string | undefined, current: string | null): string | null {
    if (input === undefined) return current;
    const v = input.trim();
    if (v === '') return null;
    if (!/^https?:\/\/\S+$/i.test(v)) throw new BadRequestException('supportUrl must start with http:// or https://');
    return v;
  }
}
