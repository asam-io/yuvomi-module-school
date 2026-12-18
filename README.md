# Yuvomi Module: School (`school`)

**English** | [Deutsch](README.de.md)

A third-party module for [Yuvomi](https://github.com/yuvomi) (Manifest Version 1) that organizes everyday school life per child: **multi-term weekly timetables**, **gradebook (exams & report cards)**, **linked school documents with parent tasks**, and two **dashboard widgets**.

The module runs entirely in the browser against Yuvomi's built-in REST APIs (`schedule`, `documents`, `tasks`) — **no custom backend or extra container required**. Includes full **English** and **German** UI translations (`locales/en.json`, `locales/de.json`).

![School Module Vorschau](screenshot.jpeg)

## Features

- **Weekly Timetables (Mon–Fri) per Child & Term**
  - Manage multiple timetables per child across school years and terms (`Term 1` / `Term 2`) with a built-in switcher.
  - When creating a new term or setting up another child, choose to **copy an existing timetable completely**, **copy only its time grid & breaks**, or start from a **brand-new timetable** (works with both the child's previous term and another child's timetable).
  - Fast lesson entry: clicking an empty slot offers one-tap chips for all existing subjects of the child in the current term, plus free input for new subjects.
  - **Per-child subject ↔ teacher assignment:** Once a teacher is assigned to a subject for a child, it auto-fills as the default for further periods (still overridable per slot). Editing a teacher or room on an existing slot asks whether to apply the change to all other periods of that subject.
  - Read-only by default — an inline **Edit** toggle directly on the timetable page prevents accidental changes.
  - Consistent **subject colors** across all children (20 curated colors, customizable in Admin Settings) and smart line-wrapping (max 1 line break, preferring breaks after `/`).
- **Gradebook & Report Cards**
  - Automatically imports subjects from each child's timetable (sharing the same colors) and displays each child's **assigned teacher** next to the subject. Non-graded subjects can be hidden and restored at any time.
  - Track exams, quizzes, oral grades, and other assessments (`1+` through `6`, `2-3`, `1.5`) by school year and term, with automatic subject and overall averages.
  - Mid-term and final report cards with strict whole-grade selection (`1`–`6`).
  - Bidirectional subject renaming: renaming a subject in Grades asks whether to update the Timetable too — and vice versa.
- **School Documents & Parent Tasks**
  - Displays and manages school-related documents (`category=school`) per child directly from Yuvomi's Documents module (upload, inline preview, download, and assigning existing files).
  - Optional when uploading or from the document preview: automatically creates a linked task visible **only to parents** (`visibility: "assignees"`, `points: 0`) with a return due date and the parent letter attached.
- **Dashboard Widgets**
  - **School Today:** Shows each child's start time (including period number, e.g. `P1` / `P2`), end time, and current or next period.
  - **Timetable:** Today or compact weekly timetable right on the dashboard.
- **Admin Settings & Full Uninstall Cleanup** (*Settings → Modules → School*)
  - Displays only children by default; additional household members can be enabled with a toggle.
  - Collapsible subject color picker and household-wide default period/break durations.
  - **Complete Schedule cleanup:** A double-confirmed purge action removes every timetable, time slot, grade, break, color, teacher default, setting, and unused school custom field from Yuvomi's Schedule module before uninstalling (while keeping Documents and Tasks intact).

## Installation in Yuvomi

### Option 1: Directly from Yuvomi Settings (Recommended)

1. Make sure `MODULES_ALLOW_WEB_INSTALL=true` is enabled in your Yuvomi environment configuration.
2. As an admin in Yuvomi, open **Settings → Modules → Add custom module**.
3. Under **From GitHub**, paste this repository address:
   ```text
   https://github.com/emdotdub/yuvomi-module-school
   ```
   *(Without a tag, Yuvomi automatically installs the latest GitHub release, e.g. `v1.0.0`.)*
4. Enable the module under **Settings → Modules → Active modules** (newly installed modules start disabled by design).

### Option 2: Manual Installation in `modules/`

1. Copy the `modules/school/` folder from this repository into your mounted Yuvomi `modules/` directory so that `modules/school/module.json` exists.
2. Yuvomi detects the module at runtime without rebuilding the container.

## Required Yuvomi Permissions

| Feature | Built-in API | Notes |
|---|---|---|
| Timetable, Grades & Settings | `schedule` | At least read access for children; write access for own plans, or admin for all children. |
| School Documents | `documents` | Optional — without access, only the Documents tab is disabled while Timetable & Grades continue working. |
| Tasks for Parent Letters | `tasks` | Optional — the task creation toggle only appears when the user has write access to `tasks`. |

## Note on the Built-in Schedule Module

Period time slots and the three custom fields (`Subject`, `Teacher`, `Room` — or `Fach`, `Lehrkraft`, `Raum` in German) are stored in Yuvomi's `schedule` module. Subject colors, module settings, breaks, teacher defaults, and grades are stored separately in historical metadata overrides (`1990-01-01` onward) so the Shift Types list in Schedule stays clean. If you ever decide to remove this module, run the built-in cleanup function under **Settings → Modules → School** first to leave zero traces in Schedule.

## License

Released under the [MIT License](LICENSE).
