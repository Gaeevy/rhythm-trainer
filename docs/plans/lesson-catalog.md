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

## 3. Add Base Velocity

- Start with Basic Drills. Save a per-lesson Free or target setting and show
  feedback on the existing meter. Record the effective setting in history.
- Test normal strokes near the target and relative ghost and accent limits.
  Check tracks without normal strokes and the playable MIDI range on the kit.
- Calibrate Stability and score weights with recorded trials. Check the effect
  on Mastery before changing scoring. Keep previous session scores intact.

## 4. Manage lessons through the API

- Store lesson JSON and catalog fields in SQLite. Seed once and preserve
  subsequent edits across releases. Retain the static catalog for local use.
- Add validated owner operations for JSON creation, updates and archiving,
  catalog and lesson reads, a CLI and JSON export. Test revision changes,
  duplicate IDs, authorization and relative backing URLs.
- Verify a new exercise appears after refresh without a deployment. Follow
  the [backup policy](../operations/backups.md#back-up-the-volume-and-history)
  before a production migration.
