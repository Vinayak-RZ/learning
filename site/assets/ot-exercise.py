"""
Exercise for the lesson "OT protocols: how plant data actually leaves the machine"
(site/topics/software/ot-protocols.html, downloadable from that page).

Everything here is synthetic or computed from the public specifications (Modbus Application Protocol
V1.1b3, Modbus over Serial Line V1.02, Sparkplug 3.0). No network access, no real devices.

Part 1  Modbus RTU: build a "read holding registers" frame and its CRC-16 by hand.
Part 2  Modbus TCP: the MBAP header, and decoding a float32 from two registers (word order!).
Part 3  Serial bus maths: how long one polling cycle takes on RS-485.
Part 4  Polling vs report-by-exception on a made-up pressure tag (aliasing, deadband chatter).
Part 5  Bandwidth for 10,000 tags: polling vs report-by-exception.
Part 6  Sparkplug sequence numbers: spotting a lost message across the 255 -> 0 wrap.
Part 7  Source vs server timestamps when a PLC clock is 2 s fast.

Only needs numpy. Run:  python3 ot-exercise.py
"""
import struct
import numpy as np


def crc16_modbus(data: bytes) -> int:
    """CRC-16/MODBUS: init 0xFFFF, reflected polynomial 0xA001. Sent low byte first."""
    crc = 0xFFFF
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return crc


def part1():
    print("Part 1  Modbus RTU frame: slave 1, function 03, start 0, read 10 registers")
    pdu = bytes([0x01, 0x03, 0x00, 0x00, 0x00, 0x0A])
    crc = crc16_modbus(pdu)
    frame = pdu + bytes([crc & 0xFF, crc >> 8])
    print("  frame:", frame.hex(" ").upper(), f"  (CRC 0x{crc:04X}, sent low byte first)")
    bad = bytearray(frame); bad[4] ^= 0x01
    print("  flip one bit in transit -> receiver's CRC check:", "OK" if crc16_modbus(bytes(bad[:-2])) == crc else "MISMATCH, frame discarded")


def part2():
    print("\nPart 2  Modbus TCP: same request, plus decoding a float32")
    tid, pid, unit = 0x0001, 0x0000, 0x01
    pdu = bytes([0x03, 0x00, 0x00, 0x00, 0x0A])
    mbap = struct.pack(">HHHB", tid, pid, len(pdu) + 1, unit)
    print("  request ADU:", (mbap + pdu).hex(" ").upper(), f"  ({len(mbap)} B MBAP + {len(pdu)} B PDU, no CRC: TCP checks it)")
    value = 123.456
    raw = struct.pack(">f", value)                       # big-endian bytes A B C D
    regs = [int.from_bytes(raw[0:2], "big"), int.from_bytes(raw[2:4], "big")]
    print(f"  {value} as float32 -> registers {regs[0]:#06x} {regs[1]:#06x}")
    abcd = struct.unpack(">f", regs[0].to_bytes(2, "big") + regs[1].to_bytes(2, "big"))[0]
    cdab = struct.unpack(">f", regs[1].to_bytes(2, "big") + regs[0].to_bytes(2, "big"))[0]
    print(f"  decoded high word first (ABCD): {abcd:.3f}    low word first (CDAB): {cdab:.6g}")


def rtu_frame_time(n_bytes, baud, bits_per_char=11):
    return n_bytes * bits_per_char / baud


def part3(slaves=30, regs=20, turnaround=0.010):
    print(f"\nPart 3  RS-485 bus: {slaves} slaves x {regs} registers each, 8E1 (11 bits/char)")
    for baud in (9600, 19200, 115200):
        req, resp = 8, 5 + 2 * regs                      # RTU request 8 B; response addr+fc+count+data+crc
        gap = 3.5 * 11 / baud if baud <= 19200 else 0.00175
        per = rtu_frame_time(req, baud) + rtu_frame_time(resp, baud) + 2 * gap + turnaround
        print(f"  {baud:>6} baud: one transaction {1000 * per:5.1f} ms -> full cycle {slaves * per:5.2f} s")


def pressure(seed=3, dt=0.1, T=600):
    rng = np.random.default_rng(seed); t = np.arange(0, T + dt / 2, dt)
    wander = np.zeros_like(t)
    for i in range(1, len(t)):
        wander[i] = 0.995 * wander[i - 1] + 0.004 * rng.normal()
    x = 6 + 0.4 * t / T + 0.15 * np.sin(2 * np.pi * t / 240) + wander + 0.02 * rng.normal(size=len(t))
    s = (t >= 150) & (t < 153); x[s] += 2 * np.sin(np.pi * (t[s] - 150) / 3)
    x += np.where(t >= 300, 0.8 * (1 - np.exp(-(t - 300) / 4)), 0)
    return t, x


def part4():
    print("\nPart 4  Polling vs report-by-exception on a 10-minute pressure tag (3 s spike at t = 150 s)")
    t, x = pressure(); dt = t[1] - t[0]; peak = x[(t >= 150) & (t < 153)].max()
    for T in (0.5, 1, 5, 10):
        k = int(round(T / dt)); samples = x[::k]; ts = t[::k]
        seen = samples[(ts >= 150) & (ts < 153)]
        print(f"  poll every {T:>4} s: {len(samples):4d} reads, spike peak seen {seen.max() if len(seen) else float('nan'):5.2f} (true {peak:.2f})")
    scan = x[::5]                                        # edge scans every 0.5 s
    for db in (0.01, 0.05, 0.5):
        last, sent = None, 0
        for v in scan:
            if last is None or abs(v - last) > db:
                sent += 1; last = v
        print(f"  report by exception, deadband {db:>4} bar: {sent:4d} messages")


def part5(N=10_000, busy=0.2, busy_rate=0.25, hdr=54):
    print(f"\nPart 5  Bandwidth for {N:,} tags ({busy:.0%} busy at {busy_rate}/s, the rest change once per 10 min)")
    regs = 2 * N; reads = -(-regs // 125)
    poll = (reads * ((12 + hdr) + (9 + hdr)) + 2 * regs) / 1.0
    changes = N * (busy * busy_rate + (1 - busy) / 600)
    rbe = changes * 22 + (1 - np.exp(-changes * 0.5)) / 0.5 * (hdr + 48)
    print(f"  Modbus TCP block reads every 1 s: {reads} reads/cycle, {poll / 1000:6.1f} kB/s")
    print(f"  Sparkplug report-by-exception:    {changes:6.0f} changes/s, {rbe / 1000:6.1f} kB/s")


def part6():
    print("\nPart 6  Sparkplug seq numbers (0..255, wraps). Which message was lost?")
    received = [252, 253, 254, 255, 0, 2, 3]
    for a, b in zip(received, received[1:]):
        if (a + 1) % 256 != b:
            print(f"  after seq {a} expected {(a + 1) % 256}, got {b}: a message was lost -> host should request a rebirth (NCMD 'Node Control/Rebirth')")


def part7(offset=2.0):
    print(f"\nPart 7  PLC A's clock runs {offset} s fast; PLC B's is correct")
    events = [("A: pump trip", 100.0), ("B: pressure low", 101.0)]   # true times: pump trips first
    src = [(n, t + (offset if n.startswith("A") else 0)) for n, t in events]
    print("  true order:          ", " -> ".join(n for n, _ in sorted(events, key=lambda e: e[1])))
    print("  by source timestamp: ", " -> ".join(n for n, _ in sorted(src, key=lambda e: e[1])), " (wrong: fix clocks with NTP/PTP)")


if __name__ == "__main__":
    part1(); part2(); part3(); part4(); part5(); part6(); part7()
