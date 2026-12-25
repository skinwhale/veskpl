// E7-01: test/config.test.ts runs this file in a child process whose working
// directory holds the settings under test, and reads the two sending domains
// the providers would use. The test runner discovers every file under test/,
// so it does nothing unless given the --boot argument.
import {
  getBrevoConfiguration,
  validateConfig,
} from '../../src/server/config.ts';

export const bootArgument = '--boot';

if (process.argv.includes(bootArgument)) {
  const config = validateConfig(process.env);
  const brevo = getBrevoConfiguration(process.env);
  process.stdout.write(
    JSON.stringify({
      resend: config.resendSendingDomain,
      brevo: brevo?.sendingDomain,
    }),
  );
}
