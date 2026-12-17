import { runTasteSkill } from '../../scripts/dev/taste-skill.mjs';

const [fixturePin, ...args] = process.argv.slice(2);
if (fixturePin) {
  try {
    runTasteSkill(args, JSON.parse(fixturePin));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
