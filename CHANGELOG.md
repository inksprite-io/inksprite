# Changelog

<!--
One section per release, headed with its tag and written when it is
published, not with each change. The release workflow puts the section
for its tag at the top of the release's notes.
-->

## v0.1.0-dev.37

Tables and lists work with the keyboard as they do in Google Docs. You can
select several documents in the outline at once, zoom a PDF, and open a
document by its path with Command-O. A roll's dice are drawn as dice, your
own and the model's.

- In a table, the up and down arrows move from row to row, and into and out
  of the table. They used to go from cell to cell along a row.
- Shift with an arrow key selects whole cells. From the line before or after
  a table it selects the whole table, and Backspace then deletes it. That
  used to take three Backspaces from the line after the table.
- Backspace at the start of the line after a table, or Delete at the end of
  the line before one, does nothing. Backspace used to select the table.
- Tab in a table's last cell adds a row.
- Every cell of a table is ruled, so an empty table shows.
- A table's columns share the page's width equally, and a column whose text
  needs more room to stay on one line takes it from the others. When there
  isn't room for all of it, the longest text wraps. Columns used to change
  width as you typed.
- Right-click a cell for **Row** and **Column**, to insert, move, duplicate
  or delete the row or the column, or to align the column's text. **Delete
  table** is beside them. They used to be in a **Table** submenu.
- A row you add keeps its columns' alignment. A row added above the header
  used to take it away.
- A table that begins or ends a document has a line beside it, so you can
  get out of it, as a code block does.
- In a list, Backspace at the start of an item takes it out of the list, to
  the margin.
- Backspace or Delete across a list's edge joins the lines on either side,
  as it does between two paragraphs. The line outside the list used to go
  into it, under the last item or as an item of its own. Delete at the end
  of an item joins the next item to it.
- Command-click (Control-click on Windows and Linux) or Shift-click rows in
  the outline to select several, or press Shift with the up or down arrow.
  Right-click one of them to share, hide or delete them all, or drag one to
  move them all. Command-Z takes back a delete or a move of all of them at
  once. Escape clears the selection.
- In the outline, Command-Backspace (Delete on Windows and Linux) moves the
  row you're on to the trash, or every row selected.
- In the outline, the arrow keys take the selection with them, so a key acts
  on the row you've moved to. The selection used to stay on the open
  document.
- In the outline, a folder's arrow and a document's icon line up, what a
  folder holds is set further in, and a faint line runs down beside it while
  the folder is open.
- Command-O (Control-O on Windows and Linux) opens **Open document**, the
  project's documents by path, to search as you type. Its **Last edited** is
  when a document's text last changed: moving or hiding one doesn't count.
  **Projects…** moves to Shift-Command-O (Control-Shift-O). Both keys work in
  a browser too.
- Expanding the editor or the chat leaves the sidebar on the list it shows.
  It used to switch to the other list.
- You can zoom a PDF with the minus and plus over its pages, a pinch,
  Control and the wheel, or Command-plus and Command-minus (Control on
  Windows and Linux) while you're in it. Command-0 shows it at its actual
  size. It opens at its panel's width, but no larger than its actual size.
  **Fit to width**, beside the minus and plus, makes it the panel's width
  again. It used to fit the panel's width always.
- A PDF's pages stay where they are when you drag the outline's or the
  chat's edge: the panel slides over them, and you can scroll to what it
  covers. They used to move with the panel. Resizing the window or showing
  or hiding the chat leaves them in place too, unless that would hide part
  of a page that fits.
- A PDF's pages no longer show a ring when you press a key in them.
- An EPUB, a Word file, a web page or a file of code or data opens where you
  left it, as a PDF does, until you close inksprite. It used to open at its
  start.
- Find, in a document, a PDF, a chat or the whole project, no longer minds
  curly quotes or accents: `'` finds `’`, and `cafe` finds `café`. A hyphen
  finds an en dash or a minus, `--` an em dash and `...` an ellipsis, and
  each the other way round.
- With nothing selected, find opens on what you last looked for, even if
  that was in another document or a PDF. It marks the matches without moving
  you, and Enter goes to the next one.
- In the `[[` list, in a document or a chat, and in the link field, Tab
  fills in the highlighted document's name, so you can go on with `#` to one
  of its headings. It used to put the link in, as Enter does, and on a
  heading it still does.
- `[[##` lists the headings of every document in the project, as in
  Obsidian. `[[#` still lists this document's.
- A tilde is saved as you typed it, as in "(~25 min)", where no app would
  read it as strikethrough. It used to be saved as "(\~25 min)".
- **Settings** › **About** credits Mermaid, which draws diagrams, and the two
  packages it brings.

Chats:

- Your own `/roll` shows its dice above its total again, with no click on
  its die. The six usual dice, d4 to d20, are drawn in their shapes, a d6
  with its pips, and any other die is round. A d20 that comes up 20 is gold
  and one that comes up 1 red, and a d100's 100 shows as 00. The total sits
  under the first die. A roll that comes down to one die, like `d20` or
  `d20a`, shows no total, since the die says it. A roll's sets of dice sit
  side by side where they fit.
- A die can have up to a trillion sides. It used to be 1,000.
- When the model rolls with **RPG Tools**, it's given a tag for each set of
  dice, and the chat draws the dice wherever the model puts the tag. Ask for
  them in your profile's prompt, with a line like "Show each roll in a
  `> [!roll]` box with its dice tags."
- A spoiler the model writes as `> [!spoiler] GM Notes` is folded until you
  open it, isn't read aloud, and **Find in chat** goes to its title without
  opening it.
- A box with a `-` after its kind, like `> [!note]- Details`, is folded until
  you open it, and one with a `+` can be folded, as in Obsidian.
- Text is struck through only between two tildes, so "(~25 min) and (~25
  min)" no longer strikes out the words between.

Sync:

- On a device that hasn't been updated, a spoiler in a chat shows open, and
  the model's dice tags show as text.
- On a device that hasn't been updated, saving a document puts the
  backslash back before a tilde: `\~`.
- A document edited on a device that hasn't been updated keeps the **Last
  edited** it had in **Open document**.

## v0.1.0-dev.36

Find in a PDF, contents you can fold and search, a bar on every code block
for its language, wrapping and copying, and callouts in a chat: boxes for a
roll, a note or a warning. A resolved comment keeps its place in the text,
deleting a comment is final, and text you copy out no longer carries the
marks of its comments and suggestions. Update inksprite on every device
that syncs.

- Command-F (Control-F on Windows and Linux) finds in a PDF, on every page,
  and so does **Find** on the tab strip. A match you pick in the project's
  search opens its PDF with the find on that match. It used to open the
  PDF at the match's page.
- A PDF opens where you left it when you come back to its tab. It used to
  open at its first page.
- In **Contents**, an entry that holds others folds. The button beside the
  heading folds them all, or opens them all, and the magnifier there
  searches the list.
- A code block has a bar across its top, in the editor and in a chat: its
  language, a button that wraps lines and a button that copies its code.
  In the editor the language is a menu.
- A code block's lines wrap in the editor again, as they do in a chat.
  Since v0.1.0-dev.34 a wide block had scrolled sideways there. The wrap
  button on any block stops the wrapping in every block, in documents and
  in chats, and a wide block then scrolls sideways. It stays off on that
  device until you press the button again.
- You can get out of a code block that begins or ends a document: an arrow
  key or a click past it makes a line of normal text there, and a new code
  block is made with one. Backspace or Delete in an empty code block makes
  it a line of normal text.
- Headings are quieter: one weight for all of them, and the first a little
  smaller. Headings 5 and 6 now look like headings, the size of the text
  and the sixth in italics. They used to look like normal text.
- A code block is light in the light theme. It used to be near black in
  both themes. Code in a sentence has the same ground, and is no longer
  bold.
- **Convert to Markdown?** has the chip a chat has, for its model and its
  reasoning effort. It says about how many tokens the conversion takes,
  and an estimate of the cost for a model whose price is listed. It used
  to say how many requests.
- After its own edit to a document, the chat's model is no longer told
  that the document has changed. It is still told when you change one.
- In a chat, a quote that starts with a kind in brackets, like
  `> [!NOTE]`, is drawn as a box with that kind's icon and colour: GitHub's
  five (`NOTE`, `TIP`, `IMPORTANT`, `WARNING` and `CAUTION`), and inksprite's
  own for a roll, a table, the oracle, tarot and names. Any other kind is a
  plain box, titled with its name. They used to show as quotes, `[!NOTE]`
  and all.
- Your own `/roll`, `/oracle`, `/roll-table`, `/tarot` and `/name` are drawn
  in the same boxes, with the answer in bold. The oracle's answer starts
  with a capital, a table's options show without their quotes, and a tarot
  draw shows a card to a line.
- Your own `/roll` shows only its total. Clicking its die shows the dice
  that made it. They used to show above every total.
- In a chat widened to fill the window, text runs the width of its column.
  It used to stop short of it.
- A document keeps `[!NOTE]` and the like as you wrote them, so a callout
  stays one on GitHub, in Obsidian and in an export. It used to be saved as
  `\[!NOTE\]`. Reading aloud leaves a callout's `[!NOTE]` out.
- The card library blurs NSFW and NSFL pictures each time it opens, even
  if you had turned the blurring off. The eye beside the search shows them
  until the library is closed.

Comments:

- You can comment on words in a code block. A comment made there used to
  be listed as one whose passage was deleted, and one made before this
  release still is.
- When the model suggests a change to code, the block shows the lines it
  changes: the old ones struck through, the new ones underlined. You accept
  or reject each group of changed lines on its own, and the comments on the
  other lines stay. It used to take out the whole block and put in a new
  one, which resolved every comment on it. In a document linked to a Google
  Doc, a changed line goes to the Doc as a suggestion.
- **Reopen** opens a resolved comment on its own words, wherever your edits
  have taken them. It used to look for the words, and couldn't find them
  after some edits.
- Click a resolved comment in the **Comments** tab to see its passage, tinted
  while it's picked. One you resolved before this release kept no place:
  clicking it shows nothing, and **Reopen** still looks for its words.
- Command-Z (Control-Z on Windows and Linux) in the text no longer takes
  back a resolve. **Reopen** does, and so does Command-Z in the **Comments**
  tab. A comment resolved because an edit took its words out, the model's
  or a suggestion you accepted, still opens again when you undo the edit or
  restore a version from before it.
- Deleting a comment is final. Command-Z in the **Comments** tab used to
  bring one back. Now it doesn't, and it takes back nothing you did there
  before the delete.
- In a chat set to **Suggesting**, the model resolves a comment at once. It
  used to wait in the chat for you to accept it. **Reopen** brings the
  comment back.
- A comment on words that end with `{` is kept when its document is opened
  again. Its markup used to show in the text.
- Text you copy, cut or drag out of a document no longer takes a comment's
  highlight or a suggestion's underline and strike-through into other apps.
  A suggestion's words come plain: what it takes out, then what it puts in.
  **Copy as Markdown** leaves the markup out.

Sync and backup:

- Once a comment is resolved in this version, its project stops syncing to
  a device that hasn't been updated, yours or a friend's, until it is.
- A backup that holds one opens only in this version or later.
- On a device that hasn't been updated, a comment or a suggestion on code
  shows as its markup, in the code.
- On a device that hasn't been updated, saving a document puts the
  backslashes back: `\[!NOTE\]`.

Security:

- A web page or an epub you import, or a page the model reads, could carry
  marks that inksprite read as a comment or a suggestion. A suggestion read
  that way had no card, so nothing could accept or reject it. inksprite no
  longer reads those marks.

## v0.1.0-dev.35

inksprite.io has a front page. Comments are highlighted in violet, and undo
no longer brings back the highlight of a comment you deleted.

- [inksprite.io](https://inksprite.io) has a front page. It used to open
  the app, which is at [app.inksprite.io](https://app.inksprite.io) and
  behind **Start writing** on the front page.
- A comment's passage is highlighted in violet. It was yellow.
- When undo puts back words whose comment you've deleted, they come back
  without its highlight. They used to come back highlighted, with no
  comment behind the highlight.
- A suggestion you copy is pasted as plain words: what it would take out,
  then what it would put in. It used to be pasted as a suggestion too, and
  in another document there was nothing to accept or reject it by. Cut and
  paste still moves a suggestion within its document.

Security:

- Text copied from a web page could carry a comment marker that inksprite
  took for one of the document's own comments. Once it was pasted, the
  document stopped being saved, and what you typed from then on was lost
  when you closed it. At worst the document wouldn't open again. Such a
  marker is pasted as its words alone now, and a document that holds one
  opens.

## v0.1.0-dev.34

Diagrams in documents and chats, a document's contents under the outline,
and a download page with an install script.

- A code block whose language is `mermaid` is drawn as a diagram: in the
  editor, in a chat, and when a document is printed. Click a diagram to
  change its text, which shows under it. **Insert › Diagram** puts one in,
  and a right-click on one opens it, deletes it or copies it as a picture.
  The chat's model and a connected app are told to write diagrams this way.
- **Contents**, under the outline, lists the headings of the document
  you're in, or a PDF's bookmarks. Click one to go to it. The list follows
  where you are, and folds away when you click **Contents**.
- `[[` offers documents in a message you're editing, and `@` in one of
  your own, as they do in the message box.
- A code block too wide for the page scrolls sideways in the editor. It
  used to wrap.
- Asking for a reply again closes the reply's editor if it was open.
- [inksprite.io/download](https://inksprite.io/download) has the desktop
  app for each system. On a Mac or Linux it can be installed from a
  terminal too, with `curl -fsSL https://inksprite.io/install | sh`.

Security:

- On Windows and Linux, the desktop app installs an update only if it is
  signed by us. Until now a failed check was only written to the app's
  log.
- The install script checks that what it downloaded is ours before it
  installs it: our signature on Linux, the app's code signature on a Mac.
- HTML that followed an inline tag such as `<code>` or `<kbd>` in a chat
  message reached the page as HTML. It is shown as text now, as the rest
  of a message's HTML is.
- inksprite loads fonts and stylesheets only from itself.
- A diagram is shown as an image, which runs nothing and loads nothing,
  whoever wrote its text.

## v0.1.0-dev.33

The Windows app and its installers are signed, so Windows shows who they're
from.

## v0.1.0-dev.32

The desktop app settles in by itself: the AppImage puts itself in your
launcher, and the Mac app offers to move itself to Applications.

- On Linux, the AppImage adds itself to your launcher, with its icon, the
  first time it starts, and takes the version out of its file's name so each
  update replaces it in place.
- The AppImage no longer needs FUSE 2 (`libfuse2`), which Ubuntu hasn't
  installed since 22.04.
- On a Mac, opened from the disk image or from Downloads, inksprite offers to
  move itself to the Applications folder, where it can update itself.
- Each release also carries its installers under names without the version,
  so a link such as
  `https://github.com/inksprite-io/inksprite/releases/latest/download/inksprite-mac-arm64.dmg`
  always gets the latest.

## v0.1.0-dev.31

Keys for opening a terminal and leaving one, files a connected app can bring
into a project, plain text kept as written, and the desktop app for ARM
computers.

The desktop app:

- Command-L (Control-Shift-L on Windows and Linux) opens a new terminal from
  anywhere in inksprite, a terminal included. Control-` goes to the terminal
  you were in last, or opens one, and in a terminal goes back to where you
  were. **New Terminal** and **Show Terminal** are in the menu while
  **Terminal** is on, and **New Chat** only while the AI is.
- A connected app can bring a file from its own folder into a project, such
  as a set of prompts or a PDF. It comes in as it would if you imported it
  yourself.
- Removing a connected app asks first.
- The desktop app comes for ARM computers on Windows and Linux too.

Also:

- A `.txt` file you import, or one the model makes, is now kept exactly as
  written and opens in the plain text editor. It used to become an ordinary
  document, with anything that looked like Markdown taken as formatting.
  **Edit in plain text editor** on a document's menu switches it either way.
- With the sidebar open, clicking in a comment or a suggestion in the text
  turns it to the **Comments** tab.
- In the menu of a chat's model chip, the button beside **Model** (**Model
  settings**) opens that model's settings.
- A terminal whose program keeps renaming it, as a coding agent does, no
  longer pulls the tab strip back to it after you scroll the tabs away.

## v0.1.0-dev.30

A terminal and connected apps in the desktop app, keys for its tabs, tabs you
can drag, sharing only some of a project's documents, security fixes after a
review of the app and the sync service, the model asking before it reads some
pages, and tools set once for every chat.

The desktop app:

- **Terminal** is a new extension, off until you switch it on in
  **Settings** › **Extensions**: your own shell in a tab beside your chats.
  A terminal belongs to its project, and keeps running while another
  project is open. No chat can type in one or read one.
- **Connected apps** let another app on your computer, such as a coding
  agent, work in the projects you tick for it. Add one in **Settings** ›
  **Connections** › **Connected apps** and give the app the command, or the
  address and the token, on its card. It reads, edits and comments on your
  documents as the chat's model does, suggests its edits when you ask it to,
  and can put documents into a repository as files.
- Keys for tabs, as a browser has for its own: Command-N for a new document,
  Command-T for a new chat, Command-W to close the tab, Shift-Command-T to
  reopen the one you closed last, Control-Tab and Command-1 to 9 to go from
  tab to tab, Command-O for Projects… and Command-comma for the settings
  (Control for Command on Windows and Linux). Closing, reopening and going
  from tab to tab work on the panel you're in, the editor or the chat.
  Command-W used to close the window, which is now Shift-Command-W.

Tabs:

- Drag a tab to reorder the tabs, in the editor and the chat.
- A chat you click in the chat list opens in a tab of its own and stays
  open. It used to open in italics, and the next chat you clicked took its
  place.
- **New document** is a plus at the end of the editor's tabs.

Search:

- The search across a project opens from the magnifier at the top of the
  outline, and shows in the outline's place until you close it. It was a
  list of its own among the icons at the far left, and in the **⋯** menu on
  a phone. Shift-Command-F (Shift-Control-F on Windows and Linux) opens it
  as before.

Sync:

- A project can be shared with only some of its documents. Turn off **Share
  entire project** under **Sharing** in **Settings** › **Project**, and tick
  what to share. Your outline marks what's shared, and **Share** and **Stop
  sharing** are on each row's menu.

Suggestions:

- A chat that reads a document is told of the suggestions waiting in it,
  whoever made them, and what's been said on each. So you can ask one chat
  about another's suggestion, or reply to a suggestion and have the model
  read your reply.

Security:

- Sync takes from the server only what belongs to the project it is
  syncing, so a shared project can't change another of yours.
- A new passphrase signs your other devices out. Sign in on each with the
  new one.
- An MCP server's address that redirects to another site is no longer
  followed, so your key for it goes nowhere else. inksprite says which
  address to enter. The MCP client is updated to a version that fixes
  GHSA-6prh-2h8m-c8cw.
- If you change an MCP server's address, the tools you always allowed ask
  again.
- A file exported without API keys leaves out a key written into a
  server's address too.
- Files that unpack as they are imported (an epub, a Scrivener project, a
  repository, a zip of skills, a backup) are refused if they would be too
  large unpacked, and an MCP server's answer is cut at 100,000 characters.
- On Windows and Linux, the desktop app checks that an update is signed
  by us. In this release a failed check is only written to the app's log,
  which is now `inksprite.log`.
- The desktop app is on Electron 44.11.3, and dependencies with advisories
  against them are updated.
- Someone in a linked Google Doc, or in a project you share, who is named
  "writer" or "model" is no longer shown to the model under that bare name,
  which it could take for you or for itself.

The web:

- The model asks before it reads an address it wrote itself. An address you
  gave it, a search result, or a link on a page it reached from one is read
  without asking. **Always allow** in the question covers that one site.
- The model asks every time before it reads a page on your own computer or
  network, until you always allow its site. **Read pages on my network** can
  also be **Off**.
- In the desktop app, the model reads and saves pages with no search service
  connected. Searching still needs one.
- The Web search extension is now **Web**. **Settings** › **Extensions** ›
  **Web** has **Read pages**, **Read pages on my network** and **Manage
  allowed sites**.

Tools:

- A tool's setting now applies to every chat, in **Settings** › **Tools**:
  **Off** or **On**, and for a tool that can ask first, **Off**, **Ask
  first** or **Always allow**. A whole group is still switched per chat and
  profile.
- Tools you had switched off on the Default profile stay off, for every chat.
  A tool switched off on another profile is on again; switch it off in
  **Settings** › **Tools**.
- **Documents** has three settings, **Read**, **Edit mode** and **Comment**.
  **Edit mode** is **Off**, **Suggesting** or **Editing**.
- In a chat that suggests its changes, a move or a rename waits for you, as
  a delete does.

Backup:

- Importing a backup adds to what you have: the projects and cards you tick,
  and its settings. It no longer offers to replace everything.

Also:

- The model list shows prices for a direct Anthropic or OpenAI connection
  without the app asking OpenRouter.
- The note under a command message's edit box and the words beside `/tarot`
  and `/name` are gone.
- Going back from the plain text editor no longer shows a message when the
  editor rewrites some of your Markdown. What you typed is kept as a version.
- The trash opens from the menu at the top of the outline, as **Open
  trash…**. It is no longer on a project's own menu.
- The model's edits to a long document that repeats itself a lot no longer
  freeze the app.
- The guide has pages on Keyboard Shortcuts, the Terminal and Connected Apps,
  and sections on searching a project and on sharing only some documents.

## v0.1.0-dev.29

A chat started with no tab open stays showing, and a project made a moment
ago can be shared at once.

- A chat started with every chat tab closed stays in its tab. The panel had
  gone to an empty Untitled chat, with the chat just started left in the
  chat list.
- A project made a moment ago is shared at once: it is sent to the sync
  server first. Share had said it wasn't on the sync server yet.

## v0.1.0-dev.28

The AI set up from the chat, each chat keeping its own model, chats in tabs,
documents attached to a message with `@`, a chat's settings in Settings, your
own skills as three fields, NanoGPT, and formulas in documents.

- The AI is set up from the chat. With nothing connected, the chat says so,
  and Connect walks you through it: choose a provider, connect it, which
  inksprite checks for real, and choose a model, one suggested. No
  connections are made for you any more. Settings › Connections lists yours
  and adds more, and a connection's card says only what went wrong when it
  last answered.
- A reply that fails offers what would fix it: the connection's settings
  for a key that isn't accepted or a server that can't be reached, Add
  credits for an OpenRouter account that has run out, or another model.
  When OpenRouter refuses a model because of your routing settings, the
  chat says that, rather than that the model is no longer offered.
- NanoGPT is a provider, with a sign-in, for chat and for narration. Zero
  data retention is on by default for it, and a model's providers can be
  chosen where NanoGPT lets them be. The sign-in carries inksprite's
  referral code.
- Each chat keeps the model it first answered on. Under the message box
  are its profile, its model and how hard the model thinks, and whether its
  edits wait for you, each a menu. A change there is the chat's, and the
  next new chat on its profile starts with it too; chats already going keep
  their own.
- Settings › Models is where models are chosen: the ones that answered
  lately, recommended ones, then each connection's, sorted by name or cost.
  Search it, show only free models or ones that call tools, and see each
  one's price per million tokens, its context and whether it calls tools.
  A click on a group's heading shuts it. With a chat showing, a click on a
  model puts the chat on it. A model's settings are its own, for every chat
  on it, starting from the ones its makers recommend where OpenRouter lists
  them, and are changed from its card. Presets are gone.
- A chat's settings are in Settings, while the chat is showing: its
  profile at the top, and Prompts, Models, Tools and Skills, with Roleplay
  under Prompts in a roleplay chat.
- Profiles are picked, made, renamed, deleted and starred from the profile
  menu under the message box; the star marks the one new chats start on, in
  place of Profile for new chats in Settings › System. Prompts… there opens
  the profile's system prompt and author's note, each with a Save. A
  built-in profile changes in place, and the reset button beside its prompt
  or note puts back the one it ships with.
- What the model can do is one list, Settings › Tools, by where each comes
  from: the documents, the web, Python, each MCP server, your skills, and
  the RPG tools. Switching one in a chat switches it for the next new chats
  on its profile too. Something you add, a web search service, an MCP
  server or Python, is on in every chat at once, except on the Roleplay and
  Blank profiles, and the switches for which profiles use it are gone. A
  tool that asks before each call says so, and one you've always allowed
  says that. A model that can't call tools is sent none.
- A document is attached to a message with `@` in the message box. Its
  text is copied onto the message and goes to the model with it from then
  on; when the document changes later, the model is told. Pins are gone:
  a chat that had pinned documents still shows them to the model, and
  attaches nothing. `[[` in the message box lists folders as well as
  documents. `@Name` at the start of a line no longer speaks as a
  character; the lines already in chats still show.
- Roleplay chats open with the card's documents attached to a first turn
  of yours, ahead of the greeting, rather than pinned to every message, and
  leave its other greetings unread. A summary of a roleplay chat leaves its
  first two messages standing.
- A summary is written by the chat's own model at the end of the
  conversation, so it has the documents the model read and the ones you
  attached, not only what was said.
- A skill of your own is three fields in Settings › Skills: its name,
  written as a title, a description, and its instructions, kept with the
  check. Its command is made from the name. Open in editor shows the whole
  SKILL.md in a tab, for anything else a skill file can say. A skill that
  can't be used says why under its instructions. The longer form and
  Export all are gone, and a file with values inksprite can't use still
  imports.
- A built-in skill is worded for one profile at a time, in Settings ›
  Skills. Wordings for every profile are gone, and settings files carry
  none.
- Web search is an extension, on from the start, in Settings › Extensions.
  The service to search with is chosen there or from its card in Settings ›
  Connections › Web search.
- Settings › Connections and Sync and sharing list their parts under them:
  AI providers, MCP servers and Web search; Account, People, Devices and
  Backup.
- The voice a side of a chat is read in is set with a right click on Read
  aloud.
- Convert to Markdown runs on a model of its own, chosen in its dialog.
  Converting every PDF as it comes in, Settings › Workflows, and the
  outline's Explore… are gone; ask in a chat, or type `/explore`. Ask
  before exploring is gone from Settings › System: the chat asks.
- Add as user and Add as assistant are a right-click on send, or a finger
  held on it, in place of the arrow beside it.
- Chats open in tabs above the chat, as documents do above the editor. A
  chat picked from the list is a preview until you send in it, New chat and
  forks open beside the tab you're in, and closing a tab goes back to the
  one you were in before, in the editor too. A spinner marks a chat the
  model is working in, and a dot one it stopped in while you were
  elsewhere, on its tab and in the chat list. A reply keeps going when you
  switch chats, and you can type while it replies.
- A fork is named from the first thing said in it. `/fork` and a message
  copy the whole chat into a new tab and send the message there, so the
  chat you were in goes on as if it was never asked. `/aside` is gone; the
  asides already in chats still show.
- What the model appends to a document open in the editor shows at its end
  as it is written.
- A character card that came in as a picture takes new documents, made,
  dragged or imported into it, as a folder does.
- Interpret and Write, the experimental skills, are gone, with their
  switches. Their answers already in chats still show.
- A roll shows its dice a line for each term, the dropped ones first and
  struck through. `/roll` and the model's dice take an advantage die, `a`,
  which drops the lowest, and a burden die, `b`, which drops the highest:
  `3d6a`, `d20b`, `3d6a2`. Dice can be subtracted, multiplied and divided,
  rounding down, and what's written without spaces counts as one roll.
- Formulas in documents: TeX between dollars is typeset, as in the chat,
  `$x^2$` in a sentence and `$$` on a line of its own, typed, from Insert ›
  Formula or Shift-Command-E, or pasted from the chat. Clicking or arrowing
  onto one opens its TeX in place with a preview. Formulas print, and go to
  a linked Google Doc as their TeX between dollars and come back as
  formulas; a Doc's own equations still don't come across. Documents with
  formulas need this version on every device that syncs them.
- The welcome has Getting started and Feedback tabs.
- In the Mac app, Shift-Command-V pastes without formatting.
- In the dark, the editor and the chat are a shade lighter.

## v0.1.0-dev.27

Sharing by invitation, the people you share with kept by name, Remove in
place of Delete project, and an Untitled project to start in.

- A project shared with you comes as an invitation. A notice says who
  shared it and which project, with their friend code to check: Accept
  brings it in, Reject turns it down, and Block turns it down and blocks
  them. Nothing of the project reaches your devices until you accept.
  An invitation you close waits at the top of Projects…, with a dot on
  the Projects menu, and goes after 30 days. A device on an older
  version doesn't see invitations until it's updated.
- The people you share with are kept in Settings › Sync and sharing ›
  People, and Share… offers them by name as you type. The plus beside
  People adds someone by their friend code, and right-clicking someone
  copies their friend code, forgets them, or blocks them.
- Blocking someone ends every share between you, both ways. Their
  projects stay with you as your own, kept on this device, unless you
  choose to delete them, and their invitations no longer reach you.
  They aren't told. The people you've blocked are listed only when you
  ask, with Unblock on their menu.
- The people you share with know you by your account's name. The name
  others see is gone.
- Settings › Sync and sharing is Account, with your friend code first,
  People, Devices and Backup.
- Remove takes the place of Delete project and Leave project…: the
  project goes to the trash at once, and Undo in the notice brings it
  back. A shared project you remove goes to your trash alone: it stays
  in everyone else's projects, and doesn't sync for you until you
  restore it. After 30 days in the trash, or once you delete it for
  good, you leave it, and if it's yours, it passes to the person who
  joined it first.
- Switch project… is now Projects…. Once you share, its table says whose
  each project is and who else is in it.
- With no project to open, inksprite starts you in an Untitled project
  rather than an empty page. It's saved once you do something in it: a
  document, a chat, a new name or its settings. Left untouched, it goes.

## v0.1.0-dev.26

Python for the model in the desktop app, every project in a table to search
and sort, inksprite starting on the project you were last in, and a
repository's PDFs, books, Word files and pictures brought in whole.

- In the desktop app, the model can run Python to work things out rather
  than do them in its head: sums, odds, simulations, and the data in your
  project. Switch it on under Settings › Extensions. It has the standard
  library, NumPy, pandas, PyArrow and DuckDB, reads the chat's project, CSV
  and Parquet files among it, and can't change it. It runs with no network
  and none of inksprite's data, and won't start unless your system is
  sandboxing it. A script it keeps in the project it can run again. The
  guide has a page on Python, and a new one that analyzes a month of US
  flights with it, Data Analysis.
- Importing a very large text file no longer kills the app. A file of text
  over 50 MB now comes in as the file it is, without its text: it has no
  preview and can be downloaded, and the model can read it only with Python.
- A file over 1 GB isn't imported, and inksprite says so. A file over about
  2 GB used to fail with no message, and nothing else in the project saved
  until you quit, so what you wrote after it was lost.
- A window that stops working now says so and offers to reload, rather than
  staying white. What it died of goes in `windows.log`, in the app's logs
  folder.
- inksprite starts on the project you were last in. It could start on
  another before, whichever last had its tabs or panels change. With two
  windows open, it starts on the one you used last.
- Recent projects, on the outline's menu, lists the eight projects you
  edited last, and opens as you point at it. Switch project… lists all of
  them in a table: search it by name, and click a column to sort by name,
  last edited or created. The order you choose is kept.
- Right-click a project in either list, or press and hold it on a phone,
  for the menu it has in the outline: its settings, an export, Show in
  Finder, Delete project and the rest. They work on that project without
  opening it.
- A repository import brings in PDFs, EPUBs, Word files and pictures as
  the files they are, up to 50 MB each and 200 MB in all. The model reads
  them as it reads any imported file, and they open in the viewer, a Word
  file as its text. The message after an import counts what's still left
  out as files the app can't open.
- In the desktop app, a repository's files on disk have the names they
  have in the codebase: `LICENSE` rather than `LICENSE.txt`, and
  `.gitignore` and `.github/` with their dots. Files from an earlier
  import are renamed the next time inksprite saves the project.

## v0.1.0-dev.25

A document printed or saved as a PDF, and a fork from an aside to say
more about it.

- ⌘P (Ctrl+P on Windows and Linux) prints the document you're in, and
  Export as PDF… on a document's menu and its tab makes a PDF of it: the
  text as it stands, without comments or the suggestions you haven't
  accepted, in the editor's styles set closer for paper. In a browser the
  print dialog opens, to print or save as a PDF there. The desktop app
  asks where to save it, on your region's paper, with the headings as
  the PDF's outline.
- Fork from here on an aside's question or answer makes a chat that goes
  on from it: the aside is part of the new chat's conversation rather
  than on the side, for you to say more about.
- Regenerate reply on an earlier reply, and Send again on your earlier
  message, no longer ask first: the turns after it go, and their changes
  to documents are undone, except passages you've edited since.
- The oracle takes its odds in words: `/oracle(very unlikely)`,
  `/oracle(50/50)`, as well as `very_unlikely` and `fifty_fifty`.

## v0.1.0-dev.24

Documents to link to listed as you type, and Export apart from Backup:
your work as ordinary files to use elsewhere, and a backup of everything.

- Type `[[` and the start of a document's name, in a document or in a
  chat's message, and the documents it could be are listed. Pick one and
  a link to it goes in, with the document's name as its words. The link
  field (⌘K) lists them as you type too.
- A link can go to a heading: type `#` after the document's name, and its
  headings are listed. The link opens the document there, and still opens
  it if the heading's words change.
- Copy path on a document's menu and its tab is now Copy link. Pasted over
  selected words it links them, and on its own it goes in with the
  document's name; in a chat's message it's a link the model reads as the
  document's path. A document dragged from the outline into a document or
  a chat's message goes in as a link too, and the drop cursor now shows
  in dark mode.
- Editing a link changes its words as well as its address, the words
  above the address. The buttons under a link are icons, Copy link among
  them, and Copy link is on the editor's menu for a link too.
- Export project, and Export on every folder and document, give your work
  as ordinary files to use somewhere else: a folder for each folder and a
  Markdown file for each document, named as in the outline, each imported
  file as it came in, and a document's pictures in an `images` folder
  beside it. The text is as it stands, without comments or the
  suggestions you haven't accepted, and a link from one exported document
  to another is written to the other's file, so it still works. Chats stay
  behind. In a browser, more than one file comes as a `.zip`; in the
  desktop app, a project or a folder goes to a folder you choose, and one
  of that name already there goes to your computer's trash first.
  Download on an imported file's menu is now Export.
- Export in Settings › Sync and sharing › Backup makes a backup of
  everything, with one switch for API keys. Export settings beside it
  makes a settings file of the settings you tick. Export no longer picks
  out part of your work, and Export project no longer makes a project
  file; files made either way still come in.
- Importing a backup lists its projects and character cards. Replace puts
  the backup in place of everything, as before, and Add brings in only
  those you tick, beside what you have, each project with its chats and
  the profiles they run on.

## v0.1.0-dev.23

A preset for each chat, the project and sync in settings of their own,
and nested lists and links in Google Docs.

- A chat runs on a preset of its own. Pick it under AI in the chat's
  settings: it starts as the profile's, the button beside it goes back to
  the profile's, and Save to profile keeps it for new chats on that
  profile. Its ⋮ menu makes a New preset, a copy the chat moves onto, or
  opens the chat's preset to edit. A chat's settings no longer change the
  model for every chat: a preset is edited only in Settings › AI, which
  shows one at a time. A chat that hasn't chosen one, on a profile that
  hasn't either, runs on the Default preset in Settings › System › Chats.
- A fork of a chat, and a chat imported from a file, keep the chat's own
  prompt and skill wording, and whether it searches the web and runs
  Python.
- Settings has two new sections. Project, while one is open, has the
  project's title, summary and default chat profile, and who it's shared
  with, in place of the Share… dialog. Sync and sharing has what was
  under System › Sync and System › Data: what sync is doing, with a
  button to sync now, then your devices, the name others see and your
  friend code, your account, and Backup.
- The people a project is shared with are listed with their friend codes,
  so two with the same name can be told apart.
- In the desktop app, Show in Finder (Show in Explorer on Windows, Show
  in folder on Linux) is on the outline's menus: on the project's it opens
  the project's folder, and on a document's it shows the document's file
  in its folder.
- The outline keeps the folders you open or shut as you left them, each
  project its own, rather than opening them all again each time inksprite
  starts. The folders the open document is in are marked as it is, so the
  way back to it shows with them shut.
- Nested lists sync to a Google Doc, and so does a list changed from
  bullets to numbers. A list in a Doc is one kind all the way down, so
  bullets inside a numbered list are numbered there. A document whose
  changes the Doc can't all take syncs the rest, paragraph by paragraph:
  before, a nested list in a new document made an empty Doc.
- A link to another document that has a Doc of its own goes to that Doc,
  and a link in the Doc to it comes back as a link to the document. A link
  to a document with no Doc goes as its words.
- Edits beside a paragraph a Doc suggests parting or joining now sync, and
  the model's suggestions that add or take out whole paragraphs go to the
  Doc as suggestions.
- A sync where a table and two joined paragraphs meet no longer loses a
  Doc's picture, leaves the paragraphs apart, or repeats their words. A
  join no longer leaves two spaces.
- A tool call that failed, and that the model then made again and got
  done, no longer marks the chat's tool block as failed. It's still marked
  inside the block.

## v0.1.0-dev.22

Extensions stay as you switch them.

- An extension you switch on or off in Settings › Extensions stays that
  way. inksprite had been deciding again each time it opened, so Roleplay
  could come back on, or go off, by itself.

## v0.1.0-dev.21

Formatting from the bar under a selection, documents that hold others,
math in the chat, a grammar checker that leaves fiction alone, and syncs
with Google Docs that no longer stop.

- Some documents hold others, as a folder does. A book you import is the
  epub, holding its parts and chapters; a character card that came in a
  picture is the picture, holding its parts; a Scrivener text holds the
  texts under it in the binder; and Convert to Markdown puts its copy
  under the file it came from. Click the arrow beside one to see what it
  holds, and the document itself to open it. Hiding or deleting it hides
  or deletes what it holds too. What you imported or converted before
  keeps its shape. In the desktop app, one is a folder of its name on
  disk, with the document inside. A device on an earlier release syncs a
  project with one in it once it's updated.
- Select some words, and the bar under them formats them too: Link, Bold,
  Italic, a menu of the rest with Clear formatting, and the paragraph's
  style, from normal text and headings to a code block, a quote or a
  list. On a phone, the same buttons are in the bar at the bottom of the
  screen. The quote and list keys now take a quote or a list off again.
- Math in the chat is typeset: TeX between `$…$` in a sentence, or
  `$$…$$` on lines of its own, in your messages and the model's. Copying
  a formula copies its TeX.
- The spelling and grammar checker leaves fiction alone. It no longer
  flags what novels do on purpose: dialect such as "nothin’" and "an’",
  speech that runs on over paragraphs, "had had", "OK", "uh" and "um",
  three full stops, inch marks, and two spaces after a full stop. Its
  suggestions of style and wording are gone, and so are the grammar
  rules that were mostly wrong over published fiction, so "he go", and
  "to" for "too", aren't caught any more.
- A sync with a Google Doc no longer stops for what a Doc can't take
  yet, such as a footnote added or removed, a list inside a list, or an
  edit beside a paragraph the Doc suggests. That stays here, the rest
  syncs, and the next sync tries it again. Sync to a new Google Doc makes
  the Doc with what it can take. A Doc's suggestion you change here in a
  way the Doc can't follow, such as parting its paragraph in two, is
  rejected in the Doc, and your words go to it as a suggestion of yours.
- A sync that puts a table in a Doc no longer turns the paragraphs after
  it into a quote.
- The name others see starts as your account's name, so your friend
  code shows at once in Settings › System › Sync, and Share… never asks
  for a name. Type another there if you'd rather your friends saw
  something else.
- The buttons that give one panel the other's room are named for the
  panel they spread out: Expand editor, at the right end of the tabs, and
  Expand chat, at the left of the chat's header.
- A document the model makes under a code file's name, such as `odds.csv`
  or `roll.py`, is kept exactly as written, and the plain text editor
  colours a document with such a name as its language.
- In the desktop app, a synced file opens the second time too, rather
  than showing nothing once it had been downloaded.
- Importing a character card from a picture no longer says it made one
  document more than it did.

## v0.1.0-dev.20

Sync between your devices and with friends, a trash, document versions,
suggested edits, explore, and backups as zip files.

- Sync keeps your projects, your setup and your card library on every
  device you sign in on, through our server at sync.inksprite.io. It's
  in private preview, and an account needs an invitation. Everything is
  encrypted on your device before it's sent, so the server can't read
  it. Settings › System › Sync makes the account, with a passphrase and
  a recovery code, and lists the devices signed in. Edits made on two
  devices come together; where both changed the same words, the device
  that synced last wins, and the other's words are kept as a version. An
  imported file comes down the first time it's opened. A project can be
  kept on one device only. The About page says what the server sees.
- A project can be shared with friends who have accounts too. Type the
  name others see in Settings › System › Sync, and your friend code
  shows there. Share…, on the project's menu, takes a friend's code and
  lists who has the project. Everyone can write in it; only its owner
  shares or deletes it, and the others leave it. Each person's chats in
  it stay their own, and comments show who wrote them.
- When another device, or someone you share a project with, has synced
  from a newer version of inksprite, a dialog says some changes can't
  sync until you update, with Update once it's ready.
- Deleting no longer asks. Documents, folders, chats and projects go to
  the trash, kept for 30 days and restored from Projects › Trash, and
  Command-Z (Control-Z on Windows and Linux) in the outline takes a
  delete back. The model can delete a document too, to the trash.
- A text document keeps versions of itself: after a pause in typing, and
  before anything else changes it, such as the model, a sync or a
  character card imported again. Versions…, on its menu or its tab,
  compares one with the text and restores it.
- A chat that asks before changing documents suggests its edits in the
  text. Each change is accepted or rejected on its own, in the Comments
  tab or from the bar over it in the text, and Command-Z in the Comments
  tab takes that back.
- A linked Google Doc's suggested edits come in as suggestions, and
  accepting or rejecting one here does the same in the Doc. Typing
  inside one changes it in the Doc too. The model's suggestions go to the
  Doc as suggested edits in your name, with its notes as replies; one
  that changes formatting or adds or removes a paragraph stays here. An
  edit beside one of the Doc's suggestions no longer stops a sync. A sync
  with a Doc no longer asks which words to keep: where both changed the
  same words, the document's words stand and the Doc's are kept as a
  version.
- Sync with a Google Doc takes comments both ways. A comment you or the
  model make here shows in the Google Doc on the same words, and one
  made in the Doc comes here under the name of who made it. Replies,
  edits to your own comments, and resolving or reopening a comment go
  across on the next sync, whichever side they were made on. A comment
  deleted in the Doc is resolved here, and one longer than Google Docs
  allows stays here.
- A document that isn't linked to a Google Doc can go into a new one:
  right-click it and choose Sync to a new Google Doc. The Doc goes in an
  inksprite-sync folder in your Drive, in a folder for the project and
  one for each folder the document is in, and when you rename or move
  the document, its folders or the project, the next sync does the same
  in Drive. From then on it syncs like a Doc you imported.
- `/explore`, Explore… on a folder's or the project's menu, and the
  model itself can write a line on what each document, folder and long
  section is about, which the model sees beside each when it lists them.
  A large one asks first, unless Ask before exploring large folders is
  off in Settings › System › Chats.
- `/aside` asks the model something outside the conversation, such as
  where the story could go next. It answers, and then forgets the
  question and its answer: the chat goes on as if neither was said.
- The model saves a page or a document it finds to the project, asking
  first until you choose Always allow. In the desktop app it also reads
  PDFs and Word files on the web, and saves one as the file itself.
- Each AI provider has Requests at once, how many it's asked together:
  one for a server on your computer or network, as many as llama.cpp has
  slots, and no limit for the rest. What you're waiting on goes before a
  job's.
- In the desktop app, File › New Window opens another window, each with
  a project of its own and named for it.
- Shift-Command-F (Shift-Control-F on Windows and Linux) searches the
  whole project, in the sidebar, by document. A match opens its document
  at it, and a PDF at its page.
- A link to a document still goes to it after the document is renamed or
  moved.
- In the outline, Command-Z undoes and Shift-Command-Z redoes, a click
  on the selected document's title renames it, and a drag shows where it
  will go.
- Backups, selections and project exports are zip files, so a large one
  can be made and read back: past about 512 MB, they failed. Backups
  from before still import, but an earlier release can't open the new
  zips. Settings files and chats are still JSON.
- inksprite says less. There's no message where you can see what
  happened, and no question before undoing a new document, switching
  Roleplay off or adding projects from a backup. An error says what
  didn't happen, and why.
- `/roll max(2d20)+1` keeps the higher of two d20s, for advantage, and
  `min(2d20)+1` the lower.
- The spelling checker leaves swearing, hedging, the Oxford comma and
  shortened words alone.
- List items are spaced tightly with Compact text off too.
- A file opened while its import is still saving it opens once it's
  saved.
- Deleting the paragraph after a page break no longer leaves a stray
  full stop in a paragraph of its own in the Doc when it syncs.
- This release moves your data to a new version of its database. Once a
  browser or the desktop app has opened it, an earlier release can't
  open that data, so there's no going back to one.

## v0.1.0-dev.19

Pictures in documents, comment threads, Sync with Google Docs, and
inksprite installed from the browser.

- Documents can have pictures. Paste one, drop it on the page, or
  right-click and choose Insert › Picture…. Click a picture to give it
  alt text, which is all the model knows of it; double-click it to see
  it over the whole window, and right-click it to save it. A picture
  belongs to its document and isn't in the outline: copied into another
  document, it's that one's own. A picture from a web address isn't
  loaded, so the site can't see you open the document. Word files and
  Google Docs keep their pictures when they're imported. In the desktop
  app they're in a hidden `.images` folder beside the document's file.
- Export, on a document in the outline, saves a document with pictures
  as a zip of the Markdown file and an `images` folder. It was called
  Download before.
- A comment is a thread now. Comments are read, answered and resolved
  in the Comments tab, which opens beside the text when you comment;
  each reply is under the name of who wrote it, You or Assistant, and
  anything you said can be edited. The model replies to comments, says
  what it did, and leaves comments of its own, as notes on a chapter or
  on a gap it couldn't fill. Comments can overlap. A resolved comment
  is kept: the clock in the Comments tab shows the resolved ones, and
  Reopen puts one back on its passage. A comment whose passage was
  deleted stays in the tab, struck through, until it's resolved.
- A Google Doc you import stays linked to its document, and Sync sends
  your edits to the Doc and brings in the ones made there. It's at the
  end of the editor's tabs and in the document's Google Doc submenu.
  Edits on both sides are merged, and where both changed the same words
  you choose which to keep. Tables go across too; some changes, such as
  a footnote added, can't yet, and Sync says so before it sends
  anything. A Doc imported before this release asks at its first sync
  which side to keep whole.
- Google Docs come in with more of what they hold: horizontal lines,
  pictures, footnotes, and smart chips as words (a person as their
  name, linked to their email address). A Doc with suggested edits
  still open comes in as it was before them, and the message names it.
- inksprite can be installed from Chrome or Edge, or added to the Home
  Screen on an iPhone, an iPad or Android, as an app of its own that
  opens without a connection. When there's a new version, it says so,
  and Reload starts it. On an iPhone or iPad, Safari doesn't clear the
  Home Screen app's data after a week, though it starts empty: bring
  your projects over with a backup.
- `/roll 2d6 How does the monster react?` rolls and has the model read
  the roll for the question. A roll shows a line for each kind of die
  above its total. Edit the turn to change a die, and the total is
  worked out again.
- Interpret and Write, the skills still being tuned, each have a switch
  under Experimental in Settings › Skills, and are off until it's on.
  Until then, `/interpret` and `/write` aren't in the list.
- The model's document search finds `k = 60` when asked for `k=60`,
  and when no document has every word asked for, it gets the ones that
  have all but one.
- A link copied into a document in another folder still goes to the
  same document.
- With the theme on System, inksprite follows the system's light and
  dark from the start, not only once Settings has been opened. The
  installed app's title bar takes the page's colour.
- Text that Markdown would read back as something else is kept as
  written: an `&amp;`, an address in angle brackets, a line starting
  with `1)` or `+`, and bold or italic that ends in a space.
- This release moves your data to a new version of its database. Once
  a browser or the desktop app has opened it, an earlier release can't
  open that data, so there's no going back to one.

## v0.1.0-dev.18

Spelling and grammar in the editor, focus mode, a switch for the AI, a
library of character cards, and Export as a tree.

- The editor checks spelling and grammar as you write, the same in
  every browser and the desktop app: misspellings are underlined in
  red, grammar in blue. Right-click a flagged word for its suggestions,
  or to add it to your dictionary or the project's. Nothing is
  corrected for you, and the names in the project's titles are known
  already. Settings › System › Spelling has the language (five kinds
  of English), grammar, and your dictionaries. Phones keep their
  keyboard's checker.
- The editor has a right-click menu of its own: Cut, Copy, Copy as
  Markdown, Paste, Paste without formatting, Paste from Markdown, the
  link and the comment, and Insert, with Table, Horizontal rule and
  Code block. In a table, rows and columns are added from its Table
  items; Tab and Enter only move between cells now.
- Focus mode shows the document alone, full screen where it can. Press
  Option-Command-F (Control-Alt-F on Windows and Linux), or the button
  at the end of the editor's tabs; the same key or Escape brings the
  rest back.
- The AI can be switched off, with Enable AI in Settings › System or
  from the welcome. The chat, narration and the AI's settings go, and
  come back as they were when it's switched on again.
- Character cards, the card library and the Roleplay profiles are now
  an extension, Roleplay, switched on in Settings › Extensions. It is
  on where they were already in use, and off in new installs. Switching
  it off hides them and deletes nothing.
- The card library keeps your character cards outside any project: a
  grid of portraits to search by name, creator or tag. Add cards as
  PNG or JSON, dropped on it, or from a link to a Chub page, a
  botbooru page (in the desktop app) or the card itself. A card can
  start a project of its own, opening on a chat with the character, or
  go into the open project; it lists the projects it went into, and
  downloads as the file it came in. Cards tagged nsfw or nsfl have
  their pictures blurred until you click the eye beside the search.
- Export is a tree of your projects, with their documents and chats,
  the character cards and the settings. Everything ticked is a whole
  backup, as before, and the settings alone a settings file. Anything
  else makes a file whose projects and cards Import adds beside yours,
  merging its settings. Import also takes a project's own export.
  Export and Import are under Settings › System › Data.
- An OpenRouter preset can ignore providers for its model, as well as
  name the ones allowed.
- inksprite is now free software under the GNU General Public License,
  version 3 or later, in place of the GNU Affero General Public
  License. Settings › About, the terms and the README say so.

## v0.1.0-dev.17

Scrivener projects, and a new example project in the docs.

- A Scrivener 3 project can be imported. Choose the `.scriv`, or a zip
  of it, under Projects › Import project, and it comes in as a new
  project with the binder as the outline, in the same order. Each text
  is a document, with its headings, lists, bold, italic and tables, and
  the PDFs and pictures in Research are files. A text's synopsis and
  notes come in as documents beside it. To bring one into the open
  project, choose it with Import › Files on a folder, or drop it there.
- Chat settings no longer have a Project context switch. A chat that
  can use the document tools tells the model about the project on every
  turn; one that can't sends only the documents you pinned.
- The docs' pictures show a new example project, a thief's story set in
  a walled city.

## v0.1.0-dev.16

Projects always in a folder in the desktop app, and a Projects menu atop
the outline.

- The desktop app keeps every project in its folder, and the switch for
  it is gone. Projects the app kept inside itself move into the folder
  the first time it opens, with a toast that shows how far they've got.
  Show in Finder (Show in Explorer, Show folder) is always beside Export
  and Import in Settings › System.
- Closing the desktop app just after typing no longer loses the last
  few words. The window waits for them to be saved.
- Projects, a menu at the top left of the outline, has Switch project,
  New project and Import project, and the open project's settings,
  export and delete. The plus at the top of the outline now starts a
  document, and Import beside it brings files into the project.
- An image in a reply is shown as a link to it. A page the model read
  could otherwise have it show an image whose address carries your
  words away, without a click.
- The app runs only its own scripts, in the browser and in the desktop
  app.
- Some MCP servers couldn't be signed in to on app.inksprite.io. They
  can now.

## v0.1.0-dev.15

Settings files, and Export and Import in one place.

- A settings file carries your setup without your projects: AI
  connections, presets, chat profiles, MCP servers, skills, web search,
  and the choices made in Settings. Use one to set up another browser
  or the desktop app, or to share your setup.
- Export backup and Import backup in Settings › System are now Export
  and Import. Export asks what to save: Everything, as a backup did, or
  Settings, with a list to untick from. Keys stay out unless you
  include them. Import knows which kind of file it was given.
- Importing a settings file says what it adds and changes, and asks
  before going on. Nothing you have is removed, and a key the file
  left out keeps yours, unless the file moves that connection or
  server to another address.
- In the desktop app, a settings file copied to
  inksprite-settings.json in the app's data folder is imported as the
  app opens. Each time, only what the file changed since is imported,
  so a script can set up the app for a team while each person's own
  changes stay.
- The welcome has no AI tab once the AI is set up.
- Connecting an MCP server shows its name and how many tools it has,
  and opens to list them. Keep it takes Connect's place.

## v0.1.0-dev.14

Chat changes kept in the chat, roleplay settings of their own, links
between documents, Word imports, and a page for every feature.

- A change to a chat's settings stays in that chat, the system prompt
  and a skill's wording included. Save to profile, beside the
  profile's name, appears while the chat differs from its profile.
  Saving to a built-in profile makes a copy, such as "Default -
  Custom", and chats that would have started on the built-in start on
  the copy. New profile copies the chat's settings, and Reset to
  profile puts the chat back.
- Settings › System has a Chats group: the profile new chats start on,
  the profile character cards start on, and the NSFW switch.
- A roleplay chat's settings have a Roleplay section: the names
  {{user}} and {{char}} become, and a card's system prompt and
  post-history instructions. They're sent after the chat's own prompt
  and note, so a card no longer replaces the profile's rules of play,
  and no longer makes a profile named after itself.
- Documents can link to each other with ordinary Markdown links, as
  files in a folder do. A link opens its document in a tab, and the
  model links documents in what it writes.
- The model can rename and move documents and folders, into folders
  that already exist. Rewind puts them back. When it rewrites a whole
  document, the writer's comments on passages it kept stay on them.
  Rewind also removes a folder a turn made.
- A Word (.docx) file imports as a document you edit, from disk or
  from Google Drive. An imported web page opens as its article.
- The code viewer has Find.
- A command's turn keeps its Ask again, Edit and Delete buttons.
  Regenerating an earlier reply, or sending an earlier turn again,
  asks first when later turns would go.
- A backup carries the settings kept in the browser, such as the
  theme and the default preset, and restoring one names the keys it
  left out.
- Names with numbers sort by value: Chapter 2 before Chapter 10. A
  folder switched from hand-made order to names and back gets its
  order back.
- Inline code is on Command-E (Ctrl-E).
- Chat previews show plain words, and a chat whose first turn was a
  command is named after its answer.
- The skill form asks who can call a skill in one choice, and has one
  argument description.
- A Kokoro voice can still be a mix; other speech models offer a list
  of their own voices.
- In the desktop app, switching on Keep projects in a folder moves the
  projects with the app open, with a progress bar.
- Import messages, backup hints and delete confirmations are shorter
  and plainer. Refreshing a GitHub repository is offered only in the
  desktop app, where it works.
- The docs site has a research guide, a page on AI providers, and a
  page for each feature.

## v0.1.0-dev.13

Claude, OpenAI and local servers built in, narration through them, and
three guides.

- Anthropic, OpenAI, LM Studio, Ollama, llama.cpp, vLLM and KoboldCpp
  are built in beside OpenRouter, each local server at the address it
  listens on unless told otherwise, so connecting one is choosing it
  and a model. A hosted service needs only its key. Claude is spoken to
  through Anthropic's own API, its thinking shown and handed back on
  later rounds, and its prompts cached.
- The generation settings show only what the connection and model
  take, and only those are sent; a stored choice a model can't take is
  sent as the nearest it can. The reasoning effort menu gains Minimal,
  Extra high and Max for the models that have them. Max tokens and
  Tool rounds say Unlimited at 0.
- A server is asked for its models on Connect and Refresh, not as its
  address is typed. A chat on a service with no key says where to add
  it.
- Narration speaks through the AI connections: Kokoro is built in, and
  OpenRouter and OpenAI speak too. A project picks its connection and
  speech model at the top of the narration panel's Voices, and
  Settings › Narration is gone. In the desktop app, a project kept in
  a folder keeps its audio there.
- The narration panel has a player of its own and lists its segments
  in a Segments section, with Generate, Generate a sample and
  Regenerate all as buttons. Filters take regular expressions for what
  to leave unread, such as page numbers and reference marks.
  Pronunciation has a Preview, and the panel shows whole with no
  document open. A current Kokoro-FastAPI's voices are listed again.
- A turn's buttons are in a row under it, on the right, with a reply's
  other answers beside Regenerate. Sending the writer's turn again
  keeps the reply as another answer.
- A chat's system prompt and author's note open in a tab of the
  editor, from their fields in the chat's settings.
- Interpret and Write are in an Experimental group, off on every
  built-in profile and on existing chats and profiles; switched on,
  the model can call Write. Roleplay profiles start with the document
  tools on, so a card's lorebook is looked up rather than carried
  whole. Two dice rolls in one round both roll.
- The welcome is laid out as the settings are, with the AI settings
  and the Terms of Service, which are agreed to beside Start writing.
  About has the copyright, and the version on every build.
- The Jobs button shows only while there are jobs, and an empty
  folder no longer says "Empty".
- The docs site has guides to getting started, narration, and
  roleplay with a character card.

## v0.1.0-dev.12

Less text across the app, and the open chat marked in the chat list.

- The app says less. Notes that repeated their control, or explained how
  the app works inside, are gone. Welcome, the provider setup, the
  sign-in pages, confirmations and errors are shorter, and an error
  that a setting can fix names the place in Settings. Labels are in
  sentence case.
- A chat's settings have an Edit voices link, which opens the Narration
  list where the voices are made.
- The open chat is shaded in the chat list, as the open document is in
  the outline, and is easy to read in dark mode as well.
- An MCP server that can't be reached is said to maybe refuse web pages
  (CORS) only in the browser. The desktop app has no such limit.
- Pronunciation hints show two example lines in place of a note on the
  format.

## v0.1.0-dev.11

Projects kept in a folder in the desktop app, and a Connect button for
each connection.

- The desktop app can keep its projects in a folder: Settings › System
  › Data › Keep projects in a folder, off until switched on. On, the
  app opens again with each project a folder of markdown files in its
  data folder, the project's chats with it, and Show in Finder (Show in
  Explorer on Windows) beside the backup buttons opens it. A file
  changed while the app was closed is read when it opens again.
  Switched off, the projects are copied back into the app as they are
  then, and the folder's files stay where they are. Settings, profiles
  and connections stay in the app either way. It is new: export a
  backup before switching it on.
- Each copy of the app keeps its own place in each project: the open
  tabs, the document shown and the panel layout. A project's export no
  longer carries them.
- The provider dialog has a Connect button under the key, and Connect
  to OpenRouter is now Connect with OAuth. A web search service is
  checked with Connect, or Enter in its key; Kagi's key is tried with
  one search, and a key a service refuses is said to be refused.
  Narration's test button is Connect as well.

## v0.1.0-dev.10

Web search, comments on passages, and a card's macros filled in per chat.

- The model can search the web and read pages, through Exa or Kagi, or
  Brave in the desktop app, set up under Settings › Connections. A chat
  searches when its profile is listed there or its own switch is on, so
  a Roleplay or Blank chat never finds itself searching. A page the
  model read can be saved to the project whole. The service's key, like
  an MCP server's, is left out of a backup unless the writer includes
  it.
- Every call a turn made, to any tool, goes back with the conversation,
  with its result, until a summary stands in for it. Before, only
  document calls and skill loads did, and dice and oracle rolls for
  three turns. A call to a tool the chat no longer offers is answered
  rather than run.
- Comments on a passage: select text and press Comment, or
  Mod-Shift-M, and write under the line. A comment is kept in the
  markdown as CriticMarkup with an id, so it follows its passage through
  edits. The Comments tab lists the project's comments; the model finds
  them with list_comments and settles them with resolve_comment, and an
  edit that changes a commented passage's words resolves its comment.
  On a phone the comment opens in a bar at the bottom of the screen.
- A character card imports as documents that say {{char}} and {{user}}.
  A chat on a card asks the writer's name and reads the documents with
  both filled in, and what its model writes is written as it wrote it.
- Find and replace has Match case and Whole words, keeps capitals on
  replace, and says how many Replace all replaced. Quotes curl, and
  dashes and ellipses are made, as the writer types, except in code.
  Mod-/ lists the editor's keys. A text document can be downloaded as
  markdown or duplicated beside itself, and plain text is one switch,
  "Edit in plain text editor".
- In a browser, the welcome dialog says the work is kept in the browser
  and points to backups. Safari is told that it clears a site's data
  after a week away, and on an iPhone or iPad is offered the Home
  Screen. The page asks the browser to keep its data, and the desktop
  app grants it.
- A folder of code, imported or dropped, is offered as a repository
  instead, and documents can't be dragged into a repository.
- A failed reply says why, with a Retry. An unsent message, and a new
  chat's pins and settings, survive a reload. A chat is named with its
  first reply, a fork sorts to the top of the list, and a summary that
  fails or is stopped keeps what it had written.
- A document dropped on a folder's row goes into the folder. Folders
  sorted by name list their folders first. A project whose name is
  taken is numbered, from (2). Panel widths are kept from one session
  to the next.
- On a phone, the bar keeps Write, Outline and Chat, with the rest in a
  menu.
- The Director skill is set aside for now. A new install's preset is
  named Default. About shows the version a desktop build was made from.
- Controls are named for screen readers and reached by keyboard,
  labels are in sentence case, and notes that explained how the app
  works are gone.

## Earlier releases

Up to v0.1.0-dev.9, each release's changes are in the message of its
commit, in the [history](https://github.com/inksprite-io/inksprite/commits/main).
