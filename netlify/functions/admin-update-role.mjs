/* Modern Netlify Functions wrapper for the pre-existing admin-update-role Lambda-style handler.
   The business logic, authentication, and Firebase checks remain unchanged.
   `export default` opts into the current runtime (no 4 KB Lambda env cap). */
/* Ship firebase-admin with this function. The legacy handler loads it with a
   lazy require(), which Netlify's bundler can't see, so without this static
   import the package was left out and every request failed with
   "Request could not be completed." (v48). */
import 'firebase-admin';
import legacy from '../lib/legacy/admin-update-role.cjs';
import { adaptLegacyHandler } from '../lib/modern-adapter.mjs';

export default adaptLegacyHandler(legacy.handler);
