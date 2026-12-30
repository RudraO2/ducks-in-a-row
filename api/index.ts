import { handle } from '../src/server/app.js';

/** One hosted function for every route. The work is in src/server/app.ts. */
export default { fetch: handle };
