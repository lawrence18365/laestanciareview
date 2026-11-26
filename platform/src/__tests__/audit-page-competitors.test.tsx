import { describe, expect, it, vi } from 'vitest';
import { permanentRedirect } from 'next/navigation';
import AuditPage from '@/app/audit/[placeId]/page';
import RevenueAuditPage from '@/app/auditoria-ingresos/page';

vi.mock('next/navigation', () => ({ permanentRedirect: vi.fn() }));

describe('retired audit pages', () => {
  it.each([AuditPage, RevenueAuditPage])('%s redirects to Spanish pricing', (page) => {
    page();
    expect(permanentRedirect).toHaveBeenCalledWith('https://ratetapmx.com/es/#pricing');
  });
});
