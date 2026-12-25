<div align="center">

# sidecar

**Lightweight, Rootless Linux User-Namespace Chroot Supervisor with PTY Streaming, 50 ms TCP Port Readiness Probing & Zero-Downtime `SIGUSR1` Restart**

**[English](./README.md)** | **[简体中文](./README_CN.md)** · **[🌐 Live Documentation](https://overkazaf.github.io/sidecar/)**

[![Stars](https://img.shields.io/github/stars/overkazaf/sidecar?style=flat-square&color=58a6ff)](https://github.com/overkazaf/sidecar/stargazers)
[![Language](https://img.shields.io/badge/Language-Pure_C_(~960_LOC)-A8B9CC?style=flat-square&logo=c&logoColor=black)](./sidecar.c)
[![Binary](https://img.shields.io/badge/Binary-35_KB_Stripped-2ea44f?style=flat-square&logo=linux&logoColor=white)](./Makefile)
[![Docs](https://img.shields.io/badge/Docs-GitHub_Pages-2ea44f?style=flat-square&logo=github)](https://overkazaf.github.io/sidecar/)
[![Last Commit](https://img.shields.io/github/last-commit/overkazaf/sidecar?style=flat-square&color=58a6ff)](https://github.com/overkazaf/sidecar/commits/main)
[![License](https://img.shields.io/github/license/overkazaf/sidecar?style=flat-square&color=58a6ff)](./LICENSE)

</div>

---

## Overview

`sidecar` is a **35 KB, single-file pure-C (`sidecar.c` + `-lutil`) process launcher and supervisor** purpose-built for running sandboxed Linux/Android rootfs binaries (such as rootfs bundles assembled with [`mini_rootfs`](https://github.com/overkazaf/mini_rootfs) or FairPlay audio decrypt daemons driving [`aria`](https://github.com/overkazaf/aria)) on standard Linux hosts — **with zero root privileges and zero container daemon overhead**.

By combining unprivileged Linux namespaces (`unshare(CLONE_NEWUSER | CLONE_NEWPID)`), `openpty()` pseudo-terminal allocation, non-blocking loopback TCP readiness gating, and a race-free self-pipe signal supervisor in one event loop, `sidecar` starts **7.5% faster** (`2163 ms`) and consumes **3% less memory** (`52.3 MB`) than closed-source wrapper binaries while delivering full production observability.

### Core Capabilities

- **Rootless User-Namespace Chroot (`--userns`, default)** — Calls `unshare(CLONE_NEWUSER | CLONE_NEWPID)` and maps the caller's UID/GID to `0` inside the namespace (`/proc/self/uid_map`, `/proc/self/gid_map`), enabling `chroot()` without `sudo`, `setuid` binaries, or Docker.
- **Real-Time Line-Buffered PTY Streaming** — Allocates a pseudo-terminal (`openpty()` + `TIOCSCTTY`) prior to namespace entry so child `stdout`/`stderr` switch from block-buffered pipe mode to line-buffered terminal mode, prefixing every line with `[sidecar] main: ` without ever deadlocking chatty binaries.
- **Interleaved 50 ms TCP Readiness Gate (`--wait-ports`, `--ready-fd`)** — Polls up to 16 loopback TCP ports (`SOCK_NONBLOCK` + `poll()`) inside the PTY drain loop and writes `"\1\n"` to `--ready-fd` once all ports accept connections (fires at most once across restarts for clean `systemd` integration).
- **In-Process `SIGUSR1` Graceful Restart** — Terminates the active child (`SIGTERM` -> configurable `--grace-secs` -> `SIGKILL`), reaps it, and immediately re-spawns a new generation under the **same `sidecar` PID** — refreshing stale session/auth state with zero supervisor downtime.
- **Machine-Readable Telemetry (`--json-events`)** — Emits monotonic millisecond JSON lifecycle events on `stderr` (`chroot_ready`, `spawning`, `child_forked`, `port_probe_first`, `port_ready_all`, `child_restart_ack`, `child_exited`).

---

## Architecture & Supervision Loop

```mermaid
flowchart LR
    subgraph Caller["Orchestrator / Operator"]
        ARIA["aria / aria_sidecar.py<br/>or systemd unit"]
        SIG["Signals<br/>SIGTERM / SIGINT (shutdown)<br/>SIGUSR1 (in-process restart)"]
    end

    subgraph Sidecar["sidecar Supervisor (~960 LOC C, 35 KB binary)"]
        PIPE["Self-Pipe Event Loop<br/>poll(master_fd, signal_pipe)"]
        PTY["PTY Multiplexer<br/>openpty() -> line-buffered<br/>[sidecar] main: stdout"]
        PROBE["TCP Readiness Probe<br/>--wait-ports 47010,47020<br/>50 ms non-blocking connect()"]
        EVT["Telemetry & Ready Gate<br/>--json-events (stderr)<br/>--ready-fd N ('\\1\\n')"]
    end

    subgraph Sandbox["Rootless Linux Namespace (CLONE_NEWUSER | CLONE_NEWPID)"]
        MAP["UID/GID Map: host uid -> 0<br/>chroot('./rootfs') + chdir('/')"]
        BIN["Child Daemon (/system/bin/main)<br/>Android Bionic / mini_rootfs payload"]
        P1["TCP 127.0.0.1:47010<br/>Full-Duplex Sample Decrypt"]
        P2["TCP 127.0.0.1:47020<br/>HLS Master Playlist m3u8"]
    end

    SIG --> PIPE
    PIPE --> PTY
    PIPE --> PROBE
    PROBE --> EVT --> ARIA
    PIPE -->|"fork() + execve()"| MAP --> BIN
    BIN --> P1 & P2
    BIN -.->|"slave PTY fd"| PTY
    PROBE -.->|"loopback probe"| P1 & P2
    ARIA <-->|"TCP_NODELAY RPC"| P1 & P2
```

---

## Benchmark & Feature Matrix

### 1. Comparison Against Linux Sandboxes & Process Supervisors

| Feature | `sidecar` | `bubblewrap` (`bwrap`) | `firejail` | `s6-supervise` |
| :--- | :--- | :--- | :--- | :--- |
| **Design Goal** | Rootless chroot + PTY + TCP readiness + supervisor in 1 binary | General unprivileged container/mount sandbox | Desktop application security sandbox | skarnet process supervision suite |
| **Privilege Model** | **Unprivileged (`CLONE_NEWUSER \| CLONE_NEWPID`)** | Unprivileged user namespaces | **Setuid `root` binary** | Runs as caller (no built-in chroot/userns) |
| **PTY Line-Buffered Drain** | **Built-in (`openpty`, non-blocking)** | No (inherits caller stdio/pipes) | Optional `--tty` | External (`s6-log` pipe) |
| **TCP Port Readiness Probe** | **Built-in (`--wait-ports`, 50 ms tick + `--ready-fd`)** | None | None | Requires external readiness check script |
| **In-Process Hot Restart** | **`kill -USR1` (PID preserved, generation counter)** | No (must re-exec wrapper) | No | `s6-svc -r` (multi-binary Supervision tree) |
| **Structured JSON Telemetry** | **Built-in (`--json-events` on `stderr`)** | None | None | Plaintext / tai64n logs |
| **Footprint & Dependencies** | **35 KB single C file (`cc + -lutil`)** | ~50 KB (Meson + libcap) | ~1.5 MB + profiles | ~300 KB+ (`skalibs` + `execline` + `s6`) |

### 2. Controlled Production Benchmark (Dell PowerEdge R730, 80 Cores, 94 GB RAM, Ubuntu 22.04)

Evaluated on a 47.7 MB Hi-Res ALAC 24-bit/48 kHz track (2,650 encrypted samples). Full methodology in [`docs/BENCHMARK.md`](./docs/BENCHMARK.md).

| Metric | `zhaarey/wrapper` | `glomatico/wrapper-v2` | **`sidecar` v4** | Advantage |
| :--- | :--- | :--- | :--- | :--- |
| **Cold Startup (median)** | 2,338 ms | ~5,000 – 8,000 ms *(est.)* | **2,163 ms** | **7.5% faster startup** |
| **Pipelined Decrypt Throughput** | 15.0 MB/s (3.18 s) | ~15.0 MB/s | **15.3 MB/s (3.12 s)** | Native peak throughput |
| **Resident Memory (RSS)** | 53.8 MB | ~150 – 200 MB *(est.)* | **52.3 MB** | **3% lower RAM, ~3× lighter than Docker** |
| **Artifact Size** | 20 KB binary | ~200 – 500 MB container image | **35 KB stripped binary** | Zero image / registry overhead |
| **Build Toolchain & Time** | Prebuilt closed binary | Rust + Android NDK + CMake (~15 min) | **`cc -O2 -lutil` (< 1 sec)** | Instant single-command build |
| **Source Code Auditability** | Closed source | Open (Rust + C++) | **Open (~960 LOC pure C)** | 100% auditable single file |
| **PTY Live Log Forwarding** | No (block-buffered pipe) | No | **Yes (`openpty`)** | Surfaces real-time auth/init output |
| **TCP Readiness & Hot Restart** | No | External Rust/Docker restart | **`--wait-ports` + `SIGUSR1`** | Stable PID for `systemd` & `aria` |

---

## Build & Installation

### Requirements

- Linux kernel with unprivileged user namespaces enabled (default on Ubuntu, Debian, Fedora, Arch):
  ```bash
  cat /proc/sys/kernel/unprivileged_userns_clone  # 1 (if sysctl exists)
  ```
- Any C99/C11 compiler (`gcc` or `clang`) and `libc` (`libutil` for `openpty`).

### Compile

```bash
git clone https://github.com/overkazaf/sidecar.git
cd sidecar

make
# Equivalent one-liner:
# cc -O2 -Wall -Wextra -Wno-unused-parameter -o sidecar sidecar.c -lutil

# Optional system-wide install (/usr/local/bin/sidecar)
sudo make install
```

> **Note on `/dev/urandom` in v4 rootless mode:** Because v4 slims namespace creation to `CLONE_NEWUSER | CLONE_NEWPID` (omitting `CLONE_NEWNS` for 7.5% faster cold startup), bind-mount `/dev/urandom` into `<rootfs>/dev/urandom` once on the host (`sudo mount --bind /dev/urandom ./rootfs/dev/urandom`), or run legacy root chroot mode via `sudo ./sidecar --no-userns ...` which creates `/dev/{urandom,random,null,zero}` and seeds `/etc/resolv.conf` automatically.

---

## Usage Examples

### 1. Headless Launch with TCP Port Readiness Gate

```bash
./sidecar --rootfs ./rootfs --bin /system/bin/main \
  --wait-ports 47010,47020 --verbose \
  -- -M 47020 -D 47010 -F
```

### 2. Initial Authentication (Interactive PTY Login Visible in Real Time)

```bash
./sidecar --rootfs ./rootfs --bin /system/bin/main \
  --wait-ports 47010,47020 --verbose \
  -- -M 47020 -D 47010 --login=user@example.com:password
```

### 3. Multi-Instance Parallel Pool (4× Album Throughput with `aria`)

```bash
for i in 0 1 2 3; do
  ./sidecar --rootfs ./rootfs --bin /system/bin/main \
    --wait-ports $((47010+i)),$((47020+i)) \
    --json-events \
    -- -H 127.0.0.1 -D $((47010+i)) -M $((47020+i)) -F &
done
```

Or let [`aria`](https://github.com/overkazaf/aria)'s supervisor manage the pool automatically with health checks and exponential backoff:

```bash
python3 aria_sidecar.py -F --instances 4 --base-port 47010
```

### 4. Zero-Downtime Child Refresh (`SIGUSR1`)

```bash
# Gracefully terminates current child, waits up to --grace-secs, and re-forks under the same sidecar PID
kill -USR1 $(pgrep -f sidecar)
```

### 5. Structured JSON Lifecycle Events (`--json-events`)

```bash
./sidecar --json-events --rootfs ./rootfs --bin /system/bin/main \
  --wait-ports 47010,47020 -- -M 47020 -D 47010 -F
```

```json
{"t":142018,"event":"chroot_ready"}
{"t":142019,"event":"spawning","generation":1}
{"t":142022,"event":"child_forked","pid":28419}
{"t":142022,"event":"ports_waiting"}
{"t":142022,"event":"child_supervising","pid":28419}
{"t":144180,"event":"port_probe_first","port":47010}
{"t":144184,"event":"port_probe_first","port":47020}
{"t":144184,"event":"port_ready_all"}
```

---

## Complete CLI Reference

```text
sidecar [sidecar-flags...] [--] [child-args...]
```

All unrecognized flags before `--` and every argument after `--` are passed verbatim to `--bin` (100% drop-in compatible with legacy `wrapper -M 20020 -D 10020` invocations).

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--rootfs PATH` | `./rootfs` | Target root filesystem directory to `chroot` into |
| `--bin PATH` | `/system/bin/main` | Executable path inside the chroot (also set as child `argv[0]`) |
| `--cwd-in-chroot PATH` | `/` | Working directory set via `chdir()` after `chroot(".")` |
| `--userns` | *(enabled)* | Enter unprivileged `CLONE_NEWUSER \| CLONE_NEWPID` namespace (no root required) |
| `--no-userns` | *(disabled)* | Use privileged `chroot()` + auto-seed `/etc/resolv.conf` & `mknod` `/dev/*` (requires root) |
| `--wait-ports P[,P..]` | *(none)* | Comma-separated list of up to 16 loopback TCP ports to probe every 50 ms |
| `--wait-timeout N` | `120` | Maximum seconds to wait for `--wait-ports` before emitting `port_probe_timeout` |
| `--ready-fd N` | `-1` *(off)* | File descriptor to write `"\1\n"` to once ports become ready (signals once per lifetime) |
| `--grace-secs N` | `10` | Grace window in seconds between forwarding `SIGTERM` and escalating to `SIGKILL` |
| `--pid-file PATH` | *(none)* | Write active child PID to `PATH` on each generation spawn |
| `--no-pty` | *(disabled)* | Skip `openpty()` allocation and inherit standard pipes/fds |
| `--no-dns-seed` | *(disabled)* | Skip copying `/etc/{resolv.conf,hosts,nsswitch.conf,services}` in `--no-userns` mode |
| `--json-events` | *(disabled)* | Emit one-line structured JSON lifecycle telemetry to `stderr` |
| `--verbose`, `-v` | *(disabled)* | Log detailed namespace, chroot, and setup diagnostics to `stderr` |
| `--help`, `-h` | — | Print CLI usage and signal semantics |

### Lifecycle Signals

| Signal | Action |
| :--- | :--- |
| `SIGINT`, `SIGTERM`, `SIGHUP`, `SIGQUIT` | Forwarded immediately to child; escalates to `SIGKILL` if child does not exit within `--grace-secs`, then `sidecar` exits with child status |
| `SIGUSR1` | **Graceful in-process restart**: sends `SIGTERM` to child (never `SIGUSR1`), waits up to `--grace-secs`, reaps child, increments `generation`, and re-spawns with identical arguments |

---

## `systemd` Production Unit

```ini
[Unit]
Description=sidecar Rootless Sandbox Supervisor
After=network.target

[Service]
Type=simple
User=aria
ExecStart=/usr/local/bin/sidecar \
  --userns \
  --rootfs /opt/aria/rootfs \
  --bin /system/bin/main \
  --wait-ports 47010,47020 \
  --grace-secs 10 \
  --json-events \
  -- -H 127.0.0.1 -M 47020 -D 47010 -F
ExecReload=/bin/kill -USR1 $MAINPID
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

---

## Companion Ecosystem Trilogy

`sidecar` bridges low-level ELF rootfs construction and high-level lossless audio streaming APIs:

| Repository | Layer | Role |
| :--- | :--- | :--- |
| **[`mini_rootfs`](https://github.com/overkazaf/mini_rootfs)** | **ELF Loader & Minimal Rootfs** | Pure-C Bionic-style ELF64 dynamic linker (`mini_dlopen`/`mini_dlsym`) and minimal Linux/Android rootfs builder |
| **[`sidecar`](https://github.com/overkazaf/sidecar)** *(this repo)* | **Rootless Namespace Supervisor** | 35 KB unprivileged `CLONE_NEWUSER \| CLONE_NEWPID` chroot launcher with PTY line-buffered output, 50 ms TCP readiness probes, and `SIGUSR1` hot restart |
| **[`aria`](https://github.com/overkazaf/aria)** | **Lossless Audio HTTP API** | Python Apple Music REST service & CLI delivering AAC 256k and Hi-Res ALAC (24-bit / 48–192 kHz) at 15.3 MB/s via full-duplex pipelined TCP RPC to `sidecar` (`:47010` / `:47020`) |

### Acknowledgments

Inspired by pioneering work in the Linux sandbox and Apple Music decrypt communities:
- [**zhaarey/wrapper**](https://github.com/zhaarey/wrapper) — original FairPlay chroot wrapper on Linux
- [**glomatico/wrapper-v2**](https://github.com/glomatico/wrapper-v2) — Rust + Docker supervisor architecture
- [**WorldObservationLog/AppleMusicDecrypt**](https://github.com/WorldObservationLog/AppleMusicDecrypt) — protocol research & tooling

---

## License

Released under the [MIT License](./LICENSE).
