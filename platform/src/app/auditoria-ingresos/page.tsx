import { permanentRedirect } from 'next/navigation';
import { SPANISH_PRICING_URL } from '@/lib/order-offer';

export default function RevenueAuditPage() {
  permanentRedirect(SPANISH_PRICING_URL);
}
