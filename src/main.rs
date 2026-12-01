use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::process::Command;
use std::thread;

const PORT: u16 = 8765;
const HOST: &str = "0.0.0.0";

fn main() {
    let addr = format!("{}:{}", HOST, PORT);
    let listener = TcpListener::bind(&addr).expect("Failed to bind");
    println!("🎬 WebOS Player backend listening on http://localhost:{}", PORT);

    for stream in listener.incoming() {
        match stream {
            Ok(stream) => {
                thread::spawn(|| {
                    handle_client(stream);
                });
            }
            Err(e) => eprintln!("Connection error: {}", e),
        }
    }
}

fn handle_client(mut stream: TcpStream) {
    let mut buffer = [0; 2048];
    let bytes_read = match stream.read(&mut buffer) {
        Ok(n) => n,
        Err(_) => return,
    };

    let request = String::from_utf8_lossy(&buffer[..bytes_read]);
    let lines: Vec<&str> = request.lines().collect();

    if lines.is_empty() {
        return;
    }

    let request_line = lines[0];
    let (method, path) = match request_line.split_once(' ') {
        Some((m, p)) => (m, p),
        None => return,
    };

    // Add CORS headers
    let cors_headers = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n";

    if method == "OPTIONS" {
        let response = "HTTP/1.1 200 OK\r\nContent-Length: 0\r\n".to_string() + cors_headers + "\r\n";
        let _ = stream.write_all(response.as_bytes());
        return;
    }

    // GET /api/stream?v=<videoId>
    if method == "GET" && path.starts_with("/api/stream") {
        if let Some(query_start) = path.find('?') {
            let query = &path[query_start + 1..];
            if let Some(v_start) = query.find("v=") {
                let video_id = &query[v_start + 2..];
                let video_id = video_id.split('&').next().unwrap_or(video_id);

                // Validate video ID (11 chars, alphanumeric + - _)
                if video_id.len() == 11 && video_id.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-') {
                    match get_stream_url(video_id) {
                        Ok(url) => {
                            let response_body = format!(r#"{{"url":"{}"}}"#, url);
                            let response = format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{}\r\n{}\r\n",
                                response_body.len(),
                                cors_headers,
                                response_body
                            );
                            let _ = stream.write_all(response.as_bytes());
                            return;
                        }
                        Err(e) => {
                            let error_body = format!(r#"{{"error":"{}"}}"#, e);
                            let response = format!(
                                "HTTP/1.1 500 Internal Server Error\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{}\r\n{}\r\n",
                                error_body.len(),
                                cors_headers,
                                error_body
                            );
                            let _ = stream.write_all(response.as_bytes());
                            return;
                        }
                    }
                }
            }
        }

        let error_body = r#"{"error":"Invalid video ID"}"#;
        let response = format!(
            "HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{}\r\n{}\r\n",
            error_body.len(),
            cors_headers,
            error_body
        );
        let _ = stream.write_all(response.as_bytes());
        return;
    }

    // GET / (serve player)
    if method == "GET" && (path == "/" || path == "/index.html") {
        let html = include_str!("../index.html");
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\n{}\r\n{}\r\n",
            html.len(),
            cors_headers,
            html
        );
        let _ = stream.write_all(response.as_bytes());
        return;
    }

    // GET /player.js
    if method == "GET" && path == "/player.js" {
        let js = include_str!("../player.js");
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/javascript\r\nContent-Length: {}\r\n{}\r\n{}\r\n",
            js.len(),
            cors_headers,
            js
        );
        let _ = stream.write_all(response.as_bytes());
        return;
    }

    // GET /style.css
    if method == "GET" && path == "/style.css" {
        let css = include_str!("../style.css");
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/css\r\nContent-Length: {}\r\n{}\r\n{}\r\n",
            css.len(),
            cors_headers,
            css
        );
        let _ = stream.write_all(response.as_bytes());
        return;
    }

    // 404
    let error_body = "Not found";
    let response = format!(
        "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: {}\r\n{}\r\n{}\r\n",
        error_body.len(),
        cors_headers,
        error_body
    );
    let _ = stream.write_all(response.as_bytes());
}

fn get_stream_url(video_id: &str) -> Result<String, String> {
    let url = format!("https://www.youtube.com/watch?v={}", video_id);

    let output = Command::new("yt-dlp")
        .arg("-f")
        .arg("best")
        .arg("-g")
        .arg(&url)
        .arg("--no-warnings")
        .output()
        .map_err(|e| format!("Failed to run yt-dlp: {}", e))?;

    if !output.status.success() {
        return Err("yt-dlp failed".to_string());
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stream_url = stdout
        .lines()
        .next()
        .ok_or("No stream URL returned".to_string())?
        .trim()
        .to_string();

    Ok(stream_url)
}
