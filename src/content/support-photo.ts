/**
 * P14: the photograph of the person who answers Valstara support (E11.9-11).
 *
 * The founder commits one image to `src/assets/support/`. The landing page
 * reads that folder at build time through `import.meta.glob`, so the file is
 * bundled same-origin with its intrinsic size. Until it is supplied the folder
 * is empty, this returns null and no image element renders: the support card
 * stands alone, with no empty frame.
 */
export interface SupportPhoto {
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

/** The pattern the landing page globs for the photograph. */
export const supportPhotoPattern =
  '/src/assets/support/*.{avif,jpeg,jpg,png,webp}';

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/**
 * The one supplied photograph, or null when none is. More than one file, or
 * a file without its intrinsic size, fails the build rather than picking one.
 */
export function resolveSupportPhoto(
  modules: Readonly<Record<string, unknown>>,
): SupportPhoto | null {
  const entries = Object.entries(modules);
  if (entries.length === 0) return null;
  if (entries.length > 1) {
    throw new RangeError(
      `The support photograph must be one file; found ${entries.length}.`,
    );
  }
  const [[path, image]] = entries as [[string, unknown]];
  const metadata = image as Partial<SupportPhoto> | null;
  if (
    metadata === null ||
    typeof metadata !== 'object' ||
    typeof metadata.src !== 'string' ||
    !metadata.src.startsWith('/') ||
    metadata.src.startsWith('//') ||
    !positiveInteger(metadata.width) ||
    !positiveInteger(metadata.height)
  ) {
    throw new RangeError(
      `The support photograph ${path} needs a same-origin source and its intrinsic size.`,
    );
  }
  return {
    src: metadata.src,
    width: metadata.width,
    height: metadata.height,
  };
}
