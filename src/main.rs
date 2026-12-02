use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::json;

const DEFAULT_PORT: u16 = 8770;
const CACHE_TTL: Duration = Duration::from_secs(30 * 60);
const REMOTE_PAGE: &str = include_str!("../remote.html");

struct Resolved {
    title: String,
    playlist: String,
    at: Instant,
}

#[derive(Default)]
struct State {
    cache: HashMap<String, Resolved>,
    queued: Option<String>,
}

type Shared = Arc<Mutex<State>>;

fn main() {
    let port = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(DEFAULT_PORT);
    let listener = TcpListener::bind(("0.0.0.0", port)).expect("failed to bind port");
    println!("backend listening on port {port} (yt-dlp: {})", ytdlp_path());

    let state: Shared = Arc::default();
    for stream in listener.incoming().flatten() {
        let state = Arc::clone(&state);
        thread::spawn(move || handle(stream, state));
    }
}

fn handle(stream: TcpStream, state: Shared) {
    let mut reader = BufReader::new(&stream);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).is_err() {
        return;
    }
    let mut header = String::new();
    while reader.read_line(&mut header).is_ok_and(|n| n > 2) {
        header.clear();
    }

    let mut parts = request_line.split_whitespace();
    let (Some(method), Some(target)) = (parts.next(), parts.next()) else {
        return;
    };
    if method != "GET" {
        return respond(&stream, 405, "text/plain", b"GET only");
    }
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    let video = query_param(query, "v").and_then(|v| extract_video_id(&v));

    match path {
        "/" => respond(&stream, 200, "text/html; charset=utf-8", REMOTE_PAGE.as_bytes()),
        "/api/resolve" => match video {
            Some(id) => match resolve(&state, &id) {
                Ok(title) => respond_json(
                    &stream,
                    200,
                    json!({ "id": id, "title": title, "hls": format!("/hls/{id}.m3u8") }),
                ),
                Err(e) => respond_json(&stream, 502, json!({ "error": e })),
            },
            None => respond_json(&stream, 400, json!({ "error": "not a YouTube link or video id" })),
        },
        "/api/queue" => match video {
            Some(id) => {
                state.lock().unwrap().queued = Some(id.clone());
                respond_json(&stream, 200, json!({ "id": id }))
            }
            None => respond_json(&stream, 400, json!({ "error": "not a YouTube link or video id" })),
        },
        "/api/next" => {
            let id = state.lock().unwrap().queued.take();
            respond_json(&stream, 200, json!({ "id": id }))
        }
        _ => {
            let id = path
                .strip_prefix("/hls/")
                .and_then(|p| p.strip_suffix(".m3u8"))
                .filter(|id| is_video_id(id));
            let Some(id) = id else {
                return respond(&stream, 404, "text/plain", b"not found");
            };
            match resolve(&state, id) {
                Ok(_) => {
                    let playlist = state.lock().unwrap().cache[id].playlist.clone();
                    respond(&stream, 200, "application/vnd.apple.mpegurl", playlist.as_bytes())
                }
                Err(e) => respond(&stream, 502, "text/plain", e.as_bytes()),
            }
        }
    }
}

fn respond(mut stream: &TcpStream, status: u16, content_type: &str, body: &[u8]) {
    let head = format!(
        "HTTP/1.1 {status} -\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n\
         Access-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
}

fn respond_json(stream: &TcpStream, status: u16, value: serde_json::Value) {
    respond(stream, status, "application/json", value.to_string().as_bytes());
}

/// Returns the title; the filtered playlist is left in the cache.
fn resolve(state: &Shared, id: &str) -> Result<String, String> {
    if let Some(hit) = state.lock().unwrap().cache.get(id) {
        if hit.at.elapsed() < CACHE_TTL {
            return Ok(hit.title.clone());
        }
    }

    let output = Command::new(ytdlp_path())
        .args(["--no-warnings", "--no-playlist"])
        .args(["-f", "bv*[protocol^=m3u8][vcodec^=avc1]"])
        .args(["--print", "title", "--print", "manifest_url"])
        .arg(format!("https://www.youtube.com/watch?v={id}"))
        .output()
        .map_err(|e| format!("could not run yt-dlp: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(stderr.lines().last().unwrap_or("yt-dlp failed").to_string());
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut lines = stdout.lines();
    let (Some(title), Some(manifest_url)) = (lines.next(), lines.next()) else {
        return Err("yt-dlp returned no HLS manifest".into());
    };

    let fetched = Command::new("curl")
        .args(["-fsSL", "--max-time", "20", manifest_url])
        .output()
        .map_err(|e| format!("could not run curl: {e}"))?;
    if !fetched.status.success() {
        return Err("could not download the HLS manifest".into());
    }
    let playlist = h264_only(&String::from_utf8_lossy(&fetched.stdout))
        .ok_or("no H.264 variants in the HLS manifest")?;

    state.lock().unwrap().cache.insert(
        id.to_string(),
        Resolved { title: title.to_string(), playlist, at: Instant::now() },
    );
    Ok(title.to_string())
}

/// Drops VP9/AV1 variants so the TV's native HLS player only ever sees H.264.
fn h264_only(master: &str) -> Option<String> {
    let mut out = String::new();
    let mut kept = 0;
    let mut drop_uri = false;
    for line in master.lines() {
        if line.starts_with("#EXT-X-STREAM-INF") {
            drop_uri = !line.contains("avc1");
            if drop_uri {
                continue;
            }
            kept += 1;
        } else if !line.starts_with('#') && !line.trim().is_empty() && drop_uri {
            drop_uri = false;
            continue;
        }
        out.push_str(line);
        out.push('\n');
    }
    (kept > 0).then_some(out)
}

fn ytdlp_path() -> String {
    if let Ok(path) = std::env::var("YTDLP") {
        return path;
    }
    if Path::new("bin/yt-dlp").exists() {
        return "bin/yt-dlp".into();
    }
    "yt-dlp".into()
}

fn query_param(query: &str, name: &str) -> Option<String> {
    query
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .find(|(key, _)| *key == name)
        .map(|(_, value)| percent_decode(value))
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = (bytes[i] == b'%')
            .then(|| input.get(i + 1..i + 3))
            .flatten()
            .and_then(|h| u8::from_str_radix(h, 16).ok());
        match hex {
            Some(byte) => {
                out.push(byte);
                i += 3;
            }
            None => {
                out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn is_video_id(s: &str) -> bool {
    s.len() == 11 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn extract_video_id(input: &str) -> Option<String> {
    let input = input.trim();
    if is_video_id(input) {
        return Some(input.to_string());
    }
    ["v=", "youtu.be/", "/shorts/", "/live/", "/embed/"]
        .iter()
        .filter_map(|marker| input.find(marker).map(|at| &input[at + marker.len()..]))
        .filter_map(|rest| rest.get(..11))
        .find(|id| is_video_id(id))
        .map(str::to_string)
}
