//! One-time phone input over the local network.
//!
//! A TV soft keyboard makes long links painful to type. For a short time this module serves a single
//! minimal form on the local network, shown as a QR code by the UI: the phone opens the page, enters or
//! pastes the text, and submits it back to the waiting TV input. The listener, the token and the
//! submitted text live only for that one session; nothing is written to disk or logged, a valid
//! submission closes the listener, and a session expires after [`SESSION_TTL`].

use std::{
    collections::HashMap,
    io::{Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket},
    sync::{
        Arc, LazyLock, Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

use nsh_core::prelude::*;
use serde::{Deserialize, Serialize};

use crate::i18n::tr;

const SESSION_TTL: Duration = Duration::from_secs(180);
const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 1024 * 1024;
const POLL_INTERVAL: Duration = Duration::from_millis(40);

static SESSIONS: LazyLock<Mutex<HashMap<String, Arc<Session>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn sessions() -> MutexGuard<'static, HashMap<String, Arc<Session>>> {
    SESSIONS.lock().unwrap_or_else(|error| error.into_inner())
}

/// A running phone-input session: the QR code encodes [`RemoteInputSession::url`].
#[derive(Debug, Clone, PartialEq, Eq, JsObject, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteInputSession {
    pub id: String,
    pub url: String,
    pub expires_in: u32,
}

/// The state of a phone-input session as polled by the TV UI.
#[derive(Debug, Clone, PartialEq, Eq, JsObject, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteInputPoll {
    pub status: String,
    pub text: Option<String>,
    pub message: Option<String>,
}

impl RemoteInputPoll {
    fn waiting() -> Self {
        Self {
            status: "waiting".to_owned(),
            text: None,
            message: None,
        }
    }

    fn simple(status: &str) -> Self {
        Self {
            status: status.to_owned(),
            text: None,
            message: None,
        }
    }
}

struct PollState {
    status: String,
    text: Option<String>,
    message: Option<String>,
}

struct Session {
    token: String,
    expires_at: Instant,
    stopped: AtomicBool,
    state: Mutex<PollState>,
}

impl Session {
    fn state(&self) -> MutexGuard<'_, PollState> {
        self.state.lock().unwrap_or_else(|error| error.into_inner())
    }
}

/// Phone input over the local network exposed to TSX (`RemoteInput.start` / `poll` / `stop`).
#[module]
pub struct RemoteInput;

#[module]
impl RemoteInput {
    /// Opens a temporary local page and returns its URL for a QR code. The page accepts one submission
    /// and expires after the returned `expiresIn` seconds.
    pub fn start() -> Result<RemoteInputSession, String> {
        prune_sessions();
        let ip = local_ipv4().ok_or_else(|| tr!("remote_input.no_network"))?;
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0))
            .map_err(|_| tr!("remote_input.no_network"))?;
        listener
            .set_nonblocking(true)
            .map_err(|_| tr!("remote_input.no_network"))?;
        let port = listener
            .local_addr()
            .map_err(|_| tr!("remote_input.no_network"))?
            .port();
        let id = random_hex()?;
        let token = random_hex()?;
        let url = format!("http://{ip}:{port}/i/{token}");
        let session = Arc::new(Session {
            token,
            expires_at: Instant::now() + SESSION_TTL,
            stopped: AtomicBool::new(false),
            state: Mutex::new(PollState {
                status: "waiting".to_owned(),
                text: None,
                message: None,
            }),
        });
        sessions().insert(id.clone(), Arc::clone(&session));
        let server_session = Arc::clone(&session);
        if let Err(error) = thread::Builder::new()
            .name("tv-remote-input".to_owned())
            .spawn(move || serve(listener, server_session))
        {
            sessions().remove(&id);
            session.stopped.store(true, Ordering::Release);
            return Err(tr!("remote_input.failed", reason = error.to_string()));
        }
        Ok(RemoteInputSession {
            id,
            url,
            expires_in: SESSION_TTL.as_secs() as u32,
        })
    }

    /// Polls a session: `waiting`, `received` (with the submitted `text`), `expired` or `stopped`.
    pub fn poll(session: String) -> RemoteInputPoll {
        let Some(session) = sessions().get(&session).cloned() else {
            return RemoteInputPoll::simple("stopped");
        };
        let mut state = session.state();
        if state.status == "received" {
            return RemoteInputPoll {
                status: "received".to_owned(),
                text: state.text.clone(),
                message: None,
            };
        }
        if session.stopped.load(Ordering::Acquire) {
            state.status = "stopped".to_owned();
            return RemoteInputPoll::simple("stopped");
        }
        if Instant::now() >= session.expires_at {
            if state.status == "waiting" {
                state.status = "expired".to_owned();
            }
            return RemoteInputPoll {
                status: state.status.clone(),
                text: None,
                message: state.message.clone(),
            };
        }
        if state.status == "waiting" {
            RemoteInputPoll::waiting()
        } else {
            RemoteInputPoll {
                status: state.status.clone(),
                text: None,
                message: state.message.clone(),
            }
        }
    }

    /// Stops a session and closes its local listener immediately.
    pub fn stop(session: String) {
        if let Some(session) = sessions().remove(&session) {
            session.stopped.store(true, Ordering::Release);
        }
    }
}

fn prune_sessions() {
    let now = Instant::now();
    sessions().retain(|_, session| {
        let state = session.state();
        state.status == "received"
            || (!session.stopped.load(Ordering::Acquire) && now < session.expires_at)
    });
}

fn random_hex() -> Result<String, String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|error| tr!("remote_input.failed", reason = error))?;
    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        use std::fmt::Write as _;
        let _ = write!(output, "{byte:02x}");
    }
    Ok(output)
}

/// The local IPv4 address other devices on the same network can reach, when there is one.
fn local_ipv4() -> Option<Ipv4Addr> {
    for target in ["8.8.8.8:80", "192.168.1.1:80", "10.0.0.1:80"] {
        let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else {
            continue;
        };
        if socket.connect(target).is_err() {
            continue;
        }
        if let Ok(SocketAddr::V4(address)) = socket.local_addr() {
            let ip = *address.ip();
            if !ip.is_unspecified() && !ip.is_loopback() {
                return Some(ip);
            }
        }
    }
    None
}

fn serve(listener: TcpListener, session: Arc<Session>) {
    let mut expired = false;
    loop {
        if session.stopped.load(Ordering::Acquire) {
            break;
        }
        if Instant::now() >= session.expires_at {
            expired = true;
            break;
        }
        match listener.accept() {
            Ok((stream, _)) => {
                let _ = stream.set_nonblocking(false);
                if handle_connection(stream, &session) {
                    break;
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(POLL_INTERVAL);
            }
            Err(_) => {
                if !session.stopped.load(Ordering::Acquire) {
                    let mut state = session.state();
                    if state.status == "waiting" {
                        state.status = "error".to_owned();
                    }
                }
                break;
            }
        }
    }
    drop(listener);
    if expired {
        let mut state = session.state();
        if state.status == "waiting" {
            state.status = "expired".to_owned();
        }
    }
}

struct Request {
    method: String,
    path: String,
    body: Vec<u8>,
}

struct Response {
    status: u16,
    reason: &'static str,
    body: String,
}

impl Response {
    fn html(status: u16, reason: &'static str, body: String) -> Self {
        Self {
            status,
            reason,
            body,
        }
    }

    fn text(status: u16, reason: &'static str, body: &str) -> Self {
        Self {
            status,
            reason,
            body: body.to_owned(),
        }
    }
}

/// Serves one accepted connection. Returns true after the one accepted submission, which closes the listener.
fn handle_connection(mut stream: TcpStream, session: &Session) -> bool {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
    let request = match read_request(&mut stream) {
        Ok(request) => request,
        Err(response) => {
            write_response(&mut stream, &response);
            return false;
        }
    };
    let page_path = format!("/i/{}", session.token);
    let submit_path = format!("/i/{}/submit", session.token);
    let response = if request.method == "GET" && request.path == page_path {
        Response::html(200, "OK", form_page(&session.token))
    } else if request.method == "GET" && request.path == "/favicon.ico" {
        Response::text(204, "No Content", "")
    } else if request.method == "POST" && request.path == submit_path {
        match submitted_text(&request.body) {
            Some(text) => {
                let mut state = session.state();
                if state.status == "waiting" {
                    state.text = Some(text);
                    state.status = "received".to_owned();
                    drop(state);
                    write_response(&mut stream, &Response::html(200, "OK", submitted_page()));
                    return true;
                }
                Response::html(200, "OK", submitted_page())
            }
            None => Response::html(400, "Bad Request", error_page(&tr!("remote_input.empty"))),
        }
    } else if request.path == page_path || request.path == submit_path {
        Response::text(405, "Method Not Allowed", "method not allowed")
    } else {
        Response::text(404, "Not Found", "not found")
    };
    write_response(&mut stream, &response);
    false
}

fn read_request(stream: &mut TcpStream) -> Result<Request, Response> {
    let mut data = Vec::new();
    let mut buffer = [0u8; 8192];
    let header_end = loop {
        let read = stream
            .read(&mut buffer)
            .map_err(|_| Response::text(400, "Bad Request", "bad request"))?;
        if read == 0 {
            return Err(Response::text(400, "Bad Request", "bad request"));
        }
        data.extend_from_slice(&buffer[..read]);
        if let Some(position) = data.windows(4).position(|window| window == b"\r\n\r\n") {
            if position + 4 > MAX_HEADER_BYTES {
                return Err(Response::text(
                    431,
                    "Request Header Fields Too Large",
                    "headers too large",
                ));
            }
            break position + 4;
        }
        if data.len() > MAX_HEADER_BYTES {
            return Err(Response::text(
                431,
                "Request Header Fields Too Large",
                "headers too large",
            ));
        }
    };
    let head = std::str::from_utf8(&data[..header_end - 4])
        .map_err(|_| Response::text(400, "Bad Request", "bad request"))?;
    let mut lines = head.split("\r\n");
    let request_line = lines.next().unwrap_or_default();
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or_default().to_ascii_uppercase();
    let path = parts
        .next()
        .unwrap_or_default()
        .split('?')
        .next()
        .unwrap_or_default()
        .to_owned();
    let mut content_length = 0usize;
    for line in lines {
        if let Some((name, value)) = line.split_once(':')
            && name.trim().eq_ignore_ascii_case("content-length")
        {
            content_length = value.trim().parse().unwrap_or(usize::MAX);
        }
    }
    if content_length > MAX_BODY_BYTES {
        return Err(Response::html(
            413,
            "Payload Too Large",
            error_page(&tr!("remote_input.too_large")),
        ));
    }
    let mut body = data[header_end..].to_vec();
    while body.len() < content_length {
        let read = stream
            .read(&mut buffer)
            .map_err(|_| Response::text(400, "Bad Request", "bad request"))?;
        if read == 0 {
            return Err(Response::text(400, "Bad Request", "bad request"));
        }
        body.extend_from_slice(&buffer[..read]);
        if body.len() > MAX_BODY_BYTES + MAX_HEADER_BYTES {
            return Err(Response::html(
                413,
                "Payload Too Large",
                error_page(&tr!("remote_input.too_large")),
            ));
        }
    }
    body.truncate(content_length);
    Ok(Request { method, path, body })
}

/// Reads the form's `text` field (percent-encoded or UTF-8), trimmed; None when missing or empty.
fn submitted_text(body: &[u8]) -> Option<String> {
    let body = std::str::from_utf8(body).ok()?;
    for pair in body.split('&') {
        let (name, value) = match pair.split_once('=') {
            Some((name, value)) => (name, value),
            None => (pair, ""),
        };
        if url_decode(name).as_deref() == Some("text") {
            let text = url_decode(value)?;
            let text = text.trim();
            if text.is_empty() {
                return None;
            }
            return Some(text.to_owned());
        }
    }
    None
}

fn url_decode(input: &str) -> Option<String> {
    let mut bytes = Vec::with_capacity(input.len());
    let raw = input.as_bytes();
    let mut index = 0;
    while index < raw.len() {
        match raw[index] {
            b'+' => {
                bytes.push(b' ');
                index += 1;
            }
            b'%' => {
                if index + 2 >= raw.len() {
                    return None;
                }
                let high = hex_value(raw[index + 1])?;
                let low = hex_value(raw[index + 2])?;
                bytes.push(high * 16 + low);
                index += 3;
            }
            byte => {
                bytes.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8(bytes).ok()
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn write_response(stream: &mut TcpStream, response: &Response) {
    let content_type = if response.status == 204 {
        "text/plain; charset=utf-8"
    } else if response.body.starts_with("<!doctype html>") {
        "text/html; charset=utf-8"
    } else {
        "text/plain; charset=utf-8"
    };
    let head = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'\r\nConnection: close\r\n\r\n",
        response.status,
        response.reason,
        response.body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    if response.status != 204 {
        let _ = stream.write_all(response.body.as_bytes());
    }
    let _ = stream.flush();
}

const PAGE_STYLE: &str = r#"<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans SC",sans-serif;background:#f4f5f7;color:#15181d}
main{max-width:36rem;margin:0 auto;padding:2rem 1.25rem 3rem}
h1{font-size:1.5rem;line-height:1.3;margin:0 0 .75rem}
p{line-height:1.6;margin:0 0 1rem;color:#4b5563}
textarea{display:block;width:100%;min-height:11rem;resize:vertical;font:inherit;line-height:1.5;padding:.875rem;border:1px solid #c8ccd4;border-radius:.75rem;background:#fff;color:inherit}
textarea:focus{outline:2px solid #2563eb;outline-offset:2px;border-color:transparent}
button{display:block;width:100%;margin-top:1rem;padding:.9rem 1rem;border:0;border-radius:.75rem;background:#111827;color:#fff;font:inherit;font-weight:600}
a{color:#2563eb}
@media (prefers-color-scheme:dark){body{background:#111318;color:#eef0f3}p{color:#a3a9b3}textarea{background:#1b1f27;border-color:#3a404b}button{background:#f4f5f7;color:#111318}a{color:#7aa7ff}}
</style>"#;

fn html_page(title: &str, content: &str) -> String {
    format!(
        "<!doctype html>\n<html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\"><meta name=\"referrer\" content=\"no-referrer\"><title>{title}</title>{PAGE_STYLE}</head><body><main>{content}</main></body></html>"
    )
}

fn form_page(token: &str) -> String {
    let action = format!("/i/{token}/submit");
    let title = tr!("remote_input.phone_title");
    let hint = tr!("remote_input.phone_hint");
    let placeholder = tr!("remote_input.phone_placeholder");
    let submit = tr!("remote_input.submit");
    let content = format!(
        "<h1>{title}</h1><p>{hint}</p><form method=\"post\" action=\"{action}\"><textarea name=\"text\" required autofocus autocomplete=\"off\" autocapitalize=\"off\" spellcheck=\"false\" placeholder=\"{placeholder}\"></textarea><button type=\"submit\">{submit}</button></form>"
    );
    html_page(&title, &content)
}

fn submitted_page() -> String {
    let title = tr!("remote_input.submitted");
    let hint = tr!("remote_input.submitted_hint");
    let content = format!("<h1>{title}</h1><p>{hint}</p>");
    html_page(&title, &content)
}

fn error_page(message: &str) -> String {
    let title = tr!("remote_input.bad_request");
    let content = format!("<h1>{title}</h1><p>{message}</p>");
    html_page(&title, &content)
}

#[cfg(test)]
mod tests {
    use super::*;
    use url::Url;

    fn request(stream: &mut TcpStream, method: &str, path: &str, body: &str) {
        let content_type = if method == "POST" {
            "Content-Type: application/x-www-form-urlencoded\r\n"
        } else {
            ""
        };
        let request = format!(
            "{method} {path} HTTP/1.1\r\nHost: localhost\r\n{content_type}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = stream.write_all(request.as_bytes());
        let _ = stream.flush();
    }

    fn read_response(stream: &mut TcpStream) -> String {
        let mut response = String::new();
        let _ = stream.read_to_string(&mut response);
        response
    }

    fn connect(session: &RemoteInputSession) -> (TcpStream, String) {
        let url = Url::parse(&session.url).expect("valid url");
        let host = url.host_str().expect("host").to_owned();
        let port = url.port().expect("port");
        let stream = TcpStream::connect((host.as_str(), port)).expect("connect");
        (stream, url.path().to_owned())
    }

    #[test]
    fn serves_form_and_accepts_one_submission() {
        let session = RemoteInput::start().expect("start");
        let (mut stream, path) = connect(&session);
        request(&mut stream, "GET", &path, "");
        let response = read_response(&mut stream);
        assert!(response.starts_with("HTTP/1.1 200 OK"));
        assert!(response.contains("name=\"text\""));
        assert_eq!(RemoteInput::poll(session.id.clone()).status, "waiting");

        let (mut stream, path) = connect(&session);
        let submit = format!("{path}/submit");
        request(
            &mut stream,
            "POST",
            &submit,
            "text=https%3A%2F%2Fexample.com%2Ftv.m3u",
        );
        let response = read_response(&mut stream);
        assert!(response.starts_with("HTTP/1.1 200 OK"));
        assert!(response.contains("remote_input") || response.contains("<h1>"));

        let poll = RemoteInput::poll(session.id.clone());
        assert_eq!(poll.status, "received");
        assert_eq!(poll.text.as_deref(), Some("https://example.com/tv.m3u"));
        RemoteInput::stop(session.id);
    }

    #[test]
    fn rejects_empty_submission_and_wrong_token() {
        let session = RemoteInput::start().expect("start");
        let (mut stream, path) = connect(&session);
        let submit = format!("{path}/submit");
        request(&mut stream, "POST", &submit, "text=%20%20");
        let response = read_response(&mut stream);
        assert!(response.starts_with("HTTP/1.1 400 Bad Request"));
        assert_eq!(RemoteInput::poll(session.id.clone()).status, "waiting");

        let (mut stream, _) = connect(&session);
        request(&mut stream, "GET", "/i/not-the-token", "");
        let response = read_response(&mut stream);
        assert!(response.starts_with("HTTP/1.1 404 Not Found"));
        RemoteInput::stop(session.id);
    }

    #[test]
    fn stop_reports_stopped_and_frees_the_listener() {
        let session = RemoteInput::start().expect("start");
        let url = Url::parse(&session.url).expect("valid url");
        let host = url.host_str().expect("host").to_owned();
        let port = url.port().expect("port");
        RemoteInput::stop(session.id.clone());
        assert_eq!(RemoteInput::poll(session.id).status, "stopped");
        // The listener closes promptly after stop.
        let deadline = Instant::now() + Duration::from_secs(2);
        loop {
            match TcpStream::connect((host.as_str(), port)) {
                Ok(_) if Instant::now() < deadline => thread::sleep(POLL_INTERVAL),
                Ok(_) => panic!("listener still open after stop"),
                Err(_) => break,
            }
        }
    }

    #[test]
    fn decodes_form_text_and_keeps_inner_newlines() {
        assert_eq!(
            submitted_text(b"text=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1%26c%3D2"),
            Some("https://example.com/a?b=1&c=2".to_owned())
        );
        assert_eq!(
            submitted_text(b"x=1&text=line+one%0D%0Aline+two&y=2"),
            Some("line one\r\nline two".to_owned())
        );
        assert_eq!(submitted_text(b"text="), None);
        assert_eq!(submitted_text(b"text=%ZZ"), None);
        assert_eq!(submitted_text(b"other=value"), None);
    }
}
