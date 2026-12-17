import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { activeLanguages } from '../languages/runtime.ts';
import { localizedPriceCardLanguage } from '../seo.ts';

export async function serveLocalizedPriceCard(key: string | undefined) {
  const output = `images/og/${key}.png`;
  const language = localizedPriceCardLanguage(output);
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  if (language === null || !(await activeLanguages()).includes(language)) {
    return new Response(null, { status: 404, headers });
  }

  try {
    const image = await readFile(join('dist/server', output));
    headers.set('Content-Type', 'image/png');
    return new Response(new Uint8Array(image), { headers });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return new Response(null, { status: 404, headers });
  }
}
