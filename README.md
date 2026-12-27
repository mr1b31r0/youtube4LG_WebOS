# YouTube Player for old LG webOS TVs

A standalone, minimal YouTube player for LG TVs whose stock YouTube app freezes on long videos. Work in progress.

The app runs entirely on the TV, with no helper device. It asks YouTube for the video's H.264 and AAC streams and feeds them to the TV's video element in small pieces, keeping only about a minute buffered so multi-hour videos do not fill the TV's memory.

- Search YouTube from the TV, for everything, live streams only or playlists only
- Live streams
- YouTube playlists: open, play through, shuffle, or save a copy to the TV
- Your own playlists stored on the TV: create, rename, delete, add, reorder, remove
- Playlists play through automatically, with shuffle and previous / next
- Search history with your top 10 and most recent searches
- H.264 up to 1080p, seeking, progress bar

## Install

### Option 1: Homebrew Channel (recommended)

You need [Homebrew Channel](https://www.webosbrew.org/) on the TV. If you do not have it yet, follow the instructions on that site for your TV model and webOS version first.

1. Open **Homebrew Channel** on the TV.
2. Open its **Settings** (the gear icon).
3. Choose **Add repository** and enter this address exactly:

   ```
   https://raw.githubusercontent.com/mr1b31r0/youtube4LG_WebOS/main/repo.json
   ```

4. Go back to the app list. **YouTube Player (Rust)** now appears; select it and press **Install**.
5. Start it from the TV's home launcher.

To update later, open the app's page in Homebrew Channel and press **Update**. If the new version does not show, leave Homebrew Channel and open it again so it reloads the repository.

### Option 2: Developer Mode and a computer

Use this if you do not have Homebrew Channel.

1. Install LG's **Developer Mode** app on the TV from the LG Content Store, sign in with an LG developer account, switch Dev Mode on and turn on **Key Server**.
2. On a computer on the same network, install LG's command line tools (needs Node.js):

   ```bash
   npm install -g @webos-tools/cli
   ```

3. Register the TV, using the IP address and passphrase shown in the Developer Mode app:

   ```bash
   ares-setup-device
   ares-novacom --device <name> --getkey
   ```

4. Download the `.ipk` file from the [`dist/`](dist) folder of this repository and install it:

   ```bash
   ares-install --device <name> youtube.webos.rust_<version>_all.ipk
   ```

Apps installed this way are removed when the Developer Mode session expires, so Homebrew Channel is the better route for everyday use.

### Uninstall

Remove it like any other TV app (hold OK on its launcher icon and choose delete), or from its page in Homebrew Channel. Uninstalling also deletes the playlists stored on the TV.

## Use

The screen has a menu on the left (Search and your playlists) and a list on the right.

| Where | Key | What it does |
| --- | --- | --- |
| Lists | Up / down | Move |
| Lists | OK | Play the video, or run the highlighted action |
| Lists | Right | Open the options for the highlighted video |
| Lists | Left or Back | Go to the left menu |
| Playback | OK | Pause / resume |
| Playback | Left / right | Skip 10 seconds |
| Playback | Rewind / forward | Skip 1 minute |
| Playback | Up / down | Previous / next video in the playlist |
| Playback | Back or Stop | Stop and return to the list |

**Search:** move up to the search box and type. Results appear about a second after you stop typing; press down to move into them.

After a search, the first row of the results says what is shown ("everything", "live streams only" or "playlists only"); press OK on it to change.

**Live streams:** marked LIVE in the list. They play a few seconds behind the broadcast and can be paused, but not skipped forwards or backwards.

**YouTube playlists:** marked "Playlist" in the results. OK opens one; from there you can play all of it, shuffle it, or choose "Save to my playlists" to keep a copy on the TV. Back returns to the results. Up to 300 videos of a playlist are loaded.

**Search history:** a search is remembered once you play or add something from its results. "Search history" in the left menu shows your top 10 and your most recent searches; OK runs one again, Right lets you remove it. The history is stored on the TV only.

**Your playlists:** on a search result press Right and choose a playlist, or "Add to a new playlist". Open a playlist from the left menu to play all of it, shuffle it, rename or delete it. Press Right on a video in a playlist to move it up or down or remove it. Playing from a playlist continues automatically to the end.

The Magic Remote pointer also works: point and click.

Before the first search the list shows the videos of the [NoHatHacker YouTube channel](https://www.youtube.com/@nohathacker) ([nohathacker.com](https://www.nohathacker.com)). **About** in the left menu explains why this app exists.

## Layout

- `tv-app/yt.js`: YouTube requests (search, stream lookup), sent through a hidden youtube.com frame.
- `tv-app/stream.js`: the player (Media Source Extensions, H.264 up to 1080p; byte ranges for recorded videos, numbered segments for live).
- `tv-app/app.js`: the interface, playlists and remote-control handling. Plain ES5, because webOS 2.x runs a Chrome 38 era engine.
- `build-ipk.sh`: packages `tv-app/` and regenerates `repo.json` with the matching hash.
- `src/`: an earlier PC-side Rust backend that did the stream lookup with yt-dlp. The TV app no longer uses it.

## Build

Needs Node.js and `jq`.

```bash
./build-ipk.sh
```

This writes the package to `dist/` and updates `repo.json`. Commit and push both so Homebrew Channel sees the new version.

## Status

Developed against a 65UF850V (webOS 2.2.0), where search and playback work. No sign-in or subscriptions. The app depends on YouTube's private API, which can change without notice.

## Credits

All code in this repository is original. Two ideas came from studying other people's work, and they deserve the credit:

- [Bolli YouTube](https://github.com/aktiwers/bolli-youtube): showed that the stream lookup can be done on the TV itself, and that requests sent through a hidden youtube.com frame avoid the `file://` origin being refused.
- [webOS Homebrew](https://www.webosbrew.org/): Homebrew Channel and its repository format make installing this possible.

Packages are built with LG's `ares-package`. This project is not affiliated with YouTube, Google or LG.

## License

MIT
