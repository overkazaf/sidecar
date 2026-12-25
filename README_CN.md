<div align="center">

# sidecar

**轻量级无 Root Linux 用户命名空间 Chroot 守护启动器 —— 内置 PTY 实时日志流、50 ms TCP 端口就绪探测与 `SIGUSR1` 零停机热重启**

**[English](./README.md)** | **[简体中文](./README_CN.md)** · **[🌐 在线技术文档](https://overkazaf.github.io/sidecar/)**

[![Stars](https://img.shields.io/github/stars/overkazaf/sidecar?style=flat-square&color=58a6ff)](https://github.com/overkazaf/sidecar/stargazers)
[![Language](https://img.shields.io/badge/Language-Pure_C_(~960_LOC)-A8B9CC?style=flat-square&logo=c&logoColor=black)](./sidecar.c)
[![Binary](https://img.shields.io/badge/Binary-35_KB_Stripped-2ea44f?style=flat-square&logo=linux&logoColor=white)](./Makefile)
[![Docs](https://img.shields.io/badge/Docs-GitHub_Pages-2ea44f?style=flat-square&logo=github)](https://overkazaf.github.io/sidecar/)
[![Last Commit](https://img.shields.io/github/last-commit/overkazaf/sidecar?style=flat-square&color=58a6ff)](https://github.com/overkazaf/sidecar/commits/main)
[![License](https://img.shields.io/github/license/overkazaf/sidecar?style=flat-square&color=58a6ff)](./LICENSE)

</div>

---

## 项目简介

`sidecar` 是一个**编译后仅 35 KB、单文件纯 C（`sidecar.c` + `-lutil`）实现的无特权沙箱进程启动器与守护器**，专为在标准 Linux 服务器上隔离运行极简 Linux/Android Rootfs 载荷（例如使用 [`mini_rootfs`](https://github.com/overkazaf/mini_rootfs) 构建的动态库运行环境，或支撑 [`aria`](https://github.com/overkazaf/aria) 的 FairPlay 无损音频解密守护进程）而设计——**全程无需 `root` 权限，亦无需安装 Docker/Podman 容器守护进程**。

通过将 Linux 非特权用户/PID 命名空间（`unshare(CLONE_NEWUSER | CLONE_NEWPID)`）、`openpty()` 伪终端流转发、非阻塞本地回环 TCP 端口探测以及基于 Self-Pipe 的无竞态信号治理融合进单个 `poll()` 事件循环，`sidecar` 在实测中比闭源 `wrapper` **冷启动快 7.5%（`2163 ms`）、内存占用降低 3%（`52.3 MB`）**，同时补齐了生产环境亟需的可观测性与自愈能力。

### 核心特性

- **无 Root 用户命名空间隔离 (`--userns`，默认开启)** — 调用 `unshare(CLONE_NEWUSER | CLONE_NEWPID)` 并将宿主机普通用户 UID/GID 映射为命名空间内的 `0`（写入 `/proc/self/uid_map` 与 `gid_map`），无需 `sudo`、无需 `setuid` 二进制即可安全执行 `chroot()`。
- **PTY 行缓冲实时输出转发** — 在进入命名空间前调用 `openpty()` + `TIOCSCTTY` 为子进程分配伪终端，使子进程 `stdout`/`stderr` 自动切换为行缓冲模式并以 `[sidecar] main: ` 前缀实时输出，彻底解决管道全缓冲导致的登录/初始化日志“黑盒静默”及写阻塞死锁问题。
- **50 ms 交错式 TCP 端口就绪门控 (`--wait-ports`、`--ready-fd`)** — 在读取 PTY 输出的同一个 `poll()` 循环内以 50 ms 间隔发起非阻塞 TCP 探测，所有端口就绪后向 `--ready-fd` 写入一次 `"\1\n"`（跨热重启最多触发一次，避免上游服务管理器重复收到伪就绪通知）。
- **`SIGUSR1` 进程内优雅热重启** — 收到 `SIGUSR1` 后自动向当前子进程发送 `SIGTERM`（超时 `--grace-secs` 后升级为 `SIGKILL`），回收子进程后立即在**不改变 `sidecar` 主进程 PID** 的前提下重新 `fork` 新一代实例（`generation++`），轻松刷新过期的鉴权会话状态。
- **结构化 JSON 生命周期遥测 (`--json-events`)** — 在 `stderr` 输出带单调递增毫秒时间戳的单行 JSON 事件（`chroot_ready`、`spawning`、`child_forked`、`port_probe_first`、`port_ready_all`、`child_restart_ack`、`child_exited`），开箱对接监控与日志采集。

---

## 系统架构与事件循环

```mermaid
flowchart LR
    subgraph Caller["上游编排与运维控制"]
        ARIA["aria / aria_sidecar.py<br/>或 systemd 服务单元"]
        SIG["生命周期信号<br/>SIGTERM / SIGINT (优雅退出)<br/>SIGUSR1 (进程内热重启)"]
    end

    subgraph Sidecar["sidecar 守护主进程 (~960 行纯 C, 35 KB)"]
        PIPE["Self-Pipe 核心事件循环<br/>poll(master_fd, signal_pipe)"]
        PTY["PTY 伪终端转发层<br/>openpty() -> 行缓冲实时日志<br/>[sidecar] main: stdout"]
        PROBE["TCP 端口就绪探测器<br/>--wait-ports 47010,47020<br/>50 ms 非阻塞 connect()"]
        EVT["遥测事件与就绪通知<br/>--json-events (stderr)<br/>--ready-fd N ('\\1\\n')"]
    end

    subgraph Sandbox["无特权 Linux 命名空间 (CLONE_NEWUSER | CLONE_NEWPID)"]
        MAP["UID/GID 映射: 宿主机 uid -> 0<br/>chroot('./rootfs') + chdir('/')"]
        BIN["沙箱子进程 (/system/bin/main)<br/>Android Bionic / mini_rootfs 载荷"]
        P1["TCP 127.0.0.1:47010<br/>全双工流水线音频样本解密"]
        P2["TCP 127.0.0.1:47020<br/>HLS 主播放列表 m3u8 解析"]
    end

    SIG --> PIPE
    PIPE --> PTY
    PIPE --> PROBE
    PROBE --> EVT --> ARIA
    PIPE -->|"fork() + execve()"| MAP --> BIN
    BIN --> P1 & P2
    BIN -.->|"slave PTY 文件描述符"| PTY
    PROBE -.->|"本地回环非阻塞探测"| P1 & P2
    ARIA <-->|"TCP_NODELAY 高吞吐 RPC"| P1 & P2
```

---

## 开源方案横向对比与基准评测

### 1. 与主流 Linux 沙箱及进程守护方案对比

| 对比维度 | `sidecar` | `bubblewrap` (`bwrap`) | `firejail` | `s6-supervise` |
| :--- | :--- | :--- | :--- | :--- |
| **设计定位** | 单二进制集成无 root chroot + PTY + 端口就绪 + 进程热重启 | 通用非特权容器/挂载命名空间沙箱 | 桌面应用安全隔离沙箱 | skarnet 轻量级进程监管套件 |
| **特权需求** | **零特权 (`CLONE_NEWUSER \| CLONE_NEWPID`)** | 非特权用户命名空间 | **依赖 `setuid root` 特权二进制** | 普通用户运行（不含内置 chroot/userns） |
| **PTY 实时行缓冲抽水** | **原生内置 (`openpty` 非阻塞防死锁)** | 无（直接继承父进程管道） | 可选 `--tty` | 需配合外部管道日志工具 |
| **TCP 端口就绪探测** | **原生内置 (`--wait-ports` 50 ms + `--ready-fd`)** | 无 | 无 | 需编写外部就绪探测脚本 |
| **进程内零停机热重启** | **`kill -USR1`（主 PID 不变，代数自增）** | 不支持（需整个进程重拉） | 不支持 | `s6-svc -r`（需部署完整多进程监管树） |
| **结构化 JSON 事件流** | **原生内置 (`--json-events`)** | 无 | 无 | 纯文本 / tai64n 时间戳日志 |
| **体积与构建依赖** | **35 KB 单 C 文件 (`cc + -lutil`)** | ~50 KB (Meson + libcap) | ~1.5 MB + 策略配置 | ~300 KB+ (`skalibs` + `execline` + `s6`) |

### 2. 生产级受控基准测试（Dell PowerEdge R730，80 核，94 GB 内存，Ubuntu 22.04）

测试曲目：47.7 MB Hi-Res ALAC 24-bit/48 kHz 无损音轨（共 2,650 个加密样本）。完整实验方法详见 [`docs/BENCHMARK.md`](./docs/BENCHMARK.md)。

| 性能指标 | `zhaarey/wrapper` | `glomatico/wrapper-v2` | **`sidecar` v4** | 核心优势 |
| :--- | :--- | :--- | :--- | :--- |
| **冷启动耗时 (中位数)** | 2,338 ms | ~5,000 – 8,000 ms *(估算)* | **2,163 ms** | **比闭源 wrapper 快 7.5%** |
| **流水线解密吞吐率** | 15.0 MB/s (3.18 s) | ~15.0 MB/s | **15.3 MB/s (3.12 s)** | 跑满原生解密吞吐上限 |
| **常驻内存占用 (RSS)** | 53.8 MB | ~150 – 200 MB *(估算)* | **52.3 MB** | **省 3% 内存，仅为容器方案的 ~1/3** |
| **分发产物体积** | 20 KB 二进制 | ~200 – 500 MB Docker 镜像 | **35 KB 二进制 (strip)** | 零镜像拉取与守护进程开销 |
| **编译依赖与耗时** | 闭源预编译 | Rust + Android NDK + CMake (~15 分钟) | **`cc -O2 -lutil` (< 1 秒)** | 秒级单命令原生编译 |
| **代码可审计性** | 闭源黑盒 | 开源 (Rust + C++) | **开源 (~960 行纯 C)** | 单文件 100% 透明可审计 |
| **PTY 实时日志输出** | 无（全缓冲静默） | 无 | **内置 (`openpty`)** | 实时观测登录与初始化进度 |
| **端口就绪与热重启** | 无 | 依赖外部容器/Supervisor 重启 | **`--wait-ports` + `SIGUSR1`** | 保持主 PID 稳定，无缝对接 `systemd` |

---

## 编译与安装

### 系统前提

- 开启非特权用户命名空间的 Linux 内核（Ubuntu、Debian、Fedora、Arch 等主流发行版默认开启）：
  ```bash
  cat /proc/sys/kernel/unprivileged_userns_clone  # 若存在该 sysctl，应为 1
  ```
- 任意 C99/C11 编译器（`gcc` 或 `clang`）及标准库 `libutil`。

### 一键编译

```bash
git clone https://github.com/overkazaf/sidecar.git
cd sidecar

make
# 等价单行命令:
# cc -O2 -Wall -Wextra -Wno-unused-parameter -o sidecar sidecar.c -lutil

# 可选：安装到 /usr/local/bin/sidecar
sudo make install
```

> **关于 v4 无 Root 模式下 `/dev/urandom` 的说明：** v4 版本将命名空间精简为 `CLONE_NEWUSER | CLONE_NEWPID`（移除了 `CLONE_NEWNS` 以换取 7.5% 的冷启动提速），因此需在宿主机提前执行一次 `sudo mount --bind /dev/urandom ./rootfs/dev/urandom`；若在具备 `root` 的传统环境中运行，也可使用 `sudo ./sidecar --no-userns ...`，程序将自动通过 `mknod` 创建 `/dev/{urandom,random,null,zero}` 并拷贝 `/etc/resolv.conf` 等 DNS 配置。

---

## 使用示例

### 1. 标准无头启动与端口就绪探测

```bash
./sidecar --rootfs ./rootfs --bin /system/bin/main \
  --wait-ports 47010,47020 --verbose \
  -- -M 47020 -D 47010 -F
```

### 2. 首次交互式登录认证（通过 PTY 实时打印认证进度）

```bash
./sidecar --rootfs ./rootfs --bin /system/bin/main \
  --wait-ports 47010,47020 --verbose \
  -- -M 47020 -D 47010 --login=user@example.com:password
```

### 3. 多实例并行解密池（配合 `aria` 实现 4 倍整张专辑并发吞吐）

```bash
for i in 0 1 2 3; do
  ./sidecar --rootfs ./rootfs --bin /system/bin/main \
    --wait-ports $((47010+i)),$((47020+i)) \
    --json-events \
    -- -H 127.0.0.1 -D $((47010+i)) -M $((47020+i)) -F &
done
```

或者直接使用 [`aria`](https://github.com/overkazaf/aria) 内置的多实例编排器（自带定时健康检查与指数退避重拉）：

```bash
python3 aria_sidecar.py -F --instances 4 --base-port 47010
```

### 4. `SIGUSR1` 零停机热刷新子进程

```bash
# 优雅终止当前子进程并在同一 sidecar PID 下重新拉起新实例
kill -USR1 $(pgrep -f sidecar)
```

### 5. 结构化 JSON 遥测事件流 (`--json-events`)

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

## 命令行参数完整参考

```text
sidecar [sidecar参数...] [--] [子进程参数...]
```

`--` 之前未被 `sidecar` 识别的参数以及 `--` 之后的所有参数均会原样透传给子进程，100% 向下兼容旧版 `wrapper -M 20020 -D 10020` 调用方式。

| 参数 | 默认值 | 功能说明 |
| :--- | :--- | :--- |
| `--rootfs PATH` | `./rootfs` | 要 `chroot` 进入的根文件系统目录路径 |
| `--bin PATH` | `/system/bin/main` | `chroot` 内部待执行的目标二进制路径（同时作为子进程 `argv[0]`） |
| `--cwd-in-chroot PATH` | `/` | 完成 `chroot(".")` 后切换的工作目录 |
| `--userns` | *(默认开启)* | 启用非特权 `CLONE_NEWUSER \| CLONE_NEWPID` 命名空间隔离（无需 root） |
| `--no-userns` | *(关闭)* | 使用传统特权 `chroot()` 模式，自动种子化 `/etc/resolv.conf` 并 `mknod` 创建 `/dev/*`（需 root） |
| `--wait-ports P[,P..]` | *(无)* | 以 50 ms 间隔非阻塞探测本地 `127.0.0.1` TCP 端口列表（最多支持 16 个端口） |
| `--wait-timeout N` | `120` | 等待所有 `--wait-ports` 就绪的最大超时秒数，超时触发 `port_probe_timeout` 事件 |
| `--ready-fd N` | `-1` *(关闭)* | 端口全部就绪后向文件描述符 `N` 写入 `"\1\n"`（生命周期内仅首次就绪触发一次） |
| `--grace-secs N` | `10` | 转发 `SIGTERM` 后到强制发送 `SIGKILL` 之间的优雅退出宽限秒数 |
| `--pid-file PATH` | *(无)* | 每次生成子进程后将其 PID 写入指定文件 |
| `--no-pty` | *(关闭)* | 禁用 `openpty()` 伪终端分配，退回传统管道/标准流继承模式 |
| `--no-dns-seed` | *(关闭)* | 在 `--no-userns` 模式下跳过向 `<rootfs>/etc/` 拷贝宿主机 DNS 配置文件 |
| `--json-events` | *(关闭)* | 在 `stderr` 输出单行 JSON 生命周期状态事件 |
| `--verbose`, `-v` | *(关闭)* | 在 `stderr` 打印命名空间、目录及启动全流程诊断日志 |
| `--help`, `-h` | — | 显示命令行帮助与信号说明 |

### 信号处理语义

| 信号 | 行为说明 |
| :--- | :--- |
| `SIGINT`, `SIGTERM`, `SIGHUP`, `SIGQUIT` | 立即转发至子进程并启动 `--grace-secs` 倒计时；超时未退出则发送 `SIGKILL`，随后 `sidecar` 以子进程退出码退出 |
| `SIGUSR1` | **进程内优雅热重启**：向子进程发送 `SIGTERM`（不转发 `SIGUSR1`），等待回收后递增 `generation` 并使用相同参数重新 `fork` 新子进程 |

---

## `systemd` 生产部署配置

```ini
[Unit]
Description=sidecar 无 Root 沙箱守护服务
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

## 关联系统工程三部曲

`sidecar` 在底层极简 Rootfs 与上层无损音频流媒体服务之间承担核心隔离与守护职责：

| 仓库 | 所处层级 | 核心职责 |
| :--- | :--- | :--- |
| **[`mini_rootfs`](https://github.com/overkazaf/mini_rootfs)** | **ELF 动态链接与极简 Rootfs 层** | 纯 C 仿 Bionic ELF64 动态链接器（`mini_dlopen`/`mini_dlsym`）与极简 Linux/Android Rootfs 构建器 |
| **[`sidecar`](https://github.com/overkazaf/sidecar)** *(当前仓库)* | **无 Root 命名空间沙箱守护层** | 35 KB 非特权 `CLONE_NEWUSER \| CLONE_NEWPID` chroot 启动器，支持 PTY 行缓冲实时输出、50 ms 端口探测与 `SIGUSR1` 热重启 |
| **[`aria`](https://github.com/overkazaf/aria)** | **无损音频流式解密与 HTTP API 层** | Python Apple Music 无损音频 REST API 与 CLI 服务，支持 AAC 256k 与 Hi-Res ALAC（24-bit / 48–192 kHz），通过全双工流水线 TCP RPC 驱动 `sidecar`（`:47010` / `:47020`）实现 15.3 MB/s 吞吐 |

### 致谢

感谢 Linux 沙箱与 Apple Music 解密社区的先驱项目启发：
- [**zhaarey/wrapper**](https://github.com/zhaarey/wrapper) — 早期 Linux FairPlay chroot 启动器
- [**glomatico/wrapper-v2**](https://github.com/glomatico/wrapper-v2) — 基于 Rust 与 Docker 的隔离监管方案
- [**WorldObservationLog/AppleMusicDecrypt**](https://github.com/WorldObservationLog/AppleMusicDecrypt) — 协议分析与解密工具链参考

---

## 开源许可

本项目采用 [MIT License](./LICENSE) 开源许可协议。
