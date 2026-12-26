import { z } from 'zod/mini';

export function comparisonPriceSchema(
  minPriceMinor: bigint,
  maxPriceMinor: bigint,
  configured: readonly bigint[],
) {
  return z
    .pipe(
      z.string().check(z.regex(/^\d+(?:\.\d{2})?$/u)),
      z.transform((value: string) => {
        const [euros, cents = '0'] = value.split('.');
        return BigInt(euros) * 100n + BigInt(cents);
      }),
    )
    .check(
      z.refine(
        (minor) =>
          minor >= minPriceMinor &&
          minor <= maxPriceMinor &&
          (minor % 100n === 0n || configured.includes(minor)),
      ),
    );
}

export function comparisonPriceParameter(minor: bigint): string {
  const euros = minor / 100n;
  const cents = minor % 100n;
  return cents === 0n
    ? String(euros)
    : `${euros}.${String(cents).padStart(2, '0')}`;
}

function applyMarket(result: HTMLElement, id: string) {
  const select = result.querySelector<HTMLSelectElement>(
    'select[name=competitor]',
  );
  const panel = result.querySelector('[data-market-panel]');
  const line = result.querySelector('[data-difference]');
  const market = [
    ...result.querySelectorAll<HTMLTemplateElement>('template[data-market]'),
  ].find((template) => template.dataset.market === id);
  if (!select || !panel || !line || !market) return;
  select.value = id;
  panel.replaceChildren(market.content.cloneNode(true));
  line.textContent = market.dataset.marketDifference ?? '';
}

export function registerComparison(): void {
  if (customElements.get('velskins-comparison')) return;
  customElements.define(
    'velskins-comparison',
    class extends HTMLElement {
      connectedCallback() {
        const form = this.querySelector<HTMLFormElement>(
          '[data-comparison-form]',
        );
        const field = form?.querySelector<HTMLInputElement>('[name=price]');
        const shown = form?.querySelector<HTMLInputElement>('[name=shown]');
        const error = form?.querySelector<HTMLElement>('[data-price-error]');
        const output = form?.querySelector<HTMLElement>(
          '[data-comparison-output]',
        );
        if (!form || !field || !shown || !error || !output) return;
        const presets = [
          ...this.querySelectorAll<HTMLButtonElement>('button[name=price]'),
        ];
        const schema = comparisonPriceSchema(
          BigInt(field.dataset.min ?? ''),
          BigInt(field.dataset.max ?? ''),
          field.dataset.configured?.split(',').map(BigInt) ?? [],
        );
        const presetResults = [
          ...this.querySelectorAll<HTMLTemplateElement>(
            'template[data-preset]',
          ),
        ];
        const currentMarket = () =>
          output.querySelector<HTMLSelectElement>('select[name=competitor]')
            ?.value ?? '';
        const setError = (invalid: boolean) => {
          field.setAttribute('aria-invalid', String(invalid));
          error.hidden = !invalid;
          if (invalid) field.setAttribute('aria-describedby', error.id);
          else field.removeAttribute('aria-describedby');
        };
        const display = (result: HTMLElement, price: string) => {
          applyMarket(result, currentMarket());
          output.replaceChildren(result);
          shown.value = price;
          field.value = price;
          for (const preset of presets) {
            preset.setAttribute('aria-pressed', String(preset.value === price));
          }
        };

        this.addEventListener('change', (event) => {
          if (
            !(event.target instanceof HTMLSelectElement) ||
            event.target.name !== 'competitor'
          )
            return;
          const result = output.querySelector<HTMLElement>(
            '[data-comparison-result]',
          );
          if (result) applyMarket(result, event.target.value);
        });

        this.addEventListener('submit', (event) => {
          if (
            !(event instanceof SubmitEvent) ||
            !(event.target instanceof HTMLFormElement)
          )
            return;
          const submitted = event.submitter;
          const value =
            submitted instanceof HTMLButtonElement && submitted.name === 'price'
              ? submitted.value
              : field.value;
          const price = schema.safeParse(value);
          setError(!price.success);
          if (!price.success) {
            event.preventDefault();
            field.focus();
            return;
          }

          const parameter = comparisonPriceParameter(price.data);
          const preset = presetResults.find(
            ({ dataset }) => dataset.preset === parameter,
          );
          const result = preset?.content.querySelector<HTMLElement>(
            '[data-comparison-result]',
          );
          if (result) {
            event.preventDefault();
            display(result.cloneNode(true) as HTMLElement, parameter);
            return;
          }
          // A custom price submits the native form for an engine render.
        });
      }
    },
  );
}
