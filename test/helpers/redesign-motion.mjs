export async function loopIssues(page) {
  const { issues, loops } = await page.evaluate(() => {
    const document = globalThis.document;
    const containers = [...document.querySelectorAll('[data-loop]')];
    const loops = new Set();
    const issues = [];
    for (const animation of document.getAnimations()) {
      const effect = animation.effect;
      if (effect?.getTiming().iterations !== Infinity) continue;
      const target = effect.target;
      const element = target?.element ?? target;
      const name = animation.animationName ?? animation.id ?? '(unnamed)';
      const spinner =
        (name === 'button-spin' &&
          element?.matches(
            '.button:disabled .button__spinner:not([hidden])[aria-hidden="true"]',
          )) ||
        (name === 'leaderboard-spin' &&
          element?.matches(
            'valstara-leaderboard[data-state="loading"] .leaderboard-loading[aria-hidden="true"] .leaderboard-spinner',
          ));
      if (spinner && !effect.pseudoElement) continue;
      const loop = element?.closest('[data-loop]');
      if (!loop) issues.push(`${name}: infinite animation outside data-loop`);
      else loops.add(containers.indexOf(loop));
    }
    return { issues, loops: [...loops] };
  });
  for (const index of loops) {
    const loop = page.locator('[data-loop]').nth(index);
    const name = /\bpause\b/iu;
    const controls = loop
      .getByRole('button', { name })
      .or(loop.getByRole('checkbox', { name }))
      .or(loop.getByRole('switch', { name }));
    const owned = await controls.evaluateAll(
      (matches, loopIndex) =>
        matches.some(
          (control) =>
            control.closest('[data-loop]') ===
              globalThis.document.querySelectorAll('[data-loop]')[loopIndex] &&
            !control.matches(':disabled, [aria-disabled="true"]') &&
            control.getBoundingClientRect().width > 0 &&
            control.getBoundingClientRect().height > 0,
        ),
      index,
    );

    if (!owned)
      issues.push(`data-loop #${index + 1}: missing labelled pause control`);
  }
  return issues;
}

export async function momentIssues(page) {
  await page.evaluate(() => globalThis.document.fonts.ready);
  return page.evaluate(async () => {
    const { document, getComputedStyle, DOMMatrixReadOnly, NodeFilter } =
      globalThis;
    const checkpoint = 0.2;
    const tolerance = 0.5;
    const issues = new Set();
    const originalScroll = globalThis.scrollY;
    const moments = [...document.querySelectorAll('[data-moment]')];
    const frames = () =>
      new Promise((resolve) =>
        globalThis.requestAnimationFrame(() =>
          globalThis.requestAnimationFrame(resolve),
        ),
      );
    const fits = (inner, outer, x = true, y = true) =>
      (!x ||
        (inner.left >= outer.left - tolerance &&
          inner.right <= outer.right + tolerance)) &&
      (!y ||
        (inner.top >= outer.top - tolerance &&
          inner.bottom <= outer.bottom + tolerance));
    const nonempty = (rect) => rect.width > 0 && rect.height > 0;
    const atRest = (style) =>
      (style.transform === 'none' ||
        new DOMMatrixReadOnly(style.transform).isIdentity) &&
      (style.translate === 'none' ||
        style.translate.split(' ').every((value) => parseFloat(value) === 0)) &&
      (style.rotate === 'none' || parseFloat(style.rotate) === 0) &&
      (style.scale === 'none' ||
        style.scale.split(' ').every((value) => Number(value) === 1));
    const textBoxes = (node, start, end) => {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      return [...range.getClientRects()].filter(nonempty);
    };
    const styleOf = (element) => getComputedStyle(element);
    const clipping = (element, box) => {
      for (
        let ancestor = element;
        ancestor;
        ancestor = ancestor.parentElement
      ) {
        const style = styleOf(ancestor);
        const x = style.overflowX !== 'visible';
        const y = style.overflowY !== 'visible';
        if ((!x && !y) || style.display === 'contents') continue;
        const bounds = ancestor.getBoundingClientRect();
        // The overflow clip edge is the padding box at its normal CSS inset.
        const clip = {
          left: bounds.left + parseFloat(style.borderLeftWidth),
          top: bounds.top + parseFloat(style.borderTopWidth),
          right: bounds.right - parseFloat(style.borderRightWidth),
          bottom: bounds.bottom - parseFloat(style.borderBottomWidth),
        };
        if (!fits(box, clip, x, y)) return true;
      }
      return false;
    };
    const visuallyHidden = (element) => {
      const bounds = element.getBoundingClientRect();
      const style = styleOf(element);
      return (
        bounds.width <= 1 &&
        bounds.height <= 1 &&
        (style.clipPath !== 'none' || style.clip !== 'auto')
      );
    };
    const ancestry = (element, moment) => {
      const chain = [];
      for (let node = element; node; node = node.parentElement) {
        chain.push(node);
        if (node === moment) break;
      }
      return chain;
    };
    const intersection = (a, b) => ({
      left: Math.max(a.left, b.left),
      right: Math.min(a.right, b.right),
      top: Math.max(a.top, b.top),
      bottom: Math.min(a.bottom, b.bottom),
    });
    const area = (rect) =>
      Math.max(0, rect.right - rect.left) * Math.max(0, rect.bottom - rect.top);
    const paint = (element) => {
      const style = styleOf(element);
      const clear =
        style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
        style.backgroundImage === 'none';
      return (
        !clear ||
        element.matches('img, svg, picture, canvas, video, iframe, object')
      );
    };
    const viewport = () => ({
      left: 0,
      top: 0,
      right: globalThis.innerWidth,
      bottom: globalThis.innerHeight,
    });
    const coverState = (element, boxes, covers) => {
      let covered = false;
      let uncovered = false;
      for (const box of boxes) {
        const visible = intersection(box, viewport());
        if (!area(visible)) continue;
        let fullyCovered = false;
        for (const cover of covers) {
          if (cover.contains(element) || element.contains(cover)) continue;
          const overlap = intersection(visible, cover.getBoundingClientRect());
          if (!area(overlap)) continue;
          const x = (overlap.left + overlap.right) / 2;
          const y = (overlap.top + overlap.bottom) / 2;
          const hits = document.elementsFromPoint(x, y);
          const coverIndex = hits.indexOf(cover);
          const textIndex = hits.indexOf(element);
          if (coverIndex < 0 || textIndex < coverIndex) continue;
          covered = true;
          fullyCovered ||= fits(visible, overlap);
        }
        uncovered ||= !fullyCovered;
      }
      return { covered, uncovered };
    };

    // Make decorative, pointer-transparent covers visible to hit testing.
    // This only changes the inspector's hit testing during the sample sweep.
    const probe = document.createElement('style');
    probe.textContent =
      '[data-moment], [data-moment] * { pointer-events: auto !important; }';
    document.head.append(probe);
    try {
      for (const moment of moments) {
        const top = moment.getBoundingClientRect().top + globalThis.scrollY;
        const height = globalThis.innerHeight;
        const offsets = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, checkpoint, 0];
        const boundary = moment.id || moment.dataset.moment;

        for (const offset of offsets) {
          globalThis.scrollTo({
            top: Math.ceil(top - height * offset),
            behavior: 'instant',
          });
          await frames();
          const bounds = moment.getBoundingClientRect();
          const sample = `${boundary} at ${offset * 100}%`;
          const covers = [];
          for (const element of moment.querySelectorAll('*')) {
            const chain = ancestry(element, moment);
            if (
              chain.some(
                (node) => styleOf(node).opacity === '0' || visuallyHidden(node),
              )
            )
              continue;
            const style = styleOf(element);
            if (style.visibility !== 'visible' || !paint(element)) continue;
            if (
              [...element.getClientRects()].some((box) => !fits(box, bounds))
            ) {
              issues.add(`${sample}: descendant paints outside the section`);
            }
            covers.push(element);
          }

          const walker = document.createTreeWalker(
            moment,
            NodeFilter.SHOW_TEXT,
          );
          for (let text = walker.nextNode(); text; text = walker.nextNode()) {
            const element = text.parentElement;
            if (
              !element ||
              !text.data.trim() ||
              styleOf(element).visibility !== 'visible'
            )
              continue;
            const chain = ancestry(element, moment);
            if (chain.some(visuallyHidden)) continue;
            const styles = chain.map(styleOf);
            const hidden = styles.some((style) => style.opacity === '0');
            const partial =
              !hidden && styles.some((style) => style.opacity !== '1');
            const letter =
              moment.matches('#seller[data-moment="letters-assemble"]') &&
              element.matches('span.mo-i[aria-hidden="true"]') &&
              element
                .closest('h1, h2, h3, h4, h5, h6')
                ?.closest('[data-moment]') === moment &&
              Array.from(text.data).length === 1;
            if (
              letter &&
              offset <= checkpoint &&
              (hidden || partial || styles.some((style) => !atRest(style)))
            ) {
              issues.add(
                `${sample}: seller statement is not whole and at rest by 20%`,
              );
            }
            if (hidden) continue;

            if (
              partial ||
              styles.some(
                (style, index) => !atRest(style) && !(letter && index === 0),
              )
            ) {
              issues.add(
                `${sample}: visible text has partial opacity or an unexpected transform`,
              );
            }
            for (const word of text.data.matchAll(/\S+/gu)) {
              const boxes = textBoxes(
                text,
                word.index,
                word.index + word[0].length,
              );
              if (boxes.some((box) => !fits(box, bounds))) {
                issues.add(
                  `${sample}: ${letter ? 'seller glyph' : 'text'} paints outside the section`,
                );
              }
              if (boxes.some((box) => clipping(element, box))) {
                issues.add(
                  `${sample}: ${letter ? 'seller glyph' : 'word'} is clipped`,
                );
              }
              const { covered, uncovered } = coverState(element, boxes, covers);
              if ((covered && uncovered) || (letter && covered)) {
                issues.add(
                  `${sample}: cover cuts a ${letter ? 'seller glyph' : 'word'}`,
                );
              }
            }
          }
        }
      }
    } finally {
      probe.remove();
      globalThis.scrollTo({ top: originalScroll, behavior: 'instant' });
    }
    return [...issues];
  });
}
