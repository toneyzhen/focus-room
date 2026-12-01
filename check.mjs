// Run with `node check.mjs`. Catches duplicate ids and lookups of ids that don't exist, then tests the page's rules.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const used = [...html.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);

assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], 'duplicate ids');
assert.deepEqual(used.filter((id) => !ids.includes(id)), [], 'lookups with no matching element');
assert.ok(html.includes("STORAGE_KEY = 'lockedInRoom.reminders.v1'"), "sharing Reminder Bell's key lets its tab undo checkmarks");
assert.ok(!/(loadJSON|saveJSON)\('ssr_/.test(html) && !html.includes("e.key === 'ssr_"), "sharing Lamplight's keys lets its tab change the timer and stats");

// The page has no modules, so lift the rules out of it by name. Each ends at the first line that is just `  }`.
const source = (name) => {
  const found = html.match(new RegExp(`^  function ${name}\\b[\\s\\S]*?^  }`, 'm'));
  assert.ok(found, `function ${name} not found in index.html`);
  return found[0];
};
const names = ['pad', 'nowHHMM', 'skipDateFor', 'rawMinutesDiff', 'sortKey', 'nextStartTime', 'isOverdue', 'describeReminder', 'describeCountdown', 'isDue', 'nextNudgeAt', 'parseDuration', 'todayStr', 'daysBetween', 'updateStreak', 'checkRollover', 'countsAsSession', 'formatFocused', 'validTasks', 'fromOldList', 'leftOutOfBackups', 'isBackupKey', 'listItemsOk', 'readBackup', 'dayEntry', 'logSession', 'weekRows', 'backupDue', 'formatClock'];
const rulesAt = (when, stats) => {
  class FakeDate extends Date {
    constructor(...args) { args.length ? super(...args) : super(when); }
  }
  const noop = () => {};
  return new Function('Date', 'MISSED', 'stats', 'saveJSON', 'STORAGE_KEY', 'STATS_KEY', `${names.map(source).join('\n')}\nreturn { ${names.join(', ')} };`)(
    FakeDate, -1e6, stats, noop, 'lockedInRoom.reminders.v1', 'lockedInRoom.stats.v1');
};

// Ordinary dates, so a clock change can't shift the expected minutes.
const evening = rulesAt('2026-10-20T19:20:00');
const nextMorning = rulesAt('2026-10-21T00:30:00');
const nextDay = rulesAt('2026-10-21T19:20:00');

// A time already past when it's set means tomorrow, not overdue.
const tomorrowMorning = { time: '08:00', skipDate: evening.skipDateFor('08:00'), repeat: false, lastFiredKey: null };
assert.equal(tomorrowMorning.skipDate, '2026-10-20');
assert.ok(evening.sortKey(tomorrowMorning) > 0, 'a just-set past time must not be overdue');
assert.equal(nextMorning.sortKey(tomorrowMorning), 450, 'it counts down normally the next day');
assert.equal(evening.skipDateFor('19:20'), null, 'the current minute still rings now');
assert.equal(evening.skipDateFor('23:00'), null);
assert.ok(nextDay.sortKey(tomorrowMorning) < 0, 'it can be overdue the next day');

// Overdue, and a one-time reminder left over from the day it rang.
const rangToday = { time: '08:00', repeat: false, lastFiredKey: 'once', firedDate: '2026-10-20' };
assert.ok(evening.sortKey(rangToday) < 0);
assert.equal(evening.describeCountdown(evening.sortKey(rangToday)), 'overdue 11h 20m');
assert.equal(nextDay.sortKey(rangToday), -1e6);
assert.equal(nextDay.describeCountdown(-1e6), 'missed');

// Overdue only once the next task has started, counted from that moment.
const task = (time, extra) => ({ time, repeat: false, lastFiredKey: null, completed: false, ...extra });
const first = task('15:00'), second = task('18:00'), third = task('19:00'), later = task('21:00');
const day = [first, second, third, later];
assert.ok(evening.isOverdue(first, day), 'its next task started');
assert.ok(evening.isOverdue(second, day), 'its next task started');
assert.ok(!evening.isOverdue(third, day), 'started, and the next task has not');
assert.ok(!evening.isOverdue(later, day), 'not started yet');
assert.equal(evening.describeReminder(first, day), 'overdue 1h 20m', 'from when the second task started');
assert.equal(evening.describeReminder(second, day), 'overdue 20 min');
assert.equal(evening.describeReminder(third, day), 'started 20 min ago');
assert.equal(evening.describeReminder(later, day), 'in 1h 40m');
assert.ok(!evening.isOverdue(third, [third]), 'the last task of the day is never overdue that day');
assert.ok(!evening.isOverdue(first, [first, task('15:00')]), 'tasks at the same time do not make each other overdue');
assert.ok(evening.isOverdue(first, [first, task('18:00', { completed: true, completedDateKey: '2026-10-20' })]), 'a task finished today still started');
assert.ok(!evening.isOverdue(first, [first, task('18:00', { completed: true, completedDateKey: '2026-10-19' })]), "an earlier day's finished task is not today's");
assert.ok(!evening.isOverdue(first, [first, task('18:00', { skipDate: '2026-10-20' })]), 'a task set for tomorrow has not started');
assert.ok(!evening.isOverdue(first, [first, task('18:00', { lastFiredKey: 'once', firedDate: '2026-10-19' })]), "yesterday's missed task is not today's");
assert.ok(nextDay.isOverdue(rangToday, [rangToday]), 'a one-time task left from an earlier day still counts as missed');

// Ringing: this minute always, and anything skipped since the last check.
assert.ok(evening.isDue('19:20', '19:20', '19:20'), 'a reminder set for this minute rings');
assert.ok(evening.isDue('15:00', '14:58', '15:05'), 'a time slept through rings on waking');
assert.ok(!evening.isDue('14:58', '14:58', '15:05'), 'the last check already handled its own minute');
assert.ok(!evening.isDue('15:06', '14:58', '15:05'), 'a later time waits');
assert.ok(!evening.isDue('08:00', '19:20', '19:20'), 'opening the page does not ring earlier times');
assert.ok(evening.isDue('07:00', '', '08:00'), 'a new day checks from midnight');

// The repeating timer keeps its beat, even after a long gap.
const everyTwenty = 20 * 60000;
assert.equal(evening.nextNudgeAt(1000, everyTwenty, 1000), 1000 + everyTwenty, 'the next ring after one that just came due');
assert.equal(evening.nextNudgeAt(1000, everyTwenty, 999), 1000, 'not due yet, so no change');
assert.equal(evening.nextNudgeAt(1000, everyTwenty, 1000 + 3.5 * everyTwenty), 1000 + 4 * everyTwenty, 'missed rings are skipped, staying on the beat');

// Part-way through a minute: a started task reads as started right away, and countdowns round up.
const midMinute = rulesAt('2026-10-20T19:20:30');
assert.equal(midMinute.rawMinutesDiff('19:20'), -1, 'started 30 seconds ago');
assert.equal(midMinute.rawMinutesDiff('19:21'), 1);
assert.equal(midMinute.rawMinutesDiff('19:25'), 5);

// Streaks and the daily reset.
const statsOn = (date, lastActiveDate, streak) => ({ date, lastActiveDate, streak, sessions: 2, focusedSec: 3000 });
const streakAfterSession = (today, stats) => {
  rulesAt(today, stats).updateStreak();
  return [stats.streak, stats.lastActiveDate];
};
assert.deepEqual(streakAfterSession('2026-10-21T09:00:00', statsOn('2026-10-21', '2026-10-20', 3)), [4, '2026-10-21'], 'the next day adds one');
assert.deepEqual(streakAfterSession('2026-10-21T09:00:00', statsOn('2026-10-21', '2026-10-21', 3)), [3, '2026-10-21'], 'a second session the same day adds nothing');
assert.deepEqual(streakAfterSession('2026-10-21T09:00:00', statsOn('2026-10-21', '2026-10-18', 3)), [1, '2026-10-21'], 'a missed day starts over');
assert.deepEqual(streakAfterSession('2026-10-21T09:00:00', statsOn('2026-10-21', null, 0)), [1, '2026-10-21'], 'the first session ever');
const streakForDay = (day, stats) => {
  rulesAt('2026-10-21T09:00:00', stats).updateStreak(day);
  return [stats.streak, stats.lastActiveDate];
};
assert.deepEqual(streakForDay('2026-10-20', statsOn('2026-10-19', '2026-10-19', 5)), [6, '2026-10-20'], 'a session that ended yesterday while the page was closed still counts');
assert.deepEqual(streakForDay('2026-10-19', statsOn('2026-10-20', '2026-10-20', 5)), [5, '2026-10-20'], 'an earlier day than the last active one changes nothing');assert.equal(evening.daysBetween('2026-11-01', '2026-11-02'), 1, 'a 25-hour day when clocks go back');
assert.equal(evening.daysBetween('2026-03-08', '2026-03-09'), 1, 'a 23-hour day when clocks go forward');

const afterRollover = (today, stats) => {
  rulesAt(today, stats).checkRollover();
  return stats;
};
const nextDayStats = afterRollover('2026-10-21T00:01:00', statsOn('2026-10-20', '2026-10-20', 3));
assert.deepEqual([nextDayStats.date, nextDayStats.sessions, nextDayStats.focusedSec, nextDayStats.streak], ['2026-10-21', 0, 0, 3], 'a new day clears the totals and keeps the streak');
assert.equal(afterRollover('2026-10-22T00:01:00', statsOn('2026-10-20', '2026-10-20', 3)).streak, 0, 'a whole missed day ends the streak');
assert.equal(afterRollover('2026-10-20T23:00:00', statsOn('2026-10-20', '2026-10-20', 3)).sessions, 2, 'the same day changes nothing');

assert.ok(!evening.countsAsSession(59), 'under a minute is a test or a misclick, so it does not count');
assert.ok(evening.countsAsSession(60) && evening.countsAsSession(599), 'a minute or more counts');
assert.ok(!evening.countsAsSession(0) && !evening.countsAsSession(-1) && !evening.countsAsSession(NaN) && !evening.countsAsSession(Infinity), 'invalid durations never count');
assert.ok(evening.countsAsSession(600));

// Moving an old to-do list onto the priorities note: nothing may be lost, since the old list is deleted afterwards.
const note = [{ text: 'Essay', done: true, box: 45 }, { text: 'Gym', done: false, box: null }, { text: '', done: false, box: null }];
assert.deepEqual(evening.fromOldList(note), { tasks: note, extra: [] }, 'three entries are already the note, kept as they are');
const longList = ['a', 'b', 'c', 'd', 'e', 'f'].map((text) => ({ text, done: text === 'b' }));
assert.deepEqual(evening.fromOldList(longList), {
  tasks: ['a', 'c', 'd'].map((text) => ({ text, done: false, box: null })),
  extra: ['e', 'f'],
}, 'the first three open tasks go on the note and the rest to the diary; done ones are dropped');
assert.deepEqual(evening.fromOldList([]).tasks.map((t) => t.text), ['', '', ''], 'an empty list gives an empty note');
assert.deepEqual(evening.fromOldList('not a list'), { tasks: [0, 1, 2].map(() => ({ text: '', done: false, box: null })), extra: [] }, 'a broken list gives an empty note');

// Starting from the monitor chooses the first unfinished priority, without replacing an existing session.
const priorityRow = (text, done = false, box = '') => ({
  text: { value: text }, box: { value: box }, row: { classList: { contains: () => done } },
});
const prepare = (rows, state) => {
  const timer = { mode: 'focus', task: null, boxRow: null, total: 1500, remaining: 1500, ...state };
  new Function('priorityRows', 'timer', 'settings', 'sessionLength',
    `${source('boxMinutes')}\n${source('nextPriority')}\n${source('preparePriority')}\npreparePriority();`
  )(rows, timer, { focus: 1500 }, () => timer.total);
  return timer;
};
const priorities = [priorityRow('Finished', true), priorityRow('  Write the draft  ', false, '15'), priorityRow('Review', false, '45')];
const prepared = prepare(priorities);
assert.deepEqual([prepared.task, prepared.boxRow, prepared.remaining], ['Write the draft', 1, 900], 'skip completed tasks and use the selected time box');
assert.equal(prepare([priorityRow('   '), priorityRow('Next')]).task, 'Next', 'skip blank priorities');
assert.equal(prepare([priorityRow('Done', true)]).task, null, 'an empty note still allows a plain focus session');
assert.equal(prepare(undefined).task, null, 'initial rendering before priorities load is safe');
assert.equal(prepare(priorities, { task: 'Existing task' }).task, 'Existing task', 'keep an explicitly chosen task');
assert.equal(prepare(priorities, { remaining: 720 }).remaining, 720, 'resuming a paused session keeps its remaining time');
assert.equal(prepare(priorities, { mode: 'break' }).task, null, 'automatic breaks never select a task');
assert.equal(prepare(priorities, { priorityCleared: true }).task, null, 'Start focus after Reset does not silently reselect a priority');

// Reset must clear both the saved selection and its rendered preview, leaving the note intact.
const noteBeforeReset = JSON.stringify(priorities);
const resetResult = new Function('priorityRows', `
  var timer = { mode:'focus', running:true, endAt:123, remaining:540, total:900, task:'Write the draft', boxRow:1 };
  var settings = { focus:1500, break:300 }, tickHandle = 123, saved, HELD_KEY = 'held', timerRestored = true, taskFinishedBtn = null, takeoverEl = null;
  function loadJSON(key, fallback){ return fallback; } function saveJSON(){}
  var digitsEl = {}, startBtn = {}, skipBtn = { style:{} }, ringProgress = { style:{} }, CIRC = 578;
  var ringNote = { classList:{ toggle:function(){} } };
  var document = { body:{ classList:{ toggle:function(){} } } };
  var MODE_START_LABELS = { focus:'Start focus', break:'Start break' };
  function clearInterval(){} function renderTitle(){} function renderPopout(){} function markBoxedPriority(){}
  function saveTimer(){ saved = JSON.parse(JSON.stringify(timer)); }
  ${['pad', 'formatMMSS', 'boxMinutes', 'nextPriority', 'sessionLength', 'startFresh', 'preparePriority', 'reset', 'render', 'applyTimer', 'isFocusing', 'isProtectedSession', 'loadList', 'releaseHeld'].map(source).join('\n')}
  reset();
  var display = [digitsEl.textContent, ringNote.textContent, startBtn.textContent];
  preparePriority();
  var taskAfterPrepare = timer.task;
  timer.priorityCleared = false;
  applyTimer(saved);
  var restoredDisplay = [digitsEl.textContent, ringNote.textContent, startBtn.textContent];
  applyTimer({mode:'focus', running:false, task:null, boxRow:null, total:1500, remaining:1500});
  var legacyPreview = ringNote.textContent;
  startFresh('focus', 900);
  preparePriority();
  return { saved, display, taskAfterPrepare, restoredDisplay, legacyPreview, selectedAgain:timer.task };
`)(priorities);
assert.deepEqual([resetResult.saved.running, resetResult.saved.endAt, resetResult.saved.task, resetResult.saved.boxRow], [false, null, null, null], 'Reset stops the timer and clears its task');
assert.equal(resetResult.saved.remaining, 1500, 'Reset restores the default duration instead of the priority time box');
assert.deepEqual(resetResult.display, ['25:00', "What's this session for?", 'Start focus'], 'Reset shows the default duration and an empty monitor');
assert.deepEqual(resetResult.restoredDisplay, resetResult.display, 'the cleared monitor survives reload or tab synchronization');
assert.equal(resetResult.taskAfterPrepare, null, 'starting or editing after Reset keeps the monitor clear');
assert.equal(resetResult.legacyPreview, 'Write the draft', 'older saved sessions do not inherit a previous Reset flag');
assert.equal(resetResult.selectedAgain, 'Write the draft', 'a fresh priority selection works after Reset');
assert.equal(JSON.stringify(priorities), noteBeforeReset, 'Reset leaves task text, completion and time boxes unchanged');

// The daily log behind the week in Settings.
const log = {};
evening.logSession(log, '2026-10-20', 1500, 'Essay');
evening.logSession(log, '2026-10-20', 900, 'Gym');
evening.logSession(log, '2026-10-20', 1500, 'Essay');
evening.logSession(log, '2026-10-18', 600, null);
assert.deepEqual(log['2026-10-20'], { sessions: 3, focusedSec: 3900, stopped: 0, tasks: { Essay: 3000, Gym: 900 } }, 'sessions, time and each task add up per day');
assert.deepEqual(log['2026-10-18'].tasks, {}, 'a session with no task still counts, under no task');
const week = evening.weekRows(log, '2026-10-20');
assert.deepEqual(week.map((d) => d.date), ['2026-10-20', '2026-10-19', '2026-10-18', '2026-10-17', '2026-10-16', '2026-10-15', '2026-10-14'], 'the last 7 days, newest first');
assert.deepEqual(week[0].tasks, ['Essay', 'Gym'], 'tasks by time spent');
assert.deepEqual([week[1].sessions, week[1].tasks], [0, []], 'an empty day');
assert.equal(week[0].weekday, 2, '20 Oct 2026 is a Tuesday');
assert.deepEqual(evening.weekRows({}, '2026-11-02').map((d) => d.date).slice(0, 2), ['2026-11-02', '2026-11-01'], 'the day the clocks go back is still one day');
const history = (value) => ({ lockedInRoomBackup: { 'lockedInRoom.history.v1': JSON.stringify(value) } });
assert.ok(evening.readBackup(history(log)), 'a real history restores');
assert.equal(evening.readBackup(history({ '2026-10-20': { sessions: '3', focusedSec: 0, tasks: {} } })), null, 'a day with broken numbers');
assert.equal(evening.readBackup(history([])), null, 'a history that is a list');

// During focus, reminders and the repeating timer wait for it to end; urgent reminders don't.
const rings = new Function(`
  var timer = { running:true, mode:'focus', endAt:123 }, shown = [], store = {}, HELD_KEY = 'held', timerRestored = true;
  function loadJSON(key, fallback){ return key in store ? JSON.parse(store[key]) : fallback; }
  function saveJSON(key, value){ store[key] = JSON.stringify(value); }
  function showNote(kind, text, id){ shown.push(text); }
  ${['isFocusing', 'isProtectedSession', 'loadList', 'dropHeld', 'ring', 'releaseHeld'].map(source).join('\n')}
  ring('reminder', 'Stretch', 'r1');
  ring('timer', 'Drink water');
  ring('reminder', 'Deleted meanwhile', 'r4');
  dropHeld(function(n){ return n.id === 'r4'; });
  ring('reminder', 'Leave for the airport', 'r2', true);
  var during = shown.slice(), saved = JSON.parse(store.held).map(function(n){ return n.text; });
  releaseHeld();
  var stillFocusing = shown.slice();
  timerRestored = false; timer.running = false; // a reload, before the saved running timer is back
  releaseHeld();
  var beforeRestore = shown.length;
  timerRestored = true; // restored while paused: protection continues
  ring('reminder', 'Arrived while paused', 'r5');
  releaseHeld();
  var whilePaused = shown.slice();
  timer.endAt = null; // Reset ends the protected session.
  releaseHeld();
  var after = shown.slice();
  releaseHeld();
  timer.mode = 'break'; timer.running = true;
  ring('reminder', 'Call back', 'r3');
  store.held = '"broken"'; timer.running = false; releaseHeld(); // a damaged value is ignored
  return { during, saved, stillFocusing, beforeRestore, whilePaused, after, again:shown.length, onBreak:shown[shown.length-1] };
`)();
assert.equal(rings.beforeRestore, 1, "a reload's first redraw, before the saved timer is back, lets nothing out");
assert.deepEqual(rings.during, ['Leave for the airport'], 'only the urgent one interrupts focus');
assert.deepEqual(rings.saved, ['Stretch', 'Drink water'], 'the held ones are saved, so closing the tab keeps them, and a deleted one goes');
assert.deepEqual(rings.stillFocusing, rings.during, 'nothing comes out while focus goes on');
assert.deepEqual(rings.whilePaused, rings.during, 'pausing and new reminders during pause keep the queue held');
assert.deepEqual(rings.after, ['Leave for the airport', 'Stretch', 'Drink water', 'Arrived while paused'], 'Reset releases the held reminders');
assert.equal(rings.again, 5, 'each held one rings once, then a break rings at once');
assert.equal(rings.onBreak, 'Call back');

// The full completion -> reload -> decision -> break -> next-session transition.
const completionFlow = (finished, rename = false, expired = false, ago = 1000) => new Function('finished', 'rename', 'expired', 'ago', `
  var settings = { focus:1500, break:300 }, tickHandle, TIMER_KEY = 'timer', CAUGHT_KEY = 'caught';
  var timer = { mode:'focus', running:true, endAt:Date.now()-ago, total:540, remaining:0, task:'Draft', boxRow:0 };
  var store = { timer:JSON.stringify(timer), caught:JSON.stringify(['Look up a reference']) }, credits = 0, starts = 0, dismissed = 0;
  var done = false, savedPriorities = 0, taskFinishedBtn, takeoverEl = null, switchEl = { open:false };
  var priorityRows = [{text:{value:'Draft'},box:{value:'9'},row:{classList:{contains:function(){return done;}}}}];
  function setDone(p, value){ done = value; } function savePriorities(){ savedPriorities++; }
  function loadJSON(key, fallback){ return key in store ? JSON.parse(store[key]) : fallback; }
  function saveJSON(key, value){ store[key] = JSON.stringify(value); }
  function saveTimer(){ saveJSON(TIMER_KEY, timer); }
  function creditSession(){ credits++; return true; }
  var notes = [];
  function render(){} function renderProgress(){} function flashRing(){}
  function showSessionNote(enteringBreak, task, countedToday, stale){ if(enteringBreak) notes.push([countedToday, stale]); }
  function clearInterval(){} function setInterval(){ if(timer.mode === 'break') starts++; return 1; }
  function todayStr(){ return '2026-11-28'; }
  function syncReviewActions(){} function offerNext(){} function removeNotes(){ dismissed++; }
  var TAKEOVER_KINDS = ['session'];
  ${['sessionLength','startFresh','completeSession','restoreTask','reviewIsStale','showReview','skipBreak','acknowledgeReview','clearTakeoverNotes','start','preparePriority','nextPriority','boxMinutes','applyTimer','tick'].map(source).join('\n')}
  if(expired) applyTimer(JSON.parse(store.timer));
  else completeSession();
  var awaiting = JSON.parse(JSON.stringify(timer)), startsBeforeChoice = starts;
  clearTakeoverNotes();
  var dismissedBeforeChoice = dismissed;
  applyTimer(JSON.parse(store.timer));
  var survivedReload = !!timer.review;
  if(rename) priorityRows[0].text.value = 'A different task';
  acknowledgeReview(finished);
  var afterChoice = JSON.parse(JSON.stringify(timer)), caughtAfter = JSON.parse(store.caught);
  acknowledgeReview(finished); // Double click must not start or credit another session.
  var startsAfterChoice = starts;
  timer.remaining = 0;
  completeSession(); // break over: wait for the user's next start
  return {awaiting, startsBeforeChoice, dismissedBeforeChoice, survivedReload, afterChoice, caughtAfter, startsAfterChoice,
    afterBreak:timer, done, savedPriorities, credits, notes};
`)(finished, rename, expired, ago);
const continuing = completionFlow(false);
assert.deepEqual([continuing.awaiting.mode, continuing.awaiting.running, continuing.awaiting.remaining], ['break', false, 300], 'finishing focus prepares a full stopped break');
assert.equal(continuing.startsBeforeChoice, 0, 'reading the completion screen never consumes break time');
assert.equal(continuing.dismissedBeforeChoice, 0, 'Esc or generic dismissal cannot bypass the completion choice');
assert.ok(continuing.survivedReload, 'the session-end choice survives reload');
assert.deepEqual([continuing.afterChoice.mode, continuing.afterChoice.running, continuing.afterChoice.review], ['break', true, null], 'acknowledging the choice starts the break');
assert.deepEqual(continuing.caughtAfter, [], 'caught thoughts are cleared only after acknowledgement');
assert.equal(continuing.startsAfterChoice, 1, 'double clicks start exactly one break');
assert.equal(continuing.credits, 1, 'the completed session is credited exactly once through reload and acknowledgement');
assert.deepEqual([continuing.afterBreak.task, continuing.afterBreak.boxRow, continuing.afterBreak.remaining, continuing.afterBreak.running], ['Draft', 0, 540, false], 'Continue offers the same task and duration after break without auto-starting');
assert.ok(!continuing.done, 'Continue leaves the task unfinished');
const finishing = completionFlow(true);
assert.ok(finishing.done && finishing.savedPriorities === 1, 'Task finished checks off its priority exactly once');
assert.equal(finishing.afterBreak.task, null, 'a completed task is not reoffered after break');
assert.ok(!completionFlow(true, true).done, 'finishing a task never checks off a replacement edited into that row');
assert.deepEqual(continuing.notes[0], [true, false], 'a session that just ended says how many today and offers a break');
const away = completionFlow(false, false, true, 2 * 3600000);
assert.equal(away.notes[0][1], true, 'one that ended over an hour ago says there is no break this time');
assert.deepEqual([away.afterChoice.mode, away.afterChoice.running, away.afterChoice.task, away.afterChoice.remaining], ['focus', false, 'Draft', 540], 'and the choice skips the break, ready to continue the task');
const expiredSession = completionFlow(false, false, true);
assert.deepEqual([expiredSession.credits, expiredSession.startsBeforeChoice], [1, 0], 'a session that expired with the page closed is credited once and waits for acknowledgement');

// Task switching uses the same early-stop accounting as Reset and leaves cancellation harmless.
const switchFlow = (confirm, same = false, paused = false, remaining = 1080) => new Function('confirm', 'same', 'paused', 'remaining', `
  var settings = { focus:1500 }, tickHandle, pendingSwitch = null, HISTORY_KEY = 'history';
  var timer = { mode:'focus', running:!paused, endAt:123, total:1500, remaining:remaining, task:'Draft', boxRow:0 };
  var store = {}, shown = 0, started = 0;
  var priorityRows = ['Draft','Review'].map(function(text){return {text:{value:text},box:{value:'15'}};});
  var switchEl = {returnValue:'',showModal:function(){shown++;}}, document = {getElementById:function(){return {};}};
  function start(){ timer.running = true; started++; }
  function pause(){ timer.running = false; }
  function clearInterval(){} function todayStr(){return '2026-11-28';}
  function loadHistory(){return store.history || {};}
  function saveJSON(key, value){store[key] = value;}
  ${['isProtectedSession','sessionLength','countsAsSession','dayEntry','recordEarlyStop','startFresh','boxMinutes','beginPriority','requestPriority','confirmPrioritySwitch'].map(source).join('\n')}
  requestPriority(same ? 0 : 1);
  var before = JSON.parse(JSON.stringify(timer));
  switchEl.returnValue = confirm ? 'switch' : 'cancel';
  confirmPrioritySwitch();
  return {before, after:timer, shown, started, history:store.history};
`)(confirm, same, paused, remaining);
const cancelledSwitch = switchFlow(false);
assert.equal(cancelledSwitch.shown, 1, 'switching shows a deliberate confirmation');
assert.equal(cancelledSwitch.after.task, 'Draft', 'cancelling keeps the original task');
assert.equal(cancelledSwitch.history, undefined, 'cancelling never records an early stop');
assert.deepEqual(cancelledSwitch.after, cancelledSwitch.before, 'cancelling keeps the original session untouched');
assert.equal(cancelledSwitch.history, undefined, 'cancelling never records an early stop');
for(const paused of [false, true]){
  const switched = switchFlow(true, false, paused);
  assert.equal(switched.history['2026-11-28'].stopped, 1, 'confirmed running or paused task switches record an early stop');
  assert.deepEqual([switched.after.task, switched.after.remaining, switched.after.running], ['Review', 900, true], 'confirmed switches start the chosen task with its own time box');
}
assert.equal(switchFlow(false, true, true).shown, 0, 'selecting the current paused task resumes it without a replacement');
assert.equal(switchFlow(true, false, true, 1470).history, undefined, 'stopping 30 seconds in is a misclick, not an early stop');

// Crediting a finished session: today's totals only for today; an earlier day goes to its own history and the streak.
const credit = (store, calls) => {
  class FakeDate extends Date {
    constructor(...args) { args.length ? super(...args) : super('2026-10-21T09:00:00'); }
  }
  return new Function('Date', 'store', 'calls', `
    var STATS_KEY = 'stats', HISTORY_KEY = 'history', stats;
    function loadJSON(key, fallback){ return key in store ? JSON.parse(store[key]) : fallback; }
    function saveJSON(key, value){ store[key] = JSON.stringify(value); }
    function askToKeepData(){}
    ${['pad', 'todayStr', 'daysBetween', 'checkRollover', 'updateStreak', 'countsAsSession', 'loadStats', 'loadHistory', 'dayEntry', 'logSession', 'creditSession'].map(source).join('\n')}
    stats = loadStats();
    var counted = calls.map(function(c){ return creditSession(c[0], c[1], c[2]); });
    return { counted: counted, stats: JSON.parse(store.stats || 'null'), history: JSON.parse(store.history || '{}') };
  `)(FakeDate, store, calls);
};
const damaged = credit({ stats: '5' }, [[1500, 'Essay']]);
assert.deepEqual([damaged.stats.sessions, damaged.stats.focusedSec, damaged.stats.streak], [1, 1500, 1], 'damaged stats start fresh instead of stopping the page');
const lastWeek = JSON.stringify({ date: '2026-10-19', sessions: 2, focusedSec: 3000, streak: 3, lastActiveDate: '2026-10-19' });
const yesterday = credit({ stats: lastWeek }, [[1500, 'Draft', '2026-10-20']]);
assert.deepEqual([yesterday.stats.sessions, yesterday.stats.focusedSec, yesterday.stats.streak, yesterday.stats.lastActiveDate], [2, 3000, 4, '2026-10-20'], "yesterday's session leaves today's totals alone and keeps the streak");
assert.deepEqual(Object.keys(yesterday.history), ['2026-10-20'], 'logged on the day it ended');
const thenToday = credit({ stats: lastWeek }, [[1500, 'Draft', '2026-10-20'], [900, 'Gym'], [300, 'Short task'], [30, 'Test']]);
assert.deepEqual([thenToday.stats.date, thenToday.stats.sessions, thenToday.stats.focusedSec, thenToday.stats.streak], ['2026-10-21', 2, 1200, 5], 'today starts its own totals, including a 5-minute session');
assert.deepEqual(thenToday.counted, [true, true, true, false], 'a 30-second session does not count');
assert.deepEqual(thenToday.history['2026-10-21'].tasks, { Gym: 900, 'Short task':300 });

// The chalkboard shows times the way the monitor's clock does.
assert.deepEqual(['23:15', '00:05', '12:00', '09:30'].map(evening.formatClock), ['11:15 PM', '12:05 AM', '12:00 PM', '9:30 AM']);

// The chalkboard's backup reminder.
assert.ok(!evening.backupDue(null, [], '2026-10-20'), 'a first visit with nothing saved is not nagged');
assert.ok(!evening.backupDue(null, ['2026-10-19', '2026-10-10'], '2026-10-20'), 'under two weeks of history');
assert.ok(evening.backupDue(null, ['2026-10-19', '2026-10-06'], '2026-10-20'), 'two weeks of history and never backed up');
assert.ok(!evening.backupDue('2026-10-15', ['2026-09-01'], '2026-10-20'), 'a recent backup covers old history');
assert.ok(evening.backupDue('2026-10-06', [], '2026-10-20'), 'two weeks since the last backup');

// The time focused today, in the monitor's taskbar.
assert.equal(evening.formatFocused(1500), '25m');
assert.equal(evening.formatFocused(4500), '1h 15m');
assert.equal(evening.formatFocused(3600), '1h 00m');
assert.equal(evening.formatFocused(0), '0m');

// Restoring a full backup replaces what's saved, so a damaged one has to be refused.
const backupOf = (saved) => ({ lockedInRoomBackup: saved });
const good = { 'lockedInRoom.reminders.v1': '[]', 'lockedInRoom.priorities.v1': '[{"text":"a","done":true,"box":45}]' };
assert.deepEqual(evening.readBackup(backupOf(good)), good);
const older = { 'lockedInRoom.reminders.v1': '[]', 'lockedInRoom.todos.v1': '[{"text":"a"}]', 'reminderBell.settings.v1': '{}' };
assert.deepEqual(evening.readBackup(backupOf(older)), { 'lockedInRoom.reminders.v1': '[]', 'lockedInRoom.todos.v1': '[{"text":"a"}]' }, "an older backup still restores, without Reminder Bell's settings");
const withTimer = { ...good, 'lockedInRoom.timer.v1': '{"mode":"focus","running":true,"endAt":1}', 'lockedInRoom.lastBackup.v1': '"2026-10-20"' };
assert.deepEqual(evening.readBackup(backupOf(withTimer)), good, "a running timer isn't restored, so an old session can't start again or count twice");
assert.ok(!evening.isBackupKey('lockedInRoom.timer.v1') && evening.isBackupKey('lockedInRoom.stats.v1'), 'the timer is not backed up; the stats are');
assert.ok(!evening.isBackupKey('lockedInRoom.held.v1') && !evening.isBackupKey('lockedInRoom.caught.v1'), "pop-ups waiting for a session's end are not backed up");
assert.equal(evening.readBackup(backupOf({ 'lockedInRoom.priorities.v1': '[{"done":true}]' })), null, 'a priority with no text');
assert.equal(evening.readBackup(backupOf({ 'someone.elses.key': '1' })), null, 'an unknown key');
assert.equal(evening.readBackup(backupOf({ 'lockedInRoom.todos.v1': 'not json' })), null, 'broken JSON');
assert.equal(evening.readBackup(backupOf({ 'lockedInRoom.reminders.v1': '{}' })), null, 'reminders that are not a list');
assert.equal(evening.readBackup(backupOf({ 'lockedInRoom.todos.v1': 3 })), null, 'a value that is not text');
assert.equal(evening.readBackup(backupOf({})), null, 'an empty backup');
assert.equal(evening.readBackup([]), null, 'a reminder list is not a backup');
const reminderList = (items) => backupOf({ 'lockedInRoom.reminders.v1': JSON.stringify(items) });
assert.ok(evening.readBackup(reminderList([{ id: 'r1', time: '09:30', label: 'Stretch' }])), 'a real reminder');
assert.equal(evening.readBackup(reminderList([null])), null, 'an empty reminder');
assert.equal(evening.readBackup(reminderList([{ id: 'r1', time: '9:30', label: 'x' }])), null, 'a reminder with a broken time');
assert.equal(evening.readBackup(reminderList([{ time: '09:30', label: 'x' }])), null, 'a reminder with no id');
assert.equal(evening.readBackup(backupOf({ 'lockedInRoom.todos.v1': '[{"done":true}]' })), null, 'a to-do with no text');
assert.equal(evening.readBackup(backupOf({ 'lockedInRoom.todos.v1': '{}' })), null, 'to-dos that are not a list');

// Typing a timer length.
assert.equal(evening.parseDuration('25'), 1500);
assert.equal(evening.parseDuration('1:30'), 90);
assert.equal(evening.parseDuration('0:01'), 1);
assert.equal(evening.parseDuration(' 1.5 '), 90);
assert.equal(evening.parseDuration('90s'), 90, 'seconds on their own');
assert.equal(evening.parseDuration('45 sec'), 45);
assert.equal(evening.parseDuration('1m 30s'), 90);
assert.equal(evening.parseDuration('2 min'), 120);
assert.equal(evening.parseDuration('1M30S'), 90, 'any case');
for (const bad of ['', 'abc', '1:2:3', 'a:b', '25x', '5 hours', 's', 'm']) assert.equal(evening.parseDuration(bad), null, `"${bad}" should be refused`);

console.log(`ok: ${ids.length} ids, ${new Set(used).size} looked up, rules pass`);
