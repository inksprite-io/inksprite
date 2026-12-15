# inksprite API Documentation

## Overview

inksprite is a co-writing tool for creating fiction with AI assistance. This documentation covers the frontend application's architecture, state management, services, and utilities.

## Module Documentation

### 📦 [Stores](./stores.md)

State management layer using Pinia stores. Handles all data persistence with IndexedDB including stories, their document trees, and chats.

### 🎨 [Composables](./composables.md)

Vue 3 composables for reusable application logic:

- AI: a chat turn, the AI preset, the chat profiles a chat runs under, summaries
- Cards: a character card looked at and then written, and a chat started on one
- Data: a story's document tree, chat sessions, whole-database backup, project export and import
- Narration: a project read aloud, its voices, and a document's speakers; a chat message read then and there
- UI: the editor, toasts, screen size

### 🛠️ [Utils](./utils.md)

Utility functions and helpers:

- Markdown rendering
- Word counting and text formatting
- Backup file building and validation
- LocalStorage and sessionStorage wrappers
- Folding a chat's messages into turns

### ✍️ [Editor](./editor.md)

The document model:

- The closed schema a document can hold, and the extensions the editor runs on
- Markdown as the file format: `parseMarkdown` and `serializeMarkdown`
- GFM tables: made by typing a header row, edited from the keyboard and a menu
- Find in a document, and a search across the project that counts its matches the same way

### 🔊 [TTS](./tts.md)

A document read aloud by a speech server, in the project's voices:

- Blocks to be spoken, a paragraph each, and who speaks each, as an overlay that survives edits
- Each block signed by what is said and in whose voice, so audio is kept a piece at a time
- Pronunciation hints, voice colours, the speech client, and WAV clips joined into one track

### 🤖 [AI](./ai.md)

Everything a request is made of, and the skills it can be handed to:

- The messages a turn sends, the request a provider sees, and the settings it is sampled with
- Every word a model is sent, in Markdown files: the profiles' prompts, the jobs', each tool's description, and what a connected app is told
- The chat profiles a chat runs under, and the skills a turn hands work to, each a SKILL.md, with a built-in profile's wording of one beside it
- The tools the model can reach, a file each by group, the registry it finds them in, and the commands the writer types

### 🃏 [Cards](./cards.md)

Character cards and lorebooks, read into the project as documents:

- The card hidden in a PNG's text chunks, and the JSON a card or a book arrives as
- V1, V2, V3 and SillyTavern's own World Info export flattened to one shape
- That shape written into the tree: a folder of documents, with the card kept whole in a hidden sidecar
- The writer's card library: a card described for browsing, searched by name and tag, and a thumbnail of its picture

### 🧩 [Extensions](./extensions.md)

Parts of the app not every writer wants, switched on in Settings › Extensions:

- Roleplay: character cards, the card library and the roleplay profiles
- Each decided once, from whether what it holds is already in use

### 📎 [Files](./files.md)

Files that are not prose — PDFs, images, anything — brought into the project as documents:

- A PDF's text read out page by page with pdf.js, on demand, so a paper is a document the model can read, search and pin
- A file looked at before it is written: its media type, its size, and what text is in it
- The document written into the tree, with its bytes kept in a table of their own

### 💻 [Source](./source.md)

A codebase in a project, to write about rather than edit:

- A repository from a folder in either build, or from GitHub in the desktop app, read as one archive
- What comes in: never version control, packages or secrets; not by default build output, lock files or minified code; and the codebase's own `.gitignore` files
- Each file a read-only document titled by its filename, its text the file, refreshed in place by path so a chat that read one hears it changed
- Shown with CodeMirror, and read and searched by the model by line

### ☁️ [Drive](./drive.md)

Files picked in the writer's Google Drive, brought into a folder of the project:

- Google's sign-in with its picker and `drive.file`, so only what the writer picks is reachable: a popup in a browser, the system browser in the desktop app, and nothing of Google's loaded in the page
- A Doc read through the Docs API by a converter of our own, its pictures the document's own; a Sheet exported as CSV, Slides as a PDF, a Drawing as a PNG, and anything else downloaded as it is, then imported as from disk
- A Doc's document linked to it, and synced with it: merged three ways against the Doc as the two last agreed, written into the Doc in place, and the Doc's changes brought back as edits
- Offered only when the build names a Google client for where it runs

### 🔄 [Sync](./cloud.md)

The writer's projects kept in step across their devices, through a server of ours that can't read them:

- Every project a collection of records, encrypted on the device under its own key, the keys made from the writer's passphrase and never sent
- Each write waiting in an outbox, sent against the revision it was based on, and what other devices wrote pulled from the last revision read
- A row both devices changed merged three ways, a document's text line by line and word by word, and what clashes kept as a conflict copy
- Files' bytes in parts, and the server a program of its own

### 🖋️ [Scrivener](./scrivener.md)

A Scrivener 3 project brought in whole, as a new project or as a folder of one:

- From a zip, or a `.scriv` folder dropped or chosen, read and checked before anything is written
- The binder as the tree, every folder in the binder's order, the Trash left out
- Each text's RTF read for what markdown holds: headings from Scrivener's styles, lists, bold, italic and tables
- Synopses and notes as documents of their own, and the files in Research as file documents

### 🔌 [MCP](./mcp.md)

Tools from MCP servers the writer connects, offered to the model in their chats:

- The connection, from the page: the SDK loaded on first use, one connection per server, and plainly said why one failed
- Which chats use which server, opted into per profile or per chat, and which calls wait for the writer to allow them
- Signing in to a server that wants it, with OAuth and PKCE in a tab of its own, kept in the browser and out of backups
- What a server's tools are called to the model, and servers from a pasted `mcpServers` block

### 🌐 [Web](./web.md)

The web, for the model, through a search service the writer connects:

- Exa and Kagi through their hosted MCP servers, which answer a page, and Brave on desktop; each one's answers taken apart into one shape
- A page read straight from its site and made markdown, on desktop, for Brave, which has no reader
- Which service can search, and which chats search, opted into per profile or per chat
- A refusal said for the writer, and pages kept for the session so a long one is read on from

### 🔤 [Spelling](./spelling.md)

The editor's spelling and grammar, checked by Harper on the writer's machine:

- Harper in a worker of the app's own, told the dialect and the words the writer and the project know
- What it finds cached by paragraph text, and only what is near the screen checked
- English in five dialects; another language, or a phone, keeps the browser's checker

### 🗄️ [Storage](./storage.md)

Where the app's rows are kept, and the only module that reads and writes the database:

- A project's tables read the ways the app reads them: a project's tree, a chat's messages, a file's bytes
- The app's own tables (connections, presets, profiles, skills, MCP servers, web search, jobs, where each project was left) read and written as tables
- Dexie throughout on the web; in the desktop app, projects are kept in a folder on disk and the app's own tables in Dexie
- A project as a folder: where each document goes, its file and frontmatter, and the moves and writes from one layout to the next

### 🖥️ [Platform](./platform.md)

What differs between the app in a browser and the app in its desktop window (Electron, in `electron/`):

- Requests to servers: the page's own in a browser, made from the native side in the desktop app, where no server refuses them for their origin
- Terminals, in the desktop app: a shell made in a project, listed and ended by the page, and typed into only from a frame of another origin (`electron/terminal/`) that the page can't reach into

### 🔌 [Apps](./apps.md)

Other apps on the same computer working in the writer's projects, a coding agent first, in the desktop app, which serves them over MCP:

- MCP's requests answered in a window, as far as tools go: a chat's document tools, with a project named on each, or only those that read
- Several edits in a call, a revision on every read and write, and what has changed in a document since the app last had it
- A document or a folder handed over as files by a link the app's own shell fetches, each text stamped with its document

### 🧩 [Components](./components.md)

Vue components for the application UI:

- Common shared components
- Home page and dashboard
- Writer interface and editor
- Icon system

### 🚦 [Router](./router.md)

Vue Router configuration:

- Application routes
- Navigation patterns

### 📝 [Types](./types.md)

Type definitions and JSDoc typedefs:

- Data model types
- Composable interfaces
- Service type definitions

## Quick Start

```javascript
// Import from module indexes for convenience
import { useStoriesStore, useDocumentsStore } from '@/stores'
import { useDocuments, useToast } from '@/composables'
import { renderMarkdown } from '@/utils'

// A story's tree, shaped for the UI
const documents = useDocuments(storyId)
await documents.init()
const chapters = documents.childrenOf(`manuscript_${storyId}`)
documents.setContent(chapters[0].id, '# Chapter One')

const toast = useToast()
```

## Architecture

```
Frontend (Vue 3 + Vite)
├── Components (Vue SFC)
│   ├── Common - Shared UI components
│   ├── Home - Dashboard and story list
│   └── Writer - Editor and writing tools
├── Stores (Pinia + IndexedDB)
│   ├── Stories, Documents
│   ├── Chats, Messages
│   └── AI presets, chat profiles
├── Composables (Composition API)
│   ├── AI: useAIChat, useAIConfig, useProfiles, useExplore
│   ├── Cards: useCardImport, useCardChat
│   ├── Import: useBulkImport, useRepositoryImport, useDriveImport, useDriveSync
│   ├── Data: useDocuments, useChats, useBackup, useNarration, useSpeech
│   └── UI: useEditor, useToast
├── TTS (src/tts)
│   ├── script - Blocks to be spoken, and the speakers overlay
│   ├── reading - What each block is asked for, its signature, and what a run reads
│   ├── hints - Pronunciation hints
│   ├── voices - The project's voices, their colours, and the default
│   ├── highlight - Where each speaker's lines are, for the editor to colour
│   ├── client - The speech server, in the OpenAI shape
│   ├── wav - Clips joined into one track
│   └── player - Audio handed to the page to play
├── AI (src/ai)
│   ├── context - Builds the messages a request is made of
│   ├── wire - The request, as a provider should see it
│   ├── prompts - Every word a model is sent, as Markdown, and text.js, which reads it
│   │   ├── profiles - Each built-in profile's system prompt, and a roleplay chat's author's note
│   │   ├── jobs - What a job asks a model: Convert, a PDF's headings, explore, a chat's title
│   │   ├── tools - Each tool's description and its parameters', a file per tool by group
│   │   └── apps - What a connected app is told, and its tools worded for it
│   ├── profiles - How a chat is run: its prompt, tools, and its wording for each skill
│   ├── tools - What the model can do, a file per tool, and the registry it is found in
│   │   ├── documents, comments - The project's documents and their comments
│   │   ├── web, python, rpg, skills - The other groups: the web, run_python, the dice and draws, use_skill
│   │   └── defined - A tool's definition, from its code's parameters and its prompt file
│   └── skills - The registry of skills, each a SKILL.md and its code, and the format they are read from
│       └── overrides - A built-in profile's wording of a skill, a copy of its SKILL.md beside it
├── MCP (src/mcp)
│   ├── client - The connection to a server, from the page
│   ├── auth - Signing in to a server, the way the spec has it
│   ├── servers - The connected servers, which chats use them, which calls ask first
│   ├── names - What a server's tools are called to the model
│   └── config - Servers from a pasted mcpServers block
├── Web (src/web)
│   ├── services - The search services, and what each needs
│   ├── exa, kagi, brave - Each service's search, and its page read where it has one
│   ├── direct - A page read from its site and made markdown, on desktop
│   ├── answers - The shape the tools answer in, and a refusal said for the writer
│   ├── config - Which service can search, and which chats search
│   └── pages - Pages read lately, kept for the session
├── Storage (src/storage)
│   ├── dexie - Every table, in IndexedDB
│   ├── layout - Where a project's documents go in a folder, and reading one back
│   ├── documents - A document as its file, and back
│   ├── names - Filenames from titles
│   ├── frontmatter - YAML at the top of a markdown file
│   ├── plan - The moves, trashes and writes from one layout to the next
│   ├── chats - A chat's row and its messages as JSONL
│   ├── library - Storage in the desktop app's projects folder
│   └── open - Which storage the app opens with, and the projects moved in
├── Platform (src/platform)
│   ├── fetch - Requests to servers, from the page or from the desktop app's native side
│   ├── library - The desktop app's projects folder, and its files
│   └── terminal - The desktop app's terminals, and what passes between the page and a terminal's frame
├── Apps (src/apps)
│   ├── protocol - MCP's requests answered, as far as tools go
│   ├── tools - The tools an app is offered, and a call to one run
│   ├── projects - The projects ticked for an app, and a call run in one of them
│   ├── writes - Several edits in a call, and how the text was stored
│   ├── revisions - What an app has of a document, and what has changed since
│   └── exports - A document or a folder made ready as files to fetch
├── Source (src/source)
│   ├── rules - What of a codebase comes in, and what is left out
│   ├── gather - Its files listed, sorted by the rules, read, and capped
│   ├── github - A repository downloaded as one archive
│   └── write - The repository written into the tree, and refreshed by path
├── Sync (src/cloud)
│   ├── crypto - The keys, and what is sealed and hashed with them
│   ├── account - Making an account and signing a device in
│   ├── api - The server, as the device asks it
│   ├── merge - One row as two devices changed it, merged against the base
│   ├── engine - The rounds: the outbox sent, what others wrote brought in
│   └── local - The app as the engine reaches it
├── Drive (src/drive)
│   ├── config - The build's Google client, and whether the import is offered
│   ├── signIn - Google's sign-in, with its picker or plainly, in a popup or the system browser
│   ├── session - The sign-in a sync works with, kept between syncs
│   ├── api - Asking Google with the token: a Doc read, edits written against a revision
│   ├── fetch - A picked file looked up and fetched as a File: converted, exported or downloaded
│   ├── convert - A Doc's structure read into a document, with where each part is in the Doc
│   ├── write - A document written back to its Doc as the Docs API's requests
│   ├── apply - Those requests applied as Docs applies them
│   ├── merge - A document and its Doc merged three ways against the base
│   ├── sync - A linked document and its Doc made one
│   ├── export - What Google's markdown export gets wrong, put right
│   └── errors - What stops an import or a sync, said for the writer
├── Scrivener (src/scrivener)
│   ├── package - A project's files by their path inside it, from a folder or a zip
│   ├── binder - The binder read from the .scrivx, without the Trash, and the styles' names
│   ├── rtf - A text's RTF read into paragraphs and tables
│   ├── markdown - Those written as markdown, through the editor's schema and serializer
│   └── project - A project opened, then written into the tree
├── Cards (src/cards)
│   ├── png - The character card hidden in a PNG's text chunks
│   ├── card - A card or a lorebook as one shape, whatever version it arrived as
│   ├── write - That shape, written into the project as documents
│   ├── library - A card as the library keeps it: described, searched, found by tag
│   └── thumbnail - A small copy of a card's picture, for the library's grid
├── Extensions (src/extensions)
│   └── index - The extensions there are, and each decided once from what is in use
├── Utils (Pure Functions)
│   ├── Text: formatters, markdown, wordCount, storyParser
│   ├── Data: backup, routeHelpers
│   └── Storage: localStorage wrapper
├── Router (Vue Router)
│   └── Application routes
├── Types (JSDoc Typedefs)
│   └── Type definitions
└── Scripts (Node, run through vite-node)
    ├── chat-harness - Runs a turn against a real endpoint, from the terminal
    └── prompts - Every tool as the model sees it, from the prompt files (npm run prompts)
```

## Type Checking

The codebase uses JSDoc annotations for type safety without TypeScript:

```bash
npm run typecheck  # Check all JavaScript with JSDoc types
```

## Generating Documentation

```bash
npm run docs       # Generate all module docs
```

Individual modules can be regenerated:

```bash
npm run docs:stores
npm run docs:composables
npm run docs:utils
npm run docs:tts
npm run docs:components
npm run docs:router
npm run docs:types
```
