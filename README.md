# YouTube Player for old LG webOS TVs

A minimal YouTube player for LG TVs whose stock YouTube app freezes on long videos. Work in progress.

The TV app does almost nothing: it hands an HLS stream to the TV's built-in video player, so there is no heavy JavaScript player running on the TV. Finding the stream is done by a small Rust backend on another machine on your network.

## How it works

```
phone / PC browser ──paste link──▶ Rust backend (your PC, port 8770) ──yt-dlp──▶ YouTube
                                        ▲
TV app polls for a queued video ────────┘
TV's native player fetches the H.264 HLS stream straight from YouTube
```

- `src/main.rs`: the backend. Runs yt-dlp, keeps only the H.264 variants of the HLS manifest (up to 1080p), serves a "send to TV" page.
- `tv-app/`: the webOS app, plain ES5 so it runs on the Chrome 38 era engine of webOS 2.x.
- `build-ipk.sh`: packages `tv-app/` and regenerates `repo.json` with the matching hash.

## Run the backend

Needs `curl` and a recent yt-dlp (old versions cannot extract from YouTube). A copy in `bin/yt-dlp` is used if present, or set `YTDLP=/path/to/yt-dlp`.

```bash
cargo build --release
./target/release/player-backend      # PORT=8770 by default
```

## Install on the TV

1. Set the backend address in `tv-app/config.js`, then run `./build-ipk.sh` and push.
2. In Homebrew Channel add the repository
   `https://raw.githubusercontent.com/mr1b31r0/youtube4LG_WebOS/main/repo.json`
3. Install "YouTube Player (Rust)".

## Use

Open `http://<backend-address>:8770` on a phone or PC, paste a YouTube link, and it plays on the TV.

Remote: OK pauses, left/right seek 10 s, rewind/forward seek 1 min, Back stops.

## Status

Developed against a 65UF850V (webOS 2.2.0). The backend is verified; playback on the TV is being tested. Known limits: the backend must be running on the network, H.264 only (1080p maximum), no browsing or search.

## License

MIT
