## First Run

This section will help you quickly launch **WebQuiz** in a local network.
The system is designed to work **inside your own network**, so you should not open its port to the public internet. This ensures that quiz results remain private and accessible only to users connected to your local environment.

---

### Download and Launch

The easiest way to start using **WebQuiz** is by running the prebuilt program. You do not need to install Python or anything else.

#### Two Versions: Desktop and Console

WebQuiz comes in two versions. Inside they are the same program. They differ in how you start and stop them.

- **Desktop version** — for a teacher's computer. WebQuiz puts its icon in the system tray (on macOS, in the menu bar at the top of the screen). The icon has a small menu to open the admin pages and to quit. There is no console window.
- **Console version** — for servers, a Raspberry Pi without a screen, and the command line. WebQuiz runs in a terminal window and stops with Ctrl+C.

If you are not sure, take the desktop version.

1. Go to the [Releases](https://github.com/oduvan/webquiz-go/releases) page on the project’s GitHub repository.
2. Download the file that matches your computer.

   **Desktop version:**
   - **Windows:** `webquiz-windows-setup.exe` (installer). Windows 10 or newer.
   - **macOS:** `webquiz-macos-app.zip` with `WebQuiz.app`. It is one app for all Macs: with an Apple chip (M1 and newer) and with Intel. macOS 12 or newer.
   - **Linux:** `webquiz-linux-desktop.zip` for a normal 64-bit computer. It needs a desktop with a system tray: KDE, XFCE, Cinnamon, MATE or Ubuntu. Plain GNOME shows tray icons only with the AppIndicator extension.

   **Console version:**
   - **Windows:** `webquiz-windows.exe.zip` (portable). Windows 10 or newer.
   - **macOS:** `webquiz-macos-apple-silicon.zip` for Macs with an Apple chip (M1 and newer), or `webquiz-macos-intel.zip` for older Intel Macs. macOS 12 or newer.
   - **Linux:** `webquiz-linux.zip` for a normal 64-bit computer, `webquiz-linux-arm64.zip` for a 64-bit Raspberry Pi (3, 4, 5), or `webquiz-linux-arm.zip` for older and smaller Raspberry Pi boards (Zero, 1, 2).
3. Start the program as described below for your version.

WebQuiz keeps all its files in the folder where the program lies (see [Files and Folders Created](#files-and-folders-created)). Put the program in its own folder, for example `WebQuiz`.

#### Start the Desktop Version

- **Windows:** run `webquiz-windows-setup.exe`, then start WebQuiz from the Start menu. The WebQuiz icon appears in the notification area, next to the clock. Windows may hide new icons behind the small arrow (**^**); you can drag the icon from there to the taskbar.
- **macOS:**
  1. Open `webquiz-macos-app.zip`. Finder unpacks it, and you get `WebQuiz.app`.
  2. Make a folder of its own for WebQuiz, for example `WebQuiz` in your `Documents` folder, and move `WebQuiz.app` into it with Finder. WebQuiz keeps its settings, quizzes and results next to `WebQuiz.app`, in this folder.
  3. The first time, right-click (or Control-click) `WebQuiz.app`, choose **Open**, and then click **Open** in the dialog. You need this only once, because the app is not signed by Apple. On macOS 15 and newer the dialog may have no **Open** button. Then use **System Settings → Privacy & Security → Open Anyway**, as shown in [Important for macOS Users](#important-for-macos-users).
  4. The WebQuiz icon, a check mark in a square, appears in the menu bar at the top of the screen. The app has no window and no icon in the Dock.

  If `WebQuiz.app` is in the Applications folder, or if macOS runs it from a hidden read-only copy, WebQuiz cannot keep its data next to the app. (macOS makes such a copy when you open the app right where it was unpacked, without moving it first.) WebQuiz then uses the folder `Documents/WebQuiz` in your home folder, and the second line of its menu shows this folder.
- **Linux:** unpack the archive, allow the file to run, and start it:
  ```
  unzip webquiz-linux-desktop.zip
  chmod +x webquiz-linux-desktop
  ./webquiz-linux-desktop
  ```
  In many file managers you can also start it with a double click. The icon appears in the system tray of the panel.

When the desktop version starts, it also opens the admin panel in your browser.

#### The Tray Menu

Click the WebQuiz icon to open its menu:

- The first line shows the version and the address that students open, for example `WebQuiz 2.0 — http://192.168.1.5:8080/`. When WebQuiz cannot start, this line shows the error instead. The most common one is a busy port: another program uses port 8080, very often a WebQuiz that already runs. The log file in the `logs/` folder has the details. On Windows a message box shows the error too.
- **Open admin panel**, **Open live stats** and **Open file manager** open these pages in your browser.
- **Quit** stops WebQuiz. Answers that are not saved yet are written to the CSV files first. Then the icon goes away.

The menu is in Ukrainian, or in English when `webquiz.yaml` has `language: en`.

The desktop version has no console window, so it shows no messages there. Its messages go to the log file in `logs/`. It has no background mode: with `-d` it runs as usual and says so in the log.

#### Start the Console Version

- **Windows (Portable):** extract `webquiz-windows.exe.zip`, then double-click the `.exe` file or run it from the command line.
- **macOS / Linux:** first allow the file to run. Use the real file name from the archive, for example:
  ```
  chmod +x webquiz-linux
  ```
  then start it:
  ```
  ./webquiz-linux
  ```

To stop the console version, press **Ctrl+C** in its window.

#### Important for macOS Users

On first launch on macOS, you may see a security warning, because the program is not signed by Apple. This happens with `WebQuiz.app` and with the console version:

![First launch warning](../imgs/mac_first_launch.png)

To allow the application to run:

1. Click **Done** in the warning dialog
2. Open **System Settings** → **Privacy & Security**
3. Scroll to the **Security** section and click **Open Anyway**:

![Open Anyway](../imgs/mac_open_anyway.png)

4. Confirm by clicking **Open Anyway** in the dialog:

![Confirmation dialog](../imgs/mac_open_anyway_2.png)

WebQuiz will now launch normally. This is a one-time procedure — subsequent launches won't require confirmation.

#### Important for Windows Users

Windows Defender or other antivirus software may sometimes warn about the program, although it is safe. New programs that few people have downloaded yet are often flagged by mistake. This is called a false positive.

WebQuiz is open-source software. You can:
- Review the source code on [GitHub](https://github.com/oduvan/webquiz-go)
- Add the file to Windows Defender exclusions

If you see a warning, allow the program to run or add it to your antivirus's trusted applications list.

---

After launching, the admin panel page opens in your browser at [http://localhost:8080/admin/](http://localhost:8080/admin/):

![First admin panel launch](../imgs/first_admin.png)

The admin panel shows:
- The list of available quizzes with the current quiz highlighted
- Buttons to switch, edit, duplicate, or delete quizzes
- The local network URL for other devices to connect
- Quick links to **File Manager**, **Live Stats** and the answer review page at the bottom
- The current WebQuiz version and a link to the documentation
- A theme switcher (sun/moon icon) in the top-right corner for dark/light mode

On this computer the panel opens without a key. The panel itself is in Ukrainian; every button is described in [Administrative Interface](030_admin.md).

---

### Before the First Lesson

1. **Change the master key.** From any other device, the admin panel asks for the master key. A new installation has the key `a1`, which is written in this guide, so students can find it. On the admin panel open **File Manager → Config → YAML**, change `a1` after `master_key:` to your own key, press **Save Configuration** and start WebQuiz again. If the key has only digits, put it in quotes: `master_key: "2468"`.
2. **Find the address for students.** It is at the bottom of the admin panel, in the block **"URL для доступу з інших пристроїв"** (URL for access from other devices), for example `http://192.168.1.100:8080/`. The menu of the desktop version shows it too.
3. **Open this address on a phone** that is on the same Wi-Fi. You should see the registration form.

If the page does not open on the phone:

- Check that the phone and the computer are on the same network. A guest Wi-Fi network often does not let devices see each other.
- Check the firewall on the computer. Windows asks about it when WebQuiz starts for the first time: allow access for **private networks**. On macOS, answer **Allow** when it asks about incoming connections.
- Check that you typed the whole address, with `http://` and the port `:8080`.

Which other settings there are, and how to change them, is described in [Configuration](040_config.md).

---

### Files and Folders Created

After the first launch, WebQuiz will automatically create several service files and folders in the same directory as the executable. For `WebQuiz.app` on macOS, this is the folder that holds `WebQuiz.app`.
They are used to store configuration, results, and diagnostic information.

| File / Folder | Purpose |
|---------------|----------|
| **webquiz.yaml** | The main configuration file. Stores system parameters, including user registration settings and general options. |
| **quizzes/** | Directory for storing quizzes in YAML format. You can create your own question files or edit the default example that comes included. Pictures go to `quizzes/imgs/` and files for download go to `quizzes/attach/`. |
| **data/** | Quiz results in CSV format will be stored here. They can be viewed or opened in spreadsheet editors. |
| **logs/** | Directory containing application logs. Records messages about launches, errors, or warnings. If something goes wrong during testing, these files will help identify the cause. |
| **static/** | Contains the quiz page that students see. Typically, you don't need to edit these files. |

On Windows, the installer puts the program into `C:\Users\<your name>\AppData\Local\Programs\WebQuiz`, or into `C:\Program Files\WebQuiz` when you install it for all users. The files from the table are in the same folder. You can choose another folder during the installation.

To keep these files in another folder, set the environment variable `WEBQUIZ_BINARY_DIR` to that folder before you start the program. The folder must exist.

---

### Updating to a New Version

The admin panel shows **"Update available"** at the bottom when a newer version is published. To see this, the device where you open the panel needs internet.

1. Stop WebQuiz: **Quit** in the tray menu, or **Ctrl+C** in the console version.
2. Download the new file from the [Releases](https://github.com/oduvan/webquiz-go/releases) page.
3. Put it in the place of the old one:
   - **Windows, desktop version:** run the new `webquiz-windows-setup.exe`. It installs over the old version.
   - **macOS, desktop version:** replace `WebQuiz.app` in its folder. macOS may ask for permission again, as after the first installation.
   - **Linux and all console versions:** replace the program file in its folder. On macOS and Linux allow it to run again with `chmod +x`.
4. Start WebQuiz.

Your settings, quizzes and results stay, because they are separate files next to the program. Do not update in the middle of a lesson: when WebQuiz stops, the progress of the running quiz is lost. The answers that students already gave stay in the CSV files.

---

### The First Quiz

Right after the first run, WebQuiz automatically creates a simple example quiz.
This allows you to immediately test the system without any additional configuration.

To take the quiz:

1. Open [http://localhost:8080](http://localhost:8080) in your browser.

![First quiz launch](../imgs/reg_default_test.png)

2. Enter your name (or any test name if you're just checking functionality).
3. Click the **Register** button — the system will load the example quiz from the configuration file, and you can complete it like a normal user.
4. After finishing the quiz, open the **data** folder — you'll find a file with the results in CSV format. If needed, also check the **logs** folder to ensure the server is running without errors.

![Quiz completion](../imgs/done_default_test.png)

#### If the Connection Drops

Wi-Fi in a classroom is not always stable. When the student's device loses the connection to the server, the quiz page does not show an error. It shows a yellow banner at the top, **"Connection to the server lost. Retrying..."**, and keeps repeating the request every few seconds until the server answers. The chosen answer is locked while the page waits, and the quiz continues on its own once the connection is back. The next question also comes from the server, so it opens only when there is a connection.

An answer or a registration is never counted twice, even if the server got the first attempt and only the reply was lost. A page opened or reloaded while the server is unreachable also waits for the connection instead of showing the registration form again.

---

### Build from Source and Command-Line Options

If you want to build WebQuiz yourself, you need Go and Node.js:

```
git clone https://github.com/oduvan/webquiz-go.git
cd webquiz-go
make build
./bin/webquiz
```

`make build-desktop` builds the desktop version as `bin/webquiz-desktop`.

Additional command-line options:
- `--config` — specify a custom configuration file path. Without it, WebQuiz uses `webquiz.yaml` in its folder.
- `--port` — the port to listen on (default: 8080).
- `--master-key` — the master key for the admin panel.
- `--quizzes-dir` — the folder with quiz files.
- `--csv-dir` — define a custom location for saving results.
- `--logs-dir` — change the folder of the log files.
- `--static` — the folder for the quiz page.
- `--url-format` — how the admin panel writes the address for students, for example `"http://{IP}/webquiz/"`.
- `-d` or `--daemon` — run the server in background mode (console version only, not on Windows).
- `--stop`, `--status` — stop or check the status of the server.
- `--version` — print the version and exit.
- `--help` — show all options and exit.

An option on the command line is stronger than the same setting in `webquiz.yaml`.

Environment variables:

| Variable | What it does |
|----------|--------------|
| `WEBQUIZ_BINARY_DIR` | The folder where WebQuiz keeps `webquiz.yaml`, `quizzes/`, `data/`, `logs/` and `static/`. |
| `WEBQUIZ_MASTER_KEY` | The master key. It is used instead of the key from `webquiz.yaml`, but `--master-key` is stronger. |
| `WEBQUIZ_IS_BINARY` | Set it to `0` so the console version does not open the browser at start. This is useful on a computer without a screen. |

---

### Start WebQuiz Together with the Computer (Linux)

On a Linux computer or on a Raspberry Pi with your own system, WebQuiz can start by itself every time the computer starts. The example below is for the user `pi` and the program file `/home/pi/webquiz/webquiz-linux-arm64`. Write your own user and paths.

1. Create the file `/etc/systemd/system/webquiz.service`:
   ```
   [Unit]
   Description=WebQuiz
   Wants=network-online.target
   After=network-online.target

   [Service]
   User=pi
   Environment=WEBQUIZ_BINARY_DIR=/home/pi/webquiz
   Environment=WEBQUIZ_IS_BINARY=0
   ExecStart=/home/pi/webquiz/webquiz-linux-arm64
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```
2. Switch it on:
   ```
   sudo systemctl daemon-reload
   sudo systemctl enable --now webquiz
   ```
3. Check that it works:
   ```
   systemctl status webquiz
   ```

After you change a setting that needs a restart, run `sudo systemctl restart webquiz`.

The ready-made Raspberry Pi image already does all this (see [Using Raspberry Pi](090_raspberry.md)).
