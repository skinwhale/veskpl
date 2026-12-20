export function normalPagePath(path: string): string {
  return path.replace(/\/+$/u, '') || '/';
}
