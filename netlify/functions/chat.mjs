/* Modern Netlify Functions wrapper for the pre-existing chat Lambda-style handler.
   The business logic, authentication, and Firebase checks remain unchanged.
   `export default` opts into the current runtime (no 4 KB Lambda env cap). */
/* Ship all of firebase-admin with this function. The legacy handler loads it
   with a lazy require(); only the subpaths usage.mjs imports were being
   packaged, so require('firebase-admin') failed and the onboarding assistant
   answered "Request could not be completed." (v49). */
import 'firebase-admin';
import legacy from '../lib/legacy/chat.cjs';
import { adaptLegacyHandler } from '../lib/modern-adapter.mjs';
import * as usage from '../lib/usage.mjs';

legacy.setUsage(usage);   /* v46: per-company metering + monthly limits */

export default adaptLegacyHandler(legacy.handler);
