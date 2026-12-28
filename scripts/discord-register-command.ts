// E4-08 decision 5: registers the Discord user command "Verification for
// giveaway entry" as a guild command in DISCORD_GUILD_ID only. The founder
// runs it once on the test server (VF-03) and once on the Velskins server
// before go-live: `npx tsx scripts/discord-register-command.ts`. It reads
// DISCORD_APPLICATION_ID, DISCORD_GUILD_ID and DISCORD_BOT_TOKEN from the
// environment and prints only the outcome, never a secret.
import { getDiscordConfiguration } from '../src/server/config.ts';
import { giveawayCommandName } from '../src/server/discord/index.ts';
import { registerGuildCommand } from '../src/server/discord/provider.ts';

const config = getDiscordConfiguration();
if (
  config.discordApplicationId === null ||
  config.discordGuildId === null ||
  config.discordBotToken === null
) {
  console.error(
    'Set DISCORD_APPLICATION_ID, DISCORD_GUILD_ID and DISCORD_BOT_TOKEN first.',
  );
  process.exitCode = 1;
} else {
  const status = await registerGuildCommand({
    applicationId: config.discordApplicationId,
    guildId: config.discordGuildId,
    botToken: config.discordBotToken,
    name: giveawayCommandName,
  });
  if (status >= 200 && status < 300) {
    console.log(`Registered "${giveawayCommandName}" in the server.`);
  } else {
    console.error(`Discord refused the registration (HTTP ${String(status)}).`);
    process.exitCode = 1;
  }
}
