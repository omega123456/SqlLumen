use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const HEADER_END: &[u8] = b"\r\n\r\n";
const CONTENT_LENGTH_HEADER: &str = "content-length:";
const READ_CHUNK_BYTES: usize = 4096;

pub struct FirstConnectionDroppingServer {
    pub port: u16,
    accept_task: tokio::task::JoinHandle<()>,
}

impl FirstConnectionDroppingServer {
    pub async fn start(json_body: String) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .expect("should bind dropping server");
        let port = listener
            .local_addr()
            .expect("should read dropping server address")
            .port();
        let accept_task = tokio::spawn(drop_first_then_answer(listener, json_body));
        Self { port, accept_task }
    }
}

impl Drop for FirstConnectionDroppingServer {
    fn drop(&mut self) {
        self.accept_task.abort();
    }
}

async fn drop_first_then_answer(listener: TcpListener, json_body: String) {
    let Ok((mut dropped, _)) = listener.accept().await else {
        return;
    };
    read_request(&mut dropped).await;
    drop(dropped);
    while let Ok((mut stream, _)) = listener.accept().await {
        read_request(&mut stream).await;
        answer_with_json(&mut stream, &json_body).await;
    }
}

async fn read_request(stream: &mut TcpStream) {
    let mut received = Vec::new();
    let mut chunk = [0u8; READ_CHUNK_BYTES];
    while !request_is_complete(&received) {
        let read = stream.read(&mut chunk).await.unwrap_or(0);
        if read == 0 {
            return;
        }
        received.extend_from_slice(&chunk[..read]);
    }
}

fn request_is_complete(received: &[u8]) -> bool {
    let Some(header_end) = received
        .windows(HEADER_END.len())
        .position(|window| window == HEADER_END)
    else {
        return false;
    };
    let headers = String::from_utf8_lossy(&received[..header_end]).to_ascii_lowercase();
    let body_length = headers
        .lines()
        .find_map(|line| line.strip_prefix(CONTENT_LENGTH_HEADER))
        .and_then(|value| value.trim().parse::<usize>().ok())
        .unwrap_or(0);
    received.len() >= header_end + HEADER_END.len() + body_length
}

async fn answer_with_json(stream: &mut TcpStream, json_body: &str) {
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{json_body}",
        json_body.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
}
