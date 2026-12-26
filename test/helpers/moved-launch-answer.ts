import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function readMovedLaunchAnswer(): string {
  const root = new URL('../../', import.meta.url);
  const directory = mkdtempSync(join(tmpdir(), 'velskins-launch-month-'));
  try {
    const campaign = JSON.parse(
      readFileSync(new URL('config/campaign.json', root), 'utf8'),
    );
    campaign.launch.month = '2028-03';
    mkdirSync(join(directory, 'config'));
    writeFileSync(
      join(directory, 'config/campaign.json'),
      JSON.stringify(campaign),
    );
    copyFileSync(
      new URL('config/comparison.json', root),
      join(directory, 'config/comparison.json'),
    );
    const tsx = fileURLToPath(new URL('node_modules/tsx/dist/cli.mjs', root));
    const presentation = new URL(
      'src/server/referral/landing-presentation.ts',
      root,
    );
    return execFileSync(
      process.execPath,
      [
        tsx,
        '-e',
        `
      import { landingFaq } from ${JSON.stringify(presentation.href)};
      const faq = landingFaq();
      console.log(faq.find((item) => item.question === 'When does Velskins launch?').answer);
    `,
      ],
      { cwd: directory, encoding: 'utf8' },
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
