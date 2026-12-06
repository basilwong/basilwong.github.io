import { existsSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { defineCollection, z } from 'astro:content';

const publicDirectory = resolve(process.cwd(), 'public');

const thumbnail = z.string().refine((path) => {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || /[?#]/.test(path)) {
    return false;
  }

  const assetPath = resolve(publicDirectory, `.${path}`);
  return assetPath.startsWith(`${publicDirectory}${sep}`)
    && existsSync(assetPath)
    && statSync(assetPath).isFile();
}, 'Thumbnail must point to an existing file inside public/.');

const httpsUrl = z.string().url().refine((url) => url.startsWith('https://'), {
  message: 'URL must use HTTPS.',
});

const portfolio = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string(),
    description: z.string(),
    thumbnail,
    order: z.number().int().nonnegative(),
    tags: z.array(z.string()).optional(),
    repoUrl: httpsUrl.optional(),
    liveUrl: httpsUrl.optional(),
  }),
});

export const collections = { portfolio };
