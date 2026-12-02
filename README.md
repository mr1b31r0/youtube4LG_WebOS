# YouTube Player for old LG webOS TVs

A standalone, minimal YouTube player for LG TVs whose stock YouTube app freezes on long videos. Work in progress.

The app runs entirely on the TV, with no helper device. It asks YouTube for the video's H.264 and AAC streams and feeds them to the TV's video element in small pieces, keeping only about a minute buffered so multi-hour videos do not fill the TV's memory.

## Install

In Homebrew Channel add the repository

```
https://raw.githubusercontent.com/mr1b31r0/youtube4LG_WebOS/main/repo.json
```

and install "YouTube Player (Rust)".

## Use

Move up to the search box and type; results appear when you stop typing. Move through them with up / down, OK to play.

During playback: OK pauses, left / right seek 10 s, rewind / forward seek 1 min, Back stops.

## Layout

- `tv-app/yt.js`: YouTube requests (search, stream lookup), sent through a hidden youtube.com frame.
- `tv-app/stream.js`: the player (Media Source Extensions, H.264 up to 1080p).
- `tv-app/app.js`: the interface and remote-control handling. Plain ES5, because webOS 2.x runs a Chrome 38 era engine.
- `build-ipk.sh`: packages `tv-app/` and regenerates `repo.json` with the matching hash.
- `src/`: an earlier PC-side Rust backend that did the stream lookup with yt-dlp. The TV app no longer uses it.

## Status

Developed against a 65UF850V (webOS 2.2.0). Search, playback and seeking are verified in desktop Chrome; playback on the TV is being tested. No sign-in, subscriptions or thumbnails yet. The app depends on YouTube's private API, which can change without notice.

## License

MIT
