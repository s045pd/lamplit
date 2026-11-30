/*! Lamplit 1.4.1 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// Lamplit's timer pages: simple, working timers ("25 minute timer", Pomodoro,
// study timer...) that the room server publishes for search. Each page is a
// real timer first, with honest notes on how to use it, and ends with a way
// into the study hall. Every page shares one script and one stylesheet,
// served from here too, so a strict CSP (no inline script or style) works.
//
//   pageFor(pathname, { origin, base = "/", fonts })
//     -> null when the path is not one of these, else { status: 200, type, body, headers }
//   `${base}timer/`               every timer, grouped
//   `${base}timer/<slug>/`        one timer
//   `${base}timer/timer.js|.css`  shared by every page
//   `${base}sitemap.xml`, `${base}robots.txt`
//
// `origin` is the site's own origin (for canonical links and the sitemap).
// `fonts` is the stylesheet with Fraunces and Inter (default
// `${base}vendor/fonts/fonts.css`; false leaves it out). The pages also load
// `${base}_shared/icon.svg`, and the ambience button imports `${base}sound.js`
// on demand (hidden again if it cannot load).

const GROUPS = { c: ["countdown", "Countdowns"], m: ["method", "Focus methods"], u: ["use", "For your work"], t: ["together", "Study together and ambience"] };
// room id -> sound.js tone, rain amount, what the ambience button says
const ROOMS = { library: ["library", 0.7, "library ambience"], train: ["train", 0.2, "night train ambience"], glass: ["cafe", 0.45, "café ambience"] };
const PRESETS = { classic: [25, 5], deep: [50, 10], long: [90, 15] };
const BRAND = "Lamplit";
const SHARED_QA = [
  "Does it keep time in a background tab?",
  "Yes. It counts from your device's clock, so it stays right when the browser slows down background tabs, and the chime is scheduled ahead so it rings on time.",
];

// One block per page, separated by blank lines:
//   slug group focus rest long room preset choices sound   (- when empty)
//   title / h1 / description / what it is good for / steps (- for the usual
//   ones) / tips / questions and answers; list items split on |
const DATA = `
5-minute-timer c 5 0 0 glass classic - -
5 Minute Timer with a Soft Chime
5 minute timer
A simple 5 minute countdown that shows the time left in your tab and ends with a soft chime. Good for a short reset, a quick task or a breather.
Five minutes is enough to clear a small task, stretch, make tea or reset between two longer blocks. It is also a gentle way in: anyone can manage five minutes.
-
Use it for the small jobs you keep putting off: one email, one form, a tidy desk.|Stand up and look at something far away for the whole five minutes; your eyes get a rest too.|Stuck on a problem? Spend five minutes writing down everything you already know about it.
Is five minutes long enough for a break?|Between focus blocks, yes: it is the classic Pomodoro break. After three or four blocks, take a longer one of 15 to 30 minutes.

10-minute-timer c 10 0 0 glass classic - -
10 Minute Timer for Short Tasks and Breaks
10 minute timer
Count down 10 minutes with a calm, clear timer: start, pause and reset, the time left in your tab title, and a soft chime when it ends.
Ten minutes is long enough to make real progress on a small task, read a few pages or tidy a draft, and short enough that starting feels easy.
-
Give it one specific job: "answer three emails" works better than "do email".|Use it on chores you dislike; most turn out smaller than they felt.
What is the 10 minute rule?|A trick against procrastination: promise yourself just ten minutes on a task, with permission to stop after. Once started, people often keep going. It has its own timer here.

15-minute-timer c 15 0 0 glass classic - -
15 Minute Timer for Focused Bursts
15 minute timer
A clean 15 minute countdown for focused bursts, quick reviews and longer breaks. It shows the time left in your tab and rings softly at zero.
A quarter of an hour suits a focused burst on one small piece of work, a review of yesterday's notes, or the longer break after a few focus blocks.
-
Take it as a long break after three or four Pomodoros: get up, move, drink water.|Start a study day with 15 minutes of testing yourself on yesterday's notes.
Is 15 minutes enough to study?|For one small, clear goal, yes. Several short sessions spread over a few days usually stick better than one long cram.

20-minute-timer c 20 0 0 library classic - -
20 Minute Timer for Study and Practice
20 minute timer
A 20 minute countdown with start, pause and reset, the time in your tab title and a gentle chime. Good for reading, practice and short study sessions.
Twenty minutes is a comfortable session for practice, reading or a first draft, and a good length if 25 minute Pomodoros feel a little long.
-
Decide what done looks like before you start: two pages, ten flashcards, one section.|If you nap, around 20 minutes is a common choice for waking up without feeling groggy.
Why 20 minutes and not 25?|Nothing is special about 25. If you drift before a 25 minute block ends, shorter blocks with short breaks often work better.

25-minute-timer c 25 5 0 library classic - -
25 Minute Timer with an Optional 5 Minute Break
25 minute timer
Count down 25 minutes, then take a 5 minute break with one key. The classic Pomodoro length, with the time left in your tab and a soft chime.
Twenty-five minutes is one Pomodoro: long enough to get into a task, short enough to keep attention sharp. When it ends, a five minute break is ready.
-
Before you start, write the one thing this block is for on a sticky note.|If something else pops into your head, jot it down and deal with it in the break.
Does the break start by itself?|Yes. When the 25 minutes end, the chime rings and the 5 minute break begins. When the break ends, the timer waits for you to press Start again.

30-minute-timer c 30 0 0 library classic - -
30 Minute Timer: a Half Hour Countdown
30 minute timer
A half-hour countdown with a clear display, pause and reset, the time remaining in your tab title and a soft chime when the 30 minutes are up.
Half an hour is a natural unit of work: a chapter, a problem set, a tidy-up, a workout. Long enough to finish something, short enough to start right now.
-
Split a bigger job into half-hour pieces and tick them off as you go.|Add a 5 minute break after each one and two rounds fill an hour neatly.
Can I use it for cooking or exercise?|Yes. It is a plain countdown that suits anything; keep the tab open so you hear the chime.

40-minute-timer c 40 0 0 train deep - -
40 Minute Timer for Lessons and Longer Focus
40 minute timer
Count down 40 minutes for a lesson, a lecture recap or a longer focus block. Pause, reset or adjust by the minute; a soft chime marks the end.
Forty minutes is close to a school lesson and a good length for work that needs warming up: a lecture recap, a long reading, a problem set.
-
Spend the first minute setting up: open what you need, close what you don't.|After 40 minutes, a 10 minute break keeps the next block fresh.
Is 40 minutes too long to focus?|Not for most people once warmed up. If you drift halfway, try 25 minute blocks for a while and build up again.

45-minute-timer c 45 0 0 library deep - -
45 Minute Timer for Solid Study Blocks
45 minute timer
A 45 minute countdown for a solid study block: start and pause with the space bar, see the time left in your tab, hear a calm chime at the end.
Three quarters of an hour suits a solid block of study or work, and it is a common length for lessons, practice papers and workouts.
-
Two 45 minute blocks with a 15 minute break between make a good morning.|Put your phone in another room; out of reach is easier than ignoring it.
What break should follow 45 minutes?|About 10 to 15 minutes. Move, drink water and look away from screens.

50-minute-timer c 50 10 0 library deep - -
50 Minute Timer with a 10 Minute Break
50 minute timer
Fifty minutes of focus, then a ten minute break: the hour many students and developers work in. Time left in your tab, soft chime, keyboard keys.
Fifty minutes with a ten minute break fills an hour, which makes a day easy to plan in hours while still resting regularly.
-
Start each block on the hour and your breaks fall at ten to.|Use the break to stand up; sitting through it rests you much less.
Can I make the break longer?|Yes. Press B to switch to the break, then set its length with the minus and plus buttons before you start it.

1-hour-timer c 60 0 0 train deep - -
1 Hour Timer: a 60 Minute Countdown
1 hour timer
A one hour countdown with start, pause and reset, the time remaining in your tab title, and a soft chime when the hour is up.
An hour is the unit most days are planned in: a class, a meeting slot, an exam section, a long working session.
-
Decide on your break before you start, so you don't stop early.|Note where you are a minute before the chime, so starting again is quick.
Should I take a break during an hour?|If the hour is one task, try to keep going and rest 10 to 15 minutes after. If that is too long for now, split it into two half hours.

90-minute-timer c 90 0 0 train long - -
90 Minute Timer for Long Work Sessions
90 minute timer
Count down 90 minutes for a long, absorbing session. Pause and reset any time, see the time left in your tab, and hear a soft chime at the end.
Ninety minutes leaves time to get properly into hard work, like writing, design or difficult problems, and it is a common length for exams.
-
Have water and everything you need on the desk before you start.|Take a real break after, 15 to 20 minutes away from the screen.
Is 90 minutes too long?|For hard, absorbing work many people find it a good length. If you are new to long sessions, start with 50 minutes and build up.

2-hour-timer c 120 0 0 library long - -
2 Hour Timer for Exams and Long Sessions
2 hour timer
A two hour countdown for mock exams, long study sessions and focused projects, with the time left in your tab and a soft chime at the end.
Two hours is the length of many written exams, and a good span for a long working session with a pause in the middle if you need one.
-
For a mock exam, set the paper's full length and keep the exam's rules: no notes, no phone.|For study, a short pause at the one hour mark keeps the second hour sharp.
How should I split two hours of study?|Try two rounds of 50/10 or four of 25/5. For an exam practice, keep the two hours whole, as the real exam will be.

3-hour-timer c 180 0 0 train long - -
3 Hour Timer for Long Exams and Big Projects
3 hour timer
Count down three hours for a long exam paper, a big project push or a study marathon, with the time left shown in your tab and a gentle chime.
Three hours covers the longest exam papers and the kind of project session where you lose track of time, which is exactly when a timer helps.
-
For a long paper, plan minutes per question first and note a few checkpoints.|For a study marathon, plan breaks too: at least 10 minutes every hour.
Should I take breaks in a three hour session?|Yes, unless it is an exam. A short break every hour keeps attention fresh: stand up, stretch, rest your eyes.

pomodoro-timer m 25 5 15 library classic - -
Pomodoro Timer: 25 Minutes Focus, 5 Minutes Break
Pomodoro timer
A Pomodoro timer with 25 minute focus blocks, 5 minute breaks and a longer 15 minute break after every fourth block. Quiet and keyboard-friendly.
The Pomodoro Technique was developed by Francesco Cirillo in the late 1980s and named after a tomato-shaped kitchen timer. You work in 25 minute blocks, each followed by a short break, with a longer break after four.
Pick one task and press Start for a 25 minute block.|Work on that task only; write distractions down for later.|When the chime rings, the 5 minute break starts by itself.|After every fourth block the break is 15 minutes. Then begin again.
Count your blocks; it shows how long tasks really take.|If a block is truly interrupted, reset it instead of counting half a block.
Why 25 minutes?|It is short enough to resist distraction and long enough to make progress. Many people later move to longer blocks such as 50/10; use what works for you.|What if I finish early?|Use the rest of the block to review or improve what you did, so the block stays whole.

50-10-timer m 50 10 20 library deep - -
50/10 Timer: 50 Minutes Focus, 10 Minutes Break
50/10 timer
Work 50 minutes, rest 10, repeat. A 50/10 focus timer with automatic breaks, the time left in your tab, soft chimes and a longer break every fourth round.
50/10 is a longer cousin of the Pomodoro: fifty minutes of focus and a ten minute break make one hour, which suits deep work that should not be cut into small pieces.
Press Start for 50 minutes of focused work on one task.|At the chime the 10 minute break starts by itself: get up and move.|When the break ends, press Start for the next round.|Every fourth round, the break is 20 minutes.
Use the last minutes of a block to write down your next step.|Two or three rounds in the morning can carry a day's most important work.
Is 50/10 better than the Pomodoro?|Neither is better in general. 50/10 suits tasks that take a while to get into; 25/5 suits tasks that are hard to start.

52-17-timer m 52 17 0 glass deep - -
52/17 Timer: 52 Minutes Work, 17 Minutes Break
52/17 timer
A 52/17 work timer: 52 minutes of focus, then a 17 minute break that starts by itself. Soft chimes, the time left in your tab and keyboard controls.
52/17 is a popular work rhythm: just under an hour of focus, then a generous break of about a quarter of an hour. The long break is the point: you come back properly rested.
Press Start and work for 52 minutes on one thing.|When the chime rings, the 17 minute break begins on its own.|Spend the break away from screens, then press Start again.
Use the 17 minutes for something restful: a walk, a stretch, a snack.|If your days are planned in hours, 50/10 may be easier to schedule.
Is there anything special about 52 and 17?|No. The exact numbers matter less than the idea: a long block of real focus, then a real break. Adjust them to suit you.

deep-work-timer m 90 20 0 train long - -
Deep Work Timer: 90 Minute Focus Sessions
Deep work timer
A deep work timer for 90 minute sessions of undistracted focus, each followed by a 20 minute break. Calm design, soft chimes, time left in your tab.
Deep work means focusing without distraction on something hard: writing, design, research, difficult code. Ninety minutes gives you time to get past the warm-up and into the work.
Choose one demanding task and close chat, email and notifications.|Press Start for 90 minutes. When you get stuck, stay with the problem instead of switching.|When the chime rings, take the 20 minute break away from screens.|One to three sessions a day is plenty for most people.
Put deep work at the time of day you think best; for many people that is the morning.|End each session with a note of the next step.
Why 90 minutes?|It is often linked to the roughly 90 minute rest-activity cycle described by the sleep researcher Nathaniel Kleitman, though the evidence for it during the day is mixed. In practice it is simply a good length for hard work.

10-minute-rule-timer m 10 0 0 glass classic - -
10 Minute Rule Timer: Get Started Now
The 10 minute rule
Can't get started? Promise yourself just ten minutes. This timer counts down the 10 minute rule and lets you carry on with one key when it rings.
The 10 minute rule is a simple trick against procrastination: commit to a task for only ten minutes, with permission to stop after. Starting is usually the hard part; once moving, it is easier to continue.
Pick the task you are avoiding and make the first step tiny.|Press Start and work for ten minutes. Nothing more is promised.|When the chime rings, decide: stop, or press Start for another ten.
Lower the bar for the first ten minutes: open the file, write a messy outline.|Stopping after ten minutes is allowed. Ten minutes done beats an hour planned.
What if I still don't want to continue?|Then stop, without guilt, and try again later. Short sessions add up, and the task often feels smaller the second time.

timeboxing-timer m 30 0 0 library classic 15/30/45/60/90 -
Timeboxing Timer: Give Every Task a Time Box
Timeboxing timer
Give a task a fixed time box and stop when it ends. Pick 15, 30, 45, 60 or 90 minutes or set your own, with a soft chime and the time in your tab.
Timeboxing means deciding in advance how much time a task deserves, then working on it until the box runs out. It keeps small tasks small and stops perfectionism eating the day.
Choose the task and the time it deserves, not the time it might take.|Pick a box and press Start; work until the chime.|When it rings, stop and decide: done, good enough, or worth another box.
Plan the day as a row of boxes, with gaps left for surprises.|For open-ended work like research, a box is the easiest way to know when to stop.
How is timeboxing different from the Pomodoro?|The Pomodoro uses fixed blocks with breaks; timeboxing sizes each block to the task. Both use a timer to keep you honest.

study-timer u 45 10 0 library deep 25/45/50/90 -
Study Timer with Focus Blocks and Breaks
Study timer
A calm study timer: choose 25, 45, 50 or 90 minute blocks, take breaks that start by themselves, and see the time left in your tab.
Study goes better in planned blocks with breaks between than in one long stretch. Pick a block length that fits the subject and your energy, and let the timer keep track.
-
Begin each block by writing the question you want answered by the end.|Test yourself instead of rereading: close the book and write what you remember.|Spread a subject over several days instead of one long session.
How long should a study session be?|Long enough to get into the material, usually 25 to 50 minutes, with breaks between. Sessions spread over several days help you remember more than one long one.

homework-timer u 20 5 0 glass classic 15/20/30/45 -
Homework Timer for Kids and Students
Homework timer
A friendly homework timer with big, clear numbers: pick 15, 20, 30 or 45 minutes, take a short break, and hear a soft chime when the time is up.
A visible timer turns "do your homework" into something with an end, which makes it easier to begin. It works for children and for grown-ups with assignments alike.
-
Agree on the task and the time first, then let the timer be the referee.|Younger children usually do better with blocks of 15 or 20 minutes and a break between.|Do the hardest subject first, while energy is high.
Can a child use it alone?|Yes. It has big buttons and simple keys, needs no account, and the chime says when the time is up.

exam-practice-timer u 60 0 0 library long 30/45/60/90/120/180 -
Exam Practice Timer for Timed Past Papers
Exam practice timer
Practise past papers under timed conditions: choose the paper's length, start the countdown, and hear a soft chime when the time is up.
Doing past papers under real time limits is one of the best ways to prepare for an exam: you learn the pace, find the questions that take too long and get used to the pressure.
-
Before you start, work out your minutes per mark from the paper's total.|Recreate the exam: a clear desk, no notes, phone away.|Mark the paper the same day, while your reasoning is fresh.
Can I see the time left from another tab?|Yes. The remaining time is shown in the tab's title, so a glance at the tab is enough.

reading-timer u 30 5 0 library classic 15/20/30/45/60 -
Reading Timer for Daily Reading Sessions
Reading timer
Set a reading session of 15 to 60 minutes and read without checking the clock. The time left shows in your tab, and a soft chime says when to stop.
A timer frees you from watching the clock, so you can sink into a book or a paper. It is also a simple way to build a reading habit: the same time, every day.
-
Set a time, not a page count, so slow and difficult passages don't feel like failing.|For study reading, spend two minutes after the chime writing a summary from memory.
How much should I read each day?|Whatever you can keep up. Twenty or thirty minutes a day adds up to many books over a year.

writing-sprint-timer u 20 5 0 glass classic 10/15/20/30 -
Writing Sprint Timer for Fast First Drafts
Writing sprint timer
Write fast now, edit later. A writing sprint timer for 10, 15, 20 or 30 minute word sprints, with short breaks and a soft chime when a sprint ends.
A writing sprint, or word sprint, is a short timed burst in which you write as much as you can without stopping to edit. It gets first drafts down and keeps your inner editor quiet.
-
Don't delete during a sprint: if a sentence is wrong, write a better one after it.|Note your word count after each sprint; watching it climb is encouraging.|Stop mid-sentence at the end; it is easy to pick up next time.
How long should a writing sprint be?|Fifteen to thirty minutes is common. Short sprints help you get started; longer ones suit days when the words are flowing.

coding-focus-timer u 50 10 0 train deep 25/50/90 -
Coding Focus Timer for Developers
Coding focus timer
A focus timer for programming: 50 minute blocks with 10 minute breaks, or 25 and 90 minute options, with keyboard shortcuts and the time left in your tab.
Programming needs long, unbroken attention: you hold much of the system in your head at once, and an interruption can cost far more than its own length. A visible block protects that time.
-
Before a block, name the one thing you will finish: a function, a test, a fix.|When the chime rings mid-thought, write the next step down before you stand up.|Save messages and code reviews for the breaks.
Should I stop in the middle of debugging?|If you are close, finish the thought, then take the break. Stepping away from a stubborn bug often lets you see it fresh.

revision-timer u 25 5 15 library classic 25/45 -
Revision Timer for Exam Revision Sessions
Revision timer
A revision timer for exam season: 25 minute sessions with breaks, made for testing yourself and spaced review. Calm look, soft chimes, time in your tab.
Revision works best when it makes your brain work: testing yourself, explaining topics in your own words, coming back to them over several days. Short timed sessions keep that effort high.
-
Start a session by writing down all you remember about the topic, then check.|Mix topics within a day instead of spending it all on one.|Keep a list of what you got wrong and start tomorrow with it.
How many revision sessions a day?|There is no magic number. A few focused sessions with real breaks do more than a long day of rereading.

quiet-focus-timer u 45 0 0 library deep 20/30/45/60 -
Quiet Focus Timer: a Calm Countdown, No Ticking
Quiet focus timer
A quiet countdown for calm focus: no ticking and no alarms, just the time left and one soft chime at the end. Pick 20, 30, 45 or 60 minutes.
Some work needs quiet: no ticking clock, no buzzing alarm, just time set aside. This timer stays out of the way and ends with a single soft chime.
-
Turn on your device's do-not-disturb mode for the length of the session.|Leave the tab in the background and glance at its title when you want the time.
Is this a meditation timer?|It isn't designed for meditation, only for calm work. A plain countdown with a soft chime does suit many quiet activities, though.

music-practice-timer u 30 5 0 glass classic 15/20/30/45 -
Music Practice Timer for Focused Sessions
Music practice timer
Plan focused music practice in 15 to 45 minute blocks with short breaks for your hands and ears. Big display, soft chime, space bar to start and pause.
Focused practice in short blocks usually beats long, unfocused playing. A timer helps split a session into parts, such as warm-up, technique and pieces, and rest your hands between them.
-
Give each block one goal: a tricky bar, a scale, a tempo.|Use breaks to rest your hands and ears, not to scroll.|Practise slowly first; speed comes from accuracy.
Will I hear the chime over my instrument?|It is a short, soft bell, clear but gentle. If you play loudly, glance at the tab title as well.

focus-timer u 25 5 0 library classic 15/25/45/50/90 -
Focus Timer with Breaks and Soft Chimes
Focus timer
A simple focus timer: pick a block from 15 to 90 minutes, take a break when it rings, and keep the time in your tab. Space to start, B for a break.
One task, one block of time, no distractions: that is all a focus timer is for. Pick a length that fits the task and your energy today.
-
Shorter blocks for tasks that are hard to start, longer ones for work you are already into.|Close the other tabs before you press Start.|Keep a notepad nearby for stray thoughts.
Which block length should I choose?|If unsure, start with 25 minutes. If the chime keeps interrupting good focus, try 45 or 50.

break-timer u 5 0 0 glass classic 5/10/15/20/30 -
Break Timer: Take a Proper Short Break
Break timer
Time a proper break of 5, 10, 15, 20 or 30 minutes so you rest fully and come back on time. A soft chime tells you when to return to work.
Breaks are part of good work, not time lost from it. A timed break lets you rest without guilt, and the chime brings you back before a short break becomes an afternoon.
-
Step away from screens: walk, stretch, drink water, look out of a window.|Five to ten minutes between focus blocks; 15 to 30 after a few blocks.
What should I do on a break?|Something unlike your work: move, rest your eyes, get some daylight. Scrolling your phone rarely feels like a rest.

study-with-me t 25 5 15 library classic - -
Study With Me Timer: Focus Alongside Others
Study with me
A study with me Pomodoro timer: 25 minute blocks and 5 minute breaks with an optional library ambience, or join people studying now in Lamplit.
Study with me sessions work because it is easier to keep going when someone else is working too. Start a block here, or step into Lamplit's study hall, where every lit desk is someone studying right now.
-
Decide what you will finish in this block before you start.|The company is the point, not conversation: save chatting for the breaks.
Is Lamplit a video call?|No. You appear as a small figure at a desk in a 3D room, with no camera or microphone. You can see who is focusing and who is on a break.

virtual-study-room t 50 10 0 glass deep - -
Virtual Study Room Timer with Café Ambience
Virtual study room
Bring the calm of a study room to your desk: a 50/10 focus timer with an optional café ambience, or take a seat in Lamplit's live study rooms.
A virtual study room gives you a shared workspace without leaving home: the quiet pull of others working, and a place that is only for study. This timer brings the routine; Lamplit brings the room.
-
Use the same room for the same kind of work, so sitting down becomes a cue.|Wear headphones for the ambience; it helps shut out the house.
Do I need a camera or a microphone?|No, not for this timer and not for Lamplit, where you are a small figure at a desk.

body-doubling-timer t 25 5 0 library classic - -
Body Doubling Timer: Work Alongside Someone
Body doubling timer
Body doubling means working alongside someone else. Use this timer with a friend, on a call, or in Lamplit's study hall where others are focusing now.
Body doubling is working in the presence of someone who is also working. Many people, including many with ADHD, find it easier to start and keep going that way, though research on it is still limited.
-
Agree on the block length with your body double before starting.|Say what you will work on at the start and what you finished at the end.|Short blocks help at first: try 25 minutes.
Does body doubling work online?|Many people find it does: a video call, a shared timer or a virtual room can all give that sense of company. Try a few and keep what helps.

online-study-hall t 50 10 20 library deep - -
Online Study Hall Timer: Quiet Focus Together
Online study hall
A quiet online study hall routine: 50 minute focus blocks, 10 minute breaks and optional library rain. Or join others in Lamplit's 3D study hall.
A study hall is a room set aside for quiet work. Online it offers the same: a time and a place to focus, with other people doing the same. Use this timer alone, or take a desk in Lamplit.
-
Treat the start of a block like walking into a library: phone away, one task out.|Keep breaks for moving, not for messages.
What is Lamplit?|A 3D study hall in the browser: a rainy reading room, a night train and a glasshouse café, with a focus timer at every desk and people studying at the same time.

library-ambience t 45 10 0 library deep - -
Library Ambience Study Timer with Rain
Library ambience
Study to the hush of a big library at night: soft rain on tall windows, distant pages and a 45 minute focus timer. The sound is made live in your browser.
A library's quiet is not silence: it is air, rain on the windows, a page turning far away. That low, steady sound masks sudden noises and makes a calm place to think.
-
Keep the ambience low, just loud enough to cover the room you are in.|Use the same sound for the same kind of work, so it becomes a cue to focus.
Is this a recording?|No. The rain, the hall and the distant sounds are synthesised in your browser as you listen, so nothing loops in an obvious way.

rain-sounds-for-studying t 25 5 0 library classic - rain
Rain Sounds for Studying, with a Focus Timer
Rain sounds for studying
Soft, steady rain for studying, made live in your browser so it never loops in an obvious way, with a focus timer for 25 minute blocks and breaks.
Rain is one of the most popular sounds to study to: steady, soft and free of words that pull at your attention. It covers small household noises and makes a room feel calm.
-
Keep the volume low; rain should sit behind your thoughts.|For a little more company, Lamplit's reading room adds the sounds of others working.
Does background noise help you focus?|For some people and tasks, steady sound helps mask distractions; others work better in silence. Try a session each way and see.

train-ambience t 50 10 0 train deep - -
Night Train Ambience with a Study Timer
Night train ambience
Work to the rhythm of a night train: the rolling rumble, the clack of rail joints and wind at the windows, with a 50 minute focus timer and breaks.
The steady rhythm of a train is good company for focus: always moving, never demanding. Long journeys have always been a time to read and write, with nothing else to do.
-
Save the train for long sessions: start the sound and a 50 minute block, and let the next stop be your break.|Keep the volume low; the rumble should be felt more than heard.
Is the train sound recorded?|No. The rumble, rail joints and wind are synthesised live in your browser, timed like a train at about 80 km/h.

cafe-ambience t 25 5 0 glass classic - -
Café Ambience for Studying, with a Timer
Café ambience
The soft murmur of a morning café under glass: distant voices that never become words, cups, steam and rain on the roof, with a 25 minute focus timer.
Many people work well in cafés: the hum of voices brings energy without asking for attention. This café's murmur has the rise and fall of speech but no words, so it never pulls you in.
-
Café sound suits lighter, creative work for many people: brainstorming, drafting, sketching.|For reading or problem sets, a quieter room like the library may suit you better.
Can I make out what people are saying?|No. The voices are synthesised murmurs with the melody of speech but no words, so there is nothing to listen in on.

lofi-study-timer t 25 5 0 library classic - radio
Lo-fi Study Timer with a Generative Radio
Lo-fi study timer
A focus timer with a lo-fi desk radio that plays original, generated beats: soft drums, warm keys and vinyl crackle. Tracks change by themselves.
Lo-fi beats are a favourite for studying: slow, warm, wordless and comfortingly repetitive. Lamplit's desk radio composes original tracks as it plays, so there is always something new.
-
Keep the radio quieter than you think; it is background, not a show.|If the music starts pulling at your attention, switch to rain.
Are these real songs?|They are original tracks generated in your browser from chords, rhythms and melodies the radio picks itself, so they are not copies of any song.
`;

export const TIMER_PAGES = DATA.trim()
  .split(/\n\s*\n/)
  .map((block) => {
    const [meta, title, h1, description, intro, steps, tips, faq] = block.split("\n");
    const [slug, g, focus, rest, long, room, preset, choices, sound] = meta.split(" ");
    const qa = faq.split("|");
    const full = `${title} | ${BRAND}`;
    return {
      slug,
      title: full.length <= 60 ? full : title,
      h1,
      description,
      minutes: +focus,
      rest: +rest,
      long: +long,
      kind: GROUPS[g][0],
      group: GROUPS[g][1],
      room,
      preset,
      choices: choices === "-" ? [] : choices.split("/").map(Number),
      sound: sound === "-" ? "room" : sound,
      intro,
      steps: steps === "-" ? null : steps.split("|"),
      tips: tips.split("|"),
      faq: qa.flatMap((q, i) => (i % 2 ? [] : [[q, qa[i + 1]]])),
    };
  });
const BY_SLUG = new Map(TIMER_PAGES.map((p) => [p.slug, p]));
const INDEX = {
  title: `Timers for Study, Focus and Breaks | ${BRAND}`,
  h1: "Timers for study and focus",
  description: "Every Lamplit timer in one place: countdowns from 5 minutes to 3 hours, the Pomodoro and other focus methods, study timers and calm ambience.",
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const json = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const span = (min) => (min % 60 || min < 120 ? `${min} minutes` : `${min / 60} hours`);

// the app with this page's room and preset (plus its own lengths if they differ)
function appLink(p, base) {
  const q = new URLSearchParams({ room: p.room, preset: p.preset });
  const [f, r] = PRESETS[p.preset];
  if (p.slug !== "break-timer" && (p.minutes !== f || (p.rest && p.rest !== r))) {
    q.set("focus", p.minutes);
    if (p.rest) q.set("rest", p.rest);
  }
  return `${base}?${q}`;
}

// neighbours in the same group, then the closest lengths elsewhere
function related(p) {
  const at = (q) => TIMER_PAGES.indexOf(q);
  const by = (f) => (a, b) => f(a) - f(b) || at(a) - at(b);
  const same = TIMER_PAGES.filter((q) => q.kind === p.kind && q !== p).sort(by((q) => Math.abs(at(q) - at(p))));
  const other = TIMER_PAGES.filter((q) => q.kind !== p.kind).sort(by((q) => Math.abs(q.minutes - p.minutes)));
  return [...same.slice(0, 3), ...other.slice(0, 3)];
}

function steps(p) {
  if (p.steps) return p.steps;
  const out = [`Press Start or the space bar. The timer counts down ${span(p.minutes)} and shows the time left in the tab title.`];
  out.push(
    p.choices.length
      ? `Pick a length under the clock, or change it a minute at a time with the minus and plus buttons.`
      : `Change the length a minute at a time with the minus and plus buttons if you need to.`,
  );
  out.push(
    p.rest
      ? `When it ends, a soft chime plays and a ${p.rest} minute break starts by itself. Press B to switch between focus and break.`
      : `When it reaches zero, a soft chime plays. Press R to reset it.`,
  );
  return out;
}

const LAMP = `<svg class="lamp" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10h10l-2.6-6H9.6z" fill="#f2c27b"/><path d="M12 10v9M8 20h8" stroke="#f6ecdf" stroke-width="1.6" stroke-linecap="round" fill="none"/><ellipse cx="12" cy="11.6" rx="4.5" ry="1.4" fill="#f2c27b" opacity=".35"/></svg>`;

function shell(o, { path, title, description, h1, crumbs, ld, main }) {
  const url = o.origin + path;
  const trail = crumbs.map(([name, href]) => (href ? `<li><a href="${esc(href)}">${esc(name)}</a></li>` : `<li aria-current="page">${esc(name)}</li>`)).join("");
  const list = crumbs.map(([name, href], i) => ({ "@type": "ListItem", position: i + 1, name, item: o.origin + (href || path) }));
  ld.push({ "@type": "BreadcrumbList", itemListElement: list });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta name="theme-color" content="#120e0b">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta name="twitter:card" content="summary">
<link rel="icon" href="${esc(o.base)}_shared/icon.svg">
${o.fonts ? `<link rel="stylesheet" href="${esc(o.fonts)}">\n` : ""}<link rel="stylesheet" href="${esc(o.base)}timer/timer.css">
<script type="module" src="${esc(o.base)}timer/timer.js"></script>
<script type="application/ld+json">${json({ "@context": "https://schema.org", "@graph": ld })}</script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="wrap">
<header class="top">
<a class="brand" href="${esc(o.base)}">${LAMP}${BRAND}</a>
<nav aria-label="Breadcrumb"><ol class="crumbs">${trail}</ol></nav>
</header>
<main id="main">
<h1>${esc(h1)}</h1>
${main}
</main>
<footer><a href="${esc(o.base)}timer/">All timers</a> · <a href="${esc(o.base)}">${BRAND}, a 3D study hall in your browser</a></footer>
</div>
</body>
</html>
`;
}

function timerPage(p, o) {
  const path = `${o.base}timer/${p.slug}/`;
  const url = o.origin + path;
  const [tone, rain, sound] = ROOMS[p.room];
  const what = p.sound === "rain" ? "rain" : p.sound === "radio" ? "lo-fi radio" : sound;
  const label = p.slug === "break-timer" ? "Break" : p.kind === "countdown" ? "Countdown" : "Focus";
  const faq = [...p.faq, SHARED_QA];
  const choices = p.choices.length
    ? `<div class="choices" role="group" aria-label="Length">${p.choices.map((m) => `<button type="button" data-set="${m}" aria-pressed="${m === p.minutes}">${m < 120 ? `${m} min` : `${m / 60} h`}</button>`).join("")}</div>`
    : "";
  const ld = [
    {
      "@type": "WebApplication",
      name: p.h1,
      url,
      description: p.description,
      applicationCategory: "UtilitiesApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      isPartOf: { "@type": "WebSite", name: BRAND, url: o.origin + o.base },
    },
    { "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
  ];
  const main = `<p class="lede">${esc(p.description)}</p>
<section class="timer" id="timer" aria-label="${esc(p.h1)}" data-name="${esc(p.h1)}" data-label="${label}" data-focus="${p.minutes}" data-rest="${p.rest}" data-long="${p.long}" data-tone="${tone}" data-rain="${p.sound === "rain" ? 1 : rain}" data-radio="${p.sound === "radio" ? 1 : 0}" data-crowd="${p.sound === "rain" ? 0 : 1}">
<div class="dial"><svg viewBox="0 0 120 120" aria-hidden="true"><defs><filter id="glow" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="2.4"/></filter></defs><circle class="track" cx="60" cy="60" r="54"/>${["halo", "arc"].map((c) => `<circle class="${c}" data-arc cx="60" cy="60" r="54" stroke-dasharray="339.29" stroke-dashoffset="0"${c === "halo" ? ' filter="url(#glow)"' : ""}/>`).join("")}</svg>
<div class="readout"><p class="phase" data-phase>${label}</p><p class="clock" role="timer" data-clock>${p.minutes >= 60 ? `${Math.floor(p.minutes / 60)}:${String(p.minutes % 60).padStart(2, "0")}:00` : `${String(p.minutes).padStart(2, "0")}:00`}</p></div></div>
<div class="controls"><button type="button" class="primary" data-act="toggle" aria-keyshortcuts="Space">Start</button><button type="button" data-act="reset" aria-keyshortcuts="R">Reset</button>${p.rest ? `<button type="button" data-act="break" aria-pressed="false" aria-keyshortcuts="B">Break</button>` : ""}</div>
<div class="adjust"><button type="button" data-act="minus" aria-label="One minute less">−</button><span class="len" data-len>${p.minutes} min</span><button type="button" data-act="plus" aria-label="One minute more">+</button></div>
${choices}<button type="button" class="sound" data-act="sound" aria-pressed="false" hidden>Play the ${esc(what)}</button>
<p class="status" role="status" data-status></p>
<p class="keys"><kbd>Space</kbd> start or pause · <kbd>R</kbd> reset${p.rest ? ` · <kbd>B</kbd> break` : ""} · <kbd>+</kbd> <kbd>−</kbd> length</p>
<noscript><p class="status">This timer needs JavaScript.</p></noscript>
</section>
<section class="copy">
<h2>What it's good for</h2>
<p>${esc(p.intro)}</p>
<h2>How to use it</h2>
<ol>${steps(p).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
<h2>Tips</h2>
<ul>${p.tips.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
<h2>Questions</h2>
${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("\n")}
</section>
<section class="cta">
<h2>Study with others in ${BRAND}</h2>
<p>Take a desk in a lamp-lit 3D study hall, set this timer there, and work alongside people who are studying right now.</p>
<a class="btn" href="${esc(appLink(p, o.base))}">Study with others in ${BRAND}</a>
</section>
<nav class="related" aria-labelledby="related"><h2 id="related">Related timers</h2>
<ul>${related(p).map((q) => `<li><a href="${esc(o.base)}timer/${q.slug}/">${esc(q.h1)}</a></li>`).join("")}</ul></nav>`;
  return shell(o, { path, title: p.title, description: p.description, h1: p.h1, crumbs: [[BRAND, o.base], ["Timers", `${o.base}timer/`], [p.h1]], ld, main });
}

function indexPage(o) {
  const path = `${o.base}timer/`;
  const groups = Object.values(GROUPS).map(([kind, label]) => {
    const items = TIMER_PAGES.filter((p) => p.kind === kind)
      .map((p) => `<li><a href="${esc(path)}${p.slug}/">${esc(p.h1)}<small>${span(p.minutes)}${p.rest ? ` · ${p.rest} min break` : ""}</small></a></li>`)
      .join("");
    return `<h2>${esc(label)}</h2>\n<ul>${items}</ul>`;
  });
  const ld = [{ "@type": "CollectionPage", name: INDEX.h1, url: o.origin + path, description: INDEX.description }];
  const main = `<p class="lede">${esc(INDEX.description)}</p>
<section class="index">
${groups.join("\n")}
</section>
<section class="cta">
<h2>Study with others in ${BRAND}</h2>
<p>Every timer here also works at a desk in Lamplit's study hall, next to people focusing right now.</p>
<a class="btn" href="${esc(o.base)}">Study with others in ${BRAND}</a>
</section>`;
  return shell(o, { path, title: INDEX.title, description: INDEX.description, h1: INDEX.h1, crumbs: [[BRAND, o.base], ["Timers"]], ld, main });
}

function sitemap(o) {
  const urls = [o.base, `${o.base}timer/`, ...TIMER_PAGES.map((p) => `${o.base}timer/${p.slug}/`)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `<url><loc>${esc(o.origin + u)}</loc></url>`).join("\n")}
</urlset>
`;
}

const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", xml: "application/xml; charset=utf-8", txt: "text/plain; charset=utf-8" };
const cache = new Map();

export function pageFor(pathname, { origin = "", base = "/", fonts } = {}) {
  base = `/${base}/`.replace(/\/+/g, "/");
  if (typeof pathname !== "string" || !pathname.startsWith(base)) return null;
  const o = { origin: String(origin).replace(/\/+$/, ""), base, fonts: fonts === false ? "" : fonts || `${base}vendor/fonts/fonts.css` };
  const key = `${o.origin} ${base} ${o.fonts} ${pathname}`;
  if (cache.has(key)) return cache.get(key);
  const rest = pathname.slice(base.length);
  let out = null;
  const ok = (type, body) => ({ status: 200, type: TYPES[type], body, headers: { "cache-control": "public, max-age=3600" } });
  if (rest === "timer/") out = ok("html", indexPage(o));
  else if (rest === "timer/timer.js") out = ok("js", `// Lamplit timer pages: the shared timer (served by pages.mjs).\n(${client})();\n`);
  else if (rest === "timer/timer.css") out = ok("css", CSS);
  else if (rest === "sitemap.xml") out = ok("xml", sitemap(o));
  else if (rest === "robots.txt") out = ok("txt", `User-agent: *\nAllow: /\n\nSitemap: ${o.origin}${base}sitemap.xml\n`);
  else {
    const m = /^timer\/([a-z0-9-]+)\/$/.exec(rest);
    const p = m && BY_SLUG.get(m[1]);
    if (p) out = ok("html", timerPage(p, o));
  }
  if (out) {
    if (cache.size > 400) cache.clear();
    cache.set(key, out);
  }
  return out;
}

// ---- the timer itself (runs in the page; served as timer/timer.js)

function client() {
  const root = document.getElementById("timer");
  if (!root) return;
  const $ = (s) => root.querySelector(s);
  const d = root.dataset;
  const ui = { clock: $("[data-clock]"), phase: $("[data-phase]"), status: $("[data-status]"), arcs: root.querySelectorAll("[data-arc]"), go: $('[data-act="toggle"]'), brk: $('[data-act="break"]'), len: $("[data-len]"), sound: $('[data-act="sound"]') };
  const RING = 339.29;
  const MIN = 60000;
  const len = { focus: +d.focus * MIN, rest: +d.rest * MIN };
  const longRest = +d.long * MIN;
  const idleTitle = document.title;
  let phase = "focus";
  let running = false;
  let endAt = 0;
  let total = len.focus;
  let left = total;
  let rounds = 0;
  let ac = null;
  let bells = []; // [{ at: wall-clock ms, t: audio time, gains }]
  let shown = "";

  const fmt = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const two = (n) => String(n).padStart(2, "0");
    return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
  };
  const say = (text) => {
    ui.status.textContent = text;
  };
  const restLen = () => (longRest && rounds > 0 && rounds % 4 === 0 ? longRest : len.rest);

  // A soft bell: each note a sine with two quieter, faster-fading overtones.
  function bell(t, notes) {
    const gains = [];
    notes.forEach((m, i) => {
      const f = 440 * Math.pow(2, (m - 69) / 12);
      const at = t + i * 0.3;
      for (const [k, v, tau] of [[1, 0.16, 1.5], [2.76, 0.035, 0.45], [5.4, 0.012, 0.18]]) {
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.frequency.value = f * k;
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(v, at + 0.005);
        g.gain.setTargetAtTime(0, at + 0.005, tau / 3);
        o.connect(g).connect(ac.destination);
        o.start(at);
        o.stop(at + tau * 2.5 + 0.1);
        gains.push(g);
      }
    });
    return gains;
  }
  // Bells are scheduled on the audio clock when the timer starts, so they ring
  // on time even while a background tab's timers are slowed down.
  function schedule() {
    unschedule();
    if (!ac) return;
    const now = Date.now();
    const plan = [[endAt, phase === "focus" ? [76, 79, 84] : [84, 79]]];
    if (phase === "focus" && len.rest) plan.push([endAt + (longRest && (rounds + 1) % 4 === 0 ? longRest : len.rest), [84, 79]]);
    for (const [at, notes] of plan) {
      const t = ac.currentTime + Math.max(0.02, (at - now) / 1000);
      bells.push({ at, t, gains: bell(t, notes) });
    }
  }
  function unschedule() {
    for (const b of bells) for (const g of b.gains) g.disconnect();
    bells = [];
  }
  // if the audio clock fell behind (the computer slept), ring now instead
  function rang(at, notes) {
    const b = bells.find((x) => x.at === at);
    if (ac && (!b || b.t > ac.currentTime + 0.5)) {
      if (b) for (const g of b.gains) g.disconnect();
      bell(ac.currentTime + 0.02, notes);
    }
  }
  function audio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ac = ac || new AC();
      if (ac.state !== "running") ac.resume().catch(() => {});
    } catch {
      ac = null;
    }
  }

  function render() {
    const ms = running ? endAt - Date.now() : left;
    const text = fmt(ms);
    const word = phase === "rest" ? "Break" : d.label;
    if (text !== shown) {
      shown = text;
      ui.clock.textContent = text;
      for (const a of ui.arcs) a.setAttribute("stroke-dashoffset", (RING * (1 - Math.max(0, ms) / total)).toFixed(2));
    }
    ui.phase.textContent = word;
    ui.go.textContent = running ? "Pause" : left > 0 && left < total ? "Resume" : "Start";
    if (ui.brk) ui.brk.setAttribute("aria-pressed", String(phase === "rest"));
    ui.len.textContent = `${Math.round(total / MIN)} min`;
    root.classList.toggle("running", running);
    document.title = running ? `${text} ${word === "Countdown" ? "left" : word} · ${d.name}` : left > 0 && left < total ? `Paused ${text} · ${d.name}` : left <= 0 ? `Time's up · ${d.name}` : idleTitle;
  }
  function start() {
    audio();
    if (left <= 0) left = total;
    endAt = Date.now() + left;
    running = true;
    schedule();
    say(`${phase === "rest" ? "Break" : d.label} started.`);
    render();
  }
  function pause() {
    left = Math.max(0, endAt - Date.now());
    running = false;
    unschedule();
    say("Paused.");
    if (ac) ac.suspend().catch(() => {});
    render();
  }
  function to(next, keepRunning) {
    phase = next;
    total = left = next === "rest" ? restLen() : len.focus;
    running = false;
    unschedule();
    if (keepRunning) start();
    else render();
  }
  function finish() {
    const at = endAt;
    if (phase === "focus") {
      rounds++;
      rang(at, [76, 79, 84]);
      if (len.rest) {
        phase = "rest";
        total = left = restLen();
        endAt = at + total;
        say(`Focus block ${rounds} done. ${Math.round(total / MIN)} minute break.`);
      } else {
        running = false;
        left = 0;
        say("Time's up.");
      }
    } else {
      rang(at, [84, 79]);
      phase = "focus";
      total = left = len.focus;
      running = false;
      say("Break over. Press Start when you're ready.");
    }
    render();
  }
  function adjust(step) {
    const max = (phase === "rest" ? 60 : 360) * MIN;
    const next = Math.min(max, Math.max(MIN, Math.round(total / MIN) * MIN + step));
    if (next === total) return;
    if (running) {
      endAt = Math.max(Date.now() + 1000, endAt + next - total);
      total = next;
      schedule();
    } else {
      left = left > 0 && left < total ? Math.max(1000, left + next - total) : next;
      total = next;
    }
    if (phase === "rest") len.rest = next;
    else len.focus = next;
    say(`${Math.round(next / MIN)} minutes.`);
    render();
  }
  function setLength(m) {
    len.focus = m * MIN;
    for (const b of root.querySelectorAll("[data-set]")) b.setAttribute("aria-pressed", String(+b.dataset.set === m));
    to("focus", false);
    say(`${m} minutes.`);
  }

  // The room's ambience from Lamplit's own sound engine, loaded on first use.
  let snd = null;
  let loading = null;
  let playing = false;
  const load = () =>
    (loading =
      loading ||
      import("../sound.js").then(({ createSound }) => {
        snd = createSound({ mix: { master: 0.8, rain: 0.55, room: 0.45, keys: 0, pencil: 0.25, pages: 0.2, radio: +d.radio ? 0.5 : 0 }, seed: 26112026 });
        snd.setTone(d.tone);
        snd.setRain(+d.rain);
        snd.setCrowd(+d.crowd ? { typing: 0, writing: 3, reading: 4 } : {});
        if (+d.radio) snd.radio.on();
      }));
  async function toggleSound() {
    try {
      if (!snd) await load();
      playing = !playing;
      // not awaited: where the first start falls outside the tap (iOS), the
      // next tap on any control below starts it instead of leaving this hanging
      if (playing) snd.start().catch(() => {});
      else snd.suspend();
      ui.sound.setAttribute("aria-pressed", String(playing));
      say(playing ? "Ambience on." : "Ambience off.");
    } catch {
      ui.sound.hidden = true;
      say("The ambience isn't available here.");
    }
  }
  if (ui.sound && (window.AudioContext || window.webkitAudioContext)) {
    ui.sound.hidden = false;
    ui.sound.addEventListener("pointerenter", () => load().catch(() => {}), { once: true });
    ui.sound.addEventListener("focus", () => load().catch(() => {}), { once: true });
  }

  const act = {
    toggle: () => (running ? pause() : start()),
    reset: () => {
      to(phase, false);
      say("Reset.");
    },
    break: () => to(phase === "rest" ? "focus" : "rest", running),
    minus: () => adjust(-MIN),
    plus: () => adjust(MIN),
    sound: toggleSound,
  };
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (playing && b !== ui.sound) snd.start().catch(() => {});
    if (b.dataset.set) setLength(+b.dataset.set);
    else if (act[b.dataset.act]) act[b.dataset.act]();
  });
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const t = e.target;
    if (t.closest && t.closest("input, textarea, select, [contenteditable]")) return;
    const k = e.key.toLowerCase();
    if (k === " " && !t.closest("button, a, summary")) act.toggle();
    else if (k === "r") act.reset();
    else if (k === "b" && len.rest) act.break();
    else if (k === "+" || k === "=") act.plus();
    else if (k === "-" || k === "_") act.minus();
    else return;
    e.preventDefault();
  });
  setInterval(() => {
    if (running && Date.now() >= endAt) finish();
    else if (running) render();
  }, 250);
  document.addEventListener("visibilitychange", render);
  render();
}

const CSS = `/* Lamplit timer pages (served by pages.mjs) */
:root{--bg:#120e0b;--ink:#f6ecdf;--gold:#f2c27b;--muted:#c9bba8;--line:rgba(246,236,223,.15);--card:rgba(246,236,223,.035);--serif:"Fraunces Variable","Iowan Old Style",Georgia,serif;--sans:"Inter Variable",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color-scheme:dark}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:radial-gradient(56rem 28rem at 50% -9rem,rgba(242,194,123,.15),transparent 70%) no-repeat,var(--bg);color:var(--ink);font:400 1.0625rem/1.65 var(--sans)}
a{color:var(--gold);text-underline-offset:.18em}
a:hover{color:#ffdcaa}
:focus-visible{outline:2px solid var(--gold);outline-offset:3px}
.skip{position:absolute;left:-999px;top:8px;background:var(--bg);padding:.4rem .8rem;border-radius:8px;z-index:2}
.skip:focus{left:16px}
.wrap{max-width:46rem;margin:0 auto;padding:0 16px}
.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.4rem 1rem;padding:1.1rem 0 .4rem}
.brand{display:inline-flex;align-items:center;gap:.45rem;font:600 1.2rem/1 var(--serif);color:var(--ink);text-decoration:none}
.crumbs{display:flex;flex-wrap:wrap;gap:.35rem;margin:0;padding:0;list-style:none;font-size:.875rem;color:var(--muted)}
.crumbs li+li::before{content:"›";margin-right:.35rem}
.crumbs a{color:var(--muted)}
h1,h2{font-family:var(--serif);font-weight:500;line-height:1.15;letter-spacing:-.01em}
h1{font-size:clamp(2.1rem,7vw,3.2rem);margin:1.2rem 0 .4rem;text-align:center}
h2{font-size:1.45rem;margin:2.2rem 0 .6rem}
.lede{max-width:36rem;margin:0 auto 1.6rem;text-align:center;color:var(--muted)}
.timer{position:relative;padding:1.6rem 1rem 1.3rem;border:1px solid var(--line);border-radius:28px;background:var(--card);text-align:center}
.dial{position:relative;width:min(19rem,74vw);aspect-ratio:1;margin:0 auto}
.dial svg{display:block;width:100%;height:100%;overflow:visible;transform:rotate(-90deg)}
.track,.arc,.halo{fill:none;stroke-width:3}
.track{stroke:var(--line)}
.arc,.halo{stroke:var(--gold);stroke-linecap:round;transition:stroke-dashoffset .4s linear,opacity .8s}
.halo{stroke-width:5;opacity:0}
.running .halo{opacity:.5}
.readout{position:absolute;inset:0;display:grid;place-content:center;gap:.2rem}
.phase{margin:0;color:var(--gold);font-size:.8rem;font-weight:600;letter-spacing:.16em;text-transform:uppercase}
.clock{margin:0;font:300 clamp(3rem,14vw,4.6rem)/1 var(--sans);font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.controls,.adjust,.choices{display:flex;flex-wrap:wrap;justify-content:center;gap:.6rem;margin-top:1.1rem}
.timer button{min-height:44px;padding:.55rem 1.2rem;border:1px solid rgba(242,194,123,.45);border-radius:999px;background:transparent;color:var(--ink);font:inherit;font-size:1rem;cursor:pointer}
.timer button:hover{background:rgba(242,194,123,.1)}
.timer .primary{min-width:8.5rem;border-color:var(--gold);background:var(--gold);color:var(--bg);font-weight:600}
.timer .primary:hover{background:#f8d6a3}
.timer [aria-pressed=true]{border-color:var(--gold);background:rgba(242,194,123,.2)}
.adjust{align-items:center}
.adjust button{width:44px;padding:0;font-size:1.3rem;line-height:1}
.len{min-width:5.5rem;color:var(--muted)}
.choices button{min-height:40px;padding:.3rem .9rem;font-size:.9rem}
.timer .sound{margin-top:1.1rem}
.status{min-height:1.65em;margin:.9rem 0 0;color:var(--muted);font-size:.95rem}
.keys{margin:.3rem 0 0;color:var(--muted);font-size:.8rem}
kbd{padding:0 .3rem;border:1px solid var(--line);border-radius:4px;font:inherit}
.copy li{margin:.35rem 0}
details{padding:.75rem 0;border-top:1px solid var(--line)}
details:last-child{border-bottom:1px solid var(--line)}
summary{cursor:pointer;font-weight:600}
details p{margin:.5rem 0 .2rem;color:var(--muted)}
.cta{margin:2.6rem 0 1rem;padding:1.4rem 1.5rem 1.6rem;border:1px solid rgba(242,194,123,.32);border-radius:22px;background:linear-gradient(160deg,rgba(242,194,123,.14),rgba(242,194,123,.03))}
.cta h2{margin-top:.2rem}
.btn{display:inline-block;padding:.7rem 1.3rem;border-radius:999px;background:var(--gold);color:var(--bg);font-weight:600;text-decoration:none}
.btn:hover{background:#f8d6a3;color:var(--bg)}
.related ul,.index ul{display:grid;grid-template-columns:repeat(auto-fill,minmax(12.5rem,1fr));gap:.6rem;margin:0;padding:0;list-style:none}
.related a,.index a{display:block;height:100%;padding:.7rem .95rem;border:1px solid var(--line);border-radius:14px;color:var(--ink);text-decoration:none}
.related a:hover,.index a:hover{border-color:var(--gold)}
.index small{display:block;color:var(--muted);font-size:.85rem}
footer{margin:3rem 0 2.2rem;color:var(--muted);font-size:.875rem;text-align:center}
@media (hover:none){.keys{display:none}}
@media (max-width:30rem){.timer{border-radius:22px;padding:1.3rem .7rem 1.1rem}h2{font-size:1.3rem}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;
