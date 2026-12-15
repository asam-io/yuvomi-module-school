# Changelog

All notable changes to this Yuvomi module are documented in this file.

## [1.0.1] - 2026-12-15

### Added
- **Week-Based Timetable Navigation & A/B Weeks:** Week stepper (`<` / `>` / `Today`) above the weekday headers displaying the Monday–Friday date range, calendar week, and optional **Week A / Week B** indicator (`cycle_length: 14`, fully native to Yuvomi's Schedule module). Existing 7-day timetables can be upgraded to A/B weeks anytime with automatic copy of Week A into Week B.
- **One-Time Schedule Exceptions ("One-time change"):** With edit mode off, click any lesson or free period to cancel (`Cancelled`, struck-through and faded), modify subject/teacher/room, or fill a free slot for that specific date only — synced natively to Yuvomi's Schedule module (`overrides` + `extras`). Modified entries retain the previous subject's color with light diagonal hatching and a `repeat-off` icon directly after the subject name.
- **Global Task Reminders & Dashboard Notices:** Optional global reminder switch inside the one-time change dialog creating a Yuvomi task (`points: 0`) with a linked reminder (`POST /api/v1/reminders`) and smart future-time defaults. Today and tomorrow change notices appear automatically on the School page and in the **School Today** dashboard widget.
- **OpenHolidays School & Public Holiday Integration:** Reads `/api/v1/calendar/holidays` to show a holiday banner (whole week, from/until a day, or single day), fade holiday columns in the grid, warn when editing a holiday date, and reflect holidays in both dashboard widgets (including weekend lookahead to Monday).
- **Edit Scope Selector & Split Validity Dates:** In edit mode, choose between **All weeks (including past)** *(default)* and **From this week** (cleanly splits the timetable via `valid_from` / `valid_until`). Deleting a split automatically reopens the adjacent predecessor plan, and `valid_from` / `valid_until` can be inspected and edited in *Manage timetable*.

### Changed
- **Compact Header Overflow Menu:** Moved the edit mode trigger, *Manage timetable*, *Create new term*, and *Settings* into the `...` menu next to the **School** page title so no extra toolbar row is taken.
- **Shared by Default on Creation:** New timetables are now shared with the household by default, replaced by an opt-in **Save as draft** switch (default off).
- **Consistent "Free period" Label:** Unoccupied periods display a calm **Free period** label across phone, tablet, and desktop in view mode; `+` icons appear only in edit mode.
- **Multi-Split Grade Renaming:** Renaming a subject (or syncing its teacher) from the Grades tab now updates all timetable splits/plans of that child.

### Fixed
- Fixed locale key collision (`menu` vs. `menu.*`) that caused the header/navigation label to fall back instead of showing localized *Schule* / *School*.
- Fixed tablet/iPad table header overflow so *Holiday* / *Today* badges wrap cleanly inside their day column.
- Fixed mobile overflow on the edit-scope selector bar.
- Fixed bidirectional subject renaming to reliably prompt every time (including case-only renames).
- Fixed pattern dropdown pinning for split plans, synchronized plan renaming with term metadata, prevented quick-share from deactivating non-overlapping historical splits, avoided duplicate reminder tasks on re-edit, migrated future exception slot keys when period times change, and strengthened the uninstall cleanup against orphaned Schedule overrides/extras.

## [1.0.0] - 2026-12-14

### Added
- Initial public release with multi-term weekly timetables (Mon–Fri) per child, quick-pick subject chips, per-child subject ↔ teacher defaults, household-wide subject colors, gradebook & report cards, linked school documents with parent tasks, two dashboard widgets, double-confirmed Schedule cleanup, and full English/German localization.
