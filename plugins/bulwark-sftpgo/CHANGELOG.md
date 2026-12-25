# Changelog

## 0.103.0

- **Tag colours are those of konbi's illustrations**, with pink added. Existing tags keep their colour.
## 0.102.0

- **Under "Shared with me", the folders that feed a website come first** in the menu.

## 0.101.0

- **A folder that feeds a website has a globe,** in the list and in the menu, as a synced folder has its own icon. The server names these folders (`SITE_FOLDERS`, stack README).

## 0.100.0

- **A Refresh button and the R key** (konbi/konbi#62): the list and the menu ask SFTPGo again and keep what they show until the answers come. Next to Upload on a computer, in the header's menu on a phone.
- **After a full reload (F5) the menu's folders are drawn at once** from the last visit, then listed again behind them.

## 0.99.1

- **A full reload (F5) draws the Drive at once** (konbi/konbi#62): the last listing of the folder is kept on this device and shown while the real one loads; it is replaced when it arrives.
- The Drive no longer waits for the key check before showing: the check runs behind it, and an expired key shows the sign-in as before.

## 0.99.0

- **Refreshing in place:** after a change, the list keeps its rows and the menu keeps its folders while they are listed again (no spinner, no emptying); each is replaced when its answer arrives. Another folder still shows the spinner.
- Coming back to Drive from another app reloads only after more than 30 seconds away.
- Not yet: keeping the last listing across a full page reload (F5).

## 0.98.0

- **Crop, Rotate and Flip show the result before saving:** they open the photo editor on that tool. Drag the frame with the mouse or a finger, turn, mirror, then **Save a copy**. The old forms (percentages, choice of angle) and their "replace the original" box are gone.
- On a phone, the editor's Cancel and Save a copy have their own row.

## 0.97.0

- **An Image button** with its own icon holds every action on a picture, on a ticked one and on an open one: Retouch (the photo editor), Crop, Rotate, Flip, Resize, Convert, Compress, Remove metadata. It replaces "Image tools" and "Edit photo". Rotating and mirroring are two entries now.

## 0.96.0

- **Compress** beside a heavy attachment (1 MB or more) of a message being written: a JPEG or PNG is redrawn at 2048 px at most, in the browser; a PDF is rewritten by the server’s Ghostscript, which keeps nothing. The smaller file takes the original’s place in the message. Needs webmail konbi115.

## 0.95.0

- **A network folder that does not answer** keeps its server icon and gets a red "!" badge (tooltip "Not accessible"), in the menu and in the lists. Drive lists each network folder in turn, every minute while the page is visible; the badge goes when the folder answers again.

## 0.94.0

- **A Tags button:** on ticked items and on an open file, a list of the tags with a box for each, applied as you tick (half ticked when only some items carry it), and "New tag…". Tags have left the ⋯ and ⋮ menus of files.

## 0.93.0

- **Rotate pages:** in the PDF button's menu, touch the pages to turn (or none for all), turn left or right, and a new "(rotated)" copy goes beside the PDF. Needs draw 0.9.0.

## 0.92.1

- **Extract pages:** in the PDF button's menu, touch the pages to keep on their thumbnails or write them (1-3, 5); needs draw 0.8.0 and a new "(extract)" copy goes beside the PDF, which stays as it is.

## 0.91.0

- **A PDF button** with its own icon holds every action on PDFs: tick PDFs (only PDFs) for Merge, or one for Sign and Reduce size; in the reader it takes the place of the Sign button. Reduce size and Merge have left the ⋯ menus.

## 0.90.0

- **Merge PDFs:** tick two or more PDFs, then ⋯ > Merge PDFs. The pages follow the order of the list, and a new "(merged)" copy goes beside the files, which stay as they are. Form fields and bookmarks are not carried over; 100 MB at most together.

## 0.89.0

- **Bullets is gone** (SilverBullet was set aside and removed from the stack, wiki decision 305): no Bullets entry in the menu, no notebook view, no `bulletsUrl` setting, no SilverBullet credit. A folder called Bullets in someone's Drive is a folder like any other, and its files stay.
- The tests run with the plugin's own React even from the shared folder, so the photo editor's tests pass inside the `konbi` repository.

## 0.88.0

- **Drop files on the page:** drag files or folders from your computer onto the list and they go up into the folder in view; onto a folder row, into that folder. A dashed outline and "Drop to upload to <folder>" show where they will land. The upload dialog still works as before (both send files the same way now, lib/upload-run.js).
- Needs webmail konbi112: the pages' `takesFiles` flag makes the webmail's file-drop overlay step aside for this page.

## 0.87.2

- A network folder whose computer is off or unplugged no longer spins for ever: a folder listing that takes over 20 s is cancelled and says "The server holding this folder isn't answering. Try again later.", with Retry. The hung requests used to fill the proxy's 8 places, so the rest of Drive waited too.

## 0.87.1

- Half a screen or a small window (under 720 px): the list has no Tags, Size and Modified columns, which left no room for the name; date and size go under the name, as beside the pane.

## 0.87.0

- J and K move through the file list like the arrows, vi style, as in Mail: without the pane they move the focus through the rows (Enter opens), with it they open the next or previous file.

## 0.86.0

- The side menu comes back as it was left: its folded sections (Home, Shared with me, Network folders, Links, Tags) and its open folders are kept with the account, on every device.

## 0.85.2

- The Bullets folder shows its orange notebook in the file list too, as in the side menu.

## 0.85.1

- The side menu's entries have their icons back; only the section headings are words only.

## 0.85.0

- **Sign** a PDF: draw your signature (or take it from a picture), place it on the page, and a signed copy is saved beside the original. Done in the browser with pdf-lib (MIT); Drive keeps your signature for next time. Needs konbi draw 0.7.0 (SPEC F46).

## 0.84.1

- The side menu's first level is words only; the levels under it keep their icons.

## 0.84.0

- **Bullets** is marked beta (badge in the bar, "(beta)" in the menu), and credits SilverBullet (Zef Hemel and contributors, MIT, with its source) under the notebook, in Help and in Settings' credits.

## 0.83.0

- **Bullets**: the Bullets folder of one's Drive opens as a notebook, SilverBullet, whose pages are that folder's Markdown files (linked pages, backlinks, journal, search). **Bullets** in the menu opens it, the folder has a notebook icon, and **Files** shows it as files. Needs konbi92 and a SilverBullet (`bulletsUrl`, and its origin in `frameOrigins`; SPEC F45).

## 0.82.0

- On a phone, one header: the webmail’s takes the view’s title, buttons and menus (needs konbi88).

## 0.81.0

- A song on a phone has one header: the webmail’s shows back, the scrolling line and the file’s actions in its ⋮ (needs konbi86).
- “Show in my status” moved from the player bar to ⋮.

## 0.80.1

- No previous / next arrows in a song’s top bar; its line scrolls only when it does not fit.

## 0.80.0

- One player bar of our own holds everything: time, previous, play, stop, next, sound, ID3 and Status.

## 0.79.0

- Previous, next and stop buttons beside the player; stop replaces Close.
- The song’s title, artist, album and year scroll across the top bar, in place of the file’s name.

## 0.78.2

- Track numbers on two digits.

## 0.78.1

- Shorter buttons under a song: ID3, Close, Status.

## 0.78.0

- The player’s list shows track numbers and follows them (album by album); playing goes on in that order.

## 0.77.0

- The player shows what a song’s tags say (title, artist, album) instead of the file’s name, in the list of songs and on the lock screen too. A file without tags keeps its name.

## 0.76.0 (2026-12-13)

- Select all: a box at the head of the list, or Ctrl+A.
- Drag files or folders onto a tag of the left menu to tag them; ticked items go together.

## 0.75.0 (2026-12-13)

- Each section of the left menu has its coloured icon; a tag shows a tag icon of its colour, in the menu and on its page.

## 0.74.1 (2026-12-13)

- **Tags** is in the left menu from the start, with **New tag**; it only showed once a tag existed.
- The file list has a **Tags** column (on a phone, and beside the reading pane, they stay after the name).

## 0.74.0 (2026-12-13)

- Network folders have their own section in the left menu, **Network folders**, as **Shared with me**; they are no longer listed among one's own folders.

## 0.73.0 (2026-12-13)

- Tags (F42): coloured labels on files and folders, one's own or a group's, set from "Tags…" in a file's, a folder's or the selection's menu. Chips after the name, a Tags section in the left menu and a page per tag with what carries it. Tags follow a file that is renamed or moved. Network folders carry none. Needs konbi's Drive service with tags.

## 0.72.0 (2026-12-12)

- A click on the app bar's music bars pauses the song (webmail konbi70).

## 0.71.1 (2026-12-12)

- The widget on the webmail's Home page is removed.

## 0.71.0 (2026-12-12)

- A widget on the webmail's Home page: what changed last at the top of the Drive.

## 0.70.1 (2026-12-12)

- The list takes the focus when the page loads and each time it comes into view, so that the / key always reaches the search.

## 0.70.0 (2026-12-12)

- Search: / or Ctrl+E goes to the search box (opened first on a narrow page), and the box shows the / key cap.

## 0.69.3 (2026-12-12)

- Left menu 256 px wide, as Mail and Calendar.

## 0.69.2 (2026-12-12)

- The left menu is 232 px wide, as Photos and Feed (it was 256).

## 0.69.1 (2026-12-12)

- The reading pane has the same background as Mail's (class and pane marker, so themes treat it alike).

## 0.69.0 (2026-12-11)

- The app bar shows what plays as five small bars, from low to high sounds (lip), in place of the line.

## 0.68.0 (2026-12-11)

- **A player of its own** (lip): the music goes on while you browse folders and while you use the webmail's other apps. With konbi51, a small oscilloscope in the app bar takes the notification bell's place; a click goes back to the song. A song ending no longer brings you back to Drive from another app.
- Network folders keep their own icon when their list is slow or fails to load: the last one is kept and read again.
- **The song as a status** (lip): "Show in my status" under the player gives the title (and artist) of what plays to Chat. Off until chosen.

## 0.67.0 (2026-12-11)

- **Continuous playback** (lip): while a song plays, the next two and the one before are fetched. The next one starts at once, in the same player, which is no longer rebuilt between songs.
- **Edit a song's info** (lip): "Edit info" under an MP3 changes its title, artist, album, album artist, year, track number, genre and cover. What isn't changed is kept byte for byte, and the sound isn't touched.

## 0.66.0 (2026-12-10)

- Credits in Settings: the software this app is built on, with licences and sources.

## 0.65.0 (2026-12-08)

- **Going through pictures** (lip): in the full view, previous / next and the ← → keys move between the folder's pictures only (no more stopping on a PDF or a zip). **Smoother:** the next two pictures and the one before are fetched and decoded ahead, and their addresses are kept, so a warmed picture shows at once with no "loading" flash.

## 0.64.0 (2026-12-08)

- **Player tunings** (lip): the phone's lock screen and headphones show the title, the folder and the cover and have play, pause, previous and next; **Space** plays and pauses a sound or video; going through the files with the **arrow keys** no longer starts each sound or video (a click, Enter or a chosen song still does).

## 0.63.1 (2026-12-08)

- **The cover shows** (lip: the cover didn't show in 0.63.0). The webmail doesn't let a page fetch its own blob address, so the cover is now read from the song's bytes the page already holds. Checked on a real MP3's tag (ID3v2.3, 14 KB cover) and by a test that opens a song with a cover.

## 0.63.0 (2026-12-08)

- **A cover and moving bars under a song** (lip: "something pretty, with an equalizer"). The picture inside an MP3 or FLAC replaces the file's icon; 32 bars in the theme's colour follow the sound while it plays and rest when paused (still with "reduce motion"). No sliders, no library.

## 0.62.0 (2026-12-08)

- **Sound and video start when the file is opened** (lip: "lecture auto à l'ouverture du fichier"). In the pane and full size alike; a browser that refuses to start unprompted leaves the player's own button.

## 0.61.1 (2026-12-08)

- **A network folder keeps its icon when the file server answers late** (lip: the network drive lost its coloured icon). The service asks again before giving up, and a failed answer no longer shows an empty list; the page keeps the network folders it already knew.

## 0.61.0 (2026-12-08)

- **Folders shared with people and groups of the directory** (lip: a better sharing between LLDAP members; SFTPGo only has links). A folder's menu has **Share with people…**: pick people or groups, give **Can read** or **Can edit**, and **May share on** if they may add others. It appears in their Shared with me; the left menu has **Shared with people** with what I share and what is shared with me. A folder moved, renamed or deleted pauses its sharing, and Drive asks first. Folders only (SPEC F34). Needs konbi's service (`shares.py`).

## 0.60.0 (2026-12-08)

- **Sync is marked beta** (lip, for CORE-1.0RC3): a "beta" mark on the menu entry and in the page's bar, and a note on the page saying few people have used it and adding a device takes several steps.

## 0.59.0 (2026-12-08)

- **Sync: adding a device is guided** (lip: a computer could not find the server). Four numbered steps: install Syncthing; add this server on the device with its ID (and QR code) **and its address in Advanced > Addresses**, which a device needs because there is no public discovery; let Drive find the device; share a folder with the server. While Drive looks, it says how long nothing has reached the server and what to check.

## 0.58.0 (2026-12-08)

- **A synced folder has its own icon** (lip): two round arrows, in green, in the lists, the menu's tree and the folder choosers; the Sync page uses it too. It disappears when the sync is stopped.

## 0.57.0 (2026-12-08)

- **Sync: a folder shared from a device is taken in Drive** (lip: nothing asked where to put it). Folders your devices offer to the server are listed on the Sync page (and a number on its menu entry); **Choose where** opens the folder chooser, and the folder is made there under its own name, then synced with the device. Only your own devices' offers show.

## 0.56.0 (2026-12-08)

- **Sync: a device that added the server is found** (lip). **Look for a device** opens ten minutes in which a device that has added the server in Syncthing shows up on your page (its name and the start of its ID, no address), to add with one click. Nobody else sees it. Adding by ID still works.

## 0.55.1 (2026-12-08)

- **Sync: a QR code of the server's ID** (lip), to scan in Syncthing's Add device on a phone. Drawn in the page (qrcode-generator, MIT), nothing sent anywhere.

## 0.55.0 (2026-12-08)

- **Sync with my devices (Syncthing):** a **Sync** page in the left menu (the server's ID and address, my devices, my synced folders with their state), and **Sync with my devices** / **Stop syncing** in a folder's menu. Each device syncs with the server only; no public discovery; replaced or deleted files are kept 30 days. Syncthing's own files (`.stfolder`, `.stversions`, `.syncthing.*.tmp`) are hidden from the lists. Only shown when the server has Syncthing (konbi/infra).

## 0.54.0 (2026-12-05)

- **The foot of the left menu is one line, as tall as the bar under the list:** the meter and the space used. A warning follows it in colour; the tooltip has all of it.

## 0.53.0 (2026-12-05)

- **The number of files is back in the bar under the list,** on the right pane. The foot of the left menu no longer says what is free.

## 0.52.0 (2026-12-05)

- **The space used is at the foot of the left menu:** the meter, used and allowed, what is free, what Photos takes and the number of files, in every view of Drive. The bar under the list keeps the folder's items (or the selection) and the network folder note. On phones the figures are in the menu.

## 0.51.1 (2026-12-05)

- **The status bar is shared with Photos:** its drawing, texts and sizes now live in `shared/photo-editor`. Nothing changes in use.

## 0.51.0 (2026-12-05)

- **A status bar under the list:** the space used and allowed, with a meter that turns amber at 90 % and red when full, what is free, what Photos takes of a shared space and how many files there are in all; on the right, the items in the folder (or the selection) and the size of their files. Phones and the narrow list beside the pane show the short form. Needs konbi's service with `/drive/usage`; without it, the folder's figures only.

## 0.50.1 (2026-12-05)

- **The photo editor is shared with Photos:** its code, texts and tests now live in one place, `konbi-photo-editor`, included as the submodule `shared/photo-editor`. Nothing changes in use, but "mirror" in the toolbar is named more fully.

## 0.50.0 (2026-12-05)

- **Photo editor:** "Edit photo" on a picture turns, mirrors, crops by dragging, changes brightness, contrast and saturation, and can make it smaller. "Save a copy" writes `name (edited)` next to the original, which is never changed; a JPEG keeps its camera data (date, place). All in the browser, no library.

## 0.49.0 (2026-12-05, towards CORE-1.0RC3)

- **Winamp player removed** (0.48.0). Sound plays in the browser's own player again, inside Drive: no library, no page from konbi draw.
- **The folder's songs are listed under the player**, in the order of Drive's list. Choosing one plays it, and the next one follows when a song ends. Only the open song is fetched.

## 0.48.0 (2026-12-05, towards CORE-1.0RC3)

- **Sound plays in a Winamp skin** (Webamp 2.3.1, served by konbi draw 0.6.0): player, equalizer and playlist; the folder's other songs are added to the list (up to 11, 25 MB each, 100 MB together). "Simple player" goes back to the browser's own, which is also used if the player page doesn't answer. Video is unchanged.

## 0.47.0 (2026-12-05)

- **Sorting is in the table's header:** click Name, Size or Modified, again to reverse; an arrow marks the order, beside the reading pane and on phones too. The separate sort button is gone.

## 0.46.0 (2026-12-05)

- **The filter box is now the search:** from two letters it searches all of Drive, the folder on screen first; one letter still filters the folder. The separate "Search Drive" entry in the menu is gone. Without konbi's service the box filters, as before.
- **Network folders are searched too** (up to 300 folders or 20 seconds), and results say whether they are in a shared or a network folder.

## 0.45.0 (2026-12-05)

- **Trash is removed** (asked by lip: not a good feature). Delete asks once and removes for good, for one item or several. A network folder, or a folder holding one, still can't be deleted.

## 0.44.1 (2026-12-05)

- The folder dialog of Move to and Copy to shows the whole path; spacing under Search Drive in the menu.

## 0.44.0 (2026-12-05)

- **Trash:** deleting moves a file or folder to Trash (in the menu), where it can be restored for 30 days or deleted for good. It counts towards your storage. Deletions through WebDAV are still permanent.
- **Select several items:** tick files and folders, then move, copy, duplicate, zip, share (one link), download or delete them together. Dragging a ticked row takes the others along.
- **Upload folders:** a button, or drop them on the upload area; what is inside keeps its place. Up to 2000 files a folder.
- **Search all of Drive** by name (menu, or under the filter box). Needs konbi's stack; network folders and file contents aren't searched.
- **Sort** by name, date or size; **Duplicate**, **Copy to…** and **Move to…** in a file's menu. Moving never writes over a file: a taken name gets " (2)", and renaming onto an existing name is refused.
- Fixed: files and folders whose name starts with a dot had a wrong path, so they didn't open or delete properly.
- A network folder can't be moved (the file server would have emptied it at the source).

## 0.43.1 (2026-12-05)

- Fixed: a network folder's icon has the same colour in the file list as in the menu, and the size of the other folders.

## 0.43.0 (2026-12-05)

- **Audio and video play in Drive:** select an MP3, M4A, OGG, Opus, WAV, FLAC, MP4, WebM or MOV file and a player opens in the reading pane or full size. Nothing starts by itself. A file whose format the browser doesn't know shows its details, with Download. Video goes full screen with webmail konbi38. Files up to 200 MB; the file is fetched whole before it plays.

## 0.42.0 (2026-12-05)

- Brings together the text editor (0.40.0, 0.41.0) and the software credits (0.39.0). The bundle is minified and keeps CodeMirror's notice.

## 0.41.0 (2026-12-05)

- **New > Text or code file:** type a name with its extension (`footer.html`, `style.css`, `hugo.toml`; `.txt` if none), and it opens in the editor.
- Fixed: under **Shared with me**, a shared folder now opens in the menu as you browse inside it, and its subfolders can be browsed there like your own.

## 0.40.0 (2026-12-05)

- **A real text editor** for text and code files: syntax colours (HTML with Hugo/Go templates, CSS, TOML, YAML, JSON, JavaScript, Python, shell and more), line numbers, folding, bracket matching and closing, find and replace (Ctrl+F, or the Find button). It follows the webmail's light or dark theme, and keeps a file's indentation and line endings. CodeMirror 6 (MIT).

## 0.39.0 (2026-12-04)

- **Software and source code** (in Connect & apps): credit to SFTPGo and its authors, and links to the source of SFTPGo, EdenText and konbi. The plugin's zip carries its licence.

## 0.38.0 (2026-12-04)

- **Network folders:** in Settings > Drive, add a folder of another SFTP server (password or private key). It shows in your Drive, to you only, with a server icon; removing it deletes nothing over there. Needs konbi's stack. The plugin asks for one more permission (a page in Settings).

## 0.37.0 (2026-12-04)

- **Reduce size** for a PDF (in the file's menu): light, medium or strong. The server saves a smaller copy beside the file, which isn't changed; if it wouldn't be smaller, nothing is saved. Needs konbi's stack (the `pdf-shrink` service).

## 0.36.2 (2026-12-04)

- Fixed: PDFs stayed on "Loading" after the viewer's update, in browsers that had kept the old viewer page.

## 0.36.1 (2026-12-04)

- **Pictures:** the wheel now moves around the picture; **Shift + wheel** zooms (Ctrl + wheel and pinch too). PDFs also zoom with Shift + wheel (konbi draw 0.5.1).

## 0.36.0 (2026-12-04)

- French: every text of the app; sizes in octets (Ko, Mo, Go). The English upload question reads "a Drive link".

## 0.35.1 (2026-12-04)

- Texts name no brand, so the stack can be installed under any (help page, admin settings).

## 0.35.0 (2026-12-03)

- **Large files open.** Files over 24 MB failed with "too large", in the preview, the editors and Download. They now come in 16 MB pieces, up to 200 MB (editors: 100 MB, what Save can send back). Attaching a copy to mail stays at 24 MB.
- **Keys:** beside the list, **↑** and **↓** go through the folder's files and **Escape** closes the pane. Full size, **←** and **→** (or the arrows in the bar) go to the previous and next file.
- Pictures and PDFs already seen reopen at once; small ones next to the open file are fetched ahead.
- **Every file opens in the pane.** Without a preview it shows its size, date, folder and share links, with Download, Share and Attach.
- **Phones and narrow windows:** a tap opens the file full size, with its actions in the bar, instead of selecting it first.
- **Pictures:** zoom with the wheel or two fingers, drag to move around, turn (the file isn't changed); a click still switches between fitted and actual size.

## 0.34.6 (2026-12-02)

- Inside a shared folder the path at the top starts with **Shared with me**, not Home.

## 0.34.5 (2026-12-02)

- The first folder under Shared with me lines up with the first folder under Home (icon and name).

## 0.34.4 (2026-12-02)

- "My files" is now **Home**, and the Home row under it is gone: the title opens the root folder (files can be dropped on it), the chevron folds the list.

## 0.34.3 (2026-12-02)

- The sidebar's section titles (My files, Shared with me, Links) look like Mail's: 14 px, semibold, in the text colour.

## 0.34.2 (2026-12-02)

- Shared folders have a separate **Shared with me** list; they no longer appear in Home or personal folder listings.

## 0.34.1 (2026-12-01)

- The phone's upload button stays round under themes that restyle buttons (Aurora Glass). The theme's gradient and glow reach it with webmail konbi27 or later.

## 0.34.0 (2026-12-01)

- **Phones:** a round **Upload** button at the bottom right of a folder, as in Mail and Contacts. It replaces the toolbar's upload button there; it is hidden while a file is selected.

## 0.33.0 (2026-11-30)

- **PDF tools and Convert to PDF are removed**, with Stirling-PDF (SPEC F10): the toolbar button, the menu entry, the settings `pdfUrl` and `pdfApiKey` and the `stirling` credential. Reading PDFs and EdenText's PDF download are unchanged.

## 0.32.0 (2026-11-30)

- Drive has **no settings** any more (SPEC F1). Gone: its page under Settings → Add-ons (connection, **Disconnect**, **Use an API key**) and its preferences (link password and expiry, large attachments, folders). Their former defaults always apply: links get a password and end after 14 days (changeable in each share dialog), attachments from 10 MB are offered as links, files go to `Mail attachments/` and `Mail attachments/Requests/`.
- Connecting happens by itself, or with **Connect** in the Drive app. Admin settings are unchanged.
- The account page of 0.31.0-0.31.1 (never pushed) is removed too.

## 0.30.0 (2026-11-30)

- **Spreadsheets**: `.xlsx` and `.xlsm` files open and are edited in Drive, in the reading pane or full size; **New > Spreadsheet** creates one (F21). Saving rewrites only what changed: page setup, drawings, pictures and macros stay.
- Needs konbi draw 0.5.0 or later (konbi/infra `stack/draw`). The editor's own menus are in English.

## 0.29.0 (2026-11-29)

- Drive **stays as you left it** while you use another app (webmail konbi21 or later): an open document, the PDF page you were on, an upload under way. The folder is listed again when you come back. Clicking Drive in the menu still opens Home.

## 0.28.1 (2026-11-29)

- Documents open with EdenText 0.16.0 on konbi's server. Its **dictation is switched off** (like its AI assistant): a speech service must not hear what is said about your documents.

## 0.28.0 (2026-11-29)

- A **reading pane**, as in Mail: select a file that can be previewed (picture, PDF, text) or edited (document, Markdown, whiteboard) and it opens on the right, beside the list. Its name, Save and the file's actions are on top; "Open full size" and Close next to them.
- **Unsaved changes** are asked about before you move to another file or place in Drive.
- Drag the line between list and pane to size them (arrow keys too; double-click to reset).
- Narrow windows and phones keep the selection buttons, as before. A file over 25 MB opens in the pane only when you ask.

## 0.27.0 (2026-11-29)

- A better **PDF reader**: text can be **selected and copied**; **search** in the document (Ctrl+F); links work (web pages in a new tab, mail addresses in a new message, links within the document); go to a page by its number; zoom, fit the width or the whole page (Ctrl + wheel too). The controls are Drive's own, in the preview's toolbar.
- Needs the konbi PDF viewer 0.4.0 or later (konbi/infra `stack/draw`).

## 0.26.0 (2026-11-27)

- Shared folders can be moved into your own folders, and back to the top (F18). Only your view changes; a folder of yours that holds one can be moved and renamed too.
- Deleting a folder that holds a shared folder says which one to move out first.
- Needs konbi's service (credential `projects`) and `places.py` on the server.

## 0.25.1 (2026-11-27)

- Fixed: a folder in the left menu couldn't be dragged into another folder (menu folders only took drops).
- Moving a shared folder at the top of Drive, which the server doesn't allow, says why.

## 0.25.0 (2026-11-27)

- **Create project** on a folder that isn't in a konbi project, **Project: …** on one that is: both open the Projects app (F17).
- **Save to Drive** from an email in a project opens on that project's folder.
- New optional credential `projects`; without that service Drive looks as before.

## 0.24.0 (2026-11-27)

- The folder filter sits on the right of the toolbar, before Upload and New.
## 0.23.0 (2026-11-27)

- No footer under the side menu ("Signed in as …").
## 0.22.0 (2026-11-27)

- Removed **Add to Photos** (0.20.0) and its Photos credential: Drive and Photos stay separate.
## 0.21.0 (2026-11-27)

- **Connect & apps** page (side menu): the WebDAV, SFTP and FTP addresses this server offers
  (new admin settings davUrl, sftpAddress, ftpAddress; empty = not offered), your user name,
  how to map the drive on Windows, macOS and Linux, and apps (Cyberduck, WinSCP, FileZilla, rclone).
## 0.20.0 (2026-11-27)

- **Add to Photos** (file actions menu) on pictures and videos: copies the file into the
  person's Photos (konbi's Immich), skipping it when it's already there. Drive has its own
  upload-only Photos key, given automatically like its Drive key.
## 0.19.0

- **Image tools**: resize, rotate or flip, crop, convert, compress, remove metadata; in the browser. SPEC F16.

## 0.18.0

- **Markdown editor**: `.md` files open in the konbi Markdown editor (Toast UI: WYSIWYG or Markdown with preview, tables, task lists). **New > Markdown document**. The simple Markdown preview is gone. SPEC F15.

## 0.17.0

- **Preview** in place: text (edit and save), Markdown (rendered, editable), pictures, PDF (konbi PDF viewer, pdf.js). SPEC F14.

## 0.16.2

- The menu bar has Mail's background (`--color-secondary`); in dark it was the page's black.

## 0.16.1

- Menus and buttons use Bulwark's font (they fell back to Arial in the plugin frame).

## 0.16.0

- Plugin id `drive` (was `sftpgo`): URLs are `/apps/drive/files/...`. Reinstalling removes the old copy; each user connects Drive again once.

## 0.15.0

- **Faster moving around.** The page, the list and the menu shared nothing,
  so each folder was asked for about three times; now identical listings share
  one request and are reused for 3 s. Any change (upload, new folder, move,
  delete, rename) clears them, and a reload after a change (also from a dialog)
  always asks SFTPGo again.
- Needs konbi-bulwark's fix that keeps a plugin page's frame while its path
  changes (branch `konbi/plugin-page-keep-frame`): before it, every folder
  click rebuilt the whole plugin. With both, opening a folder takes ~0.1 s.

## 0.14.3

- **File actions** (⋯) now also holds Attach to new message, Convert to PDF and
  Delete (last, in red, below a line). Visible on their own: Edit, PDF tools,
  Extract, Download.

## 0.14.2

- A selected file's Share, Compress to zip and Rename are grouped behind one
  **File actions** (⋯) button, like the folder's. Extract (on a .zip),
  Download, Attach and Delete stay visible.

## 0.14.1

- The open folder's Share, Compress to zip and Rename are grouped behind one
  **Folder actions** (⋯) button; Delete stays visible. Refresh is gone (the
  list reloads after every change).

## 0.14.0

- **Whiteboards** (#35, SPEC F13): New > Whiteboard creates a `.excalidraw`
  file and opens it in konbi draw (Excalidraw 0.18, served by the stack at
  `draw.`), inside Drive like documents. Save (or Ctrl+S) writes it back;
  **Save as PNG / SVG** puts a picture next to it. Edit opens existing ones.
  Admin setting `drawUrl`; `draw.` is in `frameOrigins`.
- **New** is one toolbar button with a menu: Folder, Document, Whiteboard
  (#36). The empty folder view has Upload and New.
- The editor view is shared: EdenText or konbi draw, chosen by extension.

## 0.13.0

- **Zip and unzip** (#34, SPEC F12). **Compress to zip** on a selected file, and
  **Compress folder to zip** for the folder you are in: SFTPGo builds the zip,
  which lands next to the original (a free name, then it is selected).
  **Extract** on a .zip unpacks it into a new folder next to it, keeping
  subfolders; leading folders every entry shares are dropped.
- Safe extraction: no `..` or absolute paths, `__MACOSX` skipped, at most
  5000 entries and 512 MB unpacked; ZIP64 and password-protected archives are
  refused with a clear message. Zips up to 24 MB can be extracted (same
  limit as other in-browser downloads).

## 0.12.0

- The app is called **Drive** everywhere users see it (app bar, menu, actions,
  messages). The plugin id stays `sftpgo`, so URLs (`/apps/drive/...`) and
  settings don't change.
- **Drag and drop to move:** drag a file or folder from the list onto a folder in
  the menu's tree (or Home), or onto a folder row in the list. Hovering a closed
  folder opens it; moves into the same place or into itself are ignored; if the
  open item moves, the page follows it.
- Menu icons are 16 px, the same as Mail's sidebar.

## 0.11.2

- The left menu never scrolls sideways: rows can't grow past it, long names end
  in an ellipsis (the full path on hover), and indentation stops after 6 levels.
- Deep paths no longer push the breadcrumb into the toolbar buttons: it keeps
  Home, "…" and the last two folders, long names shortened, and may shrink.

## 0.11.1

- Coloured icons in the left menu, like Mail's sidebar: Home in the Inbox
  colour, folders yellow, Share links in the Sent colour, Upload links in the
  info colour (theme tokens at 80%).

## 0.11.0

- The left menu's **My files** is a folder tree (#28, SPEC F11): every folder has
  a chevron that opens its subfolders in place, loaded when first opened; the
  way to the folder on the right is always unfolded and highlighted (also for a
  selected or edited file); keyboard like a tree (arrows, Home/End, Enter); a
  retry row when a branch fails; at most 200 folders per branch, then "Show all
  in the list".

## 0.10.0

- PDF tools with Stirling-PDF, inside the app. On a PDF, **PDF tools**:
  compress, rotate, merge with other PDFs (tick them in order), split into
  files (a folder next to it), remove pages, page numbers, watermark, OCR
  (English, French, German, Portuguese, Chinese), protect with a password,
  remove the password. Results go next to the original; tools that change a
  PDF can replace it instead. On Office files, text and pictures: **Convert
  to PDF**.
- Stirling is reached through Bulwark's proxy with an admin credential
  (`pdfUrl`, secret `pdfApiKey`): the key never reaches the browser. Without
  `pdfUrl` the buttons don't show.

## 0.9.0

- Word documents in the app, with EdenText: **New document** in a folder and
  **Edit** on a .docx or .odt open the editor in place
  (/apps/drive/files/~edit/<path>). Save (or Ctrl+S) writes the file back to
  SFTPGo, with Saved / Unsaved changes shown; Download as PDF; closing with
  unsaved changes asks first. The editor's address is the admin setting
  `editorUrl`; its origin must be in the manifest's `frameOrigins`.
- The selected file's "Open in SFTPGo" button is gone: everything happens in
  the app.

## 0.8.3

- Choose files is back in the upload dialog, without leaving for SFTPGo. The
  crash came from passing the chosen File (backed by a file on disk) from the
  plugin's frame to Bulwark's page; the plugin now reads the bytes itself and
  sends those.

## 0.8.2

- No file chooser inside the plugin: picking a file there made Chrome kill the
  page (RESULT_CODE_KILLED_BAD_MESSAGE, a null-origin sandbox frame). The upload
  dialog takes dropped files; Choose files opens SFTPGo's own page in that folder.

## 0.8.1

- Upload opens a dialog with a drop zone and Choose files. Dragging files onto
  the page didn't work: Bulwark's own file-drop overlay takes every drag from
  outside and only steps aside for dialogs.

## 0.8.0

- One SFTPGo app instead of separate Files and Shares pages: a left menu like
  Contacts (My files with your top folders, Share links, Upload links, the
  account), the content on the right, the whole content area filled. On
  phones the menu opens from the toolbar. Links now live at
  /apps/drive/files/~shares and ~uploads.

## 0.7.0 (M5)

- Request files… in the composer's Options menu: a new folder and an
  upload link to it (password, expiry, most uploads), inserted in the
  message. The Shares page marks upload links.

## 0.6.0 (M4)

- Command palette entries: Open files, Shares, and Connect while not connected.
- Files page on phones: icon-only toolbars, filter behind a search button.

## 0.5.0 (M3)

- Share links: Share as links… in the picker (link block at the caret),
  Share link… on the Files page for files and folders, and a Shares page
  (copy, open, revoke). Generated passwords and expiry, with user settings.
- Large attachments: from 10 MB, offer to upload to SFTPGo and add a link
  instead (up to 100 MB). Files page uploads go up to 100 MB too.
- Share names use "Bulwark - " (SFTPGo refuses ':' in names).

## 0.4.0

- SFTPGo page in the app bar (/apps/drive/files/...): browse with clean URLs
  (Back, Forward, reload and bookmarks work), upload by button or drop, new
  folder, rename and delete, download, attach to a new message, open in SFTPGo.

## 0.3.0

- Attach > From SFTPGo: pick files in a folder browser (filter, last folder
  remembered) and attach copies, up to 24 MB each.
- Save to SFTPGo on attachments, and Save message to SFTPGo (as .eml), into a
  folder you pick or create; names never overwrite.
- Fix: plugin hooks get the api from activate(), as the host calls them with
  the payload only.

## 0.2.0

- One-click connect: approve access on a page next to SFTPGo (behind Authelia)
  instead of pasting a key; Bulwark and the page show the same code. The key goes
  straight to Bulwark's credential store. Disconnect deletes it in SFTPGo.
- "Use an API key" stays for servers without the connect service (admin setting
  **Connect by signing in**).
- Settings shows the SFTPGo account name.

## 0.1.0

- Connect SFTPGo with a user API key, kept by Bulwark's credential proxy (F1).
  The settings section (Settings → Add-ons → SFTPGo) shows the server and the
  number of items in the home folder, and offers Use another key and Disconnect.
- SFTPGo client with error messages for every failure (SPEC §8), one retry for
  reads, and path checks that refuse `..`.
- English and German.
- Removed the template's demo sidebar section and command.
