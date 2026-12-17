// A fixed sequence on every render. Horizontal offsets scale with the
// display size. Vertical offsets use the smaller spacing step above the
// supporting line so descending letters stay clear of its text.
export function sellerLetters(heading: string) {
  let seed = 115;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const words = heading.split(' ').map((word) => Array.from(word));
  const count = words.reduce((total, word) => total + word.length, 0);
  let index = 0;
  return words.map((word) =>
    word.map((glyph) => ({
      glyph,
      order: index++ / count,
      x: (next() - 0.5) * 0.35,
      y: 0.4 + next() * 1.2,
      turn: (next() - 0.5) * 32,
    })),
  );
}
