# Praise Songs with Subs

A web app for worship, in two modes:

- **Lyric video** – turns a song (audio/video file or YouTube video) plus its lyrics
  into a distraction-free sing-along video: calm moving background, one line at a
  time, and the next line appears **1–2 seconds ahead** so everyone can sing along.
- **Live slides** – shows lyrics on the projector during the service, like
  ProPresenter: the operator clicks (or uses a clicker) from slide to slide and
  sees the current and the next slide.

Everything runs in the browser; songs and settings stay on the device. It works
offline once opened and can be installed as an app (Mac, Windows, Linux).

Live at **https://back2church.github.io/praise-songs-with-subs/**

## How it works

The steps open one at a time. On a phone, buttons replace the keys for tapping.

1. **Song** – choose an audio or video file (MP3, M4A, WAV, MP4, …).
2. **Lyrics** – paste the text (one line per screen) or load a
   `.txt`, `.lrc`, `.srt` or `.vtt` file. Timestamps are used if present.
3. **Timing** – three ways:
   - *Tap along*: play the song and press <kbd>Space</kbd> when each line starts
     (<kbd>B</kbd> = empty screen for instrumentals, <kbd>S</kbd> = skip a line that
     is not sung, <kbd>⌫</kbd> = step back, <kbd>Esc</kbd> = stop). If the song
     repeats a chorus or bridge that the text has only once, press its number
     (<kbd>1</kbd>–<kbd>9</kbd>) or click its button to insert it before the next line.
   - *Auto-sync (AI)*: Whisper speech recognition runs in the browser and matches
     your lyrics to the recording. Without lyrics it writes them from what it hears
     (proofread!). The model is downloaded once and cached.
   - *Fix by hand*: pause where a line should start and click ⏱ on it, or type its
     time. With "Changing a time moves all following lines too" (on by default) all
     later lines keep their spacing, so one correction fixes the rest of the song.
     "Shift all" moves every line by ±0.1 / ±0.5 s.
4. **Look** – lead time (0–3 s, default 1.5 s), background (animated, very calm,
   plain colour such as black, or your own image / video), colour set or two colours
   of your own, text colour, font (12 free fonts built in), ALL CAPS, size and
   position (upper third, centre, lower third).
   **Fill the screen** makes each line as big as fits. **Behind the text** adds a glow or a
   rounded box around the line being sung and its translation; the slider lets the glow
   reach further out, or gives the box more space inside. **Upcoming line** sets how early the
   next line appears, its visibility, size and colour.
   Save any look as a named **template** (kept in this browser) and re-apply it later.
5. **Full screen** (below the picture) to present, or **Save as a file**: export a video file
   (MP4 where the browser supports it, otherwise WebM; recorded in real time).
   Timing can be saved as `.lrc` (reload it later) or as `.srt` subtitles.

### Repeated sections

Lyric sheets usually print the chorus once. Two ways to get the repeats:

- **Labels in the text.** A label line (`Chorus`, `[Chorus]`, `Verse 2:`, `Bridge`,
  `Refrain`, `Strophe 1`, or anything in `[brackets]`) names the lines below it and is
  not shown. The same label again, with nothing under it, repeats that section.
  `x2` / `(2x)` after a label or at the end of a line repeats it.

  ```
  Verse 1
  Holy, holy, holy
  LORD GOD Almighty

  Chorus
  Worthy is the Lamb x2

  Verse 2
  …

  Chorus x2
  ```

- **Auto-sync** finds repeats by itself: when the singer returns to lines that the
  sheet lists only once, those lines are added again at the right time.

### Edit lyrics and translation

**Edit line by line** (under the lyrics) opens a panel with every line and its translation side
by side. A line that is sung several times is listed once and corrected everywhere. Changes show
in the picture as soon as you leave the field, the timing is kept, and the line being sung is
marked. Click the time to jump there.

### Spelling and capitals

**Correct spelling** (under the lyrics) lists every line that would change, in the
lyrics, the translation and the timed lines; untick what should stay. The timing is kept.

- Names of GOD in capitals: GOD, LORD, JESUS, CHRIST; GOTT, HERR, JESUS, CHRISTUS.
- Titles and pronouns for GOD with a capital: King, Saviour, Holy Spirit, You, He; Du, Dein, Er, Sein.
  Lines where such a word could also mean a person are marked *Please check*.
- German in Swiss spelling: ss instead of ß, « » instead of „ “.

These are fixed rules for words, not a grammar check. With your own AI server (see below) spelling
and grammar are proofread as well.

### Translations

Show a translation below each line, smaller and in its own colour (German under
English or the other way round):

- Open **Translation** under the lyrics and paste the translation with the same
  structure (one line per line, same section labels). It is matched line by line,
  shown at once and the timing is kept.
- Or click **Translate (AI draft)** (German → English or English → German). Without any
  setup, [Chrome's built-in translator](https://developer.chrome.com/docs/ai/translator-api) is used, or in other
  browsers an Opus-MT model (Apache-2.0, ~106 MB per direction, downloaded once). The lyrics
  are not uploaded. The result is a literal draft – correct it in the box, or use
  Google Gemini or your own AI server, see below.
- Or write it on the same line: `Öffne die Himmel // Open the heavens`.
- Or type it into a line's translation field in the list.

Colour, size and on/off are under Look (and saved in templates). `.lrc` files keep
the translation (`line // translation`); `.srt` puts it on a second line.

### Long lines

Long lines are wrapped into balanced rows that break between phrases (after a
comma, before "and", never right after "the"). Type `|` inside a line to force
a break at that spot.

### When lines are shown

A line is on screen for as long as it is sung – until the next line starts. The
lead time only controls how early the *next* line appears: below the current
line, smaller and dimmer, then it moves up when it is sung. After a break the
next line appears in the main position, slightly dimmed until it is sung.

A line followed by more than 15 s without lyrics leaves by itself after a few
seconds. For exact control add a **Break** (empty cue) where the line should
disappear.

## Live slides

1. Click **Live slides** at the top.
2. Paste or pick a song (**Songs** → library). Slides are made from the sections
   (Verse, Chorus …) in sung order, with the translation under each line.
   *Lines per slide* is under Look.
3. Choose or create a **set** and add the songs in order (*+ Add the song in the editor*
   or from the library). Arrows reorder, × removes.
4. **Open screen window** and put it on the projector (Chrome/Edge place it on the
   second screen by themselves after asking once). Double-click it or press **F**
   for full screen.
5. Click a slide to show it. Keys: **→ / Space / PageDown** next, **← / PageUp**
   back, **C** clear text (background stays), **B** or **.** black, **Home** first
   slide. Presentation clickers work, also when pressed on the screen window.
   At the end of a song **Next** continues with the next song of the set.

The operator view shows *On screen now* (red) and *Next*. *Show it small at
the bottom* (Look → Upcoming line) also gives the congregation a hint of the next line.

## Sets

A set is the list of songs for a date, for example next Sunday. *New set* starts with the
coming Sunday; change the date, give it a name, add songs and put them in order.

**Play set** plays the songs one after the other, also in full screen. **N** and **P** (or the
arrows) go to the next and previous song. Each song needs a YouTube link or a sound/video file;
songs without one are passed over and named at the end. The same set is used in *Live slides*.

## Song library

Songs (lyrics, translation, timing, YouTube link) are saved again automatically while you
edit. Search them by title, author or words.

**Where they are saved.** In Chrome and Edge on a computer the first *Save song* asks for a
folder. From then on each song is a file in that folder, and the sets are in `Song sets.json`.
Choose a folder in a cloud drive to use the same songs on another computer. After a restart the
browser may ask again for access to the folder; *Allow on every visit* stops that.

Safari, Firefox and phones cannot write to a folder. There the songs are only in the browser, and
deleting its website data deletes them: use *Export all* as a backup and to move them.

Sound and video files are kept in the browser of that computer, not in the folder.

**Versions.** Open a song, open *Versions, import and sharing* and click *New version* (e.g. *Acoustic*,
*Deutsch*). Versions are listed as `Title (version)`.

**Import** (several files at once):

| File | From |
| --- | --- |
| `.json` | this app (backup, or another computer); songs with the same id are replaced |
| `.txt`, `.cho`, `.pro` | CCLI SongSelect downloads, ChordPro, plain lyric sheets |
| `.xml` | [OpenLyrics](https://docs.openlyrics.org) (OpenLP, FreeShow and others) |

A song file never overwrites a song: the same title or CCLI number with other
words becomes a new version.

**Export** all songs (`.json`), or the open song as OpenLyrics or ChordPro.

**Sharing.** Tick *Free to share* for public-domain and own songs, then use
*Export songs that are free to share* and send the file. Others load it with *Import*.

**CCLI.** CCLI no longer accepts new partners for the SongSelect API, so the app
cannot connect to it directly: download the song in SongSelect and import the file.

## YouTube

Under **Song**, type a title to search on YouTube, or paste a link. The search opens on YouTube in
another tab: copy the link of the right video there and paste it. The video plays with the lyrics below
it and the app searches the lyrics automatically (see below). Time or fix lines with *Tap
along*, ⏱ or *Shift all*; present with *Full screen*.

The video stands at the top in the middle. **Video size** (below the picture; in full screen it
appears at the bottom while the mouse moves) makes it smaller or larger, and so does scrolling or
swiping on the lyrics, or **+** and **−**. **V** switches to the smallest size (200 × 200 px, the
least YouTube allows) and back. The lyrics use all the space below it, and *Text position* places
them there. YouTube does not allow hiding the video completely while it plays.

Limits (by YouTube's design and terms): nothing may cover the player, so the lyrics
are shown below it (a full-screen lyric video needs your own audio or video file), and a video
file cannot be exported. Subtitles (`.srt`) can be saved. Some owners do not allow their videos
to be embedded. The browser cannot listen to a YouTube video: *Auto-sync* asks for a sound file
of the same song and uses it only to find the times.

## Find lyrics online

*Find lyrics online* (under the lyrics) searches [LRCLIB](https://lrclib.net), a
free lyrics database where many songs come with timing. Results are ranked by
title, artist and length; with a YouTube video an exact match (timed, same length)
is applied automatically when the editor is empty. If the video has a longer intro
than the recording, use *Shift all*. Check the text, and your church licence (e.g.
CCLI) still applies.

### YouTube search in the app

With a free key of your own, the results are listed in the app and one click loads the video.
YouTube allows [100 searches a day](https://developers.google.com/youtube/data/determine_quota_cost) per project.

1. Open the [Google Cloud Console](https://console.cloud.google.com/), create a project and switch on
   *YouTube Data API v3* under *APIs & Services → Library*.
2. Under *Credentials* choose *Create credentials → API key*.
3. Restrict the key: *Websites* → `https://back2church.github.io/*`, and *API restrictions* → *YouTube Data API v3*.
4. Paste it in the app under *Song → YouTube account and search*. It stays in that browser.

## Better translations with Google Gemini

The models that run in the browser are small and translate line by line, so they are often too literal.
A large language model reads the whole song first. Choose *Settings: translation and AI* →
*Google Gemini*, paste a key from [Google AI Studio](https://aistudio.google.com/apikey) and press
*Test connection*. The lyrics are sent to Google. For apps offered to people in Switzerland, the EU and
the UK, Google [requires a key with billing](https://ai.google.dev/gemini-api/terms). The key stays in that browser.

## Use your own AI server

Translation and auto-sync work in the browser without any setup. For better
translations without sending lyrics to Google you can use your own AI, for example [Ollama](https://ollama.com) or
[LM Studio](https://lmstudio.ai) on a Mac mini at home – also from church.

**1. On the Mac mini (Ollama)**

```sh
ollama pull llama3.1:8b          # or any instruction model that fits the Mac's memory
launchctl setenv OLLAMA_ORIGINS "https://back2church.github.io"
launchctl setenv OLLAMA_HOST "0.0.0.0:11434"
```

Then quit and reopen the Ollama app (repeat the two `launchctl` lines after a
restart of the Mac). `OLLAMA_ORIGINS` lets this website talk to Ollama;
`OLLAMA_HOST` lets other devices reach it – note that this includes every device
in the home network, as Ollama itself has no password.

*LM Studio instead:* load a model, open the Developer tab, start the server and
switch on *Enable CORS* and *Serve on local network* (port 1234).

**2. Reach it securely from church: [Tailscale](https://tailscale.com)**

Install Tailscale on the Mac mini and on the church computer (same account), then
on the Mac mini:

```sh
tailscale serve --bg 11434      # LM Studio: 1234
```

If the Mac already serves something else with Tailscale, choose another port so that it is not
replaced: `tailscale serve --bg --https=8443 11434`.

It prints an address like `https://mac-mini.your-tailnet.ts.net`. Only devices in
your Tailscale network can open it, and it is https – which the browser requires,
because this page is https (plain `http://` addresses are blocked, except
`localhost` on the Mac mini itself).

**3. In the app:** *AI (optional)* → *Translation: Own AI server*, paste the
address, **Test connection**, pick the model. The *Translation style* text tells
the AI how to translate (reverent, singable, capitalised names and pronouns of GOD
– edit as you like).

The address of Ollama on the same computer (`http://localhost:11434`) is filled in already.
*Copy setup link* makes a link that fills in your address and model on another computer. Send it
privately. It never contains the API key, and it only works for devices that can reach your AI.

Auto-sync can also use a speech server with the OpenAI-compatible
`/v1/audio/transcriptions` API and word timestamps (e.g.
[Speaches](https://github.com/speaches-ai/speaches)); Ollama and LM Studio do not
offer speech recognition.

## Install as an app (Mac and others)

- **Safari on Mac** (macOS Sonoma or later): open the page → *File* → *Add to Dock*.
- **Chrome / Edge**: click **Install as app** in the app (or the install icon in the
  address bar).

The app then opens in its own window, has its own icon and works without internet
after the first visit (the AI models need internet the first time they are used).
For live slides, Chrome or Edge is best: they can place the screen window on the
projector by themselves.

## Run it

Needs [Node.js](https://nodejs.org) or Python installed, and a current Chrome or Edge
(Firefox works, Safari has limited export support). No build step.

- **Windows:** double-click `start.bat`
- **macOS:** double-click `start.command` (first time: right-click → Open)
- **Linux:** run `./start.sh`

This starts a local server and opens the app in your browser. Close the window to stop it.

Alternatively: `npm start` (then open http://localhost:8080) and `npm test`
for the unit tests (Node 20+). Don't open `index.html` directly from disk – the
speech worker needs `http://`.

## Online

After merging to `main`, a GitHub Actions workflow runs the tests and publishes the app with
GitHub Pages (`https://<owner>.github.io/praise-songs-with-subs/`). If the first deploy fails, enable
*Settings → Pages → Source: GitHub Actions* once. The published site is public.

## Design

| File | Role |
| --- | --- |
| `js/lyrics.js` | Cue model, LRC/SRT/VTT/plain parsing, export, lyrics-to-speech alignment |
| `js/backgrounds.js` | Procedural animated backgrounds (pure functions of time) |
| `js/slides.js` | Slides from sections, LRCLIB ranking, YouTube title cleaning |
| `js/live.js`, `js/slideview.js`, `output.html` | Live operator view and projector window (BroadcastChannel) |
| `js/library.js` | Song library, versions, search and sets (localStorage) |
| `js/sets.js` | Panel for planning sets |
| `js/folder.js` | Songs and sets as files in a folder of the computer |
| `js/files.js` | Keeps sound and video files in the browser (IndexedDB) |
| `js/setup.js` | Setup link for the own AI server |
| `js/songs.js` | Import and export of SongSelect, ChordPro and OpenLyrics files |
| `js/sheet.js` | Editing a lyric sheet line by line |
| `js/correct.js` | Rules for spelling and capitals |
| `js/ytsearch.js` | YouTube search with an own key |
| `js/chrometranslate.js` | Translator built into Chrome |
| `js/youtube.js` | YouTube player wrapped like a media element |
| `js/aiserver.js` | Own AI server (OpenAI-compatible API) |
| `sw.js`, `manifest.webmanifest` | Offline cache and app install |
| `js/wrap.js` | Balanced, phrase-aware line breaking |
| `js/renderer.js` | Draws one frame: background + lyrics shown `lead` seconds early |
| `js/transcribe-worker.js` | Whisper (transformers.js) in a web worker |
| `js/app.js` | UI, tap-sync, fullscreen, recording via `MediaRecorder` |

Preview, fullscreen and export all draw the same canvas, so the exported video
is exactly what you see.

## Fonts

Built in, self-hosted from `fonts/` (no font is loaded from another server): Inter,
Montserrat, Open Sans, Roboto, Poppins, Lato, Nunito, Source Sans 3, DM Sans, Raleway,
Lora and Merriweather – all under the SIL Open Font License, see `fonts/licenses/`.

## Copyright note

Most worship songs and lyrics are protected. Make sure your church licence
(e.g. CCLI, including a streaming licence for online use) covers how you show
or publish the videos. The subtitle field is meant for author / copyright / licence
number.
