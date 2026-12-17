import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Docker Hub limits anonymous pulls per IP address, and hosted CI runners share
// addresses, so a shard could fail before any test ran (E1-06, 2026-12-17).
// This puts each Docker Hub image the CI stack and the tests need in the local
// image store from Google's Docker Hub mirror, under its usual name, before
// anything asks for it. Compose and `docker build` use a local image as it is,
// so Docker Hub is never asked. An image already present is not pulled again,
// so a machine that keeps its images, such as a self-hosted runner, downloads
// each one once. The mirror serves the same content as Docker Hub, digest for
// digest.
export const mirrorRegistry = 'mirror.gcr.io';

const projectRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/**
 * The Docker Hub repository an image reference names, as `namespace/name:tag`,
 * or null when it names another registry, has no tag, is pinned by digest or
 * is not yet resolved (`${VARIABLE}`). A digest-pinned image cannot be stored
 * under its Docker Hub name from a mirror pull, so it is left to Docker.
 */
export function dockerHubRepository(image) {
  if (!image || image.includes('$') || image.includes('@')) return null;
  const parts = image.split('/');
  let path = parts;
  if (parts.length > 1 && /[.:]|^localhost$/u.test(parts[0])) {
    if (parts[0] !== 'docker.io' && parts[0] !== 'index.docker.io') return null;
    path = parts.slice(1);
  }
  const last = path.at(-1);
  if (!last.includes(':')) return null;
  return path.length === 1 ? `library/${last}` : path.join('/');
}

/** The mirror's reference for a Docker Hub image, or null. */
export function mirrorReference(image) {
  const repository = dockerHubRepository(image);
  return repository && `${mirrorRegistry}/${repository}`;
}

/**
 * The base images a Dockerfile pulls: every `FROM` that is not an earlier
 * stage, with `${NAME}` resolved from the build arguments or the `ARG`
 * defaults before the first `FROM`.
 */
export function dockerfileBaseImages(text, buildArguments = {}) {
  const defaults = {};
  const stages = new Set();
  const images = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const argument = /^ARG\s+([A-Za-z_][A-Za-z0-9_]*)=(\S+)/iu.exec(line);
    if (argument && images.length === 0 && stages.size === 0) {
      defaults[argument[1]] = argument[2];
      continue;
    }
    const from = /^FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/iu.exec(
      line,
    );
    if (!from) continue;
    const image = from[1].replace(
      /\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/gu,
      (whole, name) => buildArguments[name] ?? defaults[name] ?? whole,
    );
    if (!stages.has(image)) images.push(image);
    if (from[2]) stages.add(from[2]);
  }
  return images;
}

/**
 * The Docker Hub images a set of compose configurations
 * (`docker compose config --format json`) and Dockerfiles need, sorted.
 * A service that builds is represented by its Dockerfile's base images, not by
 * the name it tags the result with.
 */
export function dockerHubImages({ composeConfigs = [], dockerfiles = [] }) {
  const images = new Set();
  const add = (image) => {
    if (dockerHubRepository(image)) images.add(image);
  };
  for (const { services = {} } of composeConfigs) {
    for (const service of Object.values(services)) {
      if (service.build) {
        const path = join(
          service.build.context,
          service.build.dockerfile ?? 'Dockerfile',
        );
        for (const image of dockerfileBaseImages(
          readFileSync(path, 'utf8'),
          service.build.args ?? {},
        )) {
          add(image);
        }
      } else {
        add(service.image);
      }
    }
  }
  for (const text of dockerfiles) {
    for (const image of dockerfileBaseImages(text)) add(image);
  }
  return [...images].sort();
}

function docker(args) {
  return spawnSync('docker', args, { cwd: projectRoot, encoding: 'utf8' });
}

/**
 * Pulls each image through the mirror and tags it with its Docker Hub name.
 * A failed mirror pull is reported and skipped: Docker then pulls that image
 * from Docker Hub as it would have without this step.
 */
export function pullThroughMirror(images, run = docker, log = console.log) {
  const results = [];
  for (const image of images) {
    if (run(['image', 'inspect', image]).status === 0) {
      log(`${image}: already present, not pulled`);
      results.push({ image, outcome: 'present' });
      continue;
    }
    const mirrored = mirrorReference(image);
    const pull = run(['pull', '--quiet', mirrored]);
    if (pull.status !== 0) {
      log(
        `::warning title=Docker Hub mirror::${mirrored} could not be pulled; Docker Hub serves ${image} instead. ${(pull.stderr ?? '').trim()}`,
      );
      results.push({ image, outcome: 'failed' });
      continue;
    }
    run(['tag', mirrored, image]);
    run(['image', 'rm', mirrored]);
    log(`${image}: pulled from ${mirrored}`);
    results.push({ image, outcome: 'pulled' });
  }
  return results;
}

async function main() {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    throw new Error(
      'Name the compose files and Dockerfiles whose Docker Hub images to pull.',
    );
  }
  const composeConfigs = [];
  const dockerfiles = [];
  for (const file of files) {
    if (['.yml', '.yaml'].includes(extname(file))) {
      composeConfigs.push(
        JSON.parse(
          execFileSync(
            'docker',
            [
              'compose',
              '-f',
              file,
              'config',
              '--no-interpolate',
              '--format',
              'json',
            ],
            { cwd: projectRoot, encoding: 'utf8' },
          ),
        ),
      );
    } else {
      dockerfiles.push(readFileSync(resolve(projectRoot, file), 'utf8'));
    }
  }
  pullThroughMirror(dockerHubImages({ composeConfigs, dockerfiles }));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
