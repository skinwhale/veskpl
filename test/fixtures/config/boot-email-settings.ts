// E7-01: boots the configuration in a child process whose working directory
// holds the settings under test (test/config.test.ts), and prints the two
// sending domains the providers would use.
import {
  getBrevoConfiguration,
  validateConfig,
} from '../../../src/server/config.ts';

const config = validateConfig(process.env);
const brevo = getBrevoConfiguration(process.env);
process.stdout.write(
  JSON.stringify({
    resend: config.resendSendingDomain,
    brevo: brevo?.sendingDomain,
  }),
);
