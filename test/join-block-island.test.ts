import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import {
  FakeCSSTransition,
  type FakeElement,
  type FakeHTMLButtonElement,
  type FakeHTMLInputElement,
  answerFetch,
  clock,
  documentStyle,
  fakeDocument,
  fakeWindow,
  fetchCalls,
  h,
  installIslandDom,
  resetIslandDom,
  settle,
} from './helpers/island-dom.ts';

/*
 * The JoinBlock island's element (src/islands/join-block.ts) driven under
 * Node against hand-written DOM stand-ins (test/helpers/island-dom.ts). The
 * rendered behaviour is proven in browsers by test/join-block.test.mjs and
 * the signup suites; these cases run the same class's paths one by one and
 * check what a visitor would see: message text from the copy layer, hidden
 * and disabled flags, focus, and the request sent.
 */

installIslandDom();
const { joinCopy, signupFormCopy } = await import('../src/copy/join.ts');
const { resendDelayMs } = await import('../src/islands/join-block.ts');
const JoinBlock = (
  globalThis as unknown as {
    customElements: { get(name: string): (new () => FakeElement) | undefined };
  }
).customElements.get('velskins-join-block');
assert.ok(JoinBlock, 'the island registers velskins-join-block');

type TurnstileOptions = {
  sitekey: string;
  size: string;
  callback(token: string): void;
  'expired-callback'(): void;
  'error-callback'(): boolean;
  'before-interactive-callback'(): void;
  'after-interactive-callback'(): void;
};

type FakeTurnstile = {
  renders: Array<{ container: FakeElement; options: TurnstileOptions }>;
  resets: Array<string | undefined>;
  render(container: FakeElement, options: TurnstileOptions): string;
  reset(widgetId?: string): void;
};

function installTurnstile(): FakeTurnstile {
  const turnstile: FakeTurnstile = {
    renders: [],
    resets: [],
    render(container, options) {
      this.renders.push({ container, options });
      return `widget-${this.renders.length}`;
    },
    reset(widgetId) {
      this.resets.push(widgetId);
    },
  };
  fakeWindow.turnstile = turnstile;
  return turnstile;
}

function resendForm(): FakeElement {
  return h(
    'form',
    { action: '/api/resend-verification', 'data-resend-form': true },
    h('input', { name: 'csrf', type: 'hidden', value: 'csrf-token' }),
    h('input', { name: 'turnstile_token', type: 'hidden' }),
    h('div', { 'data-turnstile-container': true }),
    h(
      'button',
      { type: 'submit', 'data-resend': true, hidden: true },
      signupFormCopy.resendLink,
    ),
  );
}

type BlockOptions = {
  variant?: 'hero' | 'close';
  sitekey?: string | null;
  emailSent?: boolean;
  dock?: boolean;
};

const mounted: FakeElement[] = [];

function mount(options: BlockOptions = {}): Block {
  const {
    variant = 'hero',
    sitekey = 'test-site-key',
    emailSent = false,
    dock = variant === 'hero',
  } = options;
  const block = new JoinBlock!();
  block.localName = 'velskins-join-block';
  block.setAttribute('data-variant', variant);
  if (sitekey !== null) block.setAttribute('data-sitekey', sitekey);
  const prefix = variant === 'hero' ? 'signup' : 'signup-close';
  if (!emailSent)
    block.append(
      h(
        'div',
        { class: 'signup-entry', 'data-enter': 'shift' },
        h(
          'form',
          { action: '/api/signup', method: 'post' },
          h(
            'p',
            { 'data-form-error': true, hidden: true },
            h('span', { 'data-message': true }),
          ),
          h('input', {
            id: `${prefix}-email`,
            class: 'signup-email',
            'data-join-first': true,
            name: 'email',
            type: 'email',
          }),
          h(
            'p',
            { 'data-error-for': 'email', hidden: true },
            h('span', { 'data-message': true }),
          ),
          h(
            'button',
            { type: 'submit', 'data-submit': true },
            h('span', { 'data-spinner': true, hidden: true }),
            h('span', { 'data-submit-label': true }, joinCopy.submit),
          ),
          h('div', { 'data-turnstile-container': true }),
          h('p', { 'data-form-status': true, hidden: true }),
          h('input', { name: 'csrf', type: 'hidden', value: 'csrf-token' }),
          h('input', { name: 'turnstile_token', type: 'hidden' }),
        ),
      ),
    );
  block.append(
    h(
      'section',
      { 'data-success': true, ...(emailSent ? {} : { hidden: true }) },
      h('span', { 'data-address': true }, emailSent ? 'm***@example.com' : ''),
      h(
        'p',
        { 'data-resend-status': true, hidden: true },
        h('span', { 'data-message': true }),
      ),
      emailSent
        ? resendForm()
        : h('template', { 'data-resend-template': true }, resendForm()),
    ),
  );
  if (dock)
    block.append(
      h(
        'section',
        { 'data-dock': true, hidden: true },
        h(
          'div',
          { 'data-dock-entry': true },
          h(
            'div',
            { 'data-dock-row': true },
            h('input', { id: 'signup-dock-email', type: 'email' }),
            h(
              'button',
              { type: 'button', 'data-dock-submit': true },
              h('span', { 'data-dock-spinner': true, hidden: true }),
              h('span', { 'data-dock-submit-label': true }, joinCopy.submit),
            ),
          ),
          h(
            'p',
            { 'data-dock-error': true, hidden: true },
            h('span', { 'data-message': true }),
          ),
        ),
        h(
          'div',
          { 'data-dock-confirmation': true, hidden: true },
          h('button', { type: 'button', 'data-dock-close': true }, 'Close'),
        ),
      ),
      h('span', { 'data-dock-stop': true, hidden: true }),
    );
  const section = h('section', {
    id: variant === 'hero' ? 'join' : 'join-close',
  });
  section.append(block);
  fakeDocument.body.append(section);
  (block as unknown as { connectedCallback(): void }).connectedCallback();
  mounted.push(block);
  return new Block(block);
}

class Block {
  constructor(readonly element: FakeElement) {}

  get<T extends FakeElement = FakeElement>(selector: string): T {
    const found = this.element.querySelector<T>(selector);
    assert.ok(found, `${selector} is rendered`);
    return found;
  }

  get form(): FakeElement {
    return this.get('form[action="/api/signup"]');
  }

  get email(): FakeHTMLInputElement {
    return this.get<FakeHTMLInputElement>('.signup-email');
  }

  get submit(): FakeHTMLButtonElement {
    return this.get<FakeHTMLButtonElement>('[data-submit]');
  }

  get success(): FakeElement {
    return this.get('[data-success]');
  }

  get dock(): FakeElement {
    return this.get('[data-dock]');
  }

  get dockInput(): FakeHTMLInputElement {
    return this.get<FakeHTMLInputElement>('#signup-dock-email');
  }

  text(selector: string): string {
    return this.get(selector).textContent;
  }

  type(input: FakeHTMLInputElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async submitForm(): Promise<void> {
    this.form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    await settle();
  }

  /** The submit button's visible label: the element holding it is replaced. */
  get label(): string {
    return this.text('[data-submit-label]');
  }
}

function lastRender(turnstile: FakeTurnstile): TurnstileOptions {
  const render = turnstile.renders.at(-1);
  assert.ok(render, 'Turnstile rendered a widget');
  return render.options;
}

beforeEach(() => {
  resetIslandDom();
});

afterEach(() => {
  for (const block of mounted.splice(0))
    (
      block as unknown as { disconnectedCallback(): void }
    ).disconnectedCallback();
});

test('an empty address is refused on the field, with no request and no challenge', async () => {
  const turnstile = installTurnstile();
  const block = mount();

  await block.submitForm();

  assert.equal(
    block.text('[data-error-for="email"]'),
    signupFormCopy.emailRequired,
  );
  assert.equal(block.get('[data-error-for="email"]').hidden, false);
  assert.equal(block.email.getAttribute('aria-invalid'), 'true');
  assert.equal(fakeDocument.activeElement, block.email);
  assert.equal(block.get('[data-form-error]').hidden, true);
  assert.equal(block.submit.disabled, false);
  assert.equal(block.form.getAttribute('novalidate'), null);
  assert.equal(
    (block.form as unknown as { noValidate: boolean }).noValidate,
    true,
  );
  assert.equal(fetchCalls.length, 0);
  assert.equal(turnstile.renders.length, 0);
});

test('typing starts the challenge once; a submission waits for it, sends the form and shows the masked address', async () => {
  const turnstile = installTurnstile();
  const block = mount();
  let answer!: (body: unknown) => void;
  answerFetch(() => new Promise((resolve) => (answer = resolve)));
  const announced: unknown[] = [];
  const record = (event: Event): void => {
    announced.push((event as CustomEvent<boolean>).detail);
  };
  fakeDocument.addEventListener('velskins:join', record);

  block.type(block.email, '');
  block.type(block.email, 'player@example.com');
  assert.equal(turnstile.renders.length, 1, 'the widget renders once');
  const options = lastRender(turnstile);
  assert.equal(options.sitekey, 'test-site-key');

  await block.submitForm();
  assert.equal(block.submit.disabled, true);
  assert.equal(block.label, signupFormCopy.challengePending);
  assert.equal(
    block.text('[data-form-status]'),
    signupFormCopy.challengePending,
  );
  assert.equal(block.get('[data-spinner]').hidden, false);
  assert.equal(block.get('[data-dock-row]').hasAttribute('data-busy'), true);
  assert.equal(fetchCalls.length, 0, 'nothing is sent before the token');

  options.callback('token-1');
  await settle();
  assert.equal(block.label, signupFormCopy.submitting);
  assert.equal(
    block.text('[data-dock-submit-label]'),
    signupFormCopy.submitting,
  );
  assert.equal(
    block.get<FakeHTMLButtonElement>('[data-dock-submit]').disabled,
    true,
  );
  assert.deepEqual(fetchCalls, [
    {
      url: '/api/signup',
      method: 'POST',
      accept: 'application/json',
      body: {
        email: 'player@example.com',
        csrf: 'csrf-token',
        turnstile_token: 'token-1',
      },
    },
  ]);

  // A second submission while one is in flight sends nothing.
  await block.submitForm();
  assert.equal(fetchCalls.length, 1);

  answer({ status: 'pending', maskedEmail: 'p***@example.com' });
  await settle();
  assert.equal(block.form.hidden, true);
  assert.equal(block.form.hasAttribute('data-leaving'), false);
  assert.equal(block.success.hidden, false);
  assert.equal(fakeDocument.activeElement, block.success);
  const address = block.get('[data-address]');
  assert.equal(address.textContent, 'p***@example.com');
  assert.equal(
    address.childNodes.length,
    3,
    'a break opportunity follows the @',
  );
  assert.equal(block.get('.signup-entry').hasAttribute('data-enter'), false);
  assert.equal(block.submit.disabled, false);
  assert.equal(block.label, joinCopy.submit);
  assert.equal(block.get('[data-form-status]').hidden, true);
  assert.equal(block.get('[data-spinner]').hidden, true);
  assert.equal(block.get('[data-dock-row]').hasAttribute('data-busy'), false);
  assert.deepEqual(announced, [true]);
  fakeDocument.removeEventListener('velskins:join', record);

  // The resend form comes out of its template, hidden for 60 seconds.
  assert.equal(
    block.element.querySelector('template[data-resend-template]'),
    null,
  );
  const resend = block.get<FakeHTMLButtonElement>('[data-resend]');
  clock.advance(resendDelayMs - 1);
  assert.equal(resend.hidden, true);
  clock.advance(1);
  assert.equal(resend.hidden, false);
});

test('an address without @ is echoed whole', async () => {
  const turnstile = installTurnstile();
  const block = mount();
  answerFetch(() => ({ status: 'pending', maskedEmail: 'masked' }));
  block.type(block.email, 'x');
  await block.submitForm();
  lastRender(turnstile).callback('token');
  await settle();
  assert.equal(block.get('[data-address]').textContent, 'masked');
  assert.equal(block.get('[data-address]').childNodes.length, 1);
});

test('the swap to the success panel waits for the form to finish fading', async () => {
  const turnstile = installTurnstile();
  const block = mount();
  answerFetch(() => ({ status: 'pending', maskedEmail: 'a@b.test' }));
  const fade = new FakeCSSTransition();
  block.form.animations = [fade, { finished: Promise.resolve() }];
  block.type(block.email, 'a@b.test');
  await block.submitForm();
  lastRender(turnstile).callback('token');
  await settle();

  assert.equal(block.form.hasAttribute('data-leaving'), true);
  assert.equal(block.form.hidden, false);
  assert.equal(block.success.hidden, true);
  assert.equal(block.submit.disabled, true, 'still in flight while fading');

  fade.finish();
  await settle();
  assert.equal(block.form.hidden, true);
  assert.equal(block.success.hidden, false);
  assert.equal(block.submit.disabled, false);
});

test('the in-flight label waits for its own fade before it settles', async () => {
  const turnstile = installTurnstile();
  const block = mount();
  answerFetch(() => new Promise(() => {}));
  const proto = Object.getPrototypeOf(block.get('[data-submit-label]')) as {
    getAnimations(): unknown[];
  };
  const fade = new FakeCSSTransition();
  const original = proto.getAnimations;
  proto.getAnimations = function (this: FakeElement) {
    return this.hasAttribute('data-label-entering') ? [fade] : [];
  };
  try {
    block.type(block.email, 'a@b.test');
    await block.submitForm();
    const label = block.get('[data-submit-label]');
    assert.equal(label.textContent, signupFormCopy.challengePending);
    assert.equal(label.hasAttribute('data-label-entering'), true);
    assert.equal(
      block.submit.getAttribute('data-previous-label'),
      joinCopy.submit,
    );
    fade.finish();
    await settle();
    assert.equal(label.hasAttribute('data-label-entering'), false);
    assert.equal(block.submit.hasAttribute('data-previous-label'), false);
    void lastRender(turnstile);
  } finally {
    proto.getAnimations = original;
  }
});

test('a pending answer without a masked address reloads the landing page', async () => {
  const turnstile = installTurnstile();
  const block = mount();
  answerFetch(() => ({ status: 'pending' }));
  block.type(block.email, 'verified@example.com');
  await block.submitForm();
  lastRender(turnstile).callback('token');
  await settle();
  assert.deepEqual(fakeWindow.location.assigned, ['/']);
  assert.equal(block.success.hidden, true);
});

test('a paused answer shows its own message as a form notice and focuses it', async () => {
  const turnstile = installTurnstile();
  const block = mount();
  answerFetch(() => ({ status: 'paused', message: 'Paused for now.' }));
  block.type(block.email, 'a@b.test');
  await block.submitForm();
  lastRender(turnstile).callback('token');
  await settle();
  const notice = block.get('[data-form-error]');
  assert.equal(notice.textContent, 'Paused for now.');
  assert.equal(notice.hidden, false);
  assert.equal(fakeDocument.activeElement, notice);
  assert.equal(block.submit.disabled, false);
  assert.equal(block.success.hidden, true);
});

test('server codes land where they belong: rejected addresses on the field, the rest on the form', async () => {
  const turnstile = installTurnstile();
  const block = mount();

  for (const code of ['invalid_email', 'blocked_domain']) {
    answerFetch(() => ({ error: { code, message: 'server wording' } }));
    block.type(block.email, 'bad@example.com');
    await block.submitForm();
    lastRender(turnstile).callback(`token-${code}`);
    await settle();
    assert.equal(
      block.text('[data-error-for="email"]'),
      joinCopy.error['error-rejected'],
    );
    assert.equal(block.email.getAttribute('aria-invalid'), 'true');
    assert.equal(fakeDocument.activeElement, block.email);
    assert.equal(block.get('[data-form-error]').hidden, true);
    assert.equal(block.submit.disabled, false);
  }
  // The token stays for the next attempt, so no new challenge is needed.
  assert.equal(turnstile.renders.length, 1);
  assert.equal(fetchCalls.at(-1)?.body.turnstile_token, 'token-invalid_email');

  answerFetch(() => ({
    error: { code: 'rate_limited', message: 'Slow down.' },
  }));
  await block.submitForm();
  lastRender(turnstile).callback('token-rate');
  await settle();
  assert.equal(block.text('[data-form-error]'), 'Slow down.');
  assert.equal(block.get('[data-form-error]').hidden, false);
  assert.equal(
    block.get('[data-error-for="email"]').hidden,
    true,
    'a new submission clears the field error',
  );
  assert.equal(block.email.hasAttribute('aria-invalid'), false);

  // A code with no message falls back to the connection sentence.
  answerFetch(() => ({ error: { code: 42 } }));
  await block.submitForm();
  lastRender(turnstile).callback('token-odd');
  await settle();
  assert.equal(block.text('[data-form-error]'), signupFormCopy.connection);
});

test('a refused challenge resets the widget and clears the token for a fresh check', async () => {
  const turnstile = installTurnstile();
  const block = mount();
  answerFetch(() => ({
    error: { code: 'challenge_failed', message: 'Security check failed.' },
  }));
  block.type(block.email, 'a@b.test');
  await block.submitForm();
  lastRender(turnstile).callback('token');
  await settle();

  assert.equal(block.text('[data-form-error]'), 'Security check failed.');
  assert.deepEqual(turnstile.resets, ['widget-1']);
  assert.equal(
    block.get<FakeHTMLInputElement>('input[name="turnstile_token"]').value,
    '',
  );

  // The next submission asks the same widget for a new token.
  answerFetch(() => ({ status: 'pending', maskedEmail: 'a***@b.test' }));
  await block.submitForm();
  assert.deepEqual(turnstile.resets, ['widget-1', 'widget-1']);
  assert.equal(turnstile.renders.length, 1);
  lastRender(turnstile).callback('token-2');
  await settle();
  assert.equal(fetchCalls.at(-1)?.body.turnstile_token, 'token-2');
  assert.equal(block.success.hidden, false);
});

test('an unreadable answer and a failed connection both show the connection sentence', async () => {
  const turnstile = installTurnstile();
  const block = mount();

  for (const answer of [
    () => new Error('not JSON'),
    () => ({ unexpected: true }),
    () => {
      throw new TypeError('network down');
    },
  ]) {
    answerFetch(answer);
    block.type(block.email, 'a@b.test');
    await block.submitForm();
    lastRender(turnstile).callback('token');
    await settle();
    assert.equal(block.text('[data-form-error]'), signupFormCopy.connection);
    assert.equal(block.get('[data-form-error]').hidden, false);
    assert.equal(block.submit.disabled, false);
    assert.equal(block.label, joinCopy.submit);
    assert.equal(block.success.hidden, true);
  }
});

test('a challenge that errors or expires fails the submission with the security-check sentence', async () => {
  const turnstile = installTurnstile();
  const block = mount();
  block.type(block.email, 'a@b.test');
  const options = lastRender(turnstile);

  await block.submitForm();
  assert.equal(options['error-callback'](), true);
  await settle();
  assert.equal(
    block.text('[data-form-error]'),
    signupFormCopy.challengeUnavailable,
  );
  assert.equal(block.submit.disabled, false);
  assert.equal(fetchCalls.length, 0);

  // A token that expires before the submission is cleared and asked again.
  options.callback('token-old');
  options['expired-callback']();
  assert.equal(
    block.get<FakeHTMLInputElement>('input[name="turnstile_token"]').value,
    '',
  );
  await block.submitForm();
  assert.equal(turnstile.resets.at(-1), 'widget-1');
  options['expired-callback']();
  await settle();
  assert.equal(
    block.text('[data-form-error]'),
    signupFormCopy.challengeUnavailable,
  );

  // An empty token resolves nothing.
  options.callback('');
  assert.equal(
    block.get<FakeHTMLInputElement>('input[name="turnstile_token"]').value,
    '',
  );
});

test('the widget slot opens only while Cloudflare shows it, and uses the compact size in a narrow form', () => {
  const turnstile = installTurnstile();
  const block = mount();
  block.form.clientWidth = 280;
  block.type(block.email, 'a');
  const options = lastRender(turnstile);
  assert.equal(options.size, 'compact');
  const slot = block.get('[data-turnstile-container]');
  options['before-interactive-callback']();
  assert.equal(slot.hasAttribute('data-open'), true);
  options['after-interactive-callback']();
  assert.equal(slot.hasAttribute('data-open'), false);

  const wide = mount({ variant: 'close' });
  wide.form.clientWidth = 400;
  wide.form.computed = { paddingInlineStart: '24px', paddingInlineEnd: '24px' };
  wide.type(wide.email, 'a');
  assert.equal(lastRender(turnstile).size, 'normal');
});

test('with no Turnstile script after five seconds, the submission fails safely', async () => {
  const block = mount();
  block.type(block.email, 'a@b.test');
  await block.submitForm();
  assert.equal(
    block.text('[data-form-status]'),
    signupFormCopy.challengePending,
  );
  clock.advance(50 * 99);
  await settle();
  assert.equal(block.submit.disabled, true, 'still trying after 100 attempts');
  clock.advance(50);
  await settle();
  assert.equal(
    block.text('[data-form-error]'),
    signupFormCopy.challengeUnavailable,
  );
  assert.equal(block.submit.disabled, false);
  assert.equal(fetchCalls.length, 0);
});

test('with no site key, or a widget whose script went away, the challenge fails at once', async () => {
  const keyless = mount({ sitekey: null });
  keyless.email.value = 'a@b.test';
  await keyless.submitForm();
  assert.equal(
    keyless.text('[data-form-error]'),
    signupFormCopy.challengeUnavailable,
  );

  const turnstile = installTurnstile();
  const block = mount({ variant: 'close' });
  answerFetch(() => ({ error: { code: 'challenge_failed', message: 'No.' } }));
  block.type(block.email, 'a@b.test');
  await block.submitForm();
  lastRender(turnstile).callback('token');
  await settle();
  fakeWindow.turnstile = undefined;
  await block.submitForm();
  assert.equal(
    block.text('[data-form-error]'),
    signupFormCopy.challengeUnavailable,
  );
  assert.equal(fetchCalls.length, 1);
});

test('resend asks for a fresh check, then shows the acknowledgement or the error', async () => {
  const turnstile = installTurnstile();
  const block = mount({ emailSent: true });
  const form = block.get('[data-resend-form]');
  const button = block.get<FakeHTMLButtonElement>('[data-resend]');
  const status = block.get('[data-resend-status]');

  answerFetch(() => ({ message: 'Sent again.' }));
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  assert.equal(button.disabled, true, 'disabled while the check runs');
  const options = lastRender(turnstile);
  assert.equal(
    turnstile.renders.at(-1)?.container,
    form.querySelector('[data-turnstile-container]'),
  );
  options.callback('resend-token');
  await settle();
  assert.deepEqual(fetchCalls.at(-1), {
    url: '/api/resend-verification',
    method: 'POST',
    accept: 'application/json',
    body: { csrf: 'csrf-token', turnstile_token: 'resend-token' },
  });
  assert.equal(status.textContent, 'Sent again.');
  assert.equal(status.hidden, false);
  assert.equal(status.hasAttribute('data-acknowledged'), true);
  assert.equal(button.disabled, false);

  answerFetch(() => ({ error: { message: 'Wait a minute.' } }));
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  assert.equal(turnstile.resets.at(-1), 'widget-1', 'the same widget is reset');
  options.callback('resend-token-2');
  await settle();
  assert.equal(status.textContent, 'Wait a minute.');
  assert.equal(status.hasAttribute('data-acknowledged'), false);

  for (const answer of [
    () => new Error('not JSON'),
    () => {
      throw new TypeError('network down');
    },
  ]) {
    answerFetch(answer);
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    options.callback('resend-token-3');
    await settle();
    assert.equal(status.textContent, signupFormCopy.connection);
    assert.equal(status.hasAttribute('data-acknowledged'), false);
    assert.equal(button.disabled, false);
  }

  // A failed check never sends.
  const sent = fetchCalls.length;
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  options['error-callback']();
  await settle();
  assert.equal(fetchCalls.length, sent);
  assert.equal(status.textContent, signupFormCopy.connection);
  assert.equal(button.disabled, false);
});

function showDockScene(block: Block): FakeElement {
  fakeWindow.wide = false;
  block.form.rect = { top: -300, bottom: -10, height: 290 };
  block.dock.rect = { top: 700, bottom: 800, height: 100 };
  const footer = h('footer');
  footer.rect = { top: 2000, bottom: 2400, height: 400 };
  fakeDocument.body.append(footer);
  fakeWindow.dispatchEvent(new Event('scroll'));
  return footer;
}

test('the sticky bar shows at small widths once the hero form is gone, and copies the typed address', () => {
  const block = mount();
  block.type(block.email, 'typed@example.com');
  assert.equal(block.dock.hidden, true);
  assert.equal(block.get('[data-dock-stop]').tabIndex, 0);

  const footer = showDockScene(block);
  assert.equal(block.dock.hidden, false);
  assert.equal(block.dockInput.value, 'typed@example.com');
  assert.equal(fakeDocument.documentElement.dataset.signupDock, 'visible');
  assert.equal(
    fakeDocument.documentElement.style.properties.get('--signup-dock-height'),
    '100px',
  );
  assert.equal(block.get('[data-dock-stop]').hidden, false);

  // Typing in the bar fills the hero field.
  block.type(block.dockInput, 'bar@example.com');
  assert.equal(block.email.value, 'bar@example.com');

  // The footer coming into view hides it again.
  footer.rect = { top: 600, bottom: 1000, height: 400 };
  fakeWindow.dispatchEvent(new Event('scroll'));
  assert.equal(block.dock.hidden, true);
  assert.equal(fakeDocument.documentElement.dataset.signupDock, undefined);

  // Wide screens never show it, nor the keyboard stop.
  footer.rect = { top: 2000, bottom: 2400, height: 400 };
  fakeWindow.wide = true;
  fakeWindow.dispatchEvent(new Event('resize'));
  assert.equal(block.dock.hidden, true);
  assert.equal(block.get('[data-dock-stop]').hidden, true);
});

test('an empty bar submission shows its error in the bar and focuses the bar field', async () => {
  installTurnstile();
  const block = mount();
  showDockScene(block);
  const submit = block.get('[data-dock-submit]');
  const press = new Event('mousedown', { cancelable: true });
  submit.dispatchEvent(press);
  assert.equal(
    press.defaultPrevented,
    true,
    'pressing keeps focus in the field',
  );
  submit.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(block.text('[data-dock-error]'), signupFormCopy.emailRequired);
  assert.equal(block.get('[data-dock-error]').hidden, false);
  assert.equal(block.dockInput.getAttribute('aria-invalid'), 'true');
  assert.equal(fakeDocument.activeElement, block.dockInput);
  assert.equal(fetchCalls.length, 0);
});

test('a bar submission confirms in the bar; Close moves focus to the hero confirmation', async () => {
  const turnstile = installTurnstile();
  const block = mount();
  showDockScene(block);
  answerFetch(() => ({ status: 'pending', maskedEmail: 'b***@example.com' }));
  block.type(block.dockInput, 'bar@example.com');
  block.get('[data-dock-submit]').dispatchEvent(new Event('click'));
  await settle();
  lastRender(turnstile).callback('token');
  await settle();

  assert.equal(fetchCalls.at(-1)?.body.email, 'bar@example.com');
  assert.equal(block.get('[data-dock-error]').hidden, true);
  assert.equal(block.dock.hidden, false);
  assert.equal(block.get('[data-dock-entry]').hidden, true);
  assert.equal(block.get('[data-dock-confirmation]').hidden, false);
  assert.equal(fakeDocument.activeElement, block.get('[data-dock-close]'));
  assert.equal(block.success.hidden, false);

  block.get('[data-dock-close]').dispatchEvent(new Event('click'));
  assert.equal(block.dock.hidden, true);
  assert.equal(fakeDocument.activeElement, block.success);
  assert.equal(fakeDocument.documentElement.dataset.signupDock, undefined);
});

test('a bar submission the server refuses shows the error in the bar as well', async () => {
  const turnstile = installTurnstile();
  const block = mount();
  showDockScene(block);
  answerFetch(() => ({ error: { code: 'invalid_email', message: 'x' } }));
  block.type(block.dockInput, 'bad@example.com');
  block.get('[data-dock-submit]').dispatchEvent(new Event('click'));
  await settle();
  lastRender(turnstile).callback('token');
  await settle();
  assert.equal(
    block.text('[data-dock-error]'),
    joinCopy.error['error-rejected'],
  );
  assert.equal(block.dockInput.getAttribute('aria-invalid'), 'true');
  assert.equal(fakeDocument.activeElement, block.dockInput);
  assert.equal(block.get('[data-form-error]').hidden, true);

  answerFetch(() => ({
    error: { code: 'unavailable', message: 'Try later.' },
  }));
  block.get('[data-dock-submit]').dispatchEvent(new Event('click'));
  await settle();
  lastRender(turnstile).callback('token-2');
  await settle();
  assert.equal(block.text('[data-dock-error]'), 'Try later.');

  // Pressing the hero button makes the hero the entry point again.
  block.submit.dispatchEvent(new Event('click'));
  block.type(block.email, '');
  await block.submitForm();
  assert.equal(fakeDocument.activeElement, block.email);
});

test('a signup in the closing form hides the hero bar for good', async () => {
  const turnstile = installTurnstile();
  const hero = mount();
  const close = mount({ variant: 'close' });
  fakeDocument.getElementById('join-close')!.rect = {
    top: 3000,
    bottom: 3400,
    height: 400,
  };
  showDockScene(hero);
  assert.equal(hero.dock.hidden, false);

  answerFetch(() => ({ status: 'pending', maskedEmail: 'c***@example.com' }));
  close.type(close.email, 'close@example.com');
  await close.submitForm();
  lastRender(turnstile).callback('token');
  await settle();
  assert.equal(close.success.hidden, false);
  assert.equal(hero.dock.hidden, true);
  assert.equal(hero.get('[data-dock-stop]').hidden, true);
  fakeWindow.dispatchEvent(new Event('scroll'));
  assert.equal(hero.dock.hidden, true);
});

test('the keyboard stop opens the bar and moves focus to its first or last control', () => {
  const block = mount();
  showDockScene(block);
  const stop = block.get('[data-dock-stop]');
  const after = h('a', { href: '/after' });
  fakeDocument.body.append(after);

  // Coming forward from the hero field: the bar's field.
  block.dock.hidden = true;
  block.email.focus();
  stop.focus();
  assert.equal(fakeDocument.activeElement, block.dockInput);
  assert.equal(block.dock.hidden, false);
  assert.equal(block.dock.hasAttribute('data-dock-keyboard'), true);
  assert.equal(stop.hidden, true, 'the stop leaves the tab order');

  // Focus leaving the bar releases it to the usual rules.
  block.form.rect = { top: 100, bottom: 400, height: 300 };
  block.email.focus();
  assert.equal(block.dock.hidden, true);
  assert.equal(block.dock.hasAttribute('data-dock-keyboard'), false);

  // Coming back from after the bar: its last control.
  after.focus();
  stop.focus();
  assert.equal(fakeDocument.activeElement, block.get('[data-dock-submit]'));

  // At a wide width there is nothing to enter.
  after.focus();
  fakeWindow.wide = true;
  stop.focus();
  assert.equal(fakeDocument.activeElement, stop);
  assert.equal(block.dock.hidden, true);
});

test('a focused control under the bar is lifted clear of it', () => {
  const block = mount();
  showDockScene(block);
  const low = h('a', { href: '/low' });
  low.rect = { top: 720, bottom: 760, height: 40 };
  fakeDocument.body.append(low);

  low.focus();
  clock.runFrames();
  assert.deepEqual(fakeWindow.scrolls, [60], 'lifted by the shortfall');

  // Inside the bar, or with an unreadable padding, nothing moves.
  block.dockInput.focus();
  clock.runFrames();
  documentStyle.scrollPaddingBottom = 'auto';
  low.focus();
  clock.runFrames();
  assert.deepEqual(fakeWindow.scrolls, [60]);
});

test('focus inside the form ends the entrance of the elements it enters', () => {
  const block = mount();
  const entry = block.get('.signup-entry');
  assert.equal(entry.hasAttribute('data-enter'), true);
  block.email.focus();
  assert.equal(entry.hasAttribute('data-enter'), false);
});

function joinLink(): {
  link: FakeElement;
  menu: FakeElement & { closed: number };
} {
  const menu = h('div', { id: 'site-mobile-menu' }) as FakeElement & {
    closed: number;
    hidePopover(): void;
  };
  menu.closed = 0;
  menu.hidePopover = () => {
    menu.closed += 1;
  };
  const link = h('a', { href: '#join', 'data-focus-signup': true });
  fakeDocument.body.append(h('header', { class: 'site-header' }, link, menu));
  return { link, menu };
}

test('a Join link closes the menu and focuses the first control after the jump', () => {
  const { link, menu } = joinLink();
  const block = mount();
  link.dispatchEvent(new Event('click'));
  assert.equal(menu.closed, 1);
  assert.notEqual(fakeDocument.activeElement, block.email);
  clock.runFrames();
  assert.equal(fakeDocument.activeElement, block.email);
});

test('with scrollend, a Join link focuses the field once the scroll lands on the form', () => {
  const { link } = joinLink();
  const block = mount();
  Object.assign(fakeWindow, { onscrollend: null });
  block.email.rect = { top: 1200, bottom: 1240, height: 40 };
  const join = fakeDocument.getElementById('join')!;

  link.dispatchEvent(new Event('click'));
  clock.runFrames();
  assert.notEqual(fakeDocument.activeElement, block.email, 'not in view yet');

  // A queued scroll with no movement is ignored, then the page moves.
  fakeWindow.dispatchEvent(new Event('scroll'));
  fakeWindow.scrollY = 900;
  fakeWindow.dispatchEvent(new Event('scroll'));
  fakeWindow.location.hash = '#join';
  join.rect = { top: 300, bottom: 900, height: 600 };
  fakeWindow.dispatchEvent(new Event('scrollend'));
  assert.notEqual(fakeDocument.activeElement, block.email, 'stopped short');
  join.rect = { top: 0.5, bottom: 600, height: 600 };
  fakeWindow.dispatchEvent(new Event('scrollend'));
  assert.equal(fakeDocument.activeElement, block.email);
});

test('with scrollend, a field already in view is focused after two frames, and no movement gives up', () => {
  const { link } = joinLink();
  const block = mount();
  Object.assign(fakeWindow, { onscrollend: null });
  block.email.rect = { top: 100, bottom: 140, height: 40 };
  link.dispatchEvent(new Event('click'));
  clock.runFrames();
  assert.equal(fakeDocument.activeElement, block.email);

  fakeDocument.activeElement = null;
  block.email.rect = { top: 1200, bottom: 1240, height: 40 };
  documentStyle.durationEnter = '300ms';
  link.dispatchEvent(new Event('click'));
  clock.advance(300);
  clock.runFrames();
  fakeWindow.scrollY = 50;
  fakeWindow.dispatchEvent(new Event('scroll'));
  fakeWindow.location.hash = '#join';
  fakeDocument.getElementById('join')!.rect = { top: 0, bottom: 1, height: 1 };
  fakeWindow.dispatchEvent(new Event('scrollend'));
  assert.equal(fakeDocument.activeElement, null, 'the wait ended');
});

test('a server-rendered E-mail sent state wires only its resend form', () => {
  const block = mount({ emailSent: true });
  assert.equal(block.element.querySelector('form[action="/api/signup"]'), null);
  assert.equal(block.get('[data-resend-form]').listenerCount('submit'), 1);
  assert.equal(fakeWindow.listenerCount('scroll'), 0);
});

test('disconnecting removes the listeners and the reserved space', () => {
  const block = mount();
  showDockScene(block);
  assert.equal(fakeDocument.documentElement.dataset.signupDock, 'visible');
  (
    block.element as unknown as { disconnectedCallback(): void }
  ).disconnectedCallback();
  mounted.splice(mounted.indexOf(block.element), 1);
  assert.equal(fakeDocument.documentElement.dataset.signupDock, undefined);
  assert.equal(fakeWindow.listenerCount('scroll'), 0);
  assert.equal(fakeWindow.listenerCount('resize'), 0);
  assert.equal(fakeDocument.listenerCount('velskins:join'), 0);
});
