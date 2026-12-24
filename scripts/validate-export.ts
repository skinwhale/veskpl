import { resolve } from 'node:path';

import {
  formatExportReport,
  validateExportDirectory,
} from '../src/server/export/validate.ts';

// `npm run export:validate -- <dir>`: checks partners.jsonl and
// attributions.jsonl in <dir> against the main platform's import contract
// (docs/data/export-contract.md). Exit 0: every line valid. Exit 1: at least
// one invalid line, each printed with its file and line number. Exit 2: usage.

const directories = process.argv.slice(2);

if (directories.length !== 1) {
  process.stderr.write('Usage: npm run export:validate -- <dir>\n');
  process.exit(2);
}

const report = await validateExportDirectory(resolve(directories[0] ?? ''));
for (const line of formatExportReport(report)) {
  process.stderr.write(`${line}\n`);
}
for (const file of report.files) {
  process.stdout.write(
    `${file.file}: ${file.lines} lines, ${file.errors.length} invalid\n`,
  );
}
process.stdout.write(report.valid ? 'Export valid.\n' : 'Export invalid.\n');
process.exitCode = report.valid ? 0 : 1;
