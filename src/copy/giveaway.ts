/**
 * The Giveaway 1 entries for sharing on X and joining Discord (E4-08,
 * PL-OQ-05): the two actions on `/me`, their dialogs, the result states and
 * the Discord bot's private replies. The founder supplies the final wording
 * (PL-OQ-05); until then these are short, plain drafts with no claim, prize
 * detail, handle or link of their own.
 */
export const giveawaySocialCopy = {
  // FOUNDER-INPUT P-035: the /me section and its two actions.
  section: {
    heading: 'More giveaway entries',
    body: 'Each action below adds one entry to the giveaway, once.',
    complete: 'Complete',
    close: 'Close',
  },
  // FOUNDER-INPUT P-035: the X dialog.
  x: {
    action: 'Share your referral link on X',
    title: 'Share your referral link on X',
    instructions:
      'Post your referral link on X. Then copy the link to your post and paste it here.',
    fieldLabel: 'Link to your X post',
    submit: 'Complete',
  },
  // FOUNDER-INPUT P-035: the Discord dialog. The server link shows only
  // while the `social.discord` setting is filled in.
  discord: {
    action: 'Verify your Discord membership',
    title: 'Verify your Discord membership',
    instructions:
      'Join the Velskins Discord server. There, open the menu on your own name, choose Apps, then "Verification for giveaway entry". The bot replies with a one-time code that only you can see. Paste the code here.',
    serverLink: 'Open the Velskins Discord server',
    fieldLabel: 'Your one-time code',
    submit: 'Verify',
  },
  // FOUNDER-INPUT P-035: the result of each submission, shown on /me.
  results: {
    xGranted: 'Your entry for sharing on X is added.',
    discordGranted: 'Your entry for joining Discord is added.',
    notEligible: 'This account cannot get giveaway entries right now.',
    invalidLink:
      'That is not a link to an X post. Copy the link from your post and paste it again.',
    invalidCode:
      'That code is not valid. Ask the bot for a new code and try again.',
    alreadyEntered: 'You already have this entry.',
    discordTaken:
      'This Discord account is already linked to another Velskins member.',
    capReached: 'You already hold the most entries one member can have.',
    rateLimited: 'Too many tries. Wait a few minutes and try again.',
    unavailable: 'Entries for X and Discord are paused right now.',
    error: 'We could not save this right now. Try again in a few minutes.',
  },
  // FOUNDER-INPUT P-035: the bot's private replies in Discord.
  bot: {
    code: (code: string, minutes: number) =>
      `Your one-time code is ${code}. Paste it in the Discord dialog on your Velskins member page within ${String(minutes)} ${minutes === 1 ? 'minute' : 'minutes'}. It works once.`,
    paused:
      'Giveaway entries through Discord are paused right now. No code was issued.',
    wrongServer:
      'This command works only in the Velskins Discord server. No code was issued.',
    noJoinTime:
      'We could not read when you joined this server, so no code was issued. Run the command again inside the server.',
    rateLimited:
      'You asked for too many codes. Try again in an hour. No code was issued.',
    failed:
      'No code was issued because of a problem on our side. Try again later.',
  },
  // FOUNDER-INPUT P-035: the endpoint's refusals, read only by Discord.
  interactions: {
    unauthorized: 'The request signature is not valid.',
    invalid: 'The request is not a supported interaction.',
    unavailable: 'Discord entries are not set up.',
  },
} as const;
