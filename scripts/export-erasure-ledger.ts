import { runDsrCommand } from '../src/server/dsr/cli.ts';
await runDsrCommand('export', process.argv.slice(2));
