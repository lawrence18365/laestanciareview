/**
 * Read-only monthly per-unit export for Grupo Estancia (JC's direction meeting).
 * Month boundaries are Mexico City time (UTC-6, all 12 units).
 *
 * Usage: cd platform && npx tsx scripts/monthly-unit-report.ts 2026-10 [out.csv]
 */
import { config } from 'dotenv';
config({ path: '.env.local' });
import { writeFileSync } from 'node:fs';
import { Pool, neonConfig } from '@neondatabase/serverless';
import ws from 'ws';
neonConfig.webSocketConstructor = ws;

const TZ = 'America/Mexico_City';
const month = process.argv[2] ?? '';
if (!/^\d{4}-\d{2}$/.test(month)) {
  console.error('usage: monthly-unit-report.ts YYYY-MM [out.csv]');
  process.exit(1);
}
const out = process.argv[3] ?? `monthly-unit-report-${month}.csv`;

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  // Start/end of the month as local Mexico City midnights.
  const bounds = await pool.query(
    `SELECT ($1 || '-01')::timestamp AT TIME ZONE $2 AS start_ts,
            (($1 || '-01')::date + interval '1 month')::timestamp AT TIME ZONE $2 AS end_ts`,
    [month, TZ],
  );
  const { start_ts, end_ts } = bounds.rows[0];

  const units = await pool.query(
    `SELECT id, name, slug, group_key FROM restaurants
      WHERE NOT is_owner AND NOT is_regional AND group_key = 'grupo-estancia'
      ORDER BY name`,
  );
  console.log(`window ${start_ts.toISOString()} → ${end_ts.toISOString()} (${TZ}); units=${units.rows.length}`);

  const rows = await pool.query(
    `WITH u AS (
       SELECT id, name, slug FROM restaurants
        WHERE NOT is_owner AND NOT is_regional AND group_key = 'grupo-estancia'
     ),
     m AS (
       SELECT rv.restaurant_id,
              COUNT(*)::int AS captured_month,
              SUM(CASE WHEN NOT rv.sent_to_google THEN 1 ELSE 0 END)::int AS private_month,
              SUM(CASE WHEN NOT rv.sent_to_google AND length(trim(coalesce(rv.feedback,'')))>0 THEN 1 ELSE 0 END)::int AS private_with_text_month,
              SUM(CASE WHEN rv.rating <= 3 THEN 1 ELSE 0 END)::int AS low_star_month,
              COUNT(DISTINCT rv.staff_id)::int AS active_waiters,
              SUM(CASE WHEN rv.staff_id IS NULL THEN 1 ELSE 0 END)::int AS unattributed_month
         FROM reviews rv
        WHERE rv.created_at >= $1 AND rv.created_at < $2
        GROUP BY rv.restaurant_id
     ),
     c AS (
       SELECT restaurant_id, COUNT(*)::int AS cumulative_captured
         FROM reviews WHERE created_at < $2 GROUP BY restaurant_id
     ),
     s AS (
       SELECT restaurant_id,
              SUM(CASE WHEN active AND created_at < $2 THEN 1 ELSE 0 END)::int AS waiters_registered
         FROM staff GROUP BY restaurant_id
     ),
     r0 AS (
       SELECT DISTINCT ON (restaurant_id) restaurant_id, rating, review_count, captured_at
         FROM google_rating_snapshots WHERE captured_at < $1
        ORDER BY restaurant_id, captured_at DESC
     ),
     r1 AS (
       SELECT DISTINCT ON (restaurant_id) restaurant_id, rating, review_count, captured_at
         FROM google_rating_snapshots WHERE captured_at < $2
        ORDER BY restaurant_id, captured_at DESC
     )
     SELECT u.name AS unit,
            coalesce(m.captured_month,0) AS reviews_captured_month,
            r0.rating AS google_rating_start, (r0.captured_at AT TIME ZONE '${TZ}')::date AS rating_start_snapshot_date,
            r1.rating AS google_rating_end,   (r1.captured_at AT TIME ZONE '${TZ}')::date AS rating_end_snapshot_date,
            r0.review_count AS google_review_count_start, r1.review_count AS google_review_count_end,
            coalesce(c.cumulative_captured,0) AS cumulative_captured_by_ratetap,
            coalesce(m.private_month,0) AS private_feedback_month,
            coalesce(m.private_with_text_month,0) AS private_feedback_with_text_month,
            coalesce(m.low_star_month,0) AS low_star_1to3_month,
            coalesce(m.active_waiters,0) AS active_waiters,
            coalesce(s.waiters_registered,0) AS waiters_registered,
            coalesce(m.unattributed_month,0) AS taps_without_waiter_month
       FROM u
       LEFT JOIN m ON m.restaurant_id=u.id
       LEFT JOIN c ON c.restaurant_id=u.id
       LEFT JOIN s ON s.restaurant_id=u.id
       LEFT JOIN r0 ON r0.restaurant_id=u.id
       LEFT JOIN r1 ON r1.restaurant_id=u.id
      ORDER BY reviews_captured_month DESC`,
    [start_ts, end_ts],
  );
  console.table(rows.rows);

  const cols = Object.keys(rows.rows[0] ?? {});
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const sum = (k: string) => rows.rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const total: Record<string, unknown> = { unit: 'TOTAL (12 units)' };
  for (const k of ['reviews_captured_month', 'cumulative_captured_by_ratetap', 'private_feedback_month',
    'private_feedback_with_text_month', 'low_star_1to3_month', 'active_waiters', 'waiters_registered',
    'taps_without_waiter_month']) total[k] = sum(k);
  const lines = [cols.join(','), ...rows.rows.map((r) => cols.map((k) => esc(r[k])).join(',')),
    cols.map((k) => esc(total[k])).join(',')];
  writeFileSync(out, lines.join('\n') + '\n');
  console.log(`wrote ${out}`);

  // Reconciliation diagnostics: how the group total moves under each filter.
  const diag = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM reviews rv JOIN restaurants r ON r.id=rv.restaurant_id
         WHERE NOT r.is_owner AND NOT r.is_regional AND r.group_key='grupo-estancia' AND rv.created_at < $1)::int AS group_12_through_month_end,
       (SELECT COUNT(*) FROM reviews rv JOIN restaurants r ON r.id=rv.restaurant_id
         WHERE NOT r.is_owner AND NOT r.is_regional AND r.group_key='grupo-estancia')::int AS group_12_all_time_now,
       (SELECT COUNT(*) FROM reviews)::int AS all_restaurants_all_time_now,
       (SELECT COUNT(*) FROM reviews rv JOIN restaurants r ON r.id=rv.restaurant_id
         WHERE NOT r.is_owner AND NOT r.is_regional AND r.group_key='grupo-estancia'
           AND rv.created_at < ('2026-08-20'::timestamp AT TIME ZONE '${TZ}'))::int AS group_12_through_aug19_mx,
       (SELECT COUNT(*) FROM reviews rv JOIN restaurants r ON r.id=rv.restaurant_id
         WHERE NOT r.is_owner AND NOT r.is_regional AND r.group_key='grupo-estancia'
           AND rv.created_at < '2026-08-20'::timestamptz)::int AS group_12_through_aug19_utc`,
    [end_ts],
  );
  console.log('=== RECONCILIATION ===');
  console.table(diag.rows);
  // First day on which the group cumulative crossed 23,904.
  const cross = await pool.query(
    `SELECT d, cum FROM (
       SELECT (rv.created_at AT TIME ZONE '${TZ}')::date AS d,
              SUM(COUNT(*)) OVER (ORDER BY (rv.created_at AT TIME ZONE '${TZ}')::date)::int AS cum
         FROM reviews rv JOIN restaurants r ON r.id=rv.restaurant_id
        WHERE NOT r.is_owner AND NOT r.is_regional AND r.group_key='grupo-estancia'
        GROUP BY 1) x
      WHERE d BETWEEN '2026-08-17' AND '2026-08-24' ORDER BY d`,
  );
  console.log('=== GROUP CUMULATIVE BY DAY (MX), Aug 17–24 ===');
  console.table(cross.rows);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
