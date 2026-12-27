# Lesson catalog and practice settings

Keep the practice menu small and make it possible to add lessons without
deploying the app. Preserve lesson IDs, assessment revisions, saved settings
and history across catalog changes.

## 1. Simplify the catalog — implemented

- Move Jazz Paradiddles chapters 03–06 to [test fixtures](../../test/fixtures/jazz-paradiddles/).
  Keep their notation, MIDI and assessment regression coverage.
- Show the 17 remaining lessons in one folder. Keep the pedal preparation
  before the first full pedal pattern and count only 16 BPM targets.
- Use the [title convention](../authoring/lessons.md#add-a-lesson).
  Verify menu navigation, folder progress and unchanged revisions.

## 2. Define lesson metadata — implemented

- Use [schema v3](../authoring/lessons.md#json-schema) with explicit ID, group and order. Separate catalog
  metadata, musical content and practice defaults. Keep v1 and v2 readable.
- Define when Target BPM and Stability apply. Validate the migrated catalog
  against current order, exact ticks and [revisions](../development/history-format.md#lesson-revisions).

## 3. Add Base Velocity — implemented, kit calibration pending

- [Base velocity](../practice/controls.md#base-velocity) defaults to 60 in all
  lessons with snare notes. Automated MIDI trials cover thresholds, scores, Mastery and history.
- On the MPS-850, repeat Singles and Moving accents at the same BPM in Free,
  at 40 and at 60. Check quiet hit registration, separation between hands
  and whether [the new weights](../development/assessment.md#practice-analytics)
  reward controlled playing. Confirm the thresholds with those sessions.

## 4. Manage lessons through the API — implemented

- [Catalog CLI and API](../authoring/catalog.md) support creation, replacement,
  archiving, restoration and export. The browser checks creation and archiving
  across refreshes. [Local examples](../development/setup.md#local-lessons) are independent of production.
- Before a production migration follow the
  [backup policy](../operations/backups.md#back-up-the-volume-and-history).
  Verify the deployed catalog and complete the kit calibration above.
