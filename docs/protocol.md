# RootBeat v1

**English** · [简体中文](protocol.zh-CN.md)

This is the Agent protocol for RootBeat 0.3.5. Its identifier is `rootbeat/1`. A signed-in administrator can check the `protocol` field of `GET /api/version`. The URL selects the version. Changes to array order, field semantics or the connection state machine require a new major version path.

## Credentials and enrollment

Use one token per machine. Create a private node in the dashboard and copy its token, or enable batch enrollment. Preserve all 64 hexadecimal characters. Keep tokens out of URLs, access logs and shared scripts.

For batch enrollment, an administrator calls `POST /api/register-window` to obtain `register_key` and `register_left`. A new window lasts 3,600 seconds. Close it early with `DELETE /api/register-window`. The installer sends a UTF-8 plain text body over HTTPS.

```http
POST /api/v1/agent/enroll HTTP/1.1
Host: rootbeat.example.com
Authorization: Bearer <register_key>
Content-Type: text/plain; charset=utf-8
Content-Length: 8

worker-1
```

- HTTP 200 returns a plain text token. The Hub removes control characters and angle brackets from the name and keeps up to 80 characters. New nodes are private.
- A reinstall may include `X-Node-Token`. If the token still exists, the Hub returns it without creating a node, even after registration closes. Otherwise the normal enrollment checks apply.
- A closed window or incorrect key returns 403. Creating 100 nodes in one window or reaching the failed-attempt limit returns 429. A registration key cannot authenticate a reporting connection.

## Connect

Upgrade an HTTP/1.1 connection to `wss://rootbeat.example.com/api/v1/agent/stream` with `Authorization: Bearer <node-token>`. Verify the remote certificate and hostname. Use plain HTTP only for loopback tests. Use WebSocket version 13 and mask all client frames. Success returns 101. Invalid credentials return 401. A new connection replaces any previous connection for that node.

Each application message is a UTF-8 JSON object sent as text. The limit is 32 KiB toward the Hub and 64 KiB toward the Agent. Each direction has its own ordering. Either side can send first.

| Direction | Message | When to send |
| --- | --- | --- |
| Hub → Agent | `probes` | Immediately after connection and whenever the full assignment changes |
| Agent → Hub | `identify` | First Agent message and again when machine details change |
| Agent → Hub | `sample` | Once per interval, including a baseline on the first sample |
| Agent → Hub | `probe` | After identification, for an assigned TCP check |
| Agent → Hub | `ssh_bans` | Only after capability negotiation and identification, on change or reconnect |

### Machine identity

```json
{"type":"identify","data":{"agent_version":"rootbeat-agent/0.3.5","hostname":"worker-1","os":"Linux","arch":"x86_64","cpu_cores":4}}
```

`data` is an object. The required `agent_version` contains 1–64 characters. Optional strings are `hostname`, `os`, `kernel`, `arch`, `virt`, `cpu_name`, `ipv4` and `ipv6`. Optional nonnegative integers are `cpu_cores`, `mem_total`, `swap_total` and `disk_total`. Capacities use bytes. Each message replaces the entire identity. Missing values become empty strings or zero. The bundled Agent checks for changes every 60 seconds. Repeating `identify` preserves the sample sequence.

### Samples

The first two samples below use small byte counts for readability.

```json
{"type":"sample","seq":1,"data":[123,1234,[0.1,0.3,1],200,0,300,1000,2000,10,20,1,2,3],"base":["epoch-a","eth0",4096,0,8192]}
```

```json
{"type":"sample","seq":2,"data":[124,1200,[0.1,0.3,1],201,0,300,1010,2020,10,20,1,2,3]}
```

Start `seq` at 1 and increment by exactly one per `sample`. The `data` array has 13 positions. All values except the load array are nonnegative signed 64-bit integers. Byte counts need no scaling.

| Index | Meaning | Unit or range |
| --- | --- | --- |
| 0 | System uptime | Seconds |
| 1 | CPU usage over the interval | 0–10000, where 1234 means 12.34% |
| 2 | Load averages over 1, 5 and 15 minutes | Three finite nonnegative numbers, each at most 1e308 |
| 3, 4, 5 | Used memory, swap and disk | Bytes |
| 6, 7 | Cumulative received and transmitted traffic on selected interfaces | Bytes |
| 8, 9 | Average receive and transmit rates over the interval | Bytes per second |
| 10, 11, 12 | TCP sockets, UDP sockets and processes | Counts |

`base` has five entries. The first identifies the counter epoch in 1–80 characters. Change it on reboot or a change to the selected interface set so resets don't count as traffic. The second is an interface filter of up to 1,024 characters. The empty string selects the default. The last three values are total memory, swap and disk capacity in bytes as nonnegative 64-bit integers. Send the complete baseline on the first sample and whenever any entry changes. Otherwise omit the field entirely. `null` is invalid.

The first sample arrives about one second after connection. Subsequent intervals range from 1 to 3,600 seconds and default to 1. The Hub timestamps samples on receipt without per-sample acknowledgments. It closes the v1 connection on an interval under 250 ms, a missing initial baseline, a skipped or repeated sequence, malformed input or an unknown message type. After reconnecting, identify again and restart at sequence 1 with the full baseline.

### TCP probes

```json
{"type":"probes","data":[{"id":1,"target":"target.example.com:443","interval":60}]}
```

Task IDs are unique positive integers. Targets contain a hostname or IP address and a port. Enclose IPv6 addresses in brackets. The interval is 5–3,600 seconds. Each Agent accepts up to 64 tasks. Every `probes` message replaces the entire list. An empty array removes all tasks. An invalid list never applies partially.

```json
{"type":"probe","data":{"task_id":1,"latency_ms":12}}
```

`latency_ms` is an integer. A failed check uses -1. Valid results range from 0 to 600000 milliseconds. The Hub records only valid results for tasks assigned to that node. Results do not advance the sample sequence.

### Optional SSH bans

A Hub that accepts per-node snapshots includes `"ssh_bans":1` at the top level of `probes`. An Agent must omit this extension on older and legacy connections. The Agent reads the SSH jail locally. [Fail2Ban's time format](https://github.com/fail2ban/fail2ban/blob/1.0.2/fail2ban/server/banmanager.py#L101-L119) is converted to Unix seconds, with zero for unavailable times.

```json
{"type":"ssh_bans","data":{"page":0,"last":true,"rows":[["192.0.2.7",1712345678],["2001:db8::7",0]]}}
```

Pages start at zero. Each non-final page contains 256 IP and time pairs. The last contains 1–256 pairs or an empty array on page zero for an active jail with no bans. The Hub accepts at most 32 pages per snapshot, publishes only after the last page and binds the data to the current connection. These frames do not advance the sample sequence. If the jail becomes unavailable, send the following once.

```json
{"type":"ssh_bans","data":{"off":true}}
```

The browser stream carries only `ssh_bans.total` and an opaque `ssh_bans.rev` when available. Clients must hide the control when the field is missing or null. The Hub masks the preview and requires an administrator session to retrieve full addresses.

## Keepalive, upgrades and validation

The Hub sends a WebSocket Ping about every 25 seconds. Reply with a Pong carrying the same payload. About 90 seconds of peer inactivity closes the connection. The Agent backs off exponentially from 1 second to 60 seconds. A connection lasting more than 30 seconds resets the delay.

The Agent uses `/api/agent/ws` and `/api/agent/register` only with `--protocol legacy` or `ROOTBEAT_PROTOCOL=legacy`. It never downgrades automatically. Browsers use `/api/ws` and `/api/nodes` separately.

After building, run `python3 -B hub/tests/integration.py amd64` at the repository root. The Python standard-library client in `hub/tests/wire.py` checks authentication, first messages, sequence numbers, capacity changes and reconnection. Run `bash tests/run.sh 0 --probes` to verify task delivery on both architectures.
