//! `tape-json TAPE` prints a tape as one JSON document for the tape debugger.
//!
//! Frames are decoded by `hirsel-tape-format`, the decoder replay uses, so nothing here
//! re-implements the frame grammar. Two things are added on top:
//! - the raw block layout, read straight from the file, so a damaged tape still shows
//!   where its blocks sit and which check fails;
//! - each frame's bytes, found by re-encoding the decoded frame and matching it against
//!   the block payload. Where the re-encoding does not match, the frame has no bytes.
use hirsel_tape_format::{
    self as format, Args, Decoder, Encoder, Frame, Header, Index, Out, ReadError, Status, Stop,
    TapeKind,
};
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs, os::unix::fs::FileExt, process::ExitCode};

mod ops {
    include!(concat!(env!("OUT_DIR"), "/ops.rs"));
}

/// Payload bytes are cut to this many in the JSON; the length is always given.
const PAYLOAD_SHOWN: usize = 512;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn op_name(code: u8) -> String {
    ops::OPS
        .iter()
        .find(|(c, _)| *c == code)
        .map(|(_, n)| n.to_string())
        .unwrap_or_else(|| format!("op{code}"))
}

fn kind_name(kind: u8) -> &'static str {
    match kind {
        format::F_ISSUE => "ISSUE",
        format::F_DONE => "DONE",
        format::F_OP => "OP",
        format::F_WAKE => "WAKE",
        format::F_CANCEL => "CANCEL",
        format::F_CHOOSE => "CHOOSE",
        format::F_GRANT => "GRANT",
        format::F_OBSERVE => "OBSERVE",
        format::F_DATA => "DATA",
        format::F_END => "END",
        format::F_WAIT => "WAIT",
        format::F_REPEAT => "REPEAT",
        format::F_RETIRED => "RETIRED",
        format::F_TAKE => "TAKE",
        format::F_TURN => "TURN",
        _ => "?",
    }
}

fn shown(bytes: &[u8]) -> Value {
    json!({
        "len": bytes.len(),
        "hex": hex(&bytes[..bytes.len().min(PAYLOAD_SHOWN)]),
        "cut": bytes.len() > PAYLOAD_SHOWN,
        "text": printable(bytes),
    })
}

/// The bytes as text when they are mostly printable, else null.
fn printable(bytes: &[u8]) -> Value {
    if bytes.is_empty() {
        return Value::Null;
    }
    let s = &bytes[..bytes.len().min(PAYLOAD_SHOWN)];
    let ok = s
        .iter()
        .filter(|b| b.is_ascii_graphic() || **b == b' ' || **b == b'\n' || **b == b'\t')
        .count();
    if ok * 10 >= s.len() * 9 {
        Value::String(String::from_utf8_lossy(s).into_owned())
    } else {
        Value::Null
    }
}

fn args_json(args: &Args) -> Value {
    match args {
        Args::Literal(bytes) => json!({ "form": "literal", "bytes": shown(bytes) }),
        Args::Digest(d) => json!({ "form": "digest", "xxh3": format!("{d:016x}") }),
        Args::Buffered { arguments, spare } => {
            json!({ "form": "buffered", "spare": spare, "arguments": args_json(arguments) })
        }
    }
}

fn status_json(status: &Status) -> Value {
    match status {
        Status::Ok => json!("Ok"),
        other => json!(format!("{other:?}")),
    }
}

fn out_json(out: &Out) -> Value {
    json!({
        "status": status_json(&out.status),
        "value": out.value,
        "written": out.written,
        "payload": shown(&out.payload),
    })
}

fn debug(value: &impl std::fmt::Debug) -> String {
    let mut s = format!("{value:#?}");
    if s.len() > 20_000 {
        s.truncate(20_000);
        s.push_str("\n…");
    }
    s
}

/// The frame's own fields, by kind.
fn frame_json(frame: &Frame) -> (u8, Value) {
    match frame {
        Frame::Wait { gap, task } => (format::F_WAIT, json!({ "gap": gap, "task": task })),
        Frame::Issue { task, op, object, args } => (
            format::F_ISSUE,
            json!({ "task": task, "op": op, "opName": op_name(*op), "object": object, "args": args_json(args) }),
        ),
        Frame::Done { gap, task, out } => (
            format::F_DONE,
            json!({ "gap": gap, "task": task, "out": out_json(out) }),
        ),
        Frame::Op { task, op, object, args, out } => (
            format::F_OP,
            json!({ "task": task, "op": op, "opName": op_name(*op), "object": object, "args": args_json(args), "out": out_json(out) }),
        ),
        Frame::Wake { gap, task, reason } => (
            format::F_WAKE,
            json!({ "gap": gap, "task": task, "reason": format!("{reason:?}") }),
        ),
        Frame::Turn { gap, task, slice } => (
            format::F_TURN,
            json!({ "gap": gap, "task": task, "slice": slice }),
        ),
        Frame::Cancel { gap, task } => (format::F_CANCEL, json!({ "gap": gap, "task": task })),
        Frame::Retired { gap, task, stream, pool, point, count } => (
            format::F_RETIRED,
            json!({ "gap": gap, "task": task, "homeStream": stream, "pool": pool >> 1, "intake": pool & 1 != 0, "point": format!("{point:?}"), "count": count }),
        ),
        Frame::Observe { gap, task, point, phase, observation } => (
            format::F_OBSERVE,
            json!({ "gap": gap, "task": task, "point": format!("{point:?}"), "phase": format!("{phase:?}"), "observation": format!("{observation:?}") }),
        ),
        Frame::Choose { gap, index } => (format::F_CHOOSE, json!({ "gap": gap, "index": index })),
        Frame::Grant { gap, body } => (
            format::F_GRANT,
            json!({ "gap": gap, "grant": format!("{body:?}") }),
        ),
        Frame::Repeat { count } => (format::F_REPEAT, json!({ "count": count })),
        Frame::Take { gap, point, count, body } => (
            format::F_TAKE,
            json!({ "gap": gap, "point": format!("{point:?}"), "count": count, "arrival": format!("{:?}", body.arrival()) }),
        ),
        Frame::End { gap, ending } => (
            format::F_END,
            json!({ "gap": gap, "end": format!("{:?}", ending.kind()), "outcome": args_json(&ending.outcome()), "charge": ending.charge() }),
        ),
        Frame::HelperEnd { gap, ending } => (
            format::F_END,
            json!({ "gap": gap, "end": format!("{:?}", ending.kind()), "outcome": format!("{:?}", ending.outcome()), "residual": ending.residual() }),
        ),
    }
}

/// One block as it sits in the file, read without the index.
struct RawBlock {
    offset: u64,
    flags: u8,
    magic_ok: bool,
    stream: u32,
    seq: u64,
    len: u32,
    check: u64,
    check_ok: bool,
    complete: bool,
}

fn raw_blocks(bytes: &[u8], tape_id: Option<[u8; 16]>) -> Vec<RawBlock> {
    let mut blocks = Vec::new();
    let mut at = 0usize;
    while at < bytes.len() {
        let head = &bytes[at..(at + format::BLOCK_HEAD).min(bytes.len())];
        if head.len() < format::BLOCK_HEAD {
            blocks.push(RawBlock {
                offset: at as u64,
                flags: head[0],
                magic_ok: false,
                stream: 0,
                seq: 0,
                len: 0,
                check: 0,
                check_ok: false,
                complete: false,
            });
            break;
        }
        let stream = u32::from_le_bytes(head[4..8].try_into().unwrap());
        let seq = u64::from_le_bytes(head[8..16].try_into().unwrap());
        let len = u32::from_le_bytes(head[16..20].try_into().unwrap());
        let end = at + format::BLOCK_HEAD + len as usize + format::BLOCK_CHECK;
        let complete = end <= bytes.len() && len as usize <= format::MAX_LEN;
        let (check, check_ok) = if complete {
            let payload = &bytes[at + format::BLOCK_HEAD..end - format::BLOCK_CHECK];
            let check = u64::from_le_bytes(bytes[end - 8..end].try_into().unwrap());
            let ok = tape_id.is_some_and(|id| format::xxh3(&[&id, head, payload]) == check);
            (check, ok)
        } else {
            (0, false)
        };
        blocks.push(RawBlock {
            offset: at as u64,
            flags: head[0],
            magic_ok: head[1..4] == format::MAGIC,
            stream,
            seq,
            len,
            check,
            check_ok,
            complete,
        });
        if !complete {
            break;
        }
        at = end;
    }
    blocks
}

fn stop_text(error: &ReadError<std::io::Error>) -> String {
    match error {
        ReadError::Source(e) => format!("read error: {e}"),
        ReadError::Format(Stop::Damaged(b)) => format!("Damaged at block {b}"),
        ReadError::Format(stop) => format!("{stop:?}"),
    }
}

fn header_json(h: &Header) -> Value {
    let grants = match &h.kind {
        TapeKind::Run(g) => Some(debug(g)),
        TapeKind::Call => None,
    };
    json!({
        "format": format::FORMAT,
        "kind": match h.kind { TapeKind::Run(_) => "Run", TapeKind::Call => "Call" },
        "tapeId": hex(&h.tape_id),
        "identity": String::from_utf8_lossy(&h.identity),
        "identityHex": hex(&h.identity),
        "revision": hex(&h.revision),
        "chargePolicy": h.charge_policy,
        "limit": h.limit,
        "bound": h.bound,
        "chooser": format!("{:?}", h.chooser),
        "arg": shown(&h.arg),
        "grants": grants,
    })
}

/// Matches each decoded frame of one block to its bytes in the payload. DATA frames that
/// continue a carrier are not frames of their own after decoding; they are skipped here
/// and counted against the frame they continue.
struct Mapper {
    encoder: Encoder,
    /// Offset in the current payload; None once matching failed in this block.
    at: Option<usize>,
    /// The unmatched tail of the previous block: a frame that starts there and is
    /// completed by DATA frames in this block is decoded with this block's frames.
    carry: Option<(Vec<u8>, usize, Option<usize>)>,
    /// The encoder starts a block (forgets the previous task) before the first frame
    /// whose head is in the current block.
    reset: bool,
}

/// Where a frame's bytes are: the block (when it starts in an earlier block than the
/// one it was decoded with), the range in that block's payload, the bytes, and the
/// DATA frames skipped before it.
struct Placed {
    block: Option<Option<usize>>,
    start: usize,
    end: usize,
    bytes: Vec<u8>,
    data: usize,
}

impl Mapper {
    fn end_block(&mut self, payload: &[u8], block: Option<usize>) {
        self.carry = match self.at {
            Some(at) if at < payload.len() => Some((payload.to_vec(), at, block)),
            _ => None,
        };
    }

    fn block(&mut self) {
        self.reset = true;
        self.at = Some(0);
    }

    fn skip_data(payload: &[u8], mut at: usize) -> (usize, usize) {
        let mut skipped = 0;
        while payload.get(at) == Some(&format::F_DATA) {
            let mut c = format::Cursor::new(&payload[at + 1..]);
            if c.bytes().is_err() {
                break;
            }
            at += 1 + c.at;
            skipped += 1;
        }
        (at, skipped)
    }

    fn frame(&mut self, payload: &[u8], frame: &Frame) -> Option<Placed> {
        // A frame carried over from the previous block was encoded in that block's state.
        if self.carry.is_none() && std::mem::take(&mut self.reset) {
            self.encoder.new_block();
        }
        let encoded = self.encoder.frame(frame).ok();
        if std::mem::take(&mut self.reset) {
            self.encoder.new_block();
        }
        let (bytes, _) = encoded?;
        if let Some((prev, at, block)) = self.carry.take() {
            if prev.get(at..at + bytes.len()) == Some(bytes.as_slice()) {
                let (after, _) = Self::skip_data(payload, 0);
                self.at = Some(after);
                return Some(Placed { block: Some(block), start: at, end: at + bytes.len(), bytes, data: 0 });
            }
        }
        let start = self.at?;
        let (start, data) = Self::skip_data(payload, start);
        if payload.get(start..start + bytes.len()) == Some(bytes.as_slice()) {
            let end = start + bytes.len();
            let (after, _) = Self::skip_data(payload, end);
            self.at = Some(after);
            Some(Placed { block: None, start, end, bytes, data })
        } else {
            self.at = None;
            None
        }
    }
}

fn main() -> ExitCode {
    let mut args = std::env::args().skip(1);
    let mut path = None;
    let mut sites_path = None;
    let mut roots: Vec<(String, std::path::PathBuf)> = Vec::new();
    while let Some(a) = args.next() {
        match a.as_str() {
            "--sites" => sites_path = args.next(),
            // --root PREFIX=DIR: a site path starting with PREFIX reads its file from DIR.
            "--root" => {
                if let Some((prefix, dir)) = args.next().as_deref().and_then(|r| r.split_once('=')) {
                    roots.push((prefix.to_string(), dir.into()));
                }
            }
            _ => path = Some(a),
        }
    }
    let Some(path) = path else {
        eprintln!("usage: tape-json TAPE [--sites FILE] [--root PREFIX=DIR]...");
        return ExitCode::from(2);
    };
    let sites = sites_path.map(|p| read_sites(&p)).unwrap_or_default();
    let mut used_files: BTreeMap<String, ()> = BTreeMap::new();
    let bytes = match fs::read(&path) {
        Ok(b) => b,
        Err(e) => {
            eprintln!("tape-json: {path}: {e}");
            return ExitCode::from(2);
        }
    };
    let file = fs::File::open(&path).expect("reopen");
    let read_at = |offset: u64, buf: &mut [u8]| file.read_at(buf, offset);

    // The tape id sits in the root header block; the checks need it.
    let tape_id = bytes
        .get(format::BLOCK_HEAD + format::TAPE_ID_AT..format::BLOCK_HEAD + format::TAPE_ID_AT + 16)
        .map(|s| <[u8; 16]>::try_from(s).unwrap());
    let raw = raw_blocks(&bytes, tape_id);
    let mut block_of: BTreeMap<(u32, u64), usize> = BTreeMap::new();
    for (i, b) in raw.iter().enumerate() {
        if b.complete {
            block_of.entry((b.stream, b.seq)).or_insert(i);
        }
    }

    let mut error: Option<String> = None;
    let mut header = Value::Null;
    let mut streams = Vec::new();
    let mut frames_in_block: BTreeMap<usize, (usize, usize)> = BTreeMap::new();

    match Index::open(read_at) {
        Err(e) => error = Some(stop_text(&e)),
        Ok((mut index, h)) => {
            header = header_json(&h);
            let paths: Vec<_> = index.paths().collect();
            for (id, name) in paths {
                let mut blocks = index.take(id).expect("indexed stream");
                let mut stream_error = None;
                let mut entry = Value::Null;
                let mut frames = Vec::new();
                let mut decoder: Decoder = match blocks.decoder(read_at) {
                    Ok(d) => d,
                    Err(e) => {
                        streams.push(json!({ "id": id, "name": name, "error": stop_text(&e), "frames": [] }));
                        continue;
                    }
                };
                decoder.physical = true;
                let mut mapper = Mapper { encoder: Encoder::default(), at: Some(0), carry: None, reset: false };
                let mut seq = 0u64;
                let mut at = 0u64;
                let mut ended = None;
                let mut issued: BTreeMap<u64, Value> = BTreeMap::new();
                loop {
                    let (flags, payload) = match blocks.next(read_at) {
                        Ok(Some((flags, payload))) => (flags, payload.to_vec()),
                        Ok(None) => break,
                        Err(e) => {
                            stream_error = Some(stop_text(&e));
                            break;
                        }
                    };
                    seq += 1;
                    let block = block_of.get(&(id, seq)).copied();
                    mapper.block();
                    let (decoded, result) = decoder.block_prefix(&payload, flags & format::END != 0);
                    if let Some(e) = decoder.take_entry() {
                        entry = entry_json(&e);
                    }
                    let first = frames.len();
                    for frame in decoded {
                        at += 1;
                        let (kind, mut fields) = frame_json(&frame);
                        let range = mapper.frame(&payload, &frame);
                        let count = match &frame {
                            Frame::Repeat { count } => *count,
                            _ => 1,
                        };
                        let obj = fields.as_object_mut().unwrap();
                        obj.insert("at".into(), json!(at));
                        obj.insert("kind".into(), json!(kind_name(kind)));
                        obj.insert("block".into(), json!(block));
                        if let Some(p) = range {
                            if let Some(start_block) = p.block {
                                obj.insert("startBlock".into(), json!(start_block));
                            }
                            obj.insert("head".into(), json!(p.bytes[0]));
                            obj.insert("range".into(), json!([p.start, p.end]));
                            obj.insert("bytes".into(), json!(hex(&p.bytes[..p.bytes.len().min(4096)])));
                            obj.insert("bytesCut".into(), json!(p.bytes.len() > 4096));
                            if p.data > 0 {
                                obj.insert("dataBefore".into(), json!(p.data));
                            }
                        }
                        obj.insert("debug".into(), json!(debug(&frame)));
                        if let Some(site) = sites.get(&(id, at)) {
                            let v = site_json(site);
                            used_files.insert(v["path"].as_str().unwrap_or_default().to_string(), ());
                            if let Frame::Issue { task, .. } = &frame {
                                issued.insert(*task, v.clone());
                            }
                            obj.insert("site".into(), v);
                        } else if let Frame::Done { task, .. } = &frame {
                            if let Some(v) = issued.remove(task) {
                                obj.insert("site".into(), v);
                                obj.insert("siteFromIssue".into(), json!(true));
                            }
                        }
                        if matches!(frame, Frame::End { .. } | Frame::HelperEnd { .. }) {
                            ended = obj.get("end").cloned();
                        }
                        frames.push(fields);
                        at += count - 1;
                    }
                    if let Some(b) = block {
                        frames_in_block.insert(b, (first, frames.len()));
                    }
                    mapper.end_block(&payload, block);
                    if result.is_err() {
                        stream_error = Some(format!("Corrupt in block seq {seq}"));
                        break;
                    }
                }
                streams.push(json!({
                    "id": id,
                    "name": name,
                    "entry": entry,
                    "end": ended,
                    "error": stream_error,
                    "frames": frames,
                }));
            }
        }
    }

    let blocks: Vec<Value> = raw
        .iter()
        .enumerate()
        .map(|(i, b)| {
            let frames = frames_in_block.get(&i).map(|(a, z)| json!([a, z]));
            json!({
                "index": i,
                "offset": b.offset,
                "flags": b.flags,
                "magicOk": b.magic_ok,
                "stream": b.stream,
                "seq": b.seq,
                "len": b.len,
                "check": format!("{:016x}", b.check),
                "checkOk": b.check_ok,
                "complete": b.complete,
                "frames": frames,
                "head": hex(&bytes[b.offset as usize..(b.offset as usize + format::BLOCK_HEAD).min(bytes.len())]),
            })
        })
        .collect();

    let mut sources = serde_json::Map::new();
    for file in used_files.keys() {
        let text = roots
            .iter()
            .find_map(|(prefix, dir)| file.strip_prefix(prefix.as_str()).map(|rest| dir.join(rest)))
            .and_then(|p| fs::read_to_string(p).ok());
        sources.insert(file.clone(), json!(text));
    }

    let doc = json!({
        "sources": sources,
        "file": { "name": std::path::Path::new(&path).file_name().map(|n| n.to_string_lossy()), "size": bytes.len() },
        "header": header,
        "blocks": blocks,
        "streams": streams,
        "error": error,
    });
    println!("{doc}");
    ExitCode::SUCCESS
}

fn entry_json(e: &format::Entry) -> Value {
    let body = e.body();
    json!({
        "parent": e.parent,
        "spawn": e.spawn,
        "descriptor": String::from_utf8_lossy(body.descriptor.get(1..).unwrap_or_default()),
        "n": body.n,
        "bound": body.bound,
        "value": debug(&body.value),
    })
}

/// `STREAM<TAB>POSITION<TAB>path:line:column` lines, as `HIRSEL_TAPE_SITES` writes them.
fn read_sites(path: &str) -> BTreeMap<(u32, u64), String> {
    let text = fs::read_to_string(path).unwrap_or_default();
    text.lines()
        .filter_map(|l| {
            let mut f = l.splitn(3, '\t');
            Some(((f.next()?.parse().ok()?, f.next()?.parse().ok()?), f.next()?.to_string()))
        })
        .collect()
}

fn site_json(site: &str) -> Value {
    let mut parts = site.rsplitn(3, ':');
    let col = parts.next().and_then(|c| c.parse::<u64>().ok());
    let line = parts.next().and_then(|c| c.parse::<u64>().ok());
    match (parts.next(), line, col) {
        (Some(path), Some(line), Some(col)) => json!({ "path": path, "line": line, "col": col }),
        _ => json!({ "path": site, "line": null, "col": null }),
    }
}
