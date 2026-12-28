## WebQuiz Administrative Interface

The **WebQuiz** administrative interface allows you to manage quizzes, view results, approve user requests, and work with files directly through the browser.
Access to the panel opens automatically if you connect from a local address (`127.0.0.1` or `localhost`), or using a **Master Key** if connecting from another device on the network. Where to set the key is described in [Configuration](040_config.md#section-admin).

| Page | Address | What it is for |
|------|---------|----------------|
| [Admin panel](#main-admin-panel) | `/admin/` | Start and edit quizzes, approve students |
| [File manager](#file-manager) | `/files/` | Results, logs, quiz files, configuration, Wi-Fi on the Raspberry Pi |
| [Live statistics](#live-statistics) | `/live-stats/` | See how every student is doing |
| [Answer review](#answer-review) | `/review/` | Check text answers by hand |

Write the address after the address of the server, for example `http://192.168.1.100:8080/admin/`. After you enter the key once, the browser remembers it for all these pages until you close the browser or stop WebQuiz.

Live statistics asks for the key too, because it shows the names, the answers and the right answers. Do not show this page to students while they are taking the quiz.

The admin panel is in Ukrainian. The file manager and live statistics are in English. The `language` setting changes only the pages that students see. In this chapter, the names of the admin panel buttons are translated.

---

### Main Admin Panel

![WebQuiz Admin Panel](../imgs/admin_advanced.png)

The main administrative panel page contains essential tools for managing quizzes, approving users, and downloading additional question sets.

#### Main Panel Elements

- **Available Quiz Files**
  The top of the page displays a list of all quizzes available in the `quizzes` folder.
  Each quiz shows its filename and title (if set), for example: `default.yaml - My Quiz Title`.
  The current active quiz is highlighted with a yellow background and marked as **(current)**.

  You can select multiple quizzes using **Ctrl+click** (or **Cmd+click** on macOS) for individual selection, or **Shift+click** to select a range. When multiple quizzes are selected, you can unite them into a single quiz or delete them together. The united quiz takes its title, description and settings (`show_right_answer`, `randomize_questions`, `show_answers_on_completion`, `show_final_list`) from the first selected quiz, and the questions of all selected quizzes in order.

  The buttons near the list work with the selected quiz:
  - **Switch to Selected Quiz** — start the selected quiz. When the running quiz is selected, the button is called **Restart Current Quiz**.
  - **Refresh** (🔄, two round arrows) — read the list of files again, for example after you copied a new file into the `quizzes` folder.
  - **Edit** (✏️, a pencil) — open the quiz in the [Quiz Editor](#quiz-editor).
  - **Duplicate** (📋, a clipboard) — make a copy of the quiz with a new name.
  - **🔗 Unite quizzes** — make one quiz from several selected ones.

  > ⚠️ **Important:** Switching to a quiz and restarting it begin a new run. All students have to register again. The answers of the previous run stay in its CSV files.

- **Starting a quiz: the settings pop-up**
  When you press the button to switch to (or restart) a quiz, a pop-up shows the quiz settings: show correct answers, show answers after everyone finishes, randomize question order, show the question list at the end, show explanations (only when the quiz has explanations; greyed out while correct answers are not shown), and the time limit. The values come from the quiz file. You can change them before pressing **"Запустити"** (Start). The changes apply only to this run of the quiz and are **not** saved in the quiz file. If the running quiz restarts by itself (for example after you save the config or edit this quiz), the same settings stay. Starting another quiz uses that quiz's file values again. With **Per question**, questions that have their own time limit in the file keep it.

- **"Create New Quiz" Button**
  Opens the interface for creating a new quiz in visual mode.
  The new file will be added to the `quizzes` directory.

- **"Delete Quiz" Button**
  Deletes the selected quizzes. The running quiz cannot be deleted. WebQuiz keeps a copy of every deleted quiz in the `quizzes` folder with `.deleted_backup` at the end of the name. To bring a quiz back, remove this ending.

- **Pending Approvals**
  This panel appears if manual user approval is enabled in the configuration (`registration.approve: true`, see [Configuration](040_config.md) for details).
  It displays a list of users who have registered but are waiting for approval to start the quiz.
  Each user shows their name and the other fields of the registration form, for example the grade. Click the **"Approve"** button to allow them to begin.
  Time is never counted while a participant waits for approval: the timer starts when their page shows the first question (after they press **"Check"**), ensuring fair timing for all participants.

- **Answer Management**
  This section appears only for quizzes with `show_answers_on_completion: true` enabled (see "Quiz File Format" section for details about this option).

  Allows the administrator to force open correct answers for all students without waiting for everyone to complete the test.

  **When this is useful:**
  - Most students have completed the test, but 2-3 students are lagging
  - You don't want to wait for stragglers and are ready to show answers to everyone

  **How it works:**
  1. Click the **"Show Answers for All"** button
  2. Confirm the action in the dialog box
  3. All students (including those who haven't finished yet) will see the correct answers after completing the test
  4. New students who register later will also see the answers

  > ⚠️ **Important:** This is a one-way action — it can only be undone by restarting the quiz or switching to another test.

- **Available Quizzes for Download**
  This section appears only if the `quizzes` section is configured in `webquiz.yaml` (see [Configuration](040_config.md) for details).
  It shows quizzes available for download from external sources (e.g., GitHub repositories).
  The **"Download"** button automatically downloads the archive and extracts it to the `quizzes` folder.

- **URL for Access from Other Devices**
  At the bottom of the panel, links are displayed that other participants can use to connect to the quiz.
  This includes the local network address (e.g., `http://192.168.1.100:8080/`).
  When an SSH tunnel is connected, an external URL is also shown with a green background.

- **SSH Tunnel**
  This section appears only if the `tunnel` section is configured in `webquiz.yaml` (see [Configuration](040_config.md) for details).
  It allows you to expose your local quiz server to the internet via SSH reverse tunnel.
  - **Server** — displays the tunnel server hostname
  - **Socket Name** — the name of this server on the tunnel server, when it has one. Other servers use it to send files here.
  - **Public Key** — your SSH public key that needs to be registered on the tunnel server. Use the **Copy** button to copy it to the clipboard.
  - **Connect/Disconnect** — click to establish or terminate the tunnel connection

  When connected, a public URL appears in the "URL for Access from Other Devices" section with a green background, allowing participants outside your local network to join the quiz.

- **File Transfer Requests**
  This panel appears when another WebQuiz server on the same tunnel server wants to send files (see [Sending Files to Another Server](#sending-files-to-another-server)).
  It shows the name of the sending server and every file with its case:
  - **New file** — there is no file with this name. Choose **Save**, **Rename** or **Skip**.
  - **The same file already exists** — choose **Skip** (default), **Replace** or **Rename**.
  - **A different file with this name exists** — choose **Rename** (default), **Replace** or **Skip**.
  - **The file is used by the server now** (current log, current CSV files, active quiz) — choose **Rename** or **Skip**. It cannot be replaced.

  For **Rename**, a free name is suggested; you can change it. Then click:
  - **Accept** — download the files as chosen. They appear in the File Manager. If a choice is not possible, an error is shown and nothing is downloaded, so you can choose again.
  - **Reject** — refuse the files. The sender sees that the request was rejected.

- **Theme Switcher**
  In the top-right corner of the page, there's a button to toggle between light and dark themes. The preference is saved in your browser and applies to all WebQuiz pages.

---

### File Manager

![WebQuiz File Manager](../imgs/file_manager.png)

The File Manager is accessed via the **File Manager** link at the bottom of the admin panel.
It allows you to quickly view, download, edit, and diagnose files created by the server. If you have not entered the master key in this browser yet, the page asks for it first.

At the top of the page, there's a **search field** to filter files by name, and a **Refresh** button to reload the file list.

#### Main Tabs

- **CSV Files** — list of quiz result files.
  Each item shows the file name, size, and last modification date.
  Four buttons are available for each file:
  - **Text** — view the raw CSV content in the browser
  - **Table** — view the data in a formatted table in a pop-up window (see below)
  - **New window** — open the same table in a new browser tab
  - **Download** — save the file locally

- **Log Files** — server launch logs.
  Useful for finding technical errors or checking how the server performed in previous sessions.

- **Quiz Files** — list of quiz YAML files from the `quizzes` folder.
  You can edit and download quiz files here. **Edit** opens the text of the file in YAML format (see [Quiz File Format](050_quiz_format.md)). The **Validate YAML** button checks the text without saving it. When you save, the previous text stays in a file with `.backup` at the end of the name. If you save the running quiz, it starts again from the beginning.

- **Config** — the server configuration file (`webquiz.yaml`).
  You can edit the configuration directly in the browser (see [Config Tab](#config-tab)).

- **Wi-Fi** — the network settings of a Raspberry Pi.
  This tab appears only on a Raspberry Pi with the ready-made image (see [Wi-Fi Tab](#wi-fi-tab-raspberry-pi)).

#### Sending Files to Another Server

You can send quiz, log and CSV files to another WebQuiz server, for example from one classroom computer to another. Both servers must:
- be connected to the **same tunnel server** with keys of the **same SSH user**;
- have a fixed, different `socket_name` (see [Configuration](040_config.md));
- have the SSH tunnel connected on the admin panel.

The **Send files to another server** panel appears only while the tunnel is connected. It shows the name of this server, and a checkbox appears next to every quiz, log and CSV file.

1. Tick the files on any tab.
2. Type the name of the other server (its `socket_name`) and click **Send**.
3. The other server's admin panel shows the request. After **Accept**, the files are downloaded.
4. Below the panel you see the status of your requests: waiting, accepted, rejected or expired.

Notes:
- A request expires if it is not answered in 30 minutes. Keep both servers connected until then.
- Images and attached files used by a sent quiz (from `quizzes/imgs/` and `quizzes/attach/`) are sent with it automatically. You do not need to select them.
- On the other server, the admin chooses for every file: save, replace, rename or skip (see [File Transfer Requests](#main-panel-elements)). Logs and CSV files are saved with the sender name (`room-12_0001.log`).
- If an image or attachment is saved under a new name, the received quiz is changed to use it, so the quiz shows the right image.

#### Table View

![CSV Table View](../imgs/file_manager_table.png)

When you click the **Table** button for a CSV file, a pop-up window opens displaying the data in a formatted table. The table shows columns such as:
- **user_id** — the participant's ID
- **question** — the question text
- **selected_answer** — the answer chosen by the participant. It is empty when the time limit ran out (see `time_limit` in the quiz file format)
- **correct_answer** — the correct answer
- **is_correct** — whether the answer was correct (True/False)
- **time_taken_seconds** — time spent on the question in seconds

Long text, such as a long question, wraps onto several lines, so you see all columns without scrolling sideways.

Above the table there are two filters:
- **Question** — show only the answers to one question.
- **User** — show only the answers of one participant. The list shows the name and the ID, for example `Racoon (809400)`. The answers CSV file itself has only IDs, so the names are taken from the users CSV file of the same quiz run.

You can use both filters together. Next to them you see how many rows are shown, for example "Showing 5 of 20 rows". A filter is hidden when the file has no such column (the users CSV file has no question column).

The **Reload** button reads the file again. Use it while a quiz is running, because the server adds new answers to the file every few seconds.

The **Open in new window** button opens the table in a new browser tab, with the same filters. You can also open it there directly with the **New window** button in the file list. In its own tab the table uses the whole screen. The filters are kept in the page address, so you can refresh the page or bookmark it and the same filters stay on.

This view makes it easy to analyze quiz results without downloading the file.

#### Config Tab

![Config Tab](../imgs/file_manager_config.png)

The **Config** tab provides two ways to edit the server configuration:

**Form view** (default) — a structured form for the most common settings:
- **Quiz interface language** — the language of the pages that students see. Choose Ukrainian or English: the pages have no Russian texts, and the server does not accept this choice.
- **Generate extra answers-with-users CSV** — makes one more results file, with the name of the student in every row
- **Require admin approval** — checkbox to enable/disable approval workflow
- **Username label** — customize the label for the username field
- **Additional registration fields** — add/remove extra fields (e.g., Grade, School). Uncheck the box next to a field to hide it from the registration form without losing its name.

**YAML view** — a text editor for direct YAML editing with full access to all configuration options.

Use the **Form** / **YAML** toggle to switch between views. If you have unsaved changes, you will be asked to confirm before switching. After saving, both views are automatically updated.

- Click **Save Configuration** to save changes.
- Changes are validated before saving. If there is a mistake, the page shows it, and the file is not changed.
- After saving, the page says whether everything works already or WebQuiz has to be started again. Which settings need this is described in [When a Change Starts to Work](040_config.md#when-a-change-starts-to-work).

> ⚠️ **Important:** Saving the configuration starts the running quiz again from the beginning. Do not save it while students are answering.

WebQuiz does not keep the previous text of the configuration. Before a big change, copy the text from the **YAML** view to another file.

#### Wi-Fi Tab (Raspberry Pi)

![Wi-Fi Tab](../imgs/file_manager_wifi.png)

On a Raspberry Pi with the ready-made image, the file manager has one more tab, **📶 Wi-Fi**. It has the active settings of the device and the list of saved networks. Here you choose the Wi-Fi network that the device joins, an automatic or a fixed address, and the name and the password of the device's own network (hotspot). Each of them can be changed in a form or as text.

Press **Save Wi-Fi settings**, or **Use** next to a saved network, then turn the Raspberry Pi off and on: the new settings work only after that. Saving does not stop the running quiz.

Every field and button is described in [Wi-Fi Settings](090_raspberry.md#wi-fi-settings).

#### Links at the Bottom

At the bottom of the page, there are quick navigation links: **Back to Admin Panel**, **Quiz Home**, and **Live Stats**.

---

### Quiz Editor

![Quiz Editor in Wizard Mode](../imgs/edit_quiz.png)

The Quiz Editor allows you to create or modify questions in the selected quiz.
The editor uses a visual wizard interface for easy question management.

#### Quiz Settings

- **Quiz Filename**
  The filename for the quiz (without the `.yaml` extension).

- **Quiz Name (optional)**
  A human-readable title for the quiz. Students see it at the top of the page. If not specified, they see "Система Тестування" (Testing System).

- **Show Correct Answers**
  If enabled, participants see the correct answers during the quiz and in the final summary table.

- **Show answers after everyone finishes**
  Appears only while **Show Correct Answers** is off. Students see the correct answers when all of them have finished the quiz. See `show_answers_on_completion` in the quiz file format.

- **Randomize Question Order**
  If enabled, questions are shuffled for each participant. Each student sees questions in a different random order.

- **Show the question list at the end**
  If enabled, students see the list of all questions on the results screen. If disabled, they see only the result. See `show_final_list` in the quiz file format.

- **Time limit**
  Choose **No time limit**, **Per question** or **Whole test**, and enter the seconds (0 = no limit). For per question, the seconds are the default for every question. See `time_limit` in the quiz file format.

- **Show explanation after the answer**
  Appears only while some question has an explanation. When on, students read a question's explanation after answering it (needs **Show Correct Answers**). This is the default for the start pop-up. See `show_explanation` in the quiz file format.

#### Question Editor

For each question, you can configure:

- **Question Text** — the question to ask (required if no image is provided)

- **Question Image** — path to an image file (e.g., `/imgs/diagram.png`). Click the camera icon 📷 to browse available images. Images are stored in the `quizzes/imgs/` folder.

- **File for Download** — attach a file that participants can download when answering the question (e.g., `data.xlsx`). Click the paperclip icon 📎 to browse available files. Files are stored in the `quizzes/attach/` folder.

- **Question Type** — three types are available:
  - **Single correct answer** — participants select one option from a list
  - **Multiple correct answers** — participants can select multiple options
  - **Text answer** — participants type their answer in a text field (validated using checker code). *This feature is currently in beta testing.*

- **Answer Options** — for single/multiple choice questions, add answer options. Each option can be text or an image path. Mark the correct answer(s) with the radio button or checkbox. The camera icon 📷 next to an option puts an image into it. A question needs at least two options.

- **Minimum correct answers** — only for questions with multiple correct answers. How many of the correct options the student has to choose. Leave it empty if all of them are needed.

- **Fields of a text answer** — they appear when the type is **Text answer**:
  - **Starting value** — the text that is already in the field when the student opens the question.
  - **Correct answer** — the text that the student sees after a wrong answer. With **Manual check** on, the teacher sees it on the review page as a sample.
  - **✍️ Manual check** — the teacher checks the answer on the [review page](#answer-review), so no checker code is needed.
  - **Checker (Python code)** — the code that decides whether the answer is right. You can choose a ready template above the field. See the quiz file format.

- **Points per Question** — the number of points awarded for a correct answer (default: 1). Questions with more than 1 point show a trophy indicator.

- **Time limit (seconds)** — shown only when the test time limit is **Per question**. Leave it empty to use the default, or enter 0 for no limit on this question. The value is kept in the file when you switch to another mode.

- **Explanation (Markdown)** — optional text the student reads after answering this question. While it is empty, it is folded: press **"➕ Add explanation"** to open it (a written explanation opens unfolded). Press **"🖼️ Insert image"** to add an image from `quizzes/imgs/` at the cursor. Press **"👁️ Preview"** to see the explanation the way students will see it, in place of the text field; **"✏️ Edit"** brings the text field back.

- **Stick to Previous Question** — when randomization is enabled, this keeps the question adjacent to the previous one. Useful for grouping related questions together.

Questions can be reordered with the **↑** and **↓** buttons or by dragging the handle ☰ on the left, and collapsed/expanded by clicking the header of the question. The **×** button deletes the question.

The header shows small signs, so you see the settings of a collapsed question: a chain 🔗 — the question is stuck to the previous one, a writing hand ✍️ — it is checked by hand, a picture 🖼️ — it has an image, a paperclip 📎 — it has a file, a trophy 🏆 — its points.

#### Saving

- **Save Quiz** — save the quiz and close the editor
- **Save and Continue** — save the quiz and continue editing
- **Cancel** — discard changes and close the editor. The editor does not ask again before it closes.

If you save the running quiz, it starts again from the beginning. The previous text of the quiz stays in the `quizzes` folder in a file with `.backup` at the end of the name.

---

### Live Statistics

![Live Statistics](../imgs/livestats.png)

The Live Statistics page provides real-time monitoring of quiz progress for all participants. Access it via the **Live Stats** link at the bottom of the admin panel or the file manager. If you have not entered the master key in this browser yet, the page asks for it. The page updates by itself. If it loses the connection to the server, it says so at the top and connects again.

#### Filter Buttons

At the top of the page, filter buttons allow you to view:
- **All** — all registered participants
- **In Progress** — participants currently taking the quiz
- **Completed** — participants who have finished the quiz

Each button shows the count of participants in that category.

#### Statistics Grid

The main area displays a grid with:
- **User column** — the name of the participant and the points: earned / all points of the quiz
- **Question columns** — the text of each question (truncated for display). Move the mouse over it to see the whole text. Below the text there are two numbers: how many answers are correct / how many answers there are. The signs mean: a paperclip 📎 — the question has a file, a trophy 🏆 — it gives more than one point, a writing hand ✍️ — the teacher checks it by hand.

#### Color Coding

Each cell shows the participant's answer status:
- **Green circle 🟢** — correct answer
- **Red circle 🔴** — incorrect answer
- **Stopwatch ⏱** — the time limit ran out, so there is no answer (counts as incorrect)
- **Hand ✍️** — the answer waits for manual verification (see "Answer Review")
- **Yellow circle 🟡** — currently answering this question
- **White circle ⚪** — not yet answered

Each answered cell also displays the time taken to answer that question.

This view allows you to monitor quiz progress in real-time and identify participants who may be struggling or need assistance.

---

### Answer Review

![Answer review page](../imgs/review.png)

Answers to questions with `manual_check: true` are checked by the teacher on the review page, `/review/`. The page is made for a phone. The phone must be on the same network as the server.

In the quiz editor such questions carry the **✍️** mark in the question list (the tooltip says "Ручна перевірка"), and live statistics mark their columns with ✍️.

**When you start such a quiz**, the start pop-up says how many questions are checked manually and shows the review page addresses. While the quiz runs, the admin panel shows the **"✍️ Ручна перевірка"** (Manual check) block: how many answers wait and how many review pages are open. If nobody is checking, it warns you and shows the addresses again. The **"✍️ Перевірка відповідей"** (Answer review) link at the bottom of the admin panel opens the page too.

**How to check:**
1. Open the review page on the phone. It uses the same master key and login as the admin panel and the file manager: a browser that is already logged in opens it at once, and a new device such as a phone asks for the key once and then remembers the session. A computer whose address is in `admin.trusted_ips` needs no key.
2. The page shows one answer: the question, the student's answer and the sample answer (`correct_value`), if the question has one. The student's name is never shown.
3. Tap **✓ Right** or **✗ Wrong**. The page shows the next answer at once, or waits until a new one arrives.

**Several teachers:** each open review page gets a different answer, so you can share the work. When every waiting answer is already open on another teacher's page, your page waits and offers **🤝 Help check**. With it you see the same answer as your colleague, and the first verdict counts; the other page moves on by itself. This helps when a colleague's phone is lying on the desk with an answer on it.

**A phone that goes to sleep:** the server checks every 30 seconds that each review page is still there. A page that does not answer is closed, and its answer goes to another teacher.

**After a verdict** the student's results screen updates within a few seconds, live statistics show ✓ or ✗ instead of ✍️, and the CSV file gets `True` or `False` in the `is_correct` column. Until then that column is empty.

Waiting answers are kept in memory. Restarting the quiz or the server drops them, like all other progress of the run.

---

### Quick Access

At the bottom of the admin panel there are links to the other pages:
- **← Back to Quiz** — the page that students see.
- **📁 File Manager** — results, logs, quiz files and configuration.
- **📊 Live Stats** — live statistics.
- **✍️ Перевірка відповідей** (Answer review) — the review page for answers that the teacher checks by hand.

Below them you see the version of WebQuiz and a link to this documentation in Ukrainian (a PDF file).

At the bottom of the file manager: **← Back to Admin Panel**, **🏠 Quiz Home** (the page that students see) and **📊 Live Stats**. Live statistics and the review page have no such links: use the **Back** button of the browser.

---

### Version Check

The admin panel checks if a newer WebQuiz version was published on the [GitHub releases page](https://github.com/oduvan/webquiz-go/releases). It also checks if the program file was replaced while the server is running.
A notification appears at the bottom of the panel:

- **"Update available"** — a newer version is published. Click it to open the download page. How to update is described in [First Run](020_first.md#updating-to-a-new-version).
- **"New version installed (vX.Y), restart required"** — the program file is already replaced, but the server is still running the old version. Start WebQuiz again to use the new one.

The check for a newer version is made by your browser, so the device where you open the admin panel needs internet. Without internet, everything else works as usual.

---

This panel provides a complete **WebQuiz** management cycle — from creating quizzes and approving users to monitoring results and downloading reports.
It is designed for local operation, so all information remains on your network without being transmitted to the internet.
