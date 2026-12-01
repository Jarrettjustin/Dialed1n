# v49: employee onboarding page

Applies to every company except Affordacare, which keeps its own two-step ACA
portal (Onboarding documents, FFM tutorial) exactly as before.

Onboarding tab (was "Onboarding documents")
- New row above Step 1:
  - GT-Agencies / Alliance invite card, rebuilt from the invite PDF with both
    links working (fast track the Alliance; onboarding text instructions) and
    an "Open the invite PDF" link (hiring/employee/gt/).
  - "If you started the onboarding process then did not complete all of the
    carrier requests" card with the 3 steps, the Thealliancecontracting.com
    link and contracting@naaleads.com.
- Step 1: Complete Your Onboarding is unchanged.
- "Upload Documents" is now "Upload Releases (if needed)".
- Labels: E&O Certificate (no longer optional), AHIP Certification ( optional ),
  PDB Form ( optional ), in the Step 1 list and the checklist.
- Required Document Checklist has the subtitle "Let us know which ones you
  need help with obtaining." Ticking a row marks it "Need help".
- "Submission Progress" is now "Need Help Obtaining a Document?": the same
  documents as chips (kept in step with the checklist), a count, and
  "Send to my employer", which sends a Question (topic Medicare) to the
  employer's Questions inbox listing the documents. The reply shows in
  Message Management. The selection is saved per employee (employeeState
  .needHelp). This does NOT tick the employer's Documents tab.

Sidebar
- Onboarding, Messages (was Contracting), Message Management (new; opens the
  Need Help page, link /hiring/employee/#help). Join training and Start working
  are removed. The "Need help? Visit our Help Center" card stays.
- Phone: the tab bar now sits directly under the header (it used to leave an
  82px gap on the employee page).

Server
- netlify/functions/chat.mjs gets the same firebase-admin packaging fix as v48,
  so the onboarding assistant no longer answers "Request could not be completed."
  It is still limited to the companies in CHAT_ALLOWED_TEAMS (Affordacare by default).

Test: node tests/v49-onboarding.cjs (40 checks).
