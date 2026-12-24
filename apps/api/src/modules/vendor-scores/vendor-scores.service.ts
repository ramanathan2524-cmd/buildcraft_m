import { Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { tenantOf, writeAudit, type Ctx } from '../../common/db/tenant-helpers';
import { DbService } from '../../db/db.service';

/** How each vendor has done, from orders, deliveries, quotations and the team's ratings. */
@Injectable()
export class VendorScoresService {
  constructor(private readonly db: DbService) {}

  private async all(client: PoolClient) {
    return (await client.query(`
      with orders as (
        select vendor_id, count(*)::int as orders, sum(total)::float8 as ordered_value, max(issued_at) as last_order
          from purchase_orders where status in ('issued','received') and vendor_id is not null group by vendor_id
      ), delivered as (
        select o.vendor_id, avg(least(i.received_qty / i.quantity, 1))::float8 * 100 as received_pct
          from purchase_orders o join purchase_order_items i on i.po_id = o.id where o.status in ('issued','received') group by o.vendor_id
      ), speed as (
        select o.vendor_id, avg(extract(epoch from g.first_at - o.issued_at) / 86400)::float8 as first_delivery_days
          from purchase_orders o join (select po_id, min(created_at) as first_at from goods_receipts group by po_id) g on g.po_id = o.id
         where o.issued_at is not null group by o.vendor_id
      ), invited as (
        select rv.vendor_id, count(*)::int as invited, count(*) filter (where rv.status = 'quoted')::int as quoted,
               count(*) filter (where q.vendor_id = rv.vendor_id)::int as won
          from rfq_vendors rv join rfqs r on r.id = rv.rfq_id left join quotations q on q.id = r.awarded_quote_id
         where r.status in ('sent','awarded') group by rv.vendor_id
      ), complete as ( -- only quotations that price every item can be compared
        select q.id, q.rfq_id, q.vendor_id, q.total from quotations q
         where q.status = 'submitted' and q.total > 0
           and (select count(*) from quotation_items x where x.quotation_id = q.id) = (select count(*) from rfq_items y where y.rfq_id = q.rfq_id)
      ), pricing as (
        select vendor_id, avg((total / low - 1) * 100)::float8 as above_lowest_pct, count(*)::int as compared from (
          select vendor_id, total, min(total) over w as low, count(*) over w as n from complete window w as (partition by rfq_id)) c
         where n > 1 group by vendor_id
      ), rated as (
        select vendor_id, count(*)::int as ratings, avg(quality)::float8 as quality, avg(timing)::float8 as timing, avg(price)::float8 as price,
               avg(service)::float8 as service, avg((quality + timing + price + service) / 4.0)::float8 as rating
          from vendor_ratings group by vendor_id
      )
      select v.id, v.name, v.phone, v.contact_email, v.status,
             coalesce(o.orders, 0) as orders, coalesce(o.ordered_value, 0) as ordered_value, o.last_order, d.received_pct, s.first_delivery_days,
             coalesce(i.invited, 0) as invited, coalesce(i.quoted, 0) as quoted, coalesce(i.won, 0) as won, p.above_lowest_pct, coalesce(p.compared, 0) as compared,
             coalesce(r.ratings, 0) as ratings, r.rating, r.quality, r.timing, r.price, r.service
        from vendors v left join orders o on o.vendor_id = v.id left join delivered d on d.vendor_id = v.id left join speed s on s.vendor_id = v.id
        left join invited i on i.vendor_id = v.id left join pricing p on p.vendor_id = v.id left join rated r on r.vendor_id = v.id
       order by r.rating desc nulls last, o.ordered_value desc nulls last, v.name limit 1000`)).rows;
  }

  list(ctx: Ctx) {
    return this.db.withTenant(tenantOf(ctx), (client) => this.all(client));
  }

  ratings(ctx: Ctx, vendorId: string) {
    return this.db.withTenant(tenantOf(ctx), async (client) => (await client.query(
      `select r.id, r.quality, r.timing, r.price, r.service, r.note, r.created_at, u.display_name as by_name, r.created_by = current_user_id() as mine
         from vendor_ratings r left join app_users u on u.id = r.created_by where r.vendor_id = $1 order by r.created_at desc limit 100`, [vendorId])).rows);
  }

  async rate(ctx: Ctx, vendorId: string, dto: { quality: number; timing: number; price: number; service: number; note?: string | null }) {
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      if (!(await client.query('select 1 from vendors where id = $1', [vendorId])).rows.length) throw new NotFoundException('Vendor not found');
      const { id } = (await client.query(
        `insert into vendor_ratings (org_id, vendor_id, quality, timing, price, service, note, created_by)
           values (current_org_id(), $1, $2, $3, $4, $5, $6, current_user_id()) returning id`,
        [vendorId, dto.quality, dto.timing, dto.price, dto.service, dto.note || null])).rows[0] as { id: string };
      await writeAudit(client, 'vendor.rated', 'vendor_rating', id, { vendorId });
      return this.all(client);
    });
  }

  async remove(ctx: Ctx, id: string) {
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      const res = await client.query('delete from vendor_ratings where id = $1 and created_by = current_user_id()', [id]);
      if (!res.rowCount) throw new NotFoundException('Rating not found, or it is not yours');
      await writeAudit(client, 'vendor.rating_removed', 'vendor_rating', id);
      return this.all(client);
    });
  }
}
