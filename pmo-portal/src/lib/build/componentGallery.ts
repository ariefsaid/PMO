import type { Plugin } from 'vite';
import { isDeployBuild } from '../../../../scripts/sourcemapPolicy.mjs';

/**
 * #2494: the component gallery (`/component-gallery`) is for judging the shared parts, never for a customer. The development server
 * has it. A build has it only when it is known to be a preview: a Cloudflare Pages branch other than `production`, or
 * `COMPONENT_GALLERY=1` on a local build. Every other build leaves it out, so a forgotten setting hides the page.
 */
export function includesComponentGallery(command: 'serve' | 'build', env: NodeJS.ProcessEnv): boolean {
  if (command === 'serve') return true;
  if (isDeployBuild(env) || /^prod(uction)?$/i.test((env.VITE_APP_ENV ?? '').trim())) return false;
  return env.COMPONENT_GALLERY === '1' || (env.CF_PAGES === '1' && Boolean(env.CF_PAGES_BRANCH));
}

/** Sets `import.meta.env.VITE_COMPONENT_GALLERY` as a constant, so a build without the gallery drops its route and its import. */
export function componentGallery(env: NodeJS.ProcessEnv = process.env): Plugin {
  return {
    name: 'component-gallery',
    config: (_config, { command }) => ({
      define: { 'import.meta.env.VITE_COMPONENT_GALLERY': JSON.stringify(includesComponentGallery(command, env)) },
    }),
  };
}
