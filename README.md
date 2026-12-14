# hirsel-tape-debugger

A prototype visualizer for Hirsel tapes (format 34). It shows the file's blocks, each
unit's stream of frames, the schedule the frames imply, and the bytes of every frame and
block head.

| Path | Holds |
|---|---|
| `tape-json/` | Rust CLI: decodes a tape with `hirsel-tape-format` (the replay decoder, by path from `../hirsel`) and prints JSON. It also reads raw block heads itself, so damaged tapes still show their layout, and maps each frame back to its bytes by re-encoding it and matching the payload. |
| `app/` | SvelteKit 3 app built from metrical-ui registry components (theme, panel, property-grid, json-tree, data-table, sequence, timeline, trace-tracks, waterfall, time-window, hex-view, shortcut-sheet, hash, kv-inline, status, toggle-group, resizable, select, button, empty). The tape-specific views stay in `app/src/lib/tape-debugger/`; `trace.ts` maps the trace onto the registry's trace views. |
| `fixtures/` | Tapes: `tasks-demo` (recorded from `fixtures-src/tasks-demo`), `units-demo-panic` (a recording cut short by a runtime panic), the four test tapes from `hirsel-core-rt/src/tape/testdata`, and `net-damaged` (one byte flipped). |
| `scripts/fixtures.sh` | Builds `tape-json` and decodes `fixtures/*.tape` into `app/static/fixtures/`. |
| `scripts/live-orders.sh` | Records `examples/live-orders` into `live/` for the live view. |

## Run it

```sh
scripts/fixtures.sh
cd app && pnpm install && pnpm dev --host 127.0.0.1 --port 5180
```

Open `http://127.0.0.1:5180/`. Pick a fixture, or open or drop a `.tape`: the dev server's
`/api/decode` runs `tape-json` on it (`TAPE_JSON` overrides the binary path). Links take
`?f=<fixture>&view=frames|sequence|schedule&at=<position>&block=<index>&stream=<id>`.

Keys: `j`/`k` step, `v` view, `b` the frame's block, `/` find, `esc` back.

## Views

- **frames**: every frame of the selected stream with position, kind, task, event gap and a
  one-line summary; kind toggles filter it.
- **sequence**: scheduler, tasks and host as lanes. TURN and WAKE go from the scheduler to
  a task, ISSUE and OP from a task to the host, DONE back.
- **schedule**: each task's turns as spans over frame position, with its operations as points.
- **source**: the program's and the toolchain's source under the frames. Each line shows how
  many frames its provider calls made; the selected frame's line and column are marked, and
  clicking a line steps through its frames. TURN, WAIT and WAKE have no call of their own, so
  they show their task's last call, dimmed. DONE takes its ISSUE's line.
- **inspector**: the frame's fields, its head byte split into kind, task, slice and pump bits,
  its bytes with each field coloured, and the decoded value; or a block's head, flags and check.

## Recording a tape with source positions

A tape holds no source positions. The `tape-debugger-sites` branch of hirsel (worktree
`/workspace/hirsel-tape-sites`, uncommitted) adds `HIRSEL_TAPE_SITES=FILE` to the recording
runtime (`crates/hirsel-core-rt/src/tape/sites.rs`): it writes `STREAM<TAB>POSITION<TAB>path:line:col`
for each ISSUE and OP frame, from the site every provider request carries. Put the file
beside the tape as `fixtures/<name>.sites` and the program in `fixtures-src/<name>/`.

```sh
# in /workspace/hirsel-tape-sites, with the pinned LLVM of the main checkout
LLVM_SYS_231_PREFIX=/workspace/hirsel/tools/buck2/toolchains/llvm-files \
cargo rustc -p hirsel-core-rt --release --features standalone,record --crate-type staticlib \
  --target-dir target/tape-debugger-rt          # in ../hirsel
hirsel run APP --backend cranelift --cc CLANG_WITH_LLD \
  --runtime target/tape-debugger-rt/release/libhirsel_core_rt.a \
  --record OUT.tape --grant Stdout --grant Clock --grant Tasks   # with HIRSEL_TAPE_SITES=OUT.sites
```

## Trace view

The **trace** view (`v` cycles to it, or `?view=trace`) reads an OpenTelemetry-style span tree off the tape:
unit → task → library call → host operation → wait. Nothing extra is recorded; it uses:

- **tasks**: each task id; named after the function its first call in the program's own code sits in.
  Local spawns are not on the tape, so every task's parent is task 0 (marked inferred).
- **calls**: consecutive frames of a task whose innermost site is in another function (needs a `.sites`
  sidecar and sources); a call ends when the function changes or one of its sites comes round again.
- **host operations**: OP frames, ISSUE with its DONE; an OP that parked the task spans that wait.
- **time**: MONO_NS outcomes are zig-zag deltas from the clock's previous reading and SLEEP_UNTIL carries
  its absolute deadline, which also dates the WAKE. A frame between readings takes the last one. Without
  readings the axis is frame positions. The first WALL_MS reading anchors Unix time.

**export OTLP** downloads the trace as OTLP/JSON (trace id = tape id, span ids from stream, kind and
position), for Jaeger, Tempo or any OpenTelemetry collector. Logic: `app/src/lib/trace.ts`.

## The large example: `orders`

`fixtures-src/orders/main.hirsel` is an order pipeline. The root task deals orders round-robin to four worker
tasks over channels. Each worker logs every order as a JSON line on stderr through `std.trace`, prices it, and
every 16th order waits 50–400 µs on the clock. `main N` processes N orders. The fixture is N = 10000:
286 KB of tape, 35,667 frames and 42,540 spans over 196 ms.
`fixtures-src/orders/toolchain/std/` keeps the std files the compiler built it with, so the sites line up.

Recorded with the hooked record runtime (see `bench/`), from the hirsel checkout:

    hirsel build ../hirsel-tape-debugger/fixtures-src/orders --set build.recording=true --backend cranelift \
      --runtime ../hirsel-tape-debugger/bench/rt/hooked.a \
      --grant Tasks --grant Stdout --grant Stderr --grant Clock -o orders
    HIRSEL_RECORD=orders.tape HIRSEL_TAPE_SITES=orders.sites ./orders 10000 2>/dev/null

## Live tapes

The debugger can follow a tape while the program is still recording it. Put the recording in
`live/` (the app's `LIVE_DIR`): `NAME.tape`, with `NAME.sites` from `HIRSEL_TAPE_SITES` for
source positions, and `NAME.roots` (one `PREFIX=DIR` per line) for where those positions'
files are. The tape menu lists it as `live:NAME`, and `/?live=NAME` opens it.

```sh
scripts/live-orders.sh 20000 3000      # 20,000 orders, each waiting 3 ms: about 15 s
```

`examples/live-orders` is `orders` with every order waiting PAUSE µs, so a run lasts long
enough to watch. The script builds it once into `bench/bin/` with the hooked record runtime;
set `CC_WRAPPER` to a C compiler that links against the host's libc if the toolchain's own
link kit is older than the runtime archive.

How it works:

- `tape-json TAPE --follow` polls the file every 100 ms. When it has grown, it checks the
  blocks again, decodes the new ones on each stream (keeping each stream's decoder state
  between passes) and prints one JSON event per line: the header, streams, each block's
  frames, the stream ends, new blocks, source files and a tick with the size. It exits once
  every stream has ended.
- `/api/live/NAME` runs it and streams its output; closing the page stops it.
- The page rebuilds the `Tape` from the events and hands the views a new copy at most every
  500 ms, and no sooner than three times the last rebuild took. The header shows
  `recording` until every stream has ended.
- In the trace tracks, `End` jumps to the end of the run; a window that reaches the end then
  follows it as the run grows.

Limits:

- Frames appear when the recorder seals a block: every 64 KiB or 21,845 frames per stream, and
  at the stream's end. A busy program seals blocks many times a second; a quiet one can hold
  a block open for minutes, and an idle stream shows nothing until it ends. Sealing on a timer
  would need a change to the runtime's recorder.
- The views rebuild from the whole tape on every update. That takes about 0.7 s for the trace
  of a 170,000-frame run, so updates slow down and the page pauses briefly as a long run
  grows. Building the trace incrementally would fix that.
