import { joinCopy, signupFormCopy } from '../copy/join.ts';
import type { SignupErrorCode } from '../pages/api/signup.ts';

/**
 * Pure logic for the signup form island (E3-05), kept out of the DOM wiring so
 * it can be unit-tested directly. `import type` above is erased at build time,
 * so importing the route's closed-code type pulls no server code into the
 * browser bundle.
 */

export type SignupFieldName = 'email';

export const resendDelayMs = 60_000;

export interface SignupClientError {
  readonly field: SignupFieldName;
  readonly message: string;
}

export interface SignupFieldValues {
  readonly email: string;
}

/**
 * The inline validation the island runs before it sends a request. It blocks
 * only on empty required fields — exactly the states the server also rejects
 * with `invalid_input` (an empty email). It deliberately does **not** judge
 * email shape: that is the server's `invalid_email`.
 */
export function collectClientErrors(
  values: SignupFieldValues,
): SignupClientError[] {
  const errors: SignupClientError[] = [];

  if (values.email.trim() === '') {
    errors.push({ field: 'email', message: signupFormCopy.emailRequired });
  }

  return errors;
}

/**
 * Where each server error code is surfaced: on the email field when it is about
 * the address, otherwise at form level. Every code in the route's closed set has
 * an entry — a unit test reconciles this map against `signupErrorCatalogue`, so
 * a new code cannot be added without deciding where the island shows it.
 */
export const signupErrorField: Record<SignupErrorCode, 'email' | 'form'> = {
  blocked_domain: 'email',
  invalid_input: 'form',
  invalid_email: 'email',
  challenge_failed: 'form',
  rate_limited: 'form',
  unavailable: 'form',
  internal: 'form',
  csrf_failed: 'form',
  session_required: 'form',
};

/** The field a server error targets, defaulting to form level for anything unmapped. */
export function serverErrorField(code: string): 'email' | 'form' {
  return Object.prototype.hasOwnProperty.call(signupErrorField, code)
    ? signupErrorField[code as SignupErrorCode]
    : 'form';
}

interface TurnstileApi {
  render(
    element: HTMLElement,
    options: Record<string, unknown>,
  ): string | undefined;
  reset(widgetId?: string): void;
}

// Cloudflare's normal widget is a fixed 300px wide, the size the hero
// design draws. Where the form's content box is narrower (the form on a
// 320px screen), the compact widget renders instead, as on the task pages,
// so the check never overflows the page (E11.5-12). The slot itself is
// hidden while empty, so the form is measured.
const turnstileNormalWidth = 300;
const turnstileSizeFor = (container: HTMLElement): 'normal' | 'compact' => {
  const form = container.parentElement;
  if (form === null) return 'compact';
  const style = getComputedStyle(form);
  const contentWidth =
    form.clientWidth -
    Number.parseFloat(style.paddingInlineStart) -
    Number.parseFloat(style.paddingInlineEnd);
  return contentWidth < turnstileNormalWidth ? 'compact' : 'normal';
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

class VelskinsJoinBlock extends (typeof HTMLElement === 'undefined'
  ? (class {} as typeof HTMLElement)
  : HTMLElement) {
  #form: HTMLFormElement | null = null;
  #submit: HTMLButtonElement | null = null;
  #submitLabel: HTMLElement | null = null;
  #spinner: HTMLElement | null = null;
  #tokenInput: HTMLInputElement | null = null;
  #turnstileContainer: HTMLElement | null = null;
  #widgetId: string | undefined;
  #challengePromise: Promise<string> | null = null;
  #resolveChallenge: ((token: string) => void) | null = null;
  #rejectChallenge: ((error: Error) => void) | null = null;
  #inFlight = false;
  #dock: HTMLElement | null = null;
  #dockInput: HTMLInputElement | null = null;
  #dockResize: ResizeObserver | null = null;
  #dockStop: HTMLElement | null = null;
  // Focus is inside the bar: it stays open wherever the hero form is.
  #dockFocused = false;
  #entryPoint: 'hero' | 'dock' = 'hero';
  #signedUpEmail = '';
  #succeeded = false;
  // The visitor joined with the closing form, so the bar has nothing to ask.
  #joinedAtClose = false;
  // A bar submission's confirmation stays in the bar until it is closed.
  #dockConfirming = false;
  #resendTimer: number | undefined;
  #idleLabel = '';
  // True while the form and the success panel swap places (E11.5-11m).
  #resendWidget: HTMLElement | null = null;

  connectedCallback(): void {
    // The page's Join links and the sticky bar belong to the hero form.
    const joinLinks =
      this.dataset.variant === 'hero'
        ? [...document.querySelectorAll('[data-focus-signup]')]
        : [];
    joinLinks.forEach((link) => {
      link.addEventListener('click', () => {
        // Release the compact menu's scroll padding before the native
        // anchor scrolls to the hero.
        link
          .closest('.site-header')
          ?.querySelector<HTMLElement>('#site-mobile-menu')
          ?.hidePopover?.();

        // The native fragment jump can reset focus even with instant
        // scrolling (Firefox). Focus the field after the scroll ends.
        const focusFirst = (): void => {
          this.querySelector<HTMLElement>('[data-join-first]')?.focus({
            preventScroll: true,
          });
        };
        if (!('onscrollend' in window)) {
          requestAnimationFrame(focusFirst);
          return;
        }
        const control = this.querySelector<HTMLElement>('[data-join-first]');
        const join = document.getElementById('join');
        if (control === null || join === null) return;
        const controlInView = (): boolean => {
          const { top, bottom } = control.getBoundingClientRect();
          return top >= 0 && bottom <= window.innerHeight;
        };
        const waiting = new AbortController();
        const { signal } = waiting;
        // Allow a delayed scroll to start and keep listening while the
        // page moves. Drop the listeners if there is no further movement.
        const startWindow = getComputedStyle(document.documentElement)
          .getPropertyValue('--duration-enter')
          .trim();
        const startWindowMs =
          Number.parseFloat(startWindow) *
          (/(?<!m)s$/u.test(startWindow) ? 1000 : 1);
        let deadline = window.setTimeout(() => waiting.abort(), startWindowMs);
        const finish = (): void => {
          waiting.abort();
          window.clearTimeout(deadline);
          focusFirst();
        };

        // Listen before the anchor runs so an instant scroll is caught.
        // A queued event from earlier scrolling has no new movement.
        let lastY = window.scrollY;
        let scrolled = false;
        const markScrolled = (): void => {
          if (window.scrollY === lastY) return;
          lastY = window.scrollY;
          scrolled = true;
          window.clearTimeout(deadline);
          deadline = window.setTimeout(() => waiting.abort(), startWindowMs);
        };
        addEventListener('scroll', markScrolled, { passive: true, signal });
        addEventListener(
          'scrollend',
          () => {
            if (!scrolled || window.location.hash !== '#join') return;
            // Wheel input can end a separate scroll at an intermediate
            // position. Check the anchor's landing position, allowing for
            // pixel rounding. The field can sit below a short viewport.
            const offset = Number.parseFloat(
              getComputedStyle(document.documentElement).scrollPaddingTop,
            );
            if (Math.abs(join.getBoundingClientRect().top - offset) <= 1) {
              finish();
            }
          },
          { signal },
        );
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (signal.aborted || scrolled || !controlInView()) return;
            finish();
          });
        });
      });
    });

    this.querySelector('[data-resend-form]')?.addEventListener(
      'submit',
      this.#resend,
    );
    const form = this.querySelector<HTMLFormElement>(
      'form[action="/api/signup"]',
    );
    if (!(form instanceof HTMLFormElement)) {
      return;
    }
    this.#form = form;
    this.#submit = form.querySelector('[data-submit]');
    this.#submitLabel = form.querySelector('[data-submit-label]');
    this.#spinner = form.querySelector('[data-spinner]');
    this.#idleLabel = this.#submitLabel?.textContent?.trim() ?? '';
    this.#tokenInput = form.querySelector('input[name="turnstile_token"]');
    this.#turnstileContainer = form.querySelector('[data-turnstile-container]');
    this.#dock = this.querySelector('[data-dock]');
    this.#dockInput = this.querySelector('#signup-dock-email');
    this.#dockStop = this.querySelector('[data-dock-stop]');
    if (this.#dockStop !== null) this.#dockStop.tabIndex = 0;
    this.#dockStop?.addEventListener('focus', this.#enterDock);
    // With the island active, custom validation governs; native constraint
    // validation would otherwise pop its own UI before the submit handler
    // runs. With JavaScript disabled the server-rendered form remains visible
    // with the explicit enable-JavaScript notice.
    form.noValidate = true;

    form.addEventListener('submit', this.#onSubmit);
    this.#submit?.addEventListener('click', () => {
      if (!this.#inFlight) this.#entryPoint = 'hero';
    });
    this.querySelector('.signup-email')?.addEventListener(
      'input',
      this.#mirrorHero,
    );
    this.#dockInput?.addEventListener('input', this.#mirrorDock);
    this.#dockInput?.addEventListener('input', this.#startTurnstile, {
      once: true,
    });
    const dockSubmit = this.querySelector('[data-dock-submit]');
    dockSubmit?.addEventListener('mousedown', (event) =>
      event.preventDefault(),
    );
    dockSubmit?.addEventListener('click', this.#submitDock);
    this.querySelector('[data-dock-close]')?.addEventListener(
      'click',
      this.#closeDock,
    );
    window.addEventListener('scroll', this.#updateDock, { passive: true });
    document.addEventListener('velskins:join', this.#joinedElsewhere);
    window.addEventListener('resize', this.#updateDock);
    document.addEventListener('focusin', this.#protectFocus);
    document.addEventListener('focusin', this.#trackDockFocus);
    this.addEventListener('focusin', this.#endEntrance);
    this.#endEntrance();
    // The bar grows upward with an error and collapses on success, so the
    // reserved space follows its measured height while it shows.
    if (this.#dock !== null && 'ResizeObserver' in window) {
      this.#dockResize = new ResizeObserver(() => {
        if (this.#dock?.hidden === false) this.#reserveDock(true);
      });
      this.#dockResize.observe(this.#dock);
    }
    this.#updateDock();
    // A real visitor types their address first, so the invisible challenge is
    // already resolving by the time they submit. Rendering lazily (never on
    // page load) keeps the initial page free of any widget frame or shift.
    this.querySelector('.signup-email')?.addEventListener(
      'input',
      this.#startTurnstile,
      { once: true },
    );
  }

  disconnectedCallback(): void {
    this.#form?.removeEventListener('submit', this.#onSubmit);
    window.removeEventListener('scroll', this.#updateDock);
    document.removeEventListener('velskins:join', this.#joinedElsewhere);
    window.removeEventListener('resize', this.#updateDock);
    document.removeEventListener('focusin', this.#protectFocus);
    document.removeEventListener('focusin', this.#trackDockFocus);
    this.removeEventListener('focusin', this.#endEntrance);
    this.#dockResize?.disconnect();
    window.clearTimeout(this.#resendTimer);
    this.#reserveDock(false);
  }

  // Either form announces a successful e-mail step to the sticky bar.
  readonly #joinedElsewhere = (event: Event): void => {
    if (event.target === this || this.#dock === null) return;
    this.#joinedAtClose = (event as CustomEvent<boolean>).detail;
    this.#updateDock();
  };

  #announce(joined: boolean): void {
    this.dispatchEvent(
      new CustomEvent('velskins:join', { bubbles: true, detail: joined }),
    );
  }

  // Focus ends the entrance of each element it enters (motion.css), but
  // only while it stays: if focus leaves before the entrance would have
  // ended, the browser resumes it, and the card drops back to rise again.
  // Removing data-enter from each element focus enters makes the end stick.
  // Run once on connect too, for focus that arrived before the island did.
  readonly #endEntrance = (event?: Event): void => {
    const focused = event?.target ?? document.activeElement;
    let entering =
      focused instanceof Element && this.contains(focused)
        ? focused.closest('[data-enter]')
        : null;
    while (entering !== null && this.contains(entering)) {
      entering.removeAttribute('data-enter');
      entering = entering.parentElement?.closest('[data-enter]') ?? null;
    }
  };

  readonly #mirrorHero = (): void => {
    const hero = this.querySelector<HTMLInputElement>('.signup-email');
    if (hero !== null && this.#dockInput !== null)
      this.#dockInput.value = hero.value;
  };

  readonly #mirrorDock = (): void => {
    const hero = this.querySelector<HTMLInputElement>('.signup-email');
    if (hero !== null && this.#dockInput !== null)
      hero.value = this.#dockInput.value;
  };

  readonly #submitDock = (): void => {
    if (this.#inFlight || this.#form === null) return;
    this.#entryPoint = 'dock';
    this.#mirrorDock();
    this.#form.dispatchEvent(
      new SubmitEvent('submit', { bubbles: true, cancelable: true }),
    );
  };

  // The bar shows at small widths only (below 48rem), once the hero form
  // has left the viewport and while the closing signup (or, without one, the
  // footer) has not entered it. After a
  // signup only a bar submission's confirmation shows, by the same rules;
  // after a hero submission the bar stays hidden.
  readonly #updateDock = (): void => {
    if (this.#dock === null || this.#form === null) return;
    const small = !window.matchMedia('(min-width: 48rem)').matches;
    const hero = this.#form.hidden
      ? this.querySelector<HTMLElement>('[data-success]')
      : this.#form;
    const footer =
      document.querySelector('#join-close') ??
      document.querySelector('body > footer');
    const heroOut = (hero?.getBoundingClientRect().bottom ?? 0) <= 0;
    const footerIn =
      footer !== null &&
      footer.getBoundingClientRect().top < window.innerHeight;
    const open =
      (!this.#succeeded && !this.#joinedAtClose) || this.#dockConfirming;
    // Focus inside the bar keeps it open over the hero form, never over the
    // footer; a bar that hides holds no focus.
    const visible =
      small && open && !footerIn && (this.#dockFocused || heroOut);
    if (visible && this.#dock.hidden && !this.#succeeded) this.#mirrorHero();
    if (!visible) {
      this.#releaseDockFocus();
      this.#dockFocused = false;
      delete this.#dock.dataset.dockKeyboard;
    }
    this.#dock.hidden = !visible;
    this.#reserveDock(visible);
    // The keyboard stop exists wherever the bar may open, and leaves the
    // tab order while focus is inside the bar, so Tab moves on past it.
    if (this.#dockStop !== null)
      this.#dockStop.hidden = !(small && open && !this.#dockFocused);
  };

  // Reaching the keyboard stop opens the bar and moves focus into it: to
  // its first control coming from before it, to its last coming back from
  // after it. The bar is fixed, so nothing scrolls.
  readonly #enterDock = (event: FocusEvent): void => {
    const dock = this.#dock;
    const stop = this.#dockStop;
    if (dock === null || stop === null) return;
    const from = event.relatedTarget;
    const backward =
      from instanceof Node &&
      (stop.compareDocumentPosition(from) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
        0;
    this.#dockFocused = true;
    // Opened from the keyboard, the bar is at rest at once: focus never
    // lands on a control that is still sliding in (design rule 12).
    if (dock.hidden) dock.dataset.dockKeyboard = '';
    this.#updateDock();
    const controls = [
      ...dock.querySelectorAll<HTMLElement>('input, button'),
    ].filter(
      (control) =>
        control.closest('[hidden]') === null &&
        !(control as HTMLInputElement | HTMLButtonElement).disabled,
    );
    const target = backward ? controls.at(-1) : controls[0];
    if (target === undefined) {
      this.#dockFocused = false;
      this.#updateDock();
      return;
    }
    target.focus({ preventScroll: true });
  };

  // Focus that lands outside the bar (and off its stop) releases it to
  // the usual visibility rules. A control disabled in flight only blurs,
  // so the bar stays open through its own submission.
  readonly #trackDockFocus = (event: FocusEvent): void => {
    const target = event.target;
    if (!(target instanceof Node) || this.#dock === null) return;
    const inside = this.#dock.contains(target);
    if (inside === this.#dockFocused || target === this.#dockStop) return;
    this.#dockFocused = inside;
    this.#updateDock();
  };

  #reserveDock(visible: boolean): void {
    if (visible && this.#dock !== null) {
      document.documentElement.style.setProperty(
        '--signup-dock-height',
        `${this.#dock.getBoundingClientRect().height}px`,
      );
      document.documentElement.dataset.signupDock = 'visible';
    } else {
      document.documentElement.style.removeProperty('--signup-dock-height');
      delete document.documentElement.dataset.signupDock;
    }
  }

  readonly #closeDock = (): void => {
    this.#dockConfirming = false;
    this.#dockFocused = false;
    this.#releaseDockFocus();
    if (this.#dock !== null) this.#dock.hidden = true;
    this.#reserveDock(false);
  };

  // Focus inside the bar's confirmation would drop to the page when the bar
  // closes or hides, so it moves to the hero's confirmation, without
  // scrolling there.
  #releaseDockFocus(): void {
    if (
      !this.#succeeded ||
      this.#dock === null ||
      this.#dock.hidden ||
      !this.#dock.contains(document.activeElement)
    )
      return;
    this.querySelector<HTMLElement>('[data-success]')?.focus({
      preventScroll: true,
    });
  }

  // The page's scroll padding is the bar's height plus the clearance, so a
  // focused element lands clear of the bar. Where the browser has not
  // scrolled it there, this lifts it by the shortfall. Reading the padding
  // rather than the bar's box keeps the slide-in from skewing it. Only the
  // element that received focus is lifted, and only while it still holds
  // it: a control disabled in flight drops focus to the body, which
  // received no focus and so is never scrolled to: a bar submission is not
  // scrolled away.
  readonly #protectFocus = (event: FocusEvent): void => {
    const received = event.target;
    window.requestAnimationFrame(() => {
      const focused = document.activeElement;
      if (
        !(focused instanceof HTMLElement) ||
        focused !== received ||
        focused === this.#dockStop ||
        this.#dock?.hidden !== false ||
        this.#dock.contains(focused)
      )
        return;
      const padding = Number.parseFloat(
        getComputedStyle(document.documentElement).scrollPaddingBottom,
      );
      if (!Number.isFinite(padding)) return;
      const target = focused.getBoundingClientRect();
      const limit = window.innerHeight - padding;
      if (target.bottom > limit && target.top < window.innerHeight) {
        window.scrollBy(0, Math.ceil(target.bottom - limit));
      }
    });
  };

  readonly #startTurnstile = (): Promise<string> => {
    const existingToken = this.#tokenInput?.value ?? '';
    if (existingToken !== '') {
      return Promise.resolve(existingToken);
    }
    if (this.#challengePromise !== null) {
      return this.#challengePromise;
    }

    this.#challengePromise = new Promise<string>((resolve, reject) => {
      this.#resolveChallenge = resolve;
      this.#rejectChallenge = reject;
    });
    const challengePromise = this.#challengePromise;
    if (this.#widgetId !== undefined) {
      if (window.turnstile === undefined) this.#failChallenge();
      else window.turnstile.reset(this.#widgetId);
      return challengePromise;
    }
    const container = this.#turnstileContainer;
    const sitekey = this.dataset.sitekey;
    if (container === null || sitekey === undefined) {
      this.#failChallenge();
      return challengePromise;
    }

    let attempts = 0;
    const tryRender = (): void => {
      const turnstile = window.turnstile;
      if (turnstile !== undefined) {
        this.#widgetId = turnstile.render(container, {
          sitekey,
          'response-field': false,
          appearance: 'interaction-only',
          size: turnstileSizeFor(container),
          // The hidden widget still mounts a child, so the slot is marked
          // open only while Cloudflare shows it; the 12px gap under the
          // microline follows the mark (E11.5-11c).
          'before-interactive-callback': () => {
            container.toggleAttribute('data-open', true);
          },
          'after-interactive-callback': () => {
            container.toggleAttribute('data-open', false);
          },
          callback: (token: string) => {
            if (token !== '' && this.#tokenInput !== null) {
              this.#tokenInput.value = token;
              this.#resolveChallenge?.(token);
              this.#resolveChallenge = null;
              this.#rejectChallenge = null;
            }
          },
          'expired-callback': () => {
            this.#failChallenge();
          },
          'error-callback': () => {
            this.#failChallenge();
            return true;
          },
        });
        return;
      }
      attempts += 1;
      if (attempts <= 100) {
        window.setTimeout(tryRender, 50);
      } else {
        this.#failChallenge();
      }
    };
    tryRender();
    return challengePromise;
  };

  readonly #onSubmit = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    if (this.#inFlight || this.#form === null) {
      return;
    }

    // A notice describes the last attempt only, so every new submission
    // clears it, as it clears the field and bar errors (founder decision
    // 2026-11-07).
    this.#clearFormError();
    const values = {
      email: this.#fieldValue('.signup-email'),
    };
    const errors = collectClientErrors(values);
    this.#renderFieldErrors(errors);
    if (errors.length > 0) {
      if (this.#entryPoint === 'dock') this.#showDockError(errors[0]!.message);
      this.#focusField(errors[0]!.field);
      return;
    }
    this.#clearDockError();

    // Make sure the challenge is running even if the visitor never fired an
    // input event (e.g. autofill straight to submit).
    this.#setInFlight(true, signupFormCopy.challengePending);
    try {
      const token = await this.#startTurnstile();
      if (token === '' || this.#tokenInput?.value === '') {
        throw new Error('The security challenge returned no token.');
      }
      await this.#send();
    } catch {
      this.#showFormError(signupFormCopy.challengeUnavailable);
      this.#setInFlight(false);
      this.#signedUpEmail = '';
    }
  };

  async #send(): Promise<void> {
    if (this.#form === null) {
      return;
    }
    this.#setInFlight(true);
    try {
      const response = await fetch('/api/signup', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new FormData(this.#form),
      });
      const body: unknown = await response.json().catch(() => null);
      this.#handleResponse(body);
    } catch {
      this.#showFormError(this.#messageOf(null));
      this.#setInFlight(false);
      this.#signedUpEmail = '';
    }
  }

  #handleResponse(body: unknown): void {
    if (typeof body !== 'object' || body === null) {
      this.#showFormError(this.#messageOf(null));
      this.#setInFlight(false);
      return;
    }
    const record = body as Record<string, unknown>;

    const status = record.status;
    if (status === 'pending') {
      if (typeof record.maskedEmail !== 'string') {
        window.location.assign('/');
        return;
      }
      this.#signedUpEmail = record.maskedEmail;
      this.#showSuccess();
      return;
    }
    if (status === 'paused') {
      this.#showFormError(this.#messageOf(record.message));
      this.#setInFlight(false);
      this.#signedUpEmail = '';
      return;
    }

    const error = record.error;
    if (typeof error === 'object' && error !== null) {
      const details = error as Record<string, unknown>;
      const code = typeof details.code === 'string' ? details.code : '';
      const message =
        code === 'invalid_email' || code === 'blocked_domain'
          ? joinCopy.error['error-rejected']
          : this.#messageOf(details.message);
      if (serverErrorField(code) === 'email') {
        this.#showFieldError('email', message);
        this.#focusField('email');
      } else {
        this.#showFormError(message);
      }
      if (code === 'challenge_failed' && this.#widgetId !== undefined) {
        window.turnstile?.reset(this.#widgetId);
        this.#resetChallenge();
      }
      this.#setInFlight(false);
      this.#signedUpEmail = '';
      return;
    }

    this.#showFormError(this.#messageOf(null));
    this.#setInFlight(false);
    this.#signedUpEmail = '';
  }

  #messageOf(value: unknown): string {
    return typeof value === 'string' && value !== ''
      ? value
      : signupFormCopy.connection;
  }

  #fieldValue(selector: string): string {
    const control = this.querySelector(selector);
    return control instanceof HTMLInputElement ||
      control instanceof HTMLSelectElement
      ? control.value
      : '';
  }

  #setInFlight(
    inFlight: boolean,
    message: string = signupFormCopy.submitting,
  ): void {
    this.#inFlight = inFlight;
    if (this.#submit !== null) this.#submit.disabled = inFlight;
    const label = inFlight ? message : this.#idleLabel;
    this.#submitLabel = this.#setLabel(this.#submitLabel, label);
    // The spinner shows the wait, and stays while the Turnstile widget is
    // open, as the canvas draws state 08 (StatesDesktop, StatesPhone).
    if (this.#spinner !== null) this.#spinner.hidden = !inFlight;
    const dockSubmit =
      this.querySelector<HTMLButtonElement>('[data-dock-submit]');
    if (dockSubmit !== null) dockSubmit.disabled = inFlight;
    this.#setLabel(
      this.querySelector<HTMLElement>('[data-dock-submit-label]'),
      label,
    );
    // While in flight the bar's field and button each take a full row, so
    // the long in-flight label fits (ChangeLog "Sticky bar · submitting").
    this.querySelector('[data-dock-row]')?.toggleAttribute(
      'data-busy',
      inFlight,
    );
    const dockSpinner = this.querySelector<HTMLElement>('[data-dock-spinner]');
    if (dockSpinner !== null) dockSpinner.hidden = !inFlight;
    const status = this.querySelector<HTMLElement>('[data-form-status]');
    if (status !== null) {
      status.textContent = inFlight ? message : '';
      status.hidden = !inFlight;
    }
  }

  // Runs `then` once the CSS transitions now running on the element (and,
  // with `subtree`, inside it) have ended. With reduced motion none run, so
  // it runs at once, in the same task, exactly as before the motion.
  #whenSettled(element: Element, then: () => void, subtree = false): void {
    const running = element
      .getAnimations({ subtree })
      .filter((animation) => animation instanceof CSSTransition);
    if (running.length === 0) {
      then();
      return;
    }
    void Promise.allSettled(
      running.map((animation) => animation.finished),
    ).then(then);
  }

  // The in-flight label cross-fades as it changes (E11.5-11m): a fresh label
  // element fades in (CSS @starting-style), while the old text fades out as
  // the button's ::after, whose generated text is hidden from assistive
  // technology. So the button's text and accessible name are only ever the
  // current label. Returns the element now holding the label.
  #setLabel(label: HTMLElement | null, text: string): HTMLElement | null {
    if (label === null || label.textContent === text) return label;
    const button = label.closest('button');
    const fresh = label.cloneNode(false) as HTMLElement;
    fresh.textContent = text;
    fresh.toggleAttribute('data-label-entering', true);
    if (button !== null) {
      // Dropping the attribute and reading layout ends any earlier fade, so
      // the ::after starts again from the old label.
      button.removeAttribute('data-previous-label');
      void button.offsetWidth;
      button.setAttribute('data-previous-label', label.textContent ?? '');
    }
    label.replaceWith(fresh);
    this.#whenSettled(fresh, () => {
      fresh.removeAttribute('data-label-entering');
      if (button?.querySelector('[data-label-entering]') === null)
        button.removeAttribute('data-previous-label');
    });
    return fresh;
  }

  #failChallenge(): void {
    if (this.#tokenInput !== null) {
      this.#tokenInput.value = '';
    }
    this.#rejectChallenge?.(new Error('The security challenge failed.'));
    this.#resetChallenge();
  }

  #resetChallenge(): void {
    if (this.#tokenInput !== null) {
      this.#tokenInput.value = '';
    }
    this.#challengePromise = null;
    this.#resolveChallenge = null;
    this.#rejectChallenge = null;
  }

  #renderFieldErrors(errors: readonly SignupClientError[]): void {
    const errored = new Set(errors.map((entry) => entry.field));
    for (const field of ['email'] as const) {
      if (!errored.has(field)) {
        this.#clearFieldError(field);
      }
    }
    for (const error of errors) {
      this.#showFieldError(error.field, error.message);
    }
  }

  #showFieldError(field: SignupFieldName, message: string): void {
    const element = this.querySelector<HTMLElement>(
      `[data-error-for="${field}"]`,
    );
    if (element !== null) {
      this.#setMessage(element, message);
      element.hidden = false;
    }
    this.querySelector(`.signup-${field}`)?.setAttribute(
      'aria-invalid',
      'true',
    );
    if (this.#entryPoint === 'dock') this.#showDockError(message, true);
  }

  #clearFieldError(field: SignupFieldName): void {
    const element = this.querySelector<HTMLElement>(
      `[data-error-for="${field}"]`,
    );
    if (element !== null) {
      this.#setMessage(element, '');
      element.hidden = true;
    }
    this.querySelector(`.signup-${field}`)?.removeAttribute('aria-invalid');
  }

  // A message element holds its text in a [data-message] span beside its
  // decorative icon; one without that span holds the text itself.
  #setMessage(element: HTMLElement, message: string): void {
    (element.querySelector('[data-message]') ?? element).textContent = message;
  }

  #showFormError(message: string): void {
    const element = this.querySelector<HTMLElement>('[data-form-error]');
    if (element !== null) {
      this.#setMessage(element, message);
      element.hidden = false;
      if (this.#entryPoint === 'hero') element.focus();
    }
    if (this.#entryPoint === 'dock') this.#showDockError(message);
  }

  #clearFormError(): void {
    const element = this.querySelector<HTMLElement>('[data-form-error]');
    if (element !== null) {
      this.#setMessage(element, '');
      element.hidden = true;
    }
  }

  #focusField(field: SignupFieldName): void {
    (this.#entryPoint === 'dock'
      ? this.#dockInput
      : this.querySelector<HTMLElement>(`.signup-${field}`)
    )?.focus();
  }

  #showDockError(message: string, emailInvalid = false): void {
    const error = this.querySelector<HTMLElement>('[data-dock-error]');
    if (error !== null) {
      this.#setMessage(error, message);
      error.hidden = false;
    }
    if (emailInvalid) this.#dockInput?.setAttribute('aria-invalid', 'true');
    this.#reserveDock(!this.#dock?.hidden);
  }

  #clearDockError(): void {
    const error = this.querySelector<HTMLElement>('[data-dock-error]');
    if (error !== null) {
      this.#setMessage(error, '');
      error.hidden = true;
    }
    this.#dockInput?.removeAttribute('aria-invalid');
  }

  // Form to success (E11.5-11m): the form fades out over --duration-fast,
  // then the panel enters over --duration-base. The bar's confirmation and
  // focus are as before: focus moves to the panel the moment it appears, or
  // to the bar's Close. The submission stays in flight until the swap ends,
  // so nothing can be submitted again from the fading form.
  #showSuccess(): void {
    const success = this.querySelector<HTMLElement>('[data-success]');
    const address = this.querySelector<HTMLElement>('[data-address]');
    if (address !== null) {
      // A line break is preferred after the @, as the canvas draws it.
      const at = this.#signedUpEmail.lastIndexOf('@');
      address.replaceChildren(
        ...(at > 0
          ? [
              this.#signedUpEmail.slice(0, at + 1),
              document.createElement('wbr'),
              this.#signedUpEmail.slice(at + 1),
            ]
          : [this.#signedUpEmail]),
      );
    }
    const showConfirmation =
      this.#entryPoint === 'dock' && this.#dock?.hidden === false;
    this.#succeeded = true;
    this.#announce(true);
    this.#dockConfirming = showConfirmation;
    if (this.#dock !== null) {
      this.#dock.hidden = !showConfirmation;
      const entry = this.querySelector<HTMLElement>('[data-dock-entry]');
      const confirmation = this.querySelector<HTMLElement>(
        '[data-dock-confirmation]',
      );
      if (entry !== null) entry.hidden = true;
      if (confirmation !== null) confirmation.hidden = !showConfirmation;
      this.#reserveDock(showConfirmation);
    }
    if (showConfirmation)
      this.querySelector<HTMLElement>('[data-dock-close]')?.focus();

    const form = this.#form;
    const reveal = (): void => {
      if (form !== null) {
        form.removeAttribute('data-leaving');
        form.hidden = true;
      }
      // End the entrance before the confirmation panel receives focus.
      for (const element of this.querySelectorAll('[data-enter]')) {
        element.removeAttribute('data-enter');
      }
      const resendTemplate = this.querySelector<HTMLTemplateElement>(
        'template[data-resend-template]',
      );
      if (resendTemplate) {
        resendTemplate.replaceWith(resendTemplate.content.cloneNode(true));
        this.querySelector('[data-resend-form]')?.addEventListener(
          'submit',
          this.#resend,
        );
      }
      // The 60 seconds count from the moment the panel appears.
      window.clearTimeout(this.#resendTimer);
      this.#resendTimer = window.setTimeout(() => {
        const resend = this.querySelector<HTMLButtonElement>('[data-resend]');
        if (resend !== null) resend.hidden = false;
      }, resendDelayMs);
      if (success !== null) success.hidden = false;
      this.#setInFlight(false);
      if (!showConfirmation) success?.focus();
      this.#updateDock();
    };
    // Without both a form to fade and a panel to enter there is nothing to
    // sequence, so the swap ends at once and the submission never stays
    // in flight.
    if (form === null || success === null) {
      reveal();
      return;
    }
    form.toggleAttribute('data-leaving', true);
    this.#whenSettled(form, reveal);
  }

  readonly #resend = async (event: Event): Promise<void> => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!(form instanceof HTMLFormElement) || this.#inFlight) return;
    this.#tokenInput = form.querySelector('input[name="turnstile_token"]');
    this.#turnstileContainer = form.querySelector('[data-turnstile-container]');
    if (this.#resendWidget !== this.#turnstileContainer) {
      this.#widgetId = undefined;
      this.#resendWidget = this.#turnstileContainer;
    }
    const status = this.querySelector<HTMLElement>('[data-resend-status]');
    const resend = this.querySelector<HTMLButtonElement>('[data-resend]');
    if (resend !== null) resend.disabled = true;
    this.#resetChallenge();
    try {
      const token = await this.#startTurnstile();
      const body = new FormData(form);
      body.set('turnstile_token', token);
      const response = await fetch('/api/resend-verification', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body,
      });
      const result: unknown = await response.json().catch(() => null);
      if (status !== null) {
        const record =
          typeof result === 'object' && result !== null
            ? (result as Record<string, unknown>)
            : {};
        const error =
          typeof record.error === 'object' && record.error !== null
            ? (record.error as Record<string, unknown>)
            : {};
        this.#setMessage(
          status,
          this.#messageOf(record.message ?? error.message),
        );
        // Only the route's acknowledgement carries the check icon.
        status.toggleAttribute(
          'data-acknowledged',
          typeof record.message === 'string',
        );
        status.hidden = false;
      }
    } catch {
      if (status !== null) {
        this.#setMessage(status, this.#messageOf(null));
        status.toggleAttribute('data-acknowledged', false);
        status.hidden = false;
      }
    } finally {
      if (resend !== null) resend.disabled = false;
      this.#resetChallenge();
    }
  };
}

if (
  typeof customElements !== 'undefined' &&
  !customElements.get('velskins-join-block')
) {
  customElements.define('velskins-join-block', VelskinsJoinBlock);
}
