# Study plans in Life OS

Open Academics → On this device or Academics → Account. Add or select a course, then open Plans. Each course can have several plans. Pick the course for the correct term before saving. A professor and exam date are optional.

## Three ways to start

- Enter one topic per line or add topic names and material titles already captured for that course. Choose available weekdays, minutes per session, an optional finish date and a minimum delay for independent practice. The preview assigns one activity per available day. It asks you to adjust the schedule if it cannot fit before the deadline.
- Choose **Import plan** and select a local `study.json` with schema `exam-prep/1`. A ready or partial packet with covered actions can populate the editor. Review the list and set dates before saving. Only the covered action labels and numeric guide, practice and key page references carry over. The app skips missing or excluded objectives. An exam date or lecture announcement needs separate confirmation.
- Select a dated plan with schema `life-os-study-plan/1`. Inspect the activities and dates before saving. Keep stable IDs when revising the same plan. An import updates matching open activities and keeps unlisted steps. A completed step retains its original date. If the activity changes, give it a new ID. Importing a plan never transfers credit. An export is a reusable schedule without completion dates.

A course file can include any supported study mode or `independent`. For example, the following file works with a course named BIO 171.

```json
{
  "schema": "life-os-study-plan/1",
  "course": "BIO 171",
  "id": "unit-one",
  "title": "Unit 1 review",
  "steps": [
    {
      "id": "signal-pathways",
      "date": "2027-01-20",
      "minutes": 25,
      "title": "Cell signaling",
      "mode": "instruction",
      "action": "Trace a signal through the assigned diagram and explain the effect of blocking one step.",
      "reference": "Unit 1 lecture, slide 12",
      "phase": "First pass"
    },
    {
      "id": "signal-retest",
      "date": "2027-01-27",
      "minutes": 15,
      "title": "Cell signaling",
      "mode": "independent",
      "action": "Draw the pathway from memory. Check it once the attempt is complete.",
      "phase": "Delayed review"
    }
  ]
}
```

## During the week

Daily OS links to the first unfinished activity in each schedule. Calendar shows unfinished activities for its selected date. These are flexible dates. They do not reserve calendar time, affect grades or create tasks on external calendars.

Open an activity to see its instructions and reference. An assisted step has a copyable prompt. Independent practice links to Without AI. Logging evidence is separate from ticking a box. A scheduled retest is a prompt to practice. The study tracker determines mastery from separately recorded evidence. Edit an open session to change the date, duration or action. Moving a session does not shift future dates. Check the timing of its paired review after a move.

## Storage and release

The study pipeline from PR 56 provides courses, sources, exams and practice records. This feature adds `supabase/migrations/20261214000000_study_plans.sql` after the study pipeline migration. Authenticated saves use the selected account and course with revision checks. Resolve conflicts by reloading and reviewing the newer schedule. Avoid storing raw question text, recordings, transcripts, credentials or answers in schedule fields. The schedule importer reads selected files in the browser. It never contacts Hedy or Canvas.

**On this device** works independently of the account connection. Plans and checkmarks survive a reload in the same browser profile. Linked source material is read again from the Mac folder. Other manual study records are temporary drafts in this mode. Export a copy of the schedule before clearing browser data. A signed-in user can choose the device workspace explicitly. Daily OS and Calendar use account plans when signed in and device plans when signed out.

## Course inbox

This is a single-owner Mac integration. The hosted app has no Hedy or Canvas credentials and no job that calls an AI model. The browser reads the selected folder locally. Only link the dedicated folder on a private browser profile. Anyone with access to the browser profile could view the linked material.

1. From a trusted checkout with dependencies installed, run `bash sync/install-mac.sh`. This needs the macOS command line tools and Node 22 or newer at `/usr/local/bin/node`. It creates a private inbox under the home directory, a helper under Library/Application Support/Life OS School Sync and a personal launch agent. It also adds Connect Life OS Sources and Refresh Life OS under Downloads/School/Planning.
2. Use saved exports alone or open Connect Life OS Sources for the owner's own accounts. The optional Mercer Canvas adapter is for developer testing with your own account where institution rules allow it. Do not collect anyone else's token. A distribution for multiple users needs institution-approved OAuth. Hedy supports US personal topics here. Its API needs Pro and synced sessions. Enter values only in the Mac prompts. The helper saves them to macOS Keychain. Return keeps any existing entry.
3. In desktop Chrome on the Life OS site, select Academics → On this device → Link course inbox. Select only **Life OS Course Inbox** in your home directory. The app reads only `life-os-sources.json`. Folder access may need renewal. **Open snapshot** is a one-time alternative. Browser data stays separate from the account workspace. The folder is checked on focus and every two minutes while the page is visible. **Read latest** rereads the snapshot. **Refresh Life OS** runs the collector.
4. A scheduled refresh runs on login and every four hours while the Mac session is available. When access to Downloads is unavailable, the collector keeps the previous archive and can still refresh live courses. The timestamp describes the run. Always check provider warnings. A course can contain historical items even if it is no longer current. New courses come from active student enrollments. Use matching course codes for personal Hedy topics. Ambiguous matches are skipped. To resolve an ambiguity, edit the private `courses.json` in the helper folder. The optional `bindings` object maps Canvas course IDs to Hedy topic IDs. The optional `aliases` object maps an exact Hedy topic name to a course code. A topic with saved history cannot silently move between courses.
5. Choose a course → Hedy · Canvas · Doc. Search filters the saved titles, dates and text for the download and synthesis prompt. **Download selected text** exports the available text. The synthesis prompt clips each item at 6,000 characters. Review private material before sharing any of it. Neither action sends anything to an AI automatically.

### Coverage

Live Canvas reads course records, syllabus text, modules, pages, announcements, assignment descriptions, dates, file links and quiz listings. It never starts an attempt, submits work or downloads arbitrary attachments. Hedy reads matched personal lecture notes, transcripts and highlights. Batches resume on later runs. Live text can be shortened to 16,000 characters per Canvas item and 60,000 per Hedy session. Failed reads keep prior material. This is a collection archive and does not mirror deletions.

Saved files are kept separate from live sections. The scanner looks for course-coded directories in Downloads/School, the newest corresponding dated Hedy Markdown export in Downloads, and study plans ending in ` - Life OS.json` under each course's Study folder. It indexes saved Canvas, Canvas Sources and course_files_export subdirectories. PDF, PPTX and DOCX text is best effort, up to 60,000 characters per file. Figures, equations, images, scans and media can require the original. A new plan can seed a browser once without checkmarks. Reloads preserve progress. A deleted plan can be added again using the plan importer.

### Pause or disconnect

Unlink removes the browser folder reference. Revoke browser permissions separately if necessary. To remove only the two saved personal access entries, run `"$HOME/Library/Application Support/Life OS School Sync/SchoolSync" disconnect` and revoke access at the providers. To stop the schedule, run `launchctl bootout gui/$(id -u)/app.chancetheory.school-sync` and move `~/Library/LaunchAgents/app.chancetheory.school-sync.plist` out of LaunchAgents. These steps keep your existing local archive. Check contents before deleting private files or browser data.

For development, run `npm run check`, `npm test` and `npm run build`. Verify account saves and conflicts in an isolated database before relying on account sync.
