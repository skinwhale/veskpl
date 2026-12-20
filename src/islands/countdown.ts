const millisecondsPerSecond = 1_000;
const secondsPerMinute = 60;
const secondsPerHour = 60 * secondsPerMinute;
const secondsPerDay = 24 * secondsPerHour;

export const countdownUnits = ['days', 'hours', 'minutes', 'seconds'] as const;

export function countdownParts(remainingMilliseconds: number) {
  if (remainingMilliseconds <= 0) return null;

  const seconds = Math.ceil(remainingMilliseconds / millisecondsPerSecond);
  return {
    days: Math.floor(seconds / secondsPerDay),
    hours: Math.floor((seconds % secondsPerDay) / secondsPerHour),
    minutes: Math.floor((seconds % secondsPerHour) / secondsPerMinute),
    seconds: seconds % secondsPerMinute,
  };
}

export function registerCountdown(clock: () => number = Date.now): void {
  const name = 'velskins-countdown';
  if (customElements.get(name)) return;

  class LaunchCountdown extends HTMLElement {
    #observer: IntersectionObserver | null = null;
    #interval: ReturnType<typeof setInterval> | null = null;

    connectedCallback(): void {
      const running = this.querySelector<HTMLElement>(
        '[data-countdown-running]',
      );
      const live = this.querySelector<HTMLElement>('[data-countdown-live]');
      const target = Date.parse(this.dataset.launchAt ?? '');
      if (!running || !live || running.hidden || !Number.isFinite(target))
        return;

      const digits = countdownUnits.map((unit) =>
        running.querySelector<HTMLElement>(`[data-countdown-value="${unit}"]`),
      );
      const update = () => {
        const remaining = countdownParts(target - clock());
        if (remaining === null) {
          running.hidden = true;
          live.hidden = false;
          this.#stopInterval();
          return;
        }

        for (const [index, unit] of countdownUnits.entries()) {
          const digit = digits[index];
          if (digit) digit.textContent = String(remaining[unit]);
        }
      };

      const start = () => {
        this.#interval = setInterval(update, millisecondsPerSecond);
        update();
      };

      if (typeof IntersectionObserver === 'undefined') {
        start();
        return;
      }

      const observer = new IntersectionObserver((entries) => {
        if (
          this.#observer === observer &&
          entries.some((entry) => entry.isIntersecting)
        ) {
          observer.disconnect();
          this.#observer = null;
          start();
        }
      });
      this.#observer = observer;
      observer.observe(this);
    }

    disconnectedCallback(): void {
      this.#observer?.disconnect();
      this.#observer = null;
      this.#stopInterval();
    }

    #stopInterval(): void {
      if (this.#interval === null) return;
      clearInterval(this.#interval);
      this.#interval = null;
    }
  }

  customElements.define(name, LaunchCountdown);
}
