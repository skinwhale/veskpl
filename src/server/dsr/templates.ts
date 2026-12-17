import { emailTemplates } from '../email/template-copy.ts';
import { renderEmailDocument } from '../email/template-layout.ts';
import type { TemplateRenderer } from '../email/service.ts';
export function dsrRenderers(
  baseUrl: string,
  sendingDomain: string,
): ReadonlyMap<string, TemplateRenderer> {
  return new Map(
    (['export', 'delete'] as const).map((operation) => [
      `dsr_${operation}`,
      {
        kind: 'transactional' as const,
        async render(input: Parameters<TemplateRenderer['render']>[0]) {
          if (typeof input.payload.token_id !== 'string')
            throw new Error('dsr_token_missing');
          const copy = emailTemplates[`dsr_${operation}`](input.language);
          const url = new URL('/dsr', baseUrl);
          url.searchParams.set('operation', operation);
          url.searchParams.set('t', await input.token(input.payload.token_id));
          return renderEmailDocument({
            from: `hello@${sendingDomain}`,
            to: input.email,
            unsubscribePageUrl: input.unsubscribePageUrl,
            language: input.language,
            document: {
              subject: copy.subject,
              preheader: copy.preheader,
              paragraphs: [copy.body],
              links: [{ label: copy.button, url: url.toString() }],
            },
          });
        },
      },
    ]),
  );
}
