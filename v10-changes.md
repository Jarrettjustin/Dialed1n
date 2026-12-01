# v10 changes

Files changed: `training/index.html`, `training/styles.css`, `training/manager.html` (cache version only).

1. **Managers no longer land on the agent page.** The trainee page (`training/index.html`) now sends any signed-in manager/staff account to `manager.html`. Add `?practice=1` to the address (`/training/?practice=1`) if a manager wants to try the trainee screens on purpose.
2. **Log Out button restyled.** It's now a flat row matching the menu items, with a small icon and a soft red highlight on hover.
3. Cache versions bumped to `?v=10` so browsers pick up the new CSS after you deploy.

No server, Firebase, or import changes.
