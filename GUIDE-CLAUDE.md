<!--
The steps in Part 4 must say what scripts/setup.js says in STEPS (the end screen prints that list).
-->

# Executive Function Assist for the Claude app: setup guide (Windows 11)

Executive Function Assist is for people with ADHD and executive dysfunction. You hand Claude the things you
do not want to do, or that are hard to start, and Claude works with you in a way you can read and follow:
one line answers, one question at a time, one step at a time, and nothing changed without your ok.

It does this by giving Claude 48 working rules at the start of every session. It is on in every session.

This guide has no commands to type. You double-click one file, answer one question, and then make a few
clicks in the Claude app.

**You need:**

- A Windows 11 computer.
- The Claude desktop app, installed and signed in.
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
3. Extract the zip file again (Part 1, steps 5 and 6).
4. In the new folder, double-click **Executive Function Assist Setup for Claude** again.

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

## Part 3. Answer the question

The window says what it will change: it copies the program into a folder of its own, and it adds a few
lines to Claude's own settings file. A copy of that file as it was is kept first. Nothing else changes.

1. **Go ahead?** Press **Enter**.

The window then says **Done. Executive Function Assist is set up** and lists the steps that are left.
The same steps are in Part 4. Press any key to close the window.

## Part 4. Four steps in the Claude app

1. If the Claude app is open, close it fully: click the button with three lines at the very top left
   corner of the Claude window, click **File**, then click **Exit**. Then open the Claude app again.
   - Use Exit, not the X in the corner.
   - If the Claude app was not open, just open it.
2. At the top left of the Claude window there are two small pictures side by side. Click the one that
   looks like `</>`. That one is **Code**.
3. Click **+ New** at the top of the list on the left to start a new session.
4. Type this and send it:

```
What are your working rules?
```

If the answer talks about the Executive Function Assist rules, it is working.

## Part 5. Turn it off and on

It is on in every new session. To turn it off for the session you are in, type this and send it:

```
stop executive function assist
```

To turn it back on in that session, type this and send it:

```
start executive function assist
```

- Send the phrase as a message on its own. Upper or lower case does not matter.
- Turning it off lasts only for that session. The next new session starts with it on again.

## Part 6. Check it any time

Double-click **Executive Function Assist Check for Claude** in the folder. It changes nothing. It says
**Everything is in place**, or it names what is missing and the one thing to do about it.

## Remove it

1. Double-click **Executive Function Assist Remove for Claude** in the folder.
2. Type `yes` and press **Enter**. Small or capital letters both work.
3. Close the Claude app fully: click the button with three lines at the very top left corner of the
   Claude window, click **File**, then click **Exit**.
   - Use Exit, not the X in the corner.
4. Open the Claude app again.

Only the lines it added to Claude's settings file are taken out. A copy of that file is kept first.
The program folder stays; the window tells you where it is, and you can delete it yourself.

## If something does not work

- The black window always ends with one plain sentence about what went wrong, and the name of a log file.
- Double-click **Executive Function Assist Check for Claude**. It names the one thing to do.
- If it still does not work, send the log file named in the window to whoever gave you the plugin.
