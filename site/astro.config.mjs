// @ts-check
import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// Deploys to Cloudflare Pages (served at the domain root). The workflow sets SITE_URL/SITE_BASE;
// these defaults keep local builds root-based too. Custom domain later = set SITE_URL=https://lyftr.dev.
const site = process.env.SITE_URL || 'https://lyftr-app.pages.dev';
const base = process.env.SITE_BASE ?? '/';
const ogImage = new URL('og-image.png', site).href;

// The help page is the stores' support address. The founder picks the address to write to; until it is there
// the site cannot be published. The workflow sets SITE_URL, a build at home does not.
if (process.env.SITE_URL && readFileSync(new URL('./src/content/docs/help.md', import.meta.url), 'utf8').includes('CONTACT-ADDRESS-MISSING')) {
  throw new Error('site/src/content/docs/help.md has no contact address yet: put it where CONTACT-ADDRESS-MISSING stands.');
}

export default defineConfig({
  site,
  base,
  // Astro 7 drops the space between inline elements unless told to keep HTML's own rule.
  compressHTML: true,
  integrations: [
    starlight({
      description: 'A free workout tracker you run on your own server. Workouts, food and body weight in one app.',
      // The mark only: the word beside it is set in Outfit by the theme.
      logo: { src: './src/assets/logo.svg', alt: '' },
      title: 'Lyftr',
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/Cawlumm/lyftr' },
        { icon: 'discord', label: 'Discord', href: 'https://discord.gg/hfFWsrebQA' },
      ],
      customCss: ['@fontsource-variable/outfit', '@fontsource-variable/plus-jakarta-sans', './src/styles/starlight-brand.css'],
      components: { Footer: './src/components/Footer.astro' },
      // No empty window bar over a command: the block and its copy button are enough.
      expressiveCode: { defaultProps: { frame: 'code' }, styleOverrides: { borderRadius: '1rem' } },
      // Starlight sets canonical + og:title/description itself; add a default social image
      // + Twitter card so docs pages share nicely (per-page can override via frontmatter).
      head: [
        { tag: 'meta', attrs: { property: 'og:image', content: ogImage } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: ogImage } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1280' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '640' } },
        { tag: 'meta', attrs: { property: 'og:image:alt', content: 'Lift it. Write it down. Keep it. The Lyftr kettlebell mascot holding a barbell.' } },
        { tag: 'meta', attrs: { name: 'twitter:image:alt', content: 'Lift it. Write it down. Keep it. The Lyftr kettlebell mascot holding a barbell.' } },
      ],
      // The marketing landing lives at `/` (src/pages/index.astro); docs are served at
      // their own slugs and linked from here.
      sidebar: [
        {
          label: 'Start here',
          items: [{ label: 'Getting started', slug: 'getting-started' }],
        },
        {
          label: 'Run it',
          items: [
            { label: 'Install', slug: 'self-hosting' },
            { label: 'Configuration', slug: 'configuration' },
            { label: 'HTTPS and reverse proxy', slug: 'https' },
            { label: 'Backups and updates', slug: 'backups' },
            { label: 'Troubleshooting', slug: 'troubleshooting' },
          ],
        },
        {
          label: 'The app',
          items: [
            { label: 'Mobile app', slug: 'mobile' },
            { label: 'Exercise library', slug: 'exercise-library' },
          ],
        },
        {
          label: 'Help',
          items: [
            { label: 'Help', slug: 'help' },
            { label: 'FAQ', slug: 'faq' },
            { label: 'Support Lyftr', slug: 'support' },
            { label: 'Privacy policy', slug: 'privacy' },
            { label: 'Terms of use', slug: 'terms' },
            { label: 'Delete your account', slug: 'delete-account' },
          ],
        },
      ],
    }),
  ],
});
