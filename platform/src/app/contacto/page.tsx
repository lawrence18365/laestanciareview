import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import { orderOffer } from '@/lib/order-offer';
import ContactoForm from './ContactoForm';

type ContactoPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({ searchParams }: ContactoPageProps): Promise<Metadata> {
  const { language } = await searchParams;
  const isEnglish = first(language) === 'en';
  const { title, price: description } = orderOffer[isEnglish ? 'en' : 'es'];

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      locale: isEnglish ? 'en_US' : 'es_MX',
      type: 'website',
      siteName: 'RateTap',
    },
  };
}

export default async function ContactoPage({ searchParams }: ContactoPageProps) {
  const params = await searchParams;
  if (params.pilot !== undefined || (params.offer !== undefined && params.offer !== 'paid_checkout')) {
    const clean = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (key === 'pilot' || key === 'offer' || value === undefined) continue;
      for (const item of Array.isArray(value) ? value : [value]) clean.append(key, item);
    }
    clean.set('offer', 'paid_checkout');
    permanentRedirect(`/contacto?${clean}`);
  }

  return <ContactoForm language={first(params.language) === 'en' ? 'en' : 'es'} />;
}
