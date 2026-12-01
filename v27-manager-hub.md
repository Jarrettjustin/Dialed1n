# Manager training hub — version 27

Managers now land on Training after sign-in. The hub and call-upload form follow the supplied reference layouts and copy, with the existing Dialed1n logo, navy sidebar, blue practice tabs, and hero artwork.

Clone a Top Employee and Coach & Critique a Call both open the same existing import workflow. Each card's Upload call recording and Start button lead to the same Create a Training Scenario form. Speaker review, per-line feedback, scenario editing, saving and publishing continue through the existing workflow.

The greeting uses the signed-in manager's first name. Practice counts and saved sets use real team data. The three category tabs filter saved practice sets. Existing editing and publishing actions remain below the cards. Import model controls remain available under Advanced settings.

Deployment: deploy this complete project to the existing Netlify site using its existing Functions deployment workflow. Keep the existing Firebase configuration and server environment variables. Netlify Functions are still required for AI transcription and speaker separation.

Validation: desktop and 390px phone-width browser checks for both entry routes, time ranges, missing-upload validation and responsive layout; manager hub route/filter test; 17 employee hub checks; 26 editor deletion/Undo/audio lifecycle checks; 36 mocked import/backend checks. Live Firebase sign-in and paid AI transcription were not exercised.
