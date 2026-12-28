import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  generateOpenGraphImages,
  renderSocialCards,
  socialCardCacheDirectory,
  socialCardManifestFile,
  socialCardSvg,
  type SocialCard,
} from '../scripts/ci/seo-build-check.ts';
import {
  socialFallbackImageUrl,
  socialImageUrl,
  socialPageKinds,
} from '../src/server/seo.ts';
const root = fileURLToPath(new URL('../', import.meta.url));
const digest = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const outputOf = (pathname: string) =>
  new URL(socialImageUrl(pathname)).pathname.slice(1);

/** A checkout with the card inputs only: tokens, fonts. */
async function cardRoot(): Promise<string> {
  const fixture = await mkdtemp(join(tmpdir(), 'velskins-cards-'));
  await mkdir(join(fixture, 'src/styles'), { recursive: true });
  await cp(
    join(root, 'src/styles/tokens.css'),
    join(fixture, 'src/styles/tokens.css'),
  );
  await cp(join(root, 'public/fonts'), join(fixture, 'public/fonts'), {
    recursive: true,
  });
  return fixture;
}

/** A checkout the generator builds every card of. */
async function cardBuildRoot(): Promise<string> {
  const fixture = await cardRoot();
  await cp(join(root, 'src/pages'), join(fixture, 'src/pages'), {
    recursive: true,
  });
  await cp(join(root, 'src/content'), join(fixture, 'src/content'), {
    recursive: true,
  });
  return fixture;
}

/** Every file under `public/images/og`, by path, as a digest. */
async function placedCards(fixture: string): Promise<Map<string, string>> {
  const directory = join(fixture, 'public/images/og');
  const files = (await readdir(directory, { recursive: true })).filter((file) =>
    file.endsWith('.png'),
  );
  const cards = new Map<string, string>();
  for (const file of files.sort()) {
    cards.set(
      `images/og/${file}`,
      digest(await readFile(join(directory, file))),
    );
  }
  return cards;
}

const tokens = {
  paper: '#121012',
  ink: '#f3eee7',
  coral: '#9b1b30',
  font: "'Schibsted Grotesk', sans-serif",
};

test('a title-only card makes no external reference', () => {
  const titleOnly = socialCardSvg('Waitlist information', tokens);
  assert.ok(!titleOnly.includes('IBM Plex Mono'));
  assert.deepEqual(titleOnly.match(/https?:\/\/[^"]+/gu), [
    'http://www.w3.org/2000/svg',
  ]);
  assert.doesNotMatch(titleOnly, /href|url\(|<image|@import/u);
});

test('a rebuild with unchanged data renders no card, and a change renders only what it changes', async () => {
  const fixture = await cardBuildRoot();
  try {
    const first = await generateOpenGraphImages(fixture);
    const placed = await placedCards(fixture);
    // Every page with metadata and the typed fallbacks.
    assert.equal(first.reused, 0);
    assert.equal(first.rendered, placed.size);
    const pagePaths = [
      '/',
      '/terms',
      '/privacy',
      '/leaderboard',
      '/me',
      '/verify',
      '/unsubscribe',
      '/dsr',
      '/giveaway/award',
      // E4-09 item 18 (P-049): the draw proof page.
      '/giveaway/draw',
      '/partners',
      '/partners/apply',
      '/partners/dashboard',
      '/partners/signup',
      '/404',
      '/500',
      '/giveaway/rules',
    ];
    const rulesDirectory = join(fixture, 'src/content/giveaway-rules');
    const ruleFiles = (await readdir(rulesDirectory)).filter((file) =>
      file.endsWith('.md'),
    );
    for (const file of ruleFiles) {
      const source = await readFile(join(rulesDirectory, file), 'utf8');
      const frontmatter =
        /^---\r?\n([\s\S]*?)\r?\n---/u.exec(source)?.[1] ?? '';
      const version = /^rulesVersion:[ \t]*(.+)$/mu
        .exec(frontmatter)?.[1]
        ?.trim()
        .replace(/^['"]|['"]$/gu, '');
      assert.ok(version, `Missing rulesVersion in ${file}`);
      pagePaths.push(`/giveaway/rules/${version}`);
    }
    const expectedOutputs = [
      ...pagePaths.map(outputOf),
      ...socialPageKinds.map((kind) =>
        new URL(socialFallbackImageUrl(kind)).pathname.slice(1),
      ),
    ];
    assert.deepEqual([...placed.keys()].sort(), expectedOutputs.sort());
    assert.ok(!placed.has(outputOf('/privacy/storage')));

    const second = await generateOpenGraphImages(fixture);
    assert.deepEqual(second, { rendered: 0, reused: placed.size });
    assert.deepEqual(
      await placedCards(fixture),
      placed,
      'every card is placed again, byte for byte',
    );
    // The cache and its manifest are outside public/, so never served.
    const manifest = JSON.parse(
      await readFile(
        join(fixture, socialCardCacheDirectory, socialCardManifestFile),
        'utf8',
      ),
    );
    assert.equal(Object.keys(manifest.cards).length, placed.size);
    assert.ok(![...placed.keys()].some((file) => file.includes('manifest')));
    assert.equal(
      (await readdir(join(fixture, 'public'), { recursive: true })).filter(
        (file) => file.endsWith('.json'),
      ).length,
      0,
    );

    const tokensPath = join(fixture, 'src/styles/tokens.css');
    const original = await readFile(tokensPath, 'utf8');
    // A brand colour changes every card.
    await writeFile(
      tokensPath,
      original.replace('--crimson-600: #9b1b30;', '--crimson-600: #9b1b31;'),
    );
    assert.deepEqual(await generateOpenGraphImages(fixture), {
      rendered: placed.size,
      reused: 0,
    });
    await writeFile(tokensPath, original);
    assert.deepEqual(await generateOpenGraphImages(fixture), {
      rendered: placed.size,
      reused: 0,
    });
    assert.deepEqual(await generateOpenGraphImages(fixture), {
      rendered: 0,
      reused: placed.size,
    });

    // A cached image whose bytes no longer match the manifest is rendered
    // again, never served as it stands.
    const cards = manifest.cards as Record<string, { key: string }>;
    const damaged = cards[outputOf('/')].key;
    await writeFile(
      join(fixture, socialCardCacheDirectory, `${damaged}.png`),
      'not a png',
    );
    assert.deepEqual(await generateOpenGraphImages(fixture), {
      rendered: 1,
      reused: placed.size - 1,
    });
    assert.deepEqual(await placedCards(fixture), placed);

    // Without its manifest the cache is empty: every card renders again.
    await rm(join(fixture, socialCardCacheDirectory, socialCardManifestFile));
    assert.deepEqual(await generateOpenGraphImages(fixture), {
      rendered: placed.size,
      reused: 0,
    });
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test('a changed page renders its own card only, and the cache keeps one build', async () => {
  const fixture = await cardRoot();
  try {
    const cards: SocialCard[] = [
      {
        output: outputOf('/'),
        title: 'Home',
      },
      {
        output: outputOf('/leaderboard'),
        title: 'Leaderboard',
      },
    ];
    assert.deepEqual(await renderSocialCards(fixture, cards), {
      rendered: 2,
      reused: 0,
    });
    const before = await placedCards(fixture);
    const changed = [{ ...cards[0], title: 'Welcome home' }, cards[1]];
    assert.deepEqual(await renderSocialCards(fixture, changed), {
      rendered: 1,
      reused: 1,
    });
    const after = await placedCards(fixture);
    assert.notEqual(after.get(cards[0].output), before.get(cards[0].output));
    assert.equal(after.get(cards[1].output), before.get(cards[1].output));
    // The superseded image leaves the cache.
    const cached = (
      await readdir(join(fixture, socialCardCacheDirectory))
    ).filter((file) => file.endsWith('.png'));
    assert.equal(cached.length, 2);

    const sansFont = join(
      fixture,
      'public/fonts/schibsted-grotesk-latin-wght-normal.woff',
    );
    await writeFile(
      sansFont,
      Buffer.concat([await readFile(sansFont), Buffer.from([0])]),
    );
    assert.deepEqual(await renderSocialCards(fixture, changed), {
      rendered: 2,
      reused: 0,
    });

    // So is the card template's source: a changed template re-renders
    // every card, and the same template reuses them all.
    const template = `${await readFile(
      join(root, 'scripts/ci/seo-build-check.ts'),
      'utf8',
    )}\n// changed\n`;
    assert.deepEqual(await renderSocialCards(fixture, changed, template), {
      rendered: 2,
      reused: 0,
    });
    assert.deepEqual(await renderSocialCards(fixture, changed, template), {
      rendered: 0,
      reused: 2,
    });
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

function unescapeXml(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

/** The title lines a card's SVG draws, with their baselines. */
function drawnTitle(svg: string): { y: number; text: string }[] {
  return Array.from(
    svg.matchAll(/<tspan x="112" y="(\d+)"[^>]*>([^<]*)<\/tspan>/gu),
    (match) => ({ y: Number(match[1]), text: unescapeXml(match[2]) }),
  );
}

test('a long card title keeps its brand suffix', () => {
  const card = {
    title: 'A longer title for the leaderboard and campaign announcements',
  };
  const long = drawnTitle(socialCardSvg(`${card.title} — Velskins`, tokens));
  assert.equal(long.length, 3);
  assert.match(long[2].text, /^….*Velskins$/u);
});
