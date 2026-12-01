# YouTube Player for LG WebOS (Rust Edition)

Ultra-lightweight YouTube player for older LG WebOS TVs (WebOS 2.x+). Fixes freezing/crashing on old hardware.

## Why This?

Standard YouTube app freezes on old TVs due to bloated JavaScript. This player:
- Uses **Rust backend** (550KB single binary, no Node.js bloat)
- Extracts streams with **yt-dlp** (direct video URLs, no YouTube player overhead)
- Plays with native **HTML5 video** (minimal CPU usage)
- **No ads**, **no tracking**, **no bloat**

## Installation

### Via Homebrew Channel (easiest)

1. On your LG WebOS TV, open **Homebrew Channel**
2. Add custom repository: `https://raw.githubusercontent.com/mr1b31r0/youtube4LG_WebOS/main/repo.json`
3. Find "YouTube Player (Rust)" in the app list
4. Install

### Manual (via USB/SSH)

Download `youtube-custom.ipk` from [Releases](https://github.com/mr1b31r0/youtube4LG_WebOS/releases) and install using your preferred method.

## Features

- ✅ **Lightweight** - 550KB backend binary
- ✅ **Fast** - Direct stream playback, no bloated player
- ✅ **Safe** - Rust memory safety, no security issues
- ✅ **Private** - No tracking, no ads, no telemetry
- ✅ **Works on old TVs** - Tested on 2015+ models
- ✅ **Full keyboard control** - Play/pause/seek/volume via remote
- ✅ **YouTube URL support** - Paste URL or video ID

## Keyboard Controls

- **Space**: Play/Pause
- **↑/↓**: Volume up/down
- **←/→**: Seek back/forward 5 seconds
- **F**: Fullscreen

## Architecture

```
┌─────────────────────────────────────┐
│  Cobalt Browser (WebOS)             │
│  ├─ Embedded HTML5 Player UI        │
│  └─ Calls /api/stream on startup    │
└──────────────┬──────────────────────┘
               │ HTTP (localhost:8765)
┌──────────────▼──────────────────────┐
│  Rust Backend (550KB binary)        │
│  ├─ HTTP Server                     │
│  ├─ /api/stream?v=<videoId>         │
│  └─ Exec yt-dlp subprocess          │
└──────────────┬──────────────────────┘
               │ Subprocess
┌──────────────▼──────────────────────┐
│  yt-dlp (stream extraction)         │
│  → Returns direct stream URL        │
└─────────────────────────────────────┘
```

## Development

### Build Locally

```bash
cargo build --release
```

Binary: `target/release/player-backend` (556KB x86-64)

### Run

```bash
./target/release/player-backend
# Server on http://localhost:8765
```

### Cross-compile for ARM (WebOS TV)

```bash
rustup target add armv7-unknown-linux-gnueabihf
cargo build --release --target armv7-unknown-linux-gnueabihf
```

Binary: `target/armv7-unknown-linux-gnueabihf/release/player-backend` (550KB ARM)

## Technical Details

**Backend (Rust)**
- Zero external dependencies (pure Rust stdlib)
- Single binary (no runtime, no bloat)
- Embedded web UI (HTML/CSS/JS inside binary)
- yt-dlp subprocess wrapper
- CORS enabled
- Memory safe (no buffer overflows, use-after-free, etc.)

**Frontend (HTML5)**
- Minimal JavaScript (vanilla, no frameworks)
- Native `<video>` tag for playback
- Full keyboard control support
- Lightweight CSS (no animations)

**Integration**
- Packaged with Cobalt (WebOS browser engine)
- Both run as single app on TV
- No external services needed

## Why Rust over Node.js?

| Aspect | Rust | Node.js |
|--------|------|---------|
| **Binary Size** | 550KB | 50MB+ |
| **Memory** | ~20MB | ~100MB+ |
| **Startup** | <1s | 3-5s |
| **Security** | Memory-safe | Security theater |
| **Dependencies** | 0 | 100s+ |
| **Runtime** | Native | Interpreter |

## Compatibility

- ✅ LG WebOS 2.x (2015+)
- ✅ LG WebOS 3.x
- ✅ LG WebOS 4.x
- ✅ LG WebOS 5.x+

Tested on 65UF850V-ZB (2015, WebOS 2.2.0)

## Troubleshooting

**App won't launch**
- Restart TV
- Check if yt-dlp is installed: `which yt-dlp`

**Video won't play**
- Verify YouTube URL is valid
- Check TV has internet connection
- Try different video

**Crashes/freezes**
- Check TV memory: Settings > About > Storage
- Clear cache: Settings > System > Storage > Clear Cache

## License

MIT - Free for everyone

## Credits

- Cobalt engine by Google
- yt-dlp by yt-dlp contributors
- Inspired by [Bolli-YouTube](https://github.com/aktiwers/bolli-youtube)

---

**Built by Manuel Ribeiro** | [GitHub](https://github.com/mr1b31r0)
