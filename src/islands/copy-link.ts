/**
 * The CopyLink island (ADR-004, design spec §6): a copy button beside the
 * member's own referral link. The read-only field it wraps is the fallback
 * without JavaScript, so the button shows only once this script runs.
 *
 * States: idle, copied (announced, back to idle after `--copy-confirm-hold`)
 * and failed (the link is selected and the visitor is told to copy it).
 */
export type CopyLinkState = 'idle' | 'copied' | 'failed';

export const copyLinkElementName = 'velskins-copy-link';

/** A duration token in milliseconds, read from the root's tokens. */
export function durationTokenMs(value: string): number {
  const trimmed = value.trim();
  const amount =
    Number.parseFloat(trimmed) * (/(?<!m)s$/u.test(trimmed) ? 1_000 : 1);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

export function registerCopyLink(): void {
  if (customElements.get(copyLinkElementName)) return;

  class CopyLink extends HTMLElement {
    #timer: ReturnType<typeof setTimeout> | undefined;

    connectedCallback(): void {
      const field = this.querySelector<HTMLInputElement>('input');
      const action = this.querySelector<HTMLElement>('[data-copy-link-action]');
      const button = this.querySelector<HTMLButtonElement>(
        '[data-copy-link-button]',
      );
      const status = this.querySelector<HTMLElement>('[data-copy-link-status]');
      if (!field || !action || !button || !status) return;
      if (this.dataset.copyState !== undefined) return;

      this.dataset.copyState = 'idle';
      action.hidden = false;
      button.addEventListener('click', () => {
        void this.#copy(field, status);
      });
    }

    disconnectedCallback(): void {
      clearTimeout(this.#timer);
    }

    #setState(state: CopyLinkState, status: HTMLElement, text: string): void {
      this.dataset.copyState = state;
      status.textContent = text;
    }

    async #copy(field: HTMLInputElement, status: HTMLElement): Promise<void> {
      clearTimeout(this.#timer);
      this.#setState('idle', status, '');
      try {
        // An insecure context has no clipboard: the call throws and the
        // failed state takes over.
        await navigator.clipboard.writeText(field.value);
        this.#setState('copied', status, this.dataset.copied ?? '');
        const hold = durationTokenMs(
          getComputedStyle(document.documentElement).getPropertyValue(
            '--copy-confirm-hold',
          ),
        );
        this.#timer = setTimeout(() => {
          this.#setState('idle', status, '');
        }, hold);
      } catch {
        this.#setState('failed', status, this.dataset.copyFailed ?? '');
        field.focus();
        field.select();
      }
    }
  }

  customElements.define(copyLinkElementName, CopyLink);
}
