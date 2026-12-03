# Angry Miao Infinity .100

The Angry Miao Infinity .100 (model AM30, sold as "AM Infinity"; the vendor
app calls it "AM Infinity .100") speaks the
Yichip protocol: vendor ID 0x3151 belongs to Yichip, which makes the SoC.
`AngryMiaoHidClient` (`src/drivers/angry-miao/hid.ts`) and its codec
(`src/angry-miao/`) own the whole stack: feature-report I/O, the receiver
relay and the settings layout. They share no code with the other Yichip
brands' driver (`src/drivers/gearhub/`, named after the GearHub-V5 web tool),
so a change there cannot move this mouse, and this driver changes nothing
there. The driver claims a device only when its product id and product name
are Angry Miao's, and writes only after `8F` returns device id **2222**
(`0x08AE`).

## Evidence

Windows 11, PixArt PAW3950. Mouse firmware: USB `0x0101` and SoC `0x0318`,
which the vendor app shows as 1.0.3 and 1.1.1 (package 1.6). OpenMouse shows
the raw codes (`Mouse SoC 0x0318 · Mouse USB 0x0101`): the vendor's names come from a
table on its server. Receiver firmware: USB 1.0.7, RF 1.0.8, LED 1.0.5. Each capture in
`captures/angry-miao-infinity/` records these versions. The captures hold full
64-byte reports only. They contain no HID paths, serial numbers or vendor
files.

| File | Content |
| --- | --- |
| `cable-reads.json` | First read-only session: `8F 80 D4 D3 D0` |
| `cable-vendor-writes.json` | The vendor web configurator (ammaster.angrymiao.com) changing one setting at a time and restoring it, recorded with a passive WebHID logger |
| `dongle-reads.json` | The same configurator reading through the 2.4 GHz receiver |
| `openmouse-hardware-test-wired.json` | OpenMouse's hardware test on the cable (Download log) |
| `openmouse-hardware-test-wireless.json` | OpenMouse's hardware test on the receiver (Download log); recorded before the driver family and the `Mouse` firmware prefix were renamed |
| `bluetooth-reads.json` | The first reads over Bluetooth (macOS, `8F 80 D4 D3 D0` and the `77` battery), recorded with a passive WebHID logger |
| `openmouse-hardware-test-bluetooth.json` | OpenMouse's hardware test on Bluetooth (Download log) |

The manual gives 50 to 30000 DPI, eight default stages and 125 to 8000 Hz
polling. The reads agree.

## Transports

| Connection | VID:PID | Control collection | Status |
| --- | --- | --- | --- |
| USB cable | 3151:402A | FFFF:0002, unnumbered 64-byte feature | claimed |
| 2.4 GHz receiver | 3151:5007 | FFFF:0002, unnumbered 64-byte feature | claimed |
| Bluetooth | 3151:402C | FF55:0202, output and input report 6 | claimed |

On Bluetooth the mouse is "AM INFINITY BT MOUSE". Each command is the cable
command behind a `55` byte, sent as output report 6; the reply comes back the
same way as input report 6. `77` is a Bluetooth-only battery request (byte 1,
percent; `88` means asleep), and `D6` also answers. The AJ179 PRO uses the same
product id and framing, so the shared Yichip driver skips devices named Angry
Miao. The vendor web app does not offer Bluetooth for this mouse.

Before this change, 0x402A matched only the Fantech driver, and OpenMouse
reported "Fantech command 144 was not answered (all-zero response)". The
Fantech matcher now also rejects Angry Miao's product ids.

Through the receiver the vendor app uses the Yichip relay (`F6 05`, poll
`F7`, command, poll `F7`, `FC`) with `F6 05` and `FE 40` before every command,
and the driver does the same. Like the vendor app it tries a relayed command
three times, 100 ms apart, and then sends `F6 00` to release the receiver. A
write is only retried before it is sent. Relayed replies equal the cable reads
byte for byte. The receiver has no battery of its own: it charges a spare,
hot-swappable mouse battery. `F7` byte 10 is that spare's charge (1-100;
the vendor app reads 100 as full, lower as charging, 0 as no battery). `F7`
byte 2 mirrors the battery in the mouse, which is `D6` byte 3.

On the receiver the vendor app reads the receiver's own versions instead of
the mouse's `AD` (which reads 0 there): `F0` USB and `AE` LED (LE16 at bytes
1-2) and `FB` RF (byte 3; the reply does not echo), with 500 ms after `F0`.
OpenMouse shows them as `Receiver USB 0x0008`, `Receiver RF 0xf0` and
`Receiver LED 0x0109`. When `F7` byte 4 is not 0 the mouse is asleep, off or on
another link: OpenMouse then shows the receiver alone (its versions, light and
spare battery) and relays nothing.

## Settings and model-specific layout

- DPI: 50 to 30000 in 50 DPI steps, 8 stages with colours, active stage. The
  stage count (1 to 8) is `D4` byte 3. A write always carries all eight
  stages, so stages past the count keep their values; a slot that reads 0
  is filled with 800 DPI, red, as the vendor app fills it.
- Polling: 125 to 8000 Hz, rate codes 8, 4, 2, 1, 132, 130, 129.
- Debounce is one slider with stops 30, 25, 20, 15, 10, 5 and 0 ms. The raw
  byte for a stop depends on the rate:

  | Rate | Raw value for 30, 25, 20, 15, 10, 5, 0 ms |
  | --- | --- |
  | 125 to 1000 Hz | 10, 8, 6, 4, 3, 2, 0 |
  | 2000 Hz | 20, 16, 12, 8, 4, 2, 0 |
  | 4000 Hz | 39, 31, 23, 15, 7, 3, 0 |
  | 8000 Hz | 79, 63, 47, 31, 15, 7, 0 |

  A write sets USB (byte 10) and 2.4 GHz (byte 61) from the rate's list, and
  Bluetooth (byte 62) from the 125 to 1000 Hz list. A rate change keeps the
  stop. A raw value outside the list shows as the nearest stop.
- Standby: 16-bit little-endian seconds, 2.4 GHz at bytes 44-45 and Bluetooth
  at bytes 40-41. `0xFFFF` means never. Presets: 15 s, 30 s, 1 min, 10 min,
  30 min, 1 h, never. A write changes only the current link's timer, as the
  vendor app does.
- Ripple control is byte 12 = 1 (other Yichip brands use bit 2). Angle snapping is byte
  53. Lift-off Low, Medium and High are 0, 1 and 2 in byte 52.
- Settings writes keep bytes 17 and 18 as read. The other Yichip brands'
  writer sets them to 255 and 8.
- Buttons: Left, Right, Middle, Back (slot 4), Forward (slot 3), Scroll Up
  (slot 14) and Scroll Down (slot 15). Slot 5 reads DPI Loop, but the mouse
  has no DPI button, so it is not offered. Slots 12 and 13 hold a second
  wheel pair (`F9`) that the vendor app does not show. Left is locked to
  Left Click, as in the vendor app. Actions: mouse buttons, scroll up/down
  (`01 00 F5 01` / `01 00 F5 FF`), DPI loop / + / - (`14 00 00|01|02 00`),
  media (`03 00 <usage> 00`) and Disabled. Restore defaults rewrites each
  button that differs from its factory action.
- Battery: read `D6`. Byte 1 is 0 on battery, 1 charging, 2 full; byte 2
  marks the percent valid; byte 3 is the percent.
- Motion sync: byte 63, 1 = on.
- Blast Mode (sensor at its top frame rate): read `E2` byte 1, write
  `62 <0|1>`. On SoC firmware 1.1.1 `E2` read 0 even right after `62 01`, so
  the driver keeps the last written value, as the vendor app does. OpenMouse
  shows it as Turbo mode.
- Mouse light: byte 60 on/off, RGB at 54-56 and 57-59. The vendor panel has
  one colour and writes it to both.
- Receiver light (receiver only, sent to the receiver without the relay):
  `87`/`07` on/off; `88`/`08` effect, speed, brightness, colour. The `08`
  write is `08 effect speed brightness 07 R G B checksum`, with the checksum
  in byte 8. Effects 1-8: always on, breathing, neon, light wave, marquee,
  ring, buffer, chase. Speed 1-5 is stored as 4-0; brightness 0-100 % as 0-4.
  Colour option 7 is custom RGB; 0-6 are presets.

## Feature parity with the vendor app

Rows follow the vendor app's tabs. Status:

- **Done (hardware)**: in OpenMouse and verified on the mouse.
- **Done (tests)**: in OpenMouse; bytes checked against a capture, not yet sent from OpenMouse.
- **Captured**: the vendor app's bytes are known (capture or app code); not in OpenMouse yet.
- **Needs capture**: record the vendor app doing it first (passive WebHID logger, one change at a time, then restore).
- **Not planned**.

Commands are the request byte; writes have no reply and are verified with the matching read.

| Feature | Status | Commands and layout | Next step |
| --- | --- | --- | --- |
| USB cable | Done (hardware) | 3151:402A, direct | — |
| 2.4 GHz receiver | Done (hardware) | 3151:5007, relay with `F6 05` + `FE 40` per command | — |
| Bluetooth | Done (hardware) | 3151:402C, report 6 behind `55`; battery also via `77` | — |
| Buttons: mouse, DPI and disabled actions | Done (hardware) | `D0` read; `50 <profile> <slot>` + 4-byte action. Back is slot 4, Forward slot 3 | — |
| Left locked to Left Click | Done (tests) | driver rule, as in the vendor app | — |
| Restore defaults (key mapping) | Done (hardware) | rewrite each slot that differs with the factory action | — |
| Wheel up / down | Done (hardware) | slots 14 / 15: `01 00 F5 01` / `01 00 F5 FF` | — |
| Keyboard keys and combinations | Not planned | `00 <usage> 00 00`; one modifier `00 00 <mod> <key>`; two `00 <mod1> <mod2> <key>`; one key verified on hardware | Open to contributors: needs a key picker in OpenMouse's remap card |
| Media keys | Done (hardware) | `03 00 <usage> 00` (E9 vol+, EA vol-, E2 mute, CD play/pause) | Volume Up read back; Volume Down on Back worked by hand; Mute and Play/Pause not sent yet |
| Auto-click | Captured (app code) | `0B <key> <interval ms> <repeat>` | Add with a small form; test on hardware |
| Macros | Not planned | action `09 <mode> <index> 00`; storage via `16`, offsets `57` / `D7` | Open to contributors: capture creating, saving and deleting one macro |
| DPI stage values, colours, active stage | Done (hardware) | `D4` read / `54` write, whole table | — |
| DPI stage count (1-8) | Done (hardware) | `D4` byte 3; the active stage clamps to count-1 | — |
| DPI quick switch | Captured | `63 <0\|1>`, then the app rewrites `54` unchanged; read `E3` byte 1 | Add a switch; check whether `E3` reflects the write (`E2` does not) |
| Polling rate 125-8000 Hz | Done (hardware) | `D3` byte 9 | — |
| Debounce | Done (hardware) | `D3` bytes 10, 61, 62 (table above) | — |
| Lift-off distance | Done (hardware) | `D3` byte 52 | — |
| Motion sync | Done (hardware) | `D3` byte 63 | — |
| Angle snapping, ripple control | Done (hardware) | `D3` bytes 53, 12 | — |
| Blast Mode | Done (tests) | `62 <0\|1>`; `E2` does not reflect it on SoC 1.1.1 | — |
| Standby, current link, presets | Done (hardware) | `D3` 44-45 (2.4 GHz) or 40-41 (Bluetooth) | — |
| Standby, other link and custom values | Captured | same bytes; custom 15-65535 s | Needs a second sleep control and free entry in OpenMouse |
| Sensor rotation (-90 to 90°) | Captured | `65 <signed angle>`; read `E5` byte 1 | Add an angle control; check `E5` read-back |
| Mouse light | Done (hardware) | `D3` byte 60, RGB 54-59 | — |
| Receiver light | Done (hardware) | `87`/`07`, `88`/`08` (above) | — |
| Mouse battery and charge state | Done (hardware) | `D6` bytes 1-3 | — |
| Spare battery in the receiver dock | Done (tests) | `F7` byte 10: 1-100 percent, 100 = full, lower = charging, 0 = none; reported as `spareBattery` | OpenMouse shows it (kennedy/openmouse#8); check byte 10 with the spare removed |
| Receiver without the mouse | Done (hardware) | `F7` byte 4 not 0: receiver firmware, light and spare battery only, nothing relayed | — |
| Receiver firmware | Done (hardware) | `F0`, `FB` (byte 3, no echo), `AE`, sent to the receiver | — |
| Onboard profiles (2) | Done (hardware) | `85` byte 1 is read before `D0`, which takes the profile; `D3`/`D4`/`54` carry no profile byte. Switch: `05 <profile> 02`, confirm with `85`, then `62 00` as the vendor app sends. After a switch `D3` byte 8 follows the profile. Each profile keeps its own DPI table, polling rate and buttons (the vendor app's profile notice; polling confirmed on hardware); the light and standby read the same on both | — |
| Receiver pairing | Needs capture | — | Capture the app's pairing flow on the receiver |
| Clear Bluetooth pairings | Captured (app code) | `61` | Add a button; test on hardware |
| Import / export configuration | Not planned | app file format, not a device command | — |
| Firmware version check | Not planned | needs the vendor's version server | — |
| Factory reset, firmware upgrade | Not planned | `02`, bootloader commands | — |

## Hardware verification results

USB cable, mouse SoC firmware 1.1.1, OpenMouse local build:

| Check | Result |
| --- | --- |
| Identity, DPI table, rate, debounce, lift-off, corrections, sleep, buttons, battery, firmware | read and shown correctly |
| DPI stage 8 colour, changed and restored | each write equals the vendor app's write; read-back correct |
| Lift-off Medium → Low → Medium | only byte 52 changed; read-back correct |
| Back → Middle click → Back | each write equals the vendor app's write; read-back correct |
| Rate 1000 → 8000 → 1000 Hz, debounce 10 → 5 → 10 ms, standby 30 s → 1 min → 30 s | each write equals the vendor app's write; read-back correct |
| Motion sync, mouse light colour and on/off | only the expected bytes changed; read-back correct |
| Blast Mode | `62 01` / `62 00` sent as the vendor app sends them; no read-back (see above) |
| OpenMouse hardware test (`openmouse-hardware-test-wired.json`) | pass: 13 checks OK, the receiver-link check skipped on the cable. Polling sampling averaged 854 Hz (peak 1000 Hz) at 1000 Hz. The flash round-trip wrote 800 DPI, 2000 Hz and Low lift-off, read each back and restored it |

2.4 GHz receiver (firmware 1.0.7 / 1.0.8 / 1.0.5), OpenMouse local build:

| Check | Result |
| --- | --- |
| Every tab | read and shown correctly through the relay, in the vendor app's order |
| Receiver light effect, brightness, on/off, changed and restored | read-back correct; final `88` reply equals the first |
| Scroll Down → Disabled → restore defaults (macOS) | `50 00 0F` with `00 00 00 00`, then only slot 15 rewritten with `01 00 F5 FF`; final `D0` equals the first |
| Back → Volume Up → Back (macOS) | `50 00 04` with `03 00 E9 00` read back at offset 16; the restore write equals the vendor app's |
| DPI stage count 8 → 4 → 8 (macOS) | `54 00 03 04` read back with stages 5-8 unchanged; the final `D4` equals the first |
| Mouse off, receiver plugged in (macOS) | the receiver alone: its firmware and light; mouse settings disabled. Switching the mouse back on brought the full page back without reconnecting |
| OpenMouse hardware test (`openmouse-hardware-test-wireless.json`, macOS) | pass: 13 checks OK, polling sampling skipped (224 Hz averaged at 8000 Hz through the browser). The flash round-trip wrote 800 DPI, 4000 Hz and Low lift-off, read each back and restored it |
| Angle snapping off → on → off, ripple off → on → off (macOS, standalone driver) | `53` changed only byte 53, then only byte 12; each `D3` read-back matched |
| Mouse light `#d0021b` → `#ffffff` (macOS) | bytes 54-59 `FF`, byte 60 `01`; read back |
| Profile 1 → 2 → 1 (macOS) | `05 01 02`, `85` confirmed, `62 00`. Profile 2 read polling code `01` (1000 Hz) while profile 1 read `81` (8000 Hz); `D4`, the light and standby read the same on both |

A second app polling the receiver at the same time crosses relayed replies. Cutting one off mid-relay left `F7` byte 5 at 0 (not ready to send) until the receiver was unplugged.

Bluetooth (3151:402C), macOS, OpenMouse local build:

| Check | Result |
| --- | --- |
| Identity and every read | device id 2222, SoC `0x0318`; `D4`, `D3` and `D0` in the cable layout; battery from `D6` with its charge state |
| OpenMouse hardware test (`openmouse-hardware-test-bluetooth.json`) | pass: 13 checks OK, polling sampling skipped (no movement). The flash round-trip wrote 800 DPI, 4000 Hz and Low lift-off, read each back and restored it |

Sensor output, lift-off height and the delivered polling rate were not
measured.

## Automated verification

Run `npm run check`. The tests decode the captured replies, send each captured
change through the driver and compare all 64 bytes with the vendor app's write,
and check that no other driver claims the Angry Miao ids.
