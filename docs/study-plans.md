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

## From a packet to a study chat

Open Academics → On this device. Link only the dedicated **Life OS Course Inbox** folder from a private browser profile. Choose your course, open Plans and select a packet when there are several. **Get packet PDF** checks the local file against its recorded hash and downloads it with the original filename. **Open ChatGPT** opens a blank page. Attach the PDF yourself. Use **Save chat link** with your own conversation address to return later. Public share links are rejected. The link stays in the browser profile, separate for each packet. When the packet changes, attach the revised PDF in the conversation.

No AI calls, background jobs, automatic uploads, sign-in keys or live enrollment lookups are used for packet collection. The page rereads the selected local index on focus and every two minutes while visible. Unlinking removes its saved folder reference. Browser permissions may also be revoked separately. **Open snapshot** reads the index once and displays original packet paths for browsers without folder access. Use the original PDF in School if the browser cannot open a folder.

### Local index for Mac

In a trusted checkout with dependencies installed, run `bash sync/install-mac.sh`. It requires the macOS developer tools and Node 22 or newer at `/usr/local/bin/node`. It installs a local indexer under Library/Application Support/Life OS School Sync and creates **Refresh Life OS.command** in Downloads/School/Planning. Run the refresh when a packet or saved class export changes. There is no timer on the Mac.

Under Downloads/School, each course has a directory like `ART 110/Study/Unit 1`. Place a verified main PDF and an exam-prep/1 study.json there. The course ID must match its folder, allowing hyphens in place of spaces. The indexer checks the filename, PDF header, size and supplied hash. For folders without a manifest it recognizes files starting with the course code and a dash and ending with Study Guide, Study Packet, Practice-First Packet or Full Context. These are marked as unchecked. The inbox keeps a private copy of the main PDFs and existing older versions. Unlinking leaves the files intact.

Keep optional life-os-study-plan/1 schedules under Study, named with the suffix ` - Life OS.json`. A new schedule is added once per browser profile without marking work complete. Use the importer to review schedule revisions. Preserve IDs across revisions.

The indexer also reads the latest matching local Hedy Markdown export and saved files under Canvas, Canvas Sources and course_files_export folders. Exact saved topic aliases may be mapped to course codes in the local courses.json file. PDF, PPTX and DOCX text is best effort, up to 60,000 characters per file. Figures, equations, scans and media may need the original. Archived inputs are kept across reads and may include older versions. Course sources can be searched and the available text downloaded. The manually copied synthesis prompt clips each item at 6,000 characters.

For development run `npm run check`, `npm test` and `npm run build`. Account features use the separate database migrations. Local study packets work independently of those migrations.
