/** Project-wide constants. The project name lives in ./appName.ts, the donation link in ./donation.ts. */
export { APP_NAME } from './appName';
export { DONATION_URL, supportPath, THANKS_PATH } from './donation';

export const APP_REPO_URL = 'https://github.com/marioschoch/learnanatomy.org';

/** Where the pipeline output is served from (relative to the site root). */
export const MODELS_BASE_URL = `${import.meta.env.BASE_URL}models/`;
/** The female body has its own folder with the same layout (pipeline: `npm run assets:female`). */
export const bodyBaseUrl = (body: 'male' | 'female') =>
  body === 'female' ? `${MODELS_BASE_URL}female/` : MODELS_BASE_URL;
