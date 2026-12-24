/**
 * A small, hand-written stand-in for the browser globals a custom-element
 * island uses, so the island's real class can run under Node (and c8) with
 * no DOM dependency. It covers only what the islands call: elements with
 * attributes, a tiny selector matcher, bubbling events with `once` and
 * `signal`, focus, a fake clock for timers and animation frames, and the
 * custom element registry. It is not a browser: geometry, styles and media
 * queries are whatever each test sets.
 */

type Listener = {
  readonly fn: (event: Event) => unknown;
  readonly once: boolean;
};

type ListenerOptions =
  | boolean
  | { once?: boolean; passive?: boolean; signal?: AbortSignal }
  | undefined;

export class FakeNode {
  static readonly DOCUMENT_POSITION_PRECEDING = 2;
  static readonly DOCUMENT_POSITION_FOLLOWING = 4;

  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  readonly #listeners = new Map<string, Listener[]>();

  addEventListener(
    type: string,
    fn: ((event: Event) => unknown) | null,
    options?: ListenerOptions,
  ): void {
    if (fn === null) return;
    const settings = typeof options === 'object' ? options : {};
    if (settings.signal?.aborted) return;
    const listeners = this.#listeners.get(type) ?? [];
    if (listeners.some((entry) => entry.fn === fn)) return;
    const entry = { fn, once: settings.once === true };
    listeners.push(entry);
    this.#listeners.set(type, listeners);
    settings.signal?.addEventListener('abort', () =>
      this.removeEventListener(type, fn),
    );
  }

  removeEventListener(type: string, fn: (event: Event) => unknown): void {
    const listeners = this.#listeners.get(type);
    if (listeners === undefined) return;
    this.#listeners.set(
      type,
      listeners.filter((entry) => entry.fn !== fn),
    );
  }

  listenerCount(type: string): number {
    return this.#listeners.get(type)?.length ?? 0;
  }

  /** Runs this node's own listeners for the event, with `currentTarget` set. */
  invoke(event: Event): void {
    Object.defineProperty(event, 'currentTarget', {
      configurable: true,
      value: this,
    });
    for (const entry of [...(this.#listeners.get(event.type) ?? [])]) {
      if (entry.once) this.removeEventListener(event.type, entry.fn);
      entry.fn.call(this, event);
    }
  }

  dispatchEvent(event: Event): boolean {
    Object.defineProperty(event, 'target', { configurable: true, value: this });
    this.invoke(event);
    let node = event.bubbles ? this.parentNode : null;
    while (node !== null) {
      node.invoke(event);
      node = node.parentNode;
    }
    return !event.defaultPrevented;
  }

  get parentElement(): FakeElement | null {
    return this.parentNode instanceof FakeElement ? this.parentNode : null;
  }

  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join('');
  }

  set textContent(text: string) {
    this.replaceChildren(text);
  }

  append(...nodes: (FakeNode | string)[]): void {
    for (const node of nodes) {
      const child = typeof node === 'string' ? new FakeText(node) : node;
      if (child instanceof FakeFragment) {
        this.append(...child.childNodes);
        child.childNodes = [];
        continue;
      }
      child.remove();
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }

  replaceChildren(...nodes: (FakeNode | string)[]): void {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }

  remove(): void {
    if (this.parentNode === null) return;
    const siblings = this.parentNode.childNodes;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
  }

  replaceWith(...nodes: (FakeNode | string)[]): void {
    const parent = this.parentNode;
    if (parent === null) return;
    const index = parent.childNodes.indexOf(this);
    const flat = nodes.flatMap((node) =>
      node instanceof FakeFragment
        ? node.childNodes.splice(0)
        : [typeof node === 'string' ? new FakeText(node) : node],
    );
    this.parentNode = null;
    parent.childNodes.splice(index, 1, ...flat);
    for (const child of flat) child.parentNode = parent;
  }

  contains(other: unknown): boolean {
    let node = other instanceof FakeNode ? other : null;
    while (node !== null) {
      if (node === this) return true;
      node = node.parentNode;
    }
    return false;
  }

  compareDocumentPosition(other: FakeNode): number {
    const order = documentOrder();
    return order.indexOf(other) > order.indexOf(this)
      ? FakeNode.DOCUMENT_POSITION_FOLLOWING
      : FakeNode.DOCUMENT_POSITION_PRECEDING;
  }

  *descendants(): Generator<FakeElement> {
    for (const child of this.childNodes) {
      if (child instanceof FakeElement) yield child;
      yield* child.descendants();
    }
  }

  querySelectorAll<T extends FakeElement = FakeElement>(selector: string): T[] {
    return [...this.descendants()].filter((element) =>
      element.matches(selector),
    ) as T[];
  }

  querySelector<T extends FakeElement = FakeElement>(
    selector: string,
  ): T | null {
    return (this.querySelectorAll<T>(selector)[0] ?? null) as T | null;
  }

  cloneNode(deep = false): FakeNode {
    const copy = new FakeFragment();
    if (deep)
      copy.append(...this.childNodes.map((child) => child.cloneNode(true)));
    return copy;
  }
}

export class FakeText extends FakeNode {
  constructor(public data: string) {
    super();
  }

  override get textContent(): string {
    return this.data;
  }

  override set textContent(text: string) {
    this.data = text;
  }

  override cloneNode(): FakeNode {
    return new FakeText(this.data);
  }
}

export class FakeFragment extends FakeNode {}

const compound =
  /^([a-z][a-z0-9-]*)?(?:#([\w-]+))?(?:\.([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/u;

function matchesCompound(element: FakeElement, selector: string): boolean {
  const match = compound.exec(selector.trim());
  if (match === null) throw new Error(`Unsupported selector: ${selector}`);
  const [, tag, id, className, attribute, value] = match;
  if (tag !== undefined && element.localName !== tag) return false;
  if (id !== undefined && element.getAttribute('id') !== id) return false;
  if (
    className !== undefined &&
    !(element.getAttribute('class') ?? '').split(/\s+/u).includes(className)
  )
    return false;
  if (attribute !== undefined) {
    if (!element.hasAttribute(attribute)) return false;
    if (value !== undefined && element.getAttribute(attribute) !== value)
      return false;
  }
  return true;
}

export type FakeRect = {
  top: number;
  bottom: number;
  height: number;
};

export class FakeElement extends FakeNode {
  localName = 'div';
  readonly attributes = new Map<string, string>();
  readonly style = new FakeStyle();
  rect: FakeRect = { top: 0, bottom: 0, height: 0 };
  animations: unknown[] = [];
  clientWidth = 0;
  computed: Record<string, string> = {};
  tabIndex = -1;
  readonly dataset: Record<string, string | undefined> = new Proxy(
    {},
    {
      get: (_target, key) =>
        typeof key === 'string'
          ? (this.getAttribute(`data-${kebab(key)}`) ?? undefined)
          : undefined,
      set: (_target, key, value) => {
        this.setAttribute(`data-${kebab(String(key))}`, String(value));
        return true;
      },
      deleteProperty: (_target, key) => {
        this.removeAttribute(`data-${kebab(String(key))}`);
        return true;
      },
    },
  );

  get id(): string {
    return this.getAttribute('id') ?? '';
  }

  get className(): string {
    return this.getAttribute('class') ?? '';
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.hasAttribute(name);
    if (on) this.setAttribute(name, this.getAttribute(name) ?? '');
    else this.removeAttribute(name);
    return on;
  }

  get hidden(): boolean {
    return this.hasAttribute('hidden');
  }

  set hidden(value: boolean) {
    this.toggleAttribute('hidden', value);
  }

  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const steps = part.trim().split(/\s*>\s*/u);
      if (!matchesCompound(this, steps.at(-1)!)) return false;
      let element = this.parentElement;
      for (let index = steps.length - 2; index >= 0; index -= 1) {
        if (element === null || !matchesCompound(element, steps[index]!))
          return false;
        element = element.parentElement;
      }
      return true;
    });
  }

  closest(selector: string): FakeElement | null {
    if (this.matches(selector)) return this;
    let element = this.parentElement;
    while (element !== null) {
      if (element.matches(selector)) return element;
      element = element.parentElement;
    }
    return null;
  }

  focus(): void {
    const previous = fakeDocument.activeElement;
    fakeDocument.activeElement = this as unknown as FakeElement;
    const focus = new FocusEvent('focus', { relatedTarget: previous });
    this.dispatchEvent(focus);
    this.dispatchEvent(
      new FocusEvent('focusin', { bubbles: true, relatedTarget: previous }),
    );
  }

  getBoundingClientRect(): FakeRect {
    return this.rect;
  }

  getAnimations(): unknown[] {
    return this.animations;
  }

  get offsetWidth(): number {
    return 0;
  }

  override cloneNode(deep = false): FakeNode {
    const Constructor = this.constructor as new () => FakeElement;
    const copy = new Constructor();
    copy.localName = this.localName;
    for (const [name, value] of this.attributes) copy.setAttribute(name, value);
    if (deep)
      copy.append(...this.childNodes.map((child) => child.cloneNode(true)));
    return copy;
  }
}

function kebab(key: string): string {
  return key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);
}

class FakeStyle {
  readonly properties = new Map<string, string>();

  setProperty(name: string, value: string): void {
    this.properties.set(name, value);
  }

  removeProperty(name: string): void {
    this.properties.delete(name);
  }
}

export class FakeHTMLElement extends FakeElement {}

export class FakeHTMLFormElement extends FakeHTMLElement {
  noValidate = false;
}

export class FakeHTMLInputElement extends FakeHTMLElement {
  #value: string | null = null;
  disabled = false;

  get name(): string {
    return this.getAttribute('name') ?? '';
  }

  get value(): string {
    return this.#value ?? this.getAttribute('value') ?? '';
  }

  set value(value: string) {
    this.#value = value;
  }
}

export class FakeHTMLSelectElement extends FakeHTMLInputElement {}

export class FakeHTMLButtonElement extends FakeHTMLElement {
  disabled = false;
}

export class FakeHTMLTemplateElement extends FakeHTMLElement {
  readonly content = new FakeFragment();

  override cloneNode(deep = false): FakeNode {
    const copy = super.cloneNode(false) as FakeHTMLTemplateElement;
    if (deep)
      copy.content.append(
        ...this.content.childNodes.map((child) => child.cloneNode(true)),
      );
    return copy;
  }
}

const classes: Record<string, new () => FakeElement> = {
  form: FakeHTMLFormElement,
  input: FakeHTMLInputElement,
  select: FakeHTMLSelectElement,
  button: FakeHTMLButtonElement,
  template: FakeHTMLTemplateElement,
};

/** Builds an element: `h('input', { name: 'email' }, ...children)`. */
export function h(
  tag: string,
  attributes: Record<string, string | true> = {},
  ...children: (FakeNode | string)[]
): FakeElement {
  const Constructor = classes[tag] ?? FakeHTMLElement;
  const element = new Constructor();
  element.localName = tag;
  for (const [name, value] of Object.entries(attributes))
    element.setAttribute(name, value === true ? '' : value);
  if (element instanceof FakeHTMLTemplateElement)
    element.content.append(...children);
  else element.append(...children);
  return element;
}

export class FakeDocument extends FakeNode {
  readonly documentElement = h('html');
  readonly body = h('body');
  activeElement: FakeElement | null = null;

  constructor() {
    super();
    this.append(this.documentElement);
    this.documentElement.append(this.body);
  }

  getElementById(id: string): FakeElement | null {
    return this.querySelector(`#${id}`);
  }

  createElement(tag: string): FakeElement {
    return h(tag);
  }

  reset(): void {
    this.body.replaceChildren();
    this.activeElement = null;
    this.documentElement.attributes.clear();
    this.documentElement.style.properties.clear();
  }
}

export const fakeDocument = new FakeDocument();

function documentOrder(): FakeNode[] {
  return [fakeDocument, ...fakeDocument.descendants()];
}

class FakeFocusEvent extends Event {
  readonly relatedTarget: unknown;

  constructor(
    type: string,
    init: EventInit & { relatedTarget?: unknown } = {},
  ) {
    super(type, init);
    this.relatedTarget = init.relatedTarget ?? null;
  }
}

const FocusEvent = FakeFocusEvent;

export class FakeCSSTransition {
  readonly finished: Promise<void>;
  finish!: () => void;

  constructor() {
    this.finished = new Promise((resolve) => {
      this.finish = resolve;
    });
  }
}

/** A manual clock for setTimeout and requestAnimationFrame. */
export class FakeClock {
  now = 0;
  #nextId = 1;
  #timers = new Map<number, { at: number; fn: () => void }>();
  #frames: Array<() => void> = [];

  setTimeout = (fn: () => void, ms = 0): number => {
    const id = this.#nextId++;
    this.#timers.set(id, { at: this.now + ms, fn });
    return id;
  };

  clearTimeout = (id: number | undefined): void => {
    if (id !== undefined) this.#timers.delete(id);
  };

  requestAnimationFrame = (fn: () => void): number => {
    this.#frames.push(fn);
    return this.#frames.length;
  };

  /** Runs every queued frame, then the frames those queued, `rounds` deep. */
  runFrames(rounds = 4): void {
    for (let round = 0; round < rounds; round += 1) {
      const frames = this.#frames.splice(0);
      for (const frame of frames) frame();
    }
  }

  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      const due = [...this.#timers]
        .filter(([, timer]) => timer.at <= end)
        .sort(([, a], [, b]) => a.at - b.at)[0];
      if (due === undefined) break;
      this.#timers.delete(due[0]);
      this.now = due[1].at;
      due[1].fn();
    }
    this.now = end;
  }

  get timerCount(): number {
    return this.#timers.size;
  }

  reset(): void {
    this.now = 0;
    this.#timers.clear();
    this.#frames = [];
  }
}

export const clock = new FakeClock();

class FakeFormData {
  readonly #entries: Array<[string, string]> = [];

  constructor(form?: FakeElement) {
    if (form === undefined) return;
    for (const control of form.querySelectorAll('input, select')) {
      const input = control as FakeHTMLInputElement;
      if (input.name === '' || input.disabled) continue;
      if (
        input.getAttribute('type') === 'checkbox' &&
        !input.hasAttribute('checked')
      )
        continue;
      this.#entries.push([input.name, input.value]);
    }
  }

  set(name: string, value: string): void {
    const index = this.#entries.findIndex(([key]) => key === name);
    if (index === -1) this.#entries.push([name, value]);
    else this.#entries[index] = [name, value];
  }

  get(name: string): string | null {
    return this.#entries.find(([key]) => key === name)?.[1] ?? null;
  }

  entries(): IterableIterator<[string, string]> {
    return this.#entries[Symbol.iterator]();
  }
}

export type FetchCall = {
  readonly url: string;
  readonly method: string | undefined;
  readonly accept: string | undefined;
  readonly body: Record<string, string>;
};

export type FetchAnswer = (call: FetchCall) => Promise<unknown> | unknown;

export class FakeWindow extends FakeNode {
  readonly location = {
    hash: '',
    assigned: [] as string[],
    assign(url: string) {
      this.assigned.push(url);
    },
  };
  scrollY = 0;
  innerHeight = 800;
  /** Whether `(min-width: 48rem)` matches. */
  wide = true;
  readonly scrolls: number[] = [];
  turnstile: unknown;
  readonly setTimeout = clock.setTimeout;
  readonly clearTimeout = clock.clearTimeout;
  readonly requestAnimationFrame = clock.requestAnimationFrame;

  matchMedia(query: string): { matches: boolean } {
    if (query !== '(min-width: 48rem)')
      throw new Error(`Unexpected media query ${query}`);
    return { matches: this.wide };
  }

  scrollBy(_x: number, y: number): void {
    this.scrolls.push(y);
  }

  reset(): void {
    this.location.hash = '';
    this.location.assigned.length = 0;
    this.scrollY = 0;
    this.innerHeight = 800;
    this.wide = true;
    this.scrolls.length = 0;
    this.turnstile = undefined;
    delete (this as { onscrollend?: unknown }).onscrollend;
  }
}

export const fakeWindow = new FakeWindow();

export const fetchCalls: FetchCall[] = [];
let fetchAnswer: FetchAnswer = () => {
  throw new Error('No fetch answer was set.');
};

/** Sets what the next requests get: a JSON body, or a thrown error. */
export function answerFetch(answer: FetchAnswer): void {
  fetchAnswer = answer;
}

export const documentStyle = {
  durationEnter: '0.2s',
  scrollPaddingTop: '0',
  scrollPaddingBottom: '100',
};

/** Installs the stand-ins as globals. Call before importing the island. */
export function installIslandDom(): void {
  const globals = globalThis as Record<string, unknown>;
  globals.Node = FakeNode;
  globals.Element = FakeElement;
  globals.HTMLElement = FakeHTMLElement;
  globals.HTMLFormElement = FakeHTMLFormElement;
  globals.HTMLInputElement = FakeHTMLInputElement;
  globals.HTMLSelectElement = FakeHTMLSelectElement;
  globals.HTMLButtonElement = FakeHTMLButtonElement;
  globals.HTMLTemplateElement = FakeHTMLTemplateElement;
  globals.FocusEvent = FocusEvent;
  globals.SubmitEvent = class SubmitEvent extends Event {};
  globals.CSSTransition = FakeCSSTransition;
  globals.FormData = FakeFormData;
  globals.document = fakeDocument;
  globals.window = fakeWindow;
  globals.addEventListener = fakeWindow.addEventListener.bind(fakeWindow);
  globals.requestAnimationFrame = clock.requestAnimationFrame;
  globals.getComputedStyle = (element: FakeElement) => {
    if (element === fakeDocument.documentElement)
      return {
        getPropertyValue: (name: string) =>
          name === '--duration-enter' ? ` ${documentStyle.durationEnter} ` : '',
        scrollPaddingTop: documentStyle.scrollPaddingTop,
        scrollPaddingBottom: documentStyle.scrollPaddingBottom,
      };
    return {
      paddingInlineStart: '0px',
      paddingInlineEnd: '0px',
      ...element.computed,
    };
  };
  const registry = new Map<string, unknown>();
  globals.customElements = {
    get: (name: string) => registry.get(name),
    define: (name: string, constructor: unknown) => {
      registry.set(name, constructor);
    },
  };
  globals.fetch = async (
    url: string,
    init: {
      method?: string;
      headers?: Record<string, string>;
      body?: FakeFormData;
    },
  ) => {
    const call: FetchCall = {
      url,
      method: init.method,
      accept: init.headers?.Accept,
      body: Object.fromEntries(init.body?.entries() ?? []),
    };
    fetchCalls.push(call);
    const result = await fetchAnswer(call);
    return {
      json: async () => {
        if (result instanceof Error) throw result;
        return result;
      },
    };
  };
}

/**
 * Lets queued promise work run: async listeners continue until they wait on
 * something a test has not settled yet (a challenge or a held request).
 */
export async function settle(): Promise<void> {
  for (let round = 0; round < 20; round += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** Resets the document, window, clock and requests between tests. */
export function resetIslandDom(): void {
  fakeDocument.reset();
  fakeWindow.reset();
  clock.reset();
  fetchCalls.length = 0;
  documentStyle.durationEnter = '0.2s';
  documentStyle.scrollPaddingTop = '0';
  documentStyle.scrollPaddingBottom = '100';
}
