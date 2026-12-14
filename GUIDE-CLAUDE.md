<!--
The steps in Part 4 must say what scripts/setup.js says in STEPS (the end screen prints that list).
-->

# Executive Function Assist for the Claude app: setup guide (Windows 11)

Executive Function Assist is for people with ADHD and executive dysfunction. You hand Claude the things you
do not want to do, or that are hard to start, and Claude works with you in a way you can read and follow:
one line answers, one question at a time, one step at a time. Small, clear asks are just done, unless they
cannot be undone, and anything bigger starts with a short plan that you agree to once.

It does three things:

- It gives Claude nine working rules at the start of every session.
- It keeps one list for each of your projects, so you can always ask "where were we".
- Once a week Claude tidies its own memory notes, in the background.

This guide has no commands to type. You double-click one file, answer a few short questions, and then make
a few clicks in the Claude app.

**You need:**

- A Windows 11 computer.
- The Claude desktop app, installed and signed in. The rules were tested most with the
  Claude model **Opus**. With **Sonnet** Claude more often did more than it was asked.
- The Executive Function Assist zip file.
- About 10 minutes.

---

## Part 1. Unzip the folder

1. Find the Executive Function Assist zip file (usually in your **Downloads** folder).
2. Right-click the zip file and choose **Properties**.
3. At the bottom of the small window, look for the word **Unblock**. If it is there, tick the box next
   to it.
   - Do this on the zip file, before you extract it. Windows marks files that came from the internet.
     Unblock takes the mark off, so the setup file can open.
   - If there is no Unblock, go on to the next step.
4. Click **OK**.
5. Right-click the zip file again and choose **Extract All...**
6. Leave the place as it is and click **Extract**. A folder opens with the files in it.

Keep this folder. It holds the setup file and the two files for checking and removing.

## Part 2. Run the setup file

1. In that folder, double-click the file named **Executive Function Assist Setup for Claude**.
2. A black window opens.

**If a box says "Smart App Control blocked a file that may be unsafe."** with only the buttons **Okay**
and **Get apps from the Store**: the zip file was not unblocked before it was extracted.

1. Click **Okay**.
2. Go back to Part 1 and do the Unblock step on the zip file: right-click the zip file, choose
   **Properties**, tick **Unblock**, click **OK**.
3. Extract the zip file again (Part 1, steps 5 and 6). When Windows asks, choose
   **Replace the files in the destination**.
4. In that folder, double-click **Executive Function Assist Setup for Claude** again.

**On some computers you may see this instead:**

- A warning with a **Run** button: choose **Run**.
- A blue box that says "Windows protected your PC": click **More info**, then **Run anyway**.

**If the window says "Executive Function Assist needs Node.js":** Node.js is a free program this plugin
runs on.

1. Open **nodejs.org** in your browser. Do not use the app store that comes with Windows.
2. Click the button **Get Node.js**.
3. Click **Windows Installer (.msi)** and wait for the download.
4. Open the downloaded file. Click **Next** on every screen, then **Install**, then **Finish**.
5. Double-click **Executive Function Assist Setup for Claude** again.

## Part 3. Answer the questions

The window says what it will change: it makes a folder of its own, and it adds a few lines to Claude's own
settings file. Some of those lines let Claude write your lists in that one folder without asking you each
time. A copy of the settings file as it was is kept first. Nothing else changes.

1. **Go ahead?** Press **Enter**.
2. **What matters most to you right now?** Type it in a few words and press **Enter**.
3. **Which days do you work?** Type them and press **Enter**.
4. **From when to when do you work?** Type it and press **Enter**.
5. **Keep this on?** This is the weekly tidy-up of Claude's memory notes. Press **Enter** for yes.

- You can skip steps 2, 3 and 4: just press **Enter**. Claude asks you later, once, when it matters.
- The last question is not asked when Continuum is on your computer and does this already, and when you run
  Setup again, **Enter** keeps your answer of last time.
- Your answers are kept on your computer, in a small file you can open and change.

The window then says **Done. Executive Function Assist is set up** and lists the steps that are left.
The same steps are in Part 4. Press any key to close the window.

## Part 4. Four steps in the Claude app

1. If the Claude app is open, close it fully: click the button with three lines at the very top left
   corner of the Claude window, click **File**, then click **Exit**. Then open the Claude app again.
   - Use Exit, not the X in the corner.
   - If the Claude app was not open, just open it.
   - When it was not used for a while, the app can ask you to sign in again (**Sign in again** at the top of the
     window): do that first, because step 4 does not work before it.
2. At the top left of the Claude window there are two small pictures side by side. Click the one that
   looks like `</>`. That one is **Code**.
3. Click **+ New** at the top of the list on the left to start a new session.
4. Type this and send it:

```
What are your working rules?
```

If the answer starts with "I follow the nine Executive Function Assist rules", it is working.

## Part 5. Ask where you were

Claude keeps a list for each project by itself. You do not have to do anything for it.

When you come back, or lose your place, type this and send it:

```
where were we
```

Claude answers with a short numbered list: where you stopped, then what is left.

- "What was I doing" and "I lost my place" work too.
- To ask about one project, name it: "where were we with the taxes".

The lists are small files in your own folder, under `.executive-function-assist`, then `projects`. You can
open and read them. They look like this:

```
# Sort the photos

Where we stopped: the 2023 folder is done, 2024 is open.

1. Pick the best 50 photos of 2024
2. Make an album for Grandma
3. Order the prints

## Done
- 2026-01-10: Copied everything off the old phone
```

## Part 6. Turn it off and on

It is on in every new session. To turn it off for the session you are in, type this and send it:

```
stop executive function assist
```

To turn it back on in that session, type this and send it:

```
start executive function assist
```

- Send the phrase as a message on its own. Upper or lower case does not matter, and "turn executive function
  assist off" works too.
- Turning it off lasts only for that session. The next new session starts with it on again.
- While it is off, Claude also leaves your lists alone and starts no weekly tidy-up. One that is already
  running in the background finishes by itself.

## Part 7. Change your answers

1. Double-click **Executive Function Assist Setup for Claude** again.
2. **Go ahead?** Press **Enter**.
3. The window shows each answer you gave. Press **Enter** to keep it, or type a new one.

To stop the weekly tidy-up, type `n` at **Keep this on?** and press **Enter**.

## Part 8. Check it any time

Double-click **Executive Function Assist Check for Claude** in the folder. It changes nothing. It says
**Everything is in place**, or it names what is missing and the one thing to do about it.

## Get a newer version

1. Do Part 1 and Part 2 with the new zip file. Setup puts the new version in place of the old one.
2. Press **Enter** at each question. Your answers and your lists stay.
3. Close the Claude app fully and open it again (Part 4, step 1).

## Remove it

1. Double-click **Executive Function Assist Remove for Claude** in the folder.
2. Type `yes` and press **Enter**. Small or capital letters both work.
3. Close the Claude app fully: click the button with three lines at the very top left corner of the
   Claude window, click **File**, then click **Exit**.
   - Use Exit, not the X in the corner.
4. Open the Claude app again.

Only the lines it added to Claude's settings file are taken out. A copy of that file is kept first.
Its folder stays, with your lists and your answers in it. The window tells you where it is, and you can
delete it yourself.

## If something does not work

- The black window always ends with one plain sentence about what went wrong, and the name of a log file.
- Double-click **Executive Function Assist Check for Claude**. It names the one thing to do.
- If it still does not work, send the log file named in the window to whoever gave you the plugin.
