# Changelog

All notable changes to this Yuvomi module are documented in this file.

## [1.0.0] - 2026-12-14

### Added
- **Multi-Term Weekly Timetables (Mon–Fri) per Child:** Manage separate timetables per school year and term with instant template creation: copy an existing timetable completely, copy only its time grid & breaks, or start fresh (from the child's previous term or from another child).
- **Quick-Pick Timetable Entry:** Clicking an empty slot shows one-tap chips of all existing subjects in the child's current term alongside free input for new subjects.
- **Per-Child Subject ↔ Teacher Assignment:** Remembers each child's default teacher per subject automatically (overridable per period), asks whether teacher/room edits should apply to all other periods of that subject, and displays assigned teachers in the Grades overview.
- **Edit Lock Toggle:** Read-only by default with an inline **Edit** switch on the timetable page to prevent accidental edits.
- **Household-Wide Subject Colors:** 20 distinct, automatically assigned colors consistent across all children, customizable via a collapsible list in *Settings → Modules → School*.
- **Gradebook & Report Cards:** Dedicated **Grades** tab per child with automatic subject sync from the timetable, assigned teacher display, exam tracking (`1+` through `6`), mid-term & final report cards (whole grades `1`–`6`), averages, hideable non-graded subjects, and bidirectional subject renaming between Timetable and Grades.
- **School Documents & Parent Tasks:** **Documents** tab connected to Yuvomi's Documents module (`category=school`) with direct uploads, inline preview, existing-document assignment, and optional parent-only linked tasks (`visibility: "assignees"`).
- **Dashboard Widgets:** **School Today** (start period/time, end time, current/next class) and **Timetable** (today or compact week).
- **Complete Schedule Cleanup (Double Confirmed):** Admin purge action under *Settings → Modules → School* to cleanly remove all School module entries from Yuvomi's Schedule module prior to uninstalling.
- **Internationalization:** Full English (`locales/en.json`, default fallback) and German (`locales/de.json`) translations via `/i18n.js`, plus English and German READMEs.
