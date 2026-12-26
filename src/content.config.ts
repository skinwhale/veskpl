import { defineCollection } from 'astro/content/config';
import { glob } from 'astro/loaders';
import { giveawayRulesSchema } from './server/giveaway/rules.ts';

const giveawayRules = defineCollection({
  loader: glob({
    base: './src/content/giveaway-rules',
    pattern: '*.md',
  }),
  schema: giveawayRulesSchema,
});

export const collections = {
  giveawayRules,
};
