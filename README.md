# WebOS Player - Rust + yt-dlp Backend

Ultra-lightweight YouTube player for WebOS using Rust backend.

## Architecture

```
Rust HTTP Server (single binary)
├── Embeds player HTML/CSS/JS
├── Handles /api/stream?v=<videoId>
└── Calls yt-dlp subprocess
```

## Build

```bash
cargo build --release
```

Binary: `target/release/player-backend` (556KB)

## Run

```bash
./target/release/player-backend
```

Server on `http://localhost:8765`

## Cross-compile for ARM (WebOS TV)

```bash
rustup target add armv7-unknown-linux-gnueabihf
cargo build --release --target armv7-unknown-linux-gnueabihf
```

## Features

- ✅ Zero-dependency HTTP server (std lib only)
- ✅ Embedded web UI (HTML/CSS/JS)
- ✅ yt-dlp subprocess manager
- ✅ Single binary (no runtime)
- ✅ CORS enabled
- ✅ Minimal memory footprint
- ✅ Safe Rust (no buffer overflows, memory leaks)

## Why Rust?

- Single binary (no Node.js, Python, bloat)
- Memory safe (no security theater)
- Fast (native code)
- Cross-compiles easily to ARM
- Perfect for embedded/TV apps

## License

MIT
