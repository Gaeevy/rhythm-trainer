# Song folders and lesson titles

The lesson menu showed nested folder paths as top-level choices. This made one
song appear as several choices and truncated the paths on narrow screens.

The menu now follows the folders under `Songs/`. Each song keeps its MIDI files
and lessons together, with the section and exercise number in the lesson title.
On wide screens, hovering opens the lesson list beside the song list. On narrow
screens, the lesson list replaces the song list in the same panel. Moving the
files preserves their lesson IDs and saved settings.

See the [lesson guide](../lessons.md#add-a-lesson) for the current format.
