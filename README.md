# Focus Room

A quiet desk to work at: a focus timer on the monitor, your top three priorities, a brain dump diary, and reminders on the chalkboard. Formerly Locked In Room.

The monitor previews your first unfinished priority and its time box. Choose "Start priority" (or press Space) to begin, or use a priority's play button to pick another task. The chalkboard keeps current and overdue reminders visible, with a compact preview of the next one; click the preview or "Reminders" to open the full list.

Reset stops the timer, restores the default length, and clears the task from the monitor. Your priorities stay on the note; use a priority's play button to choose it again. With no priority chosen, "Start focus" asks what the session is for before it starts.

During a focus session, press D to jot a stray thought into the brain dump without stopping the timer. The break pop-up lists what you caught. Reminders and the repeating timer stay held while you work or pause, unless marked Urgent. Reset ends that protection. Switching to another priority asks for confirmation and records a session stopped early when time was spent.

When a focus session ends, choose "Task finished" to cross it off the priority list, or "Continue after break" to keep that task ready for another session. The break clock starts after this choice. This pending choice survives reloading the page.

Settings shows the last 7 days: completed sessions, session time, tasks, and sessions stopped early. Every completed session of a minute or more counts; shorter ones are treated as tests. Session time measures the timer, not your attention.

Open it at https://toneyzhen.github.io/focus-room/, or open `index.html` in a browser. There's nothing to install. Your data stays in that browser's local storage.

Each browser keeps its own copy, and so does each address you open the page from, so the live site, `localhost:8123` and a double-clicked `index.html` are three separate rooms. Stick to one. To back up or move everything, open Settings in the top-right corner and use "Download backup", then "Restore from a backup" in the other room. Restoring replaces what's there. Browsers can clear a site's data, so after two weeks without a backup the chalkboard reminds you.

`node check.mjs` checks the page for duplicate or missing element ids, and tests the reminder, timer-length, stats and backup rules.

Choose "Pop out timer" for a small task and countdown window with pause/resume and "Dock back". Keep the room open; closing or reloading it closes the small window. Allow browser pop-ups if prompted. Supported browsers use an always-on-top Picture-in-Picture window without an address bar. Other browsers use a regular popup window.
