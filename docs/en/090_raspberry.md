## Using Raspberry Pi to Run WebQuiz

This section describes how to prepare a **Raspberry Pi** to work with **WebQuiz** using a ready-made system image.
As a result, you will have a device that automatically launches a local testing server on your Wi-Fi network.

---

### Downloading the Ready-Made Image

[Download **Raspberry Pi Image**](https://drive.google.com/file/d/1WGOqSV0EW4xdvod2N4VoU_q6p2plXO9z/view?usp=sharing).
Use the **Raspberry Pi Imager** program or any other image writer to write it to an SD card.

> ⚠️ **Important:** Use [**Raspberry Pi Imager version 1.9.6**](https://github.com/raspberrypi/rpi-imager/releases/tag/v1.9.6).
> Starting with version 2.0, Raspberry Pi Imager no longer allows OS customization (Wi-Fi, SSH, user settings) for custom images.
> This is an intentional change by the Raspberry Pi team — they consider such customization for custom images unsupported.

During setup in **Raspberry Pi Imager**, don't forget to:
- set the correct Wi-Fi network (SSID and password);
- enable SSH (optional);
- specify username and password if you plan further administration.

After writing, insert the SD card into your Raspberry Pi and start the device.

---

### First Boot

The first boot of Raspberry Pi is intended for **initial SD card partitioning**.
The system will automatically prepare the file structure and perform basic setup actions.

After this process completes, you can shut down the Raspberry Pi, remove the SD card, and perform further preparation on a computer.

---

### SD Card Partitioning

After the first boot, you need to **split the SD card into two areas**:

1. **Main System Area**
   Don't change its contents — only reduce its size to free up space for the second part.
   This area contains the operating system and installed WebQuiz.

2. **Data Area**
   Create one new partition in **exFAT** format after the system area and name it **`data`**.
   It must be the third partition on the card: the first two belong to the system.
   WebQuiz will use this partition to store tests, results, and configuration files.

The `data` partition is accessible from any OS (Windows, macOS, Linux).
You can copy, edit, or delete files directly.

---

### Recommended Partitioning Software

You can use the following programs to create and edit partitions:

- **Windows:**
  - [MiniTool Partition Wizard](https://www.partitionwizard.com/)
  - [AOMEI Partition Assistant](https://www.diskpart.com/)
  - Built-in **Disk Management (diskmgmt.msc)** utility

- **macOS:**
  - Built-in **Disk Utility** application
  - [Paragon Hard Disk Manager](https://www.paragon-software.com/home/hdm-mac/)

- **Linux:**
  - **GParted** (graphical utility)
  - Command-line tools: `fdisk`, `parted`, `lsblk`, `mkfs.exfat`

Make sure the new partition is created in **exFAT** format and the system part remains unchanged.

---

### Second Boot of Raspberry Pi

After partitioning, insert the SD card back into the Raspberry Pi and start the device.
**The second boot** may take up to **30 minutes** — during this time the system automatically:

- connects to Wi-Fi (configured in Raspberry Pi Imager);
- downloads necessary packages from the [Ansible repository](https://github.com/oduvan/webquiz-ansible);
- installs WebQuiz and everything it needs;
- prepares the file structure on the `data` partition.

> ⚠️ **Tip:** The second boot may take up to 30 minutes.
> During this period, Raspberry Pi automatically installs all necessary packages.
> Don't turn off the power until the SD card activity indicator stops flashing.

When the installation is finished, turn the Raspberry Pi off and on once more. From this start on, it sets up the network and runs WebQuiz by itself every time.

The Wi-Fi network from Raspberry Pi Imager is only for the installation. After that, the device uses its own Wi-Fi settings. Until you enter them, it makes its own open Wi-Fi network, `webquiz-setup` (see [Wi-Fi Settings](#wi-fi-settings)).

---

### First Steps After the Installation

1. **Connect the device to your Wi-Fi.** Join the network `webquiz-setup` from a phone or a laptop and enter the name and password of your Wi-Fi on the page that opens. The section [Wi-Fi Settings](#wi-fi-settings) describes every step.
2. **Find the address of the device.** See [Finding the Device on the Network](#finding-the-device-on-the-network).
3. **Open the admin panel** at `http://<address of the device>/admin/` and enter the master key. A new device has the key **`Wer`**.
4. **Change the master key.** The key `Wer` is the same on every new device and is written in this guide, so everybody can find it. Open **File Manager → Config → YAML**, write your own key after `master_key:` and save. The new key works after the next restart of the device.

---

### Addresses of the Pages

On the Raspberry Pi you open WebQuiz without a port number. For a device with the address `192.168.0.150`:

| Address | What opens |
|----------------------------------------|---------------------------------------------|
| `http://192.168.0.150/` | The start page for students: the **Start Testing** button and the list of files to download |
| `http://192.168.0.150/webquiz/` | The quiz itself |
| `http://192.168.0.150/admin/` | The admin panel |
| `http://192.168.0.150/files/` | The file manager |
| `http://192.168.0.150/live-stats/` | Live statistics |
| `http://192.168.0.150/review/` | The page for checking answers by hand |

When the Raspberry Pi makes its own Wi-Fi network, its address is always `10.42.0.1`, for example `http://10.42.0.1/admin/`.

What each page does is described in [Administrative Interface](030_admin.md).

---

### Wi-Fi Settings

Every time the Raspberry Pi starts, it does this:

1. It tries to join the Wi-Fi network from its settings.
2. If this does not work, or no network is set, it makes its own Wi-Fi network (a *hotspot*). The hotspot has the name from the settings. Without such a name it is called **`webquiz-setup`** and has no password.
3. It starts WebQuiz. This happens in every case, so you can always open the admin panel.

There are three ways to change the settings. All of them change the same files on the `data` partition: `wifi.conf` has the active settings, and the folder `wifi/` has the networks you saved, one file for each. The device reads only `wifi.conf` when it starts. It does not try the saved networks by itself.

| Way | When to use it |
|-----|----------------|
| The setup page | A new device, or a device that cannot join its network any more |
| The **Wi-Fi** tab of the file manager | The device works, and you want to change its settings, or to choose another saved network |
| The file `wifi.conf` | You have the SD card in your computer |

#### The Setup Page

The setup page works while the device has no network it can join.

1. Turn the device on and wait about a minute.
2. Join the Wi-Fi network **`webquiz-setup`** from a phone or a laptop. If you gave the hotspot your own name and password before, use them.
3. The setup page opens by itself. If it does not, open **`http://10.42.0.1/wifi/`** in the browser.
4. Press **Scan for networks**, choose your network and enter its password. If you fill in **Remember as**, the network stays in the list on this page for the next time.
5. Choose the address of the device:
   - **Automatic** — the router gives the address. This is the simplest choice. The address may be different after a later restart.
   - **Fixed address** — the address is always the same. Choose an address that your router does not give to other devices.
6. Press **Test and save**. The hotspot disappears for up to a minute while the device tries to join your network. Do not close the page. When the hotspot is back, the page shows the result.
7. If the device joined the network, press **Reboot and use this network**. If it did not, the page says why. The settings that worked before are not changed, and you can try again.

The setup page has no password: everybody who joins the hotspot can change the network. This is why the page works only while the device cannot join a network. It does not work when you set only a hotspot and no Wi-Fi network, because then students use that hotspot.

#### The Wi-Fi Tab of the File Manager

![Wi-Fi tab](../imgs/file_manager_wifi.png)

Open the file manager (`http://<address of the device>/files/`), enter the master key and choose the **📶 Wi-Fi** tab. The tab appears only on a Raspberry Pi with the ready-made image, in WebQuiz newer than 2.1.0.

At the top is the list:
- **Active settings** — what the device uses when it starts (`wifi.conf`).
- **Saved networks** — the same list as on the setup page. Next to each network you see its address, automatic or fixed, and whether it is in use.

Press a name to change it. The buttons do this:
- **Use** puts a saved network into the active settings. The hotspot stays as it is. If the network the device used before is not in the list, WebQuiz adds it, so you can go back to it later.
- **Add a network** makes a new saved network, for example for another school. It does not change the active settings.
- **Delete** removes a network from the list. The active settings stay.

"In use with other settings" means that the active settings have the same network, but another password or address. Press **Use** if the saved one is right.

Everything below the list belongs to the chosen settings. You can change them in two ways, as on the **Config** tab: **Form** has a field for each setting, and **Text** shows the whole file.

**Join a Wi-Fi network:**
- **Network name** and **Password** — the Wi-Fi network the device joins. The network must have a password. Leave the name empty if the device should only make its own hotspot.
- **Automatic address** — the router gives the address.
- **Fixed address** — the address is always the same. Enter the IP address of the Raspberry Pi, the address of the router and the DNS server. Leave the prefix length at 24: it is right for almost every home and school network.

**Own network (hotspot)**, only in the active settings:
- **Hotspot name** and **Password** — the network the device makes when it cannot join the Wi-Fi network, or when no network is set. With an empty name, the device makes the open network `webquiz-setup` in this case.
- **Open hotspot, without a password** — everybody nearby can join the hotspot.

**The Text view** shows the file as it is, with your notes (lines that start with `#`) and with the passwords, so do not open it on a projector. The next section explains the format. WebQuiz checks every line before it saves: the device runs this file when it starts, so only the settings from this guide and notes are allowed, and commands are refused. The message names the line with the mistake.

Press **Save Wi-Fi settings**. The running quiz is not stopped, and the device stays on its current network. The new settings work after you turn the Raspberry Pi off and on.

Good to know:
- The form never shows the saved passwords. An empty password field with the text "Saved. Leave empty to keep it" means that the password is there. If you change the network name, enter the password of the new network.
- The tab checks how the values are written, but it does not try to join the network. If there is a mistake in the name or the password, the device cannot join after the restart and makes its hotspot. Join the hotspot and correct the settings on the setup page or on this tab at `http://10.42.0.1/files/`.
- With a fixed address, the message after saving shows the address to open after the restart.

#### The `wifi.conf` File

You can also write the settings by hand. Turn the Raspberry Pi off, put the SD card into a computer and open the `data` partition. The file **`wifi.conf.example`** there is a template. Make a copy of it with the name **`wifi.conf`** and change the lines you need.

**Join a Wi-Fi network, automatic address:**

```
SSID='my_school_wifi'
PASSWORD='12345678'
```

**Join a Wi-Fi network, fixed address:**

```
SSID='my_school_wifi'
PASSWORD='12345678'
IPADDR='192.168.0.150'
GATEWAY='192.168.0.1'
DNS='8.8.8.8'
IPPREFIX='24'
```

`IPADDR`, `GATEWAY` and `DNS` work only together. If one of them is missing, the device takes an automatic address. `IPADDR` is only the address, without `/24` at the end. `IPPREFIX` may be left out, then it is 24.

**Make a hotspot:**

```
HOTSPOT_SSID='classroom'
HOTSPOT_PASSWORD='11223344'
```

Without the `HOTSPOT_PASSWORD` line the hotspot is open.

You can write both a Wi-Fi network and a hotspot in one file. Then the device first tries the network, and makes the hotspot only if it cannot join.

> ⚠️ **Important:** Put every value in single quotes, and leave no spaces around the `=` sign. If a name or a password has a single quote in it, use the **Wi-Fi** tab or the setup page: they write such values correctly.

> ⚠️ **If you have an older `wifi.conf`:** lines such as `HOTSPOT=1` or `IPADDR="10.42.0.1/24"` from earlier versions of this guide do not work. For a hotspot use `HOTSPOT_SSID` and `HOTSPOT_PASSWORD`.

---

### Working Without a Router (Hotspot)

If the classroom has no Wi-Fi, the Raspberry Pi can make its own network, and students join it. Set a hotspot name and leave the Wi-Fi network name empty.

- On most phones, the start page with the **Start Testing** button opens by itself after the phone joins the network. If it does not, students open `http://10.42.0.1/` in the browser.
- Students have no internet while they are on this network.
- The device itself has no internet either, so it does not get updates in this mode.

> ⚠️ **Limitation:** The Raspberry Pi can make a hotspot only for a small number of devices (usually no more than 5–6).
> With more devices, the network may become slow or some users may lose the connection.

> **Recommendation:** For a whole class, use a separate Wi-Fi router. Connect the Raspberry Pi to it as to any other Wi-Fi network, and let the students join the same router.

---

### Finding the Device on the Network

With an automatic address, you need to find out which address the router gave to the device. There are several ways:

- **Bluetooth.** For 10 minutes after each start, the device shows its address and network as its Bluetooth name, for example `192.168.1.100 SchoolWiFi`. Open the Bluetooth settings on an Android phone or a laptop and look at the list of devices nearby. You do not need to connect to it, and pairing is switched off. An iPhone does not show such devices in its settings, but an app such as nRF Connect or LightBlue does. The name `webquiz no network` means that the device has no address.
- **The router.** The page of your router has a list of connected devices with their addresses.
- **By name.** On many networks `http://raspberrypi.local/` works, if you did not change the name of the device in Raspberry Pi Imager.

When you know the address, open the admin panel. It shows the full address for students at the bottom, for example `http://192.168.1.100/webquiz/`.

If you use the device often, give it a fixed address. Then the address never changes.

---

### Files on the `data` Partition

You can open the `data` partition on any computer: turn the Raspberry Pi off and put the SD card into the computer.

| File / Folder | What it is |
|-------------------------|------------------------------------------------------------|
| `wifi.conf` | The active Wi-Fi settings |
| `wifi.conf.example` | A template for `wifi.conf` with explanations |
| `wifi/` | Saved networks, one file for each, in the same format |
| `webquiz/server.conf` | The configuration file of WebQuiz. On a teacher's computer this file is called `webquiz.yaml` |
| `webquiz/quizzes/` | Quizzes. Pictures are in `webquiz/quizzes/imgs/`, files for download are in `webquiz/quizzes/attach/` |
| `webquiz/data/` | Results in CSV format |
| `webquiz/logs/` | Log files of WebQuiz |
| `webfiles/` | Educational materials for the start page |
| `ansible-pull.log` | The log of the last update |
| `authorized_keys` | Optional: your public SSH keys (see [Updates and SSH](#updates-and-ssh)) |

Most of these files you can also reach without taking the card out: quizzes, results, logs, the configuration and the Wi-Fi settings are all in the [file manager](030_admin.md#file-manager).

All settings of `server.conf` are described in [Configuration](040_config.md). On the Raspberry Pi do not change the sections `server` and `paths`. Another program on the device, the web server nginx, opens WebQuiz at exactly this address and in these folders. If you change them, the pages stop opening.

---

### Educational Materials

The Raspberry Pi can also give students files: PDF documents, presentations or videos. Students see them on the start page, below the **Start Testing** button, and can download them without internet.

1. Turn the Raspberry Pi off and put the SD card into a computer.
2. Copy your files into the folder `webfiles` on the `data` partition. Put them directly into this folder: files in subfolders are not shown in the list.
3. Delete the file `index.html` in the same folder, if it is there.
4. Put the card back and turn the Raspberry Pi on.

Step 3 is needed because the device makes the list of files only when there is no `index.html`. If you skip it, the new files are not in the list. You can also write your own `index.html`: the device does not change it.

---

### Updates and SSH

When the device starts and has internet, it downloads the newest settings and the newest version of WebQuiz for this image. This happens once after each start, a few minutes long, and does not stop the running quiz. A new version of WebQuiz begins to work after the next restart. Without internet the device works as before.

If something went wrong, look into the file `ansible-pull.log` on the `data` partition. Its last line says if the update was successful.

SSH is switched on. To log in with your key as the user `oduvan`, put your public key into the file `authorized_keys` on the `data` partition. The key works after the next update.

---

### Running WebQuiz on Your Own System

You do not need the ready-made image to run WebQuiz on a Raspberry Pi. WebQuiz 2.0 is one program file. It does not need Python or `pip`. There are two files on the [Releases](https://github.com/oduvan/webquiz-go/releases) page:

- `webquiz-linux-arm64.zip` — for a 64-bit system on Raspberry Pi 3, 4 and 5;
- `webquiz-linux-arm.zip` — for a 32-bit system and for older or smaller boards (Zero, 1, 2).

These are the console version of WebQuiz: it runs without a screen and is controlled from the command line. The desktop version with a tray icon is for a teacher's computer (see [First Run](020_first.md)).

The ready-made image switches from the Python version to this program in its next update.

To run the program yourself, copy the file to the Raspberry Pi, unzip it and start it:

```
unzip webquiz-linux-arm64.zip
chmod +x webquiz-linux-arm64
./webquiz-linux-arm64
```

WebQuiz started this way uses the port 8080, so the pages open at `http://<address>:8080/`. How to keep its files in another folder and how to start it together with the device is described in [First Run](020_first.md#start-webquiz-together-with-the-computer-linux).

The Wi-Fi tab does not appear on your own system: there WebQuiz does not control the network.

If you have a clean Raspberry Pi OS (Bookworm) and want everything from the ready-made image, including the start page, the hotspot and the Wi-Fi settings, run this command on the device:

```
sudo /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/oduvan/webquiz-ansible/master/bootstrap.sh)"
```

The SD card must already have the `data` partition, as described in [SD Card Partitioning](#sd-card-partitioning).

---

### Tips and Notes

- **Keep quiz images small**, for example under 200 KB each. Every student's page downloads all quiz images while the student registers, so the images are the biggest part of what the class downloads at the start of a lesson. The page files themselves are sent compressed, so the quiz page loads fast even on slow Wi-Fi.
- **The device does not join your Wi-Fi.** Wait about two minutes after the start and look for the network `webquiz-setup` or your own hotspot. Join it and check the network name and the password on the setup page.
- **You do not know the master key.** It is in the file `webquiz/server.conf` on the `data` partition, after `master_key:`.
- **Before you turn the power off**, wait about 10 seconds after the last answer. WebQuiz writes the answers to the card every 5 seconds.
- **You need to install the system again.** First copy everything from the `data` partition to a computer. Raspberry Pi Imager writes the whole card and removes this partition. Then prepare the card as described above and copy the files back.
