import type { APIRoute } from 'astro';
import { serveLocalizedPriceCard } from '../../../server/prices/social-card.ts';

export const GET: APIRoute = ({ params }) =>
  serveLocalizedPriceCard(params.key);
