/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    adminActor?: string;
    memberSession?: {
      readonly steamId64: string;
      readonly csrf: string;
    } | null;
    landingSession?: { readonly steamId64: string; readonly csrf: string };
    /** A cacheable page's report of its own render (G7-1-I4). */
    renderCache?: import('./server/cache/render.ts').RenderCacheReport;
    /** The signed field a non-landing page's header rendered (E4-15). */
    layoutReferralField?: string | null;
  }
}
