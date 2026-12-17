# Browser practice history sync

Stage 4 connected the FastAPI sign-in flow to Practice History. The browser
keeps pending sessions and server history in separate fields in the
account's IndexedDB records. A short-lived localStorage journal covers
session stops during tab hide and close. A session can sync after the
browser opens the app again.

The open app can continue practice during a connection loss once the lesson
and its audio have loaded. Startup, session completion, reconnect and
reauthentication trigger sync. The server uses session IDs to accept safe
retries, and keeps the first accepted record when IDs conflict. Full and
daily downloads include sessions waiting to sync.

See the [Stage 4 roadmap entry](../backend-migration.md#stage-4-implementation)
for verification and [Practice History](../practice.md#practice-progress)
for the browser workflow.
