# Angry Miao Infinity .100

The Angry Miao Infinity .100 is model AM30. It is sold as "AM Infinity", and
the vendor app calls it "AM Infinity .100". It speaks the Yichip protocol:
Yichip makes the SoC and owns vendor ID 0x3151.

- `AngryMiaoHidClient` (`src/drivers/angry-miao/hid.ts`) and its codec
  (`src/angry-miao/`) own the whole stack: feature-report I/O, the receiver
  relay and the settings layout.
- The driver claims a device only when its product ID and its product name are
  both Angry Miao's.
- It writes only after `8F` returns device ID **2222** (`0x08AE`). Any other
  device ID is read-only.

## Transports

| Connection | VID:PID | Control collection |
| --- | --- | --- |
| USB cable | 3151:402A | FFFF:0002, unnumbered 64-byte feature report |
| 2.4 GHz receiver | 3151:5007 | FFFF:0002, unnumbered 64-byte feature report |
| Bluetooth ("AM INFINITY BT MOUSE") | 3151:402C | FF55:0202, output and input report 6 |

### Bluetooth

- Each command is the cable command with a `55` byte in front. The driver
  sends it as output report 6, and the reply comes back as input report 6.
- `77` asks for the battery, on Bluetooth only. Byte 1 is the percent, and
  `88` means the mouse is asleep. `D6` also answers.
- The vendor web app does not offer Bluetooth for this mouse.

### 2.4 GHz receiver

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="diagrams/angry-miao-relay-dark.svg">
  <img alt="The driver selects the mouse with F6 05, waits for F7, sets the length with FE 40, sends the command, waits for F7 again and reads the reply with FC, up to three times, then sends F6 00 if every try failed." src="diagrams/angry-miao-relay.svg">
</picture>

The driver relays each mouse command as the vendor app does:

1. `F6 05` selects the mouse.
2. Poll `F7` until byte 5 is 1 (ready to send).
3. `FE 40` sets the length.
4. Send the command.
5. Poll `F7` until byte 0 is 1 (reply ready).
6. Send `FC`, then read the reply.

- A relayed command gets three tries, 100 ms apart. After the last one fails,
  the driver sends `F6 00` to release the receiver.
- A write is retried only before it is sent.
- Relayed replies equal the cable reads byte for byte.
- A second app that polls the receiver at the same time crosses the relayed
  replies. Cutting one off mid-relay left `F7` byte 5 at 0 until the receiver
  was unplugged.

The driver sends these commands to the receiver itself, without the relay:

| Command | Meaning |
| --- | --- |
| `F7` byte 2 | The battery in the mouse (same as `D6` byte 3) |
| `F7` byte 4 | Not 0: the mouse is asleep, off or on another link |
| `F7` byte 10 | The spare battery: 1-100. The vendor app reads 100 as full, lower as charging and 0 as no battery |
| `F0`, `AE` | USB and LED firmware, LE16 at bytes 1-2. Wait 500 ms after `F0` |
| `FB` | RF firmware, byte 3. The reply does not echo the command |
| `87` / `07` | Receiver light on/off, read / write |
| `88` / `08` | Receiver light effect, speed, brightness and colour, read / write |

- The receiver has no battery of its own. It charges a spare, hot-swappable
  mouse battery.
- On the receiver the mouse's `AD` reads 0. OpenMouse shows the receiver
  firmware instead: `Receiver USB 0x0008`, `Receiver RF 0xf0` and
  `Receiver LED 0x0109`.
- When `F7` byte 4 is not 0, OpenMouse shows the receiver alone (its firmware,
  light and spare battery) and relays nothing.

## Settings

The manual gives 50 to 30000 DPI, eight default stages and 125 to 8000 Hz
polling. The reads agree.

### `D3` settings block

| Byte | Setting |
| --- | --- |
| 8 | Follows the profile after a profile switch |
| 9 | Polling rate: codes 8, 4, 2, 1, 132, 130, 129 for 125 to 8000 Hz |
| 10, 61, 62 | Debounce for USB, 2.4 GHz and Bluetooth (below) |
| 12 | Ripple control, 1 = on |
| 17, 18 | Kept as read |
| 40-41 | Bluetooth standby (below) |
| 44-45 | 2.4 GHz standby (below) |
| 52 | Lift-off: 0 Low, 1 Medium, 2 High |
| 53 | Angle snapping |
| 54-56, 57-59 | Mouse light RGB. The vendor panel has one colour and writes it to both |
| 60 | Mouse light on/off |
| 63 | Motion sync, 1 = on |

Debounce is one slider with stops 30, 25, 20, 15, 10, 5 and 0 ms. The raw
byte for each stop depends on the rate:

| Rate | Raw value for 30, 25, 20, 15, 10, 5, 0 ms |
| --- | --- |
| 125 to 1000 Hz | 10, 8, 6, 4, 3, 2, 0 |
| 2000 Hz | 20, 16, 12, 8, 4, 2, 0 |
| 4000 Hz | 39, 31, 23, 15, 7, 3, 0 |
| 8000 Hz | 79, 63, 47, 31, 15, 7, 0 |

- A write sets bytes 10 (USB) and 61 (2.4 GHz) from the rate's row. Byte 62
  (Bluetooth) always comes from the 125 to 1000 Hz row.
- A rate change keeps the stop.
- A raw value that is not in the row shows as the nearest stop.

Standby:

- 16-bit little-endian seconds. `0xFFFF` means never.
- Presets: 15 s, 30 s, 1 min, 10 min, 30 min, 1 h, never.
- A write changes only the timer for the current link, as the vendor app does.

### DPI (`D4` read, `54` write)

- 50 to 30000 DPI in steps of 50, 8 stages with colours, and the active stage.
- `D4` byte 3 is the stage count (1 to 8). The active stage clamps to the count
  minus 1.
- A write always carries all eight stages, so stages past the count keep their
  values. A slot that reads 0 gets 800 DPI, red, as in the vendor app.

### Buttons (`D0` read, `50 <profile> <slot>` and a 4-byte action)

- Slots: Left, Right, Middle, Back (4), Forward (3), Scroll Up (14) and Scroll
  Down (15).
- Left is locked to Left Click, as in the vendor app.
- Slot 5 reads DPI Loop, but the mouse has no DPI button, so OpenMouse does not
  offer it.
- Slots 12 and 13 hold a second wheel pair (`F9`) that the vendor app does not
  show.
- Restore defaults rewrites each button that differs from its factory action.

| Action | Bytes |
| --- | --- |
| Scroll up / down | `01 00 F5 01` / `01 00 F5 FF` |
| DPI loop / + / - | `14 00 00\|01\|02 00` |
| Media | `03 00 <usage> 00`: `E9` volume up, `EA` volume down, `E2` mute, `CD` play/pause |
| Disabled | `00 00 00 00` |

Mouse button actions are offered too.

### Other commands

- Battery (`D6`): byte 1 is 0 on battery, 1 charging and 2 full. Byte 2 marks
  the percent as valid. Byte 3 is the percent.
- Blast Mode, the sensor at its top frame rate (OpenMouse: Turbo mode): write
  `62 <0|1>`, read `E2` byte 1. On SoC firmware 1.1.1 `E2` read 0 even right
  after `62 01`, so the driver keeps the last written value, as the vendor app
  does.
- Profiles (2): `85` byte 1 is the active profile, read before `D0`.
  - Switch with `05 <profile> 02`, confirm with `85`, then send `62 00` as the
    vendor app does.
  - `D0` takes a profile. `D3`, `D4` and `54` carry no profile byte.
  - The vendor app says each profile keeps its own DPI table, polling rate and
    buttons. The polling rate is confirmed on hardware. The light and standby
    read the same on both.
- Receiver light write: `08 effect speed brightness 07 R G B checksum`, with
  the checksum in byte 8.
  - Effects 1-8: always on, breathing, neon, light wave, marquee, ring, buffer,
    chase.
  - Speed 1-5 is stored as 4-0. Brightness 0-100 % is stored as 0-4.
  - Colour option 7 is custom RGB. Options 0-6 are presets.

## Status against the vendor app

Commands are the request byte. Writes have no reply, so the driver checks
each one with the matching read.

Done and verified on the mouse:

- Cable, receiver and Bluetooth connections.
- Buttons: mouse, DPI, media and Disabled actions, wheel up and down, and
  restore defaults.
- DPI stage values, colours, active stage and stage count.
- Polling rate, debounce, lift-off, motion sync, angle snapping and ripple
  control.
- Standby for the current link, presets only.
- Mouse light and receiver light.
- Mouse battery and charge state.
- Receiver firmware, and the receiver without the mouse.
- Onboard profiles (2).

Done, with the bytes checked against a capture but not yet confirmed on the
mouse:

- Left locked to Left Click (a driver rule).
- Blast Mode (`E2` cannot confirm it, see above).
- Spare battery in the receiver dock, reported as `spareBattery`. OpenMouse
  shows it (kennedy/openmouse#8).

Open:

| Feature | Known bytes | Next step |
| --- | --- | --- |
| Media: Mute, Play/Pause | `03 00 E2 00`, `03 00 CD 00` | Send them from OpenMouse. Volume Up was read back, and Volume Down on Back worked by hand |
| Spare battery | `F7` byte 10 | Check byte 10 with the spare removed |
| DPI quick switch | `63 <0\|1>`, then the app rewrites `54` unchanged. Read `E3` byte 1 (capture) | Add a switch. Check whether `E3` follows the write (`E2` does not) |
| Sensor rotation (-90 to 90°) | `65 <signed angle>`, read `E5` byte 1 (capture) | Add an angle control. Check the `E5` read-back |
| Auto-click | `0B <key> <interval ms> <repeat>` (app code) | Add a small form and test it on hardware |
| Standby for the other link, custom values | Same bytes, custom 15-65535 s (capture) | Add a second sleep control and free entry in OpenMouse |
| Clear Bluetooth pairings | `61` (app code) | Add a button and test it on hardware |
| Receiver pairing | Unknown | Capture the vendor app's pairing flow on the receiver: passive WebHID logger, one change at a time, then restore |

Not planned:

- Keyboard keys and combinations. One key is `00 <usage> 00 00`, one modifier
  `00 00 <mod> <key>`, two modifiers `00 <mod1> <mod2> <key>`. One key was
  verified on hardware. Open to contributors: OpenMouse's remap card needs a
  key picker.
- Macros: action `09 <mode> <index> 00`, storage through `16`, offsets `57` /
  `D7`. Open to contributors: capture the vendor app creating, saving and
  deleting one macro.
- Import and export of the configuration. This is an app file format, not a
  device command.
- Firmware version check. It needs the vendor's version server.
- Factory reset and firmware upgrade (`02`, bootloader commands).

## Evidence

- Mouse: PixArt PAW3950. Firmware USB `0x0101` and SoC `0x0318`, which the
  vendor app shows as 1.0.3 and 1.1.1 (package 1.6). OpenMouse shows the raw
  codes (`Mouse SoC 0x0318 · Mouse USB 0x0101`) because the vendor's names come
  from a table on its server.
- Receiver firmware: USB 1.0.7, RF 1.0.8, LED 1.0.5.
- Host: Windows 11, except where a capture or result says macOS.

The captures in `captures/angry-miao-infinity/` record these versions. They
hold full 64-byte reports only, with no HID paths, serial numbers or vendor
files.

| File | Content |
| --- | --- |
| `cable-reads.json` | First read-only session: `8F 80 D4 D3 D0` |
| `cable-vendor-writes.json` | The vendor web configurator (ammaster.angrymiao.com) changing one setting at a time and restoring it, recorded with a passive WebHID logger |
| `dongle-reads.json` | The same configurator reading through the receiver |
| `bluetooth-reads.json` | First Bluetooth reads on macOS (`8F 80 D4 D3 D0` and the `77` battery), recorded with a passive WebHID logger |
| `openmouse-hardware-test-wired.json` | OpenMouse hardware test on the cable |
| `openmouse-hardware-test-wireless.json` | OpenMouse hardware test on the receiver, recorded before the driver family and the `Mouse` firmware prefix were renamed |
| `openmouse-hardware-test-bluetooth.json` | OpenMouse hardware test on Bluetooth |

The three hardware test files are the test's Download log.

## Hardware results

All results use an OpenMouse local build. Each change was restored afterwards.

Cable (SoC firmware 1.1.1):

- Every read shows correctly: identity, DPI table, rate, debounce, lift-off,
  corrections, sleep, buttons, battery and firmware.
- Each of these writes equals the vendor app's write and reads back correctly:
  DPI stage 8 colour, Back → Middle click → Back, rate 1000 → 8000 → 1000 Hz,
  debounce 10 → 5 → 10 ms, standby 30 s → 1 min → 30 s.
- Lift-off Medium → Low → Medium changed only byte 52.
- Motion sync, mouse light colour and on/off changed only the expected bytes.
- Blast Mode sent `62 01` / `62 00` as the vendor app does, with no read-back.
- Hardware test: pass, 13 checks OK, the receiver-link check skipped. Polling
  sampling averaged 854 Hz (peak 1000 Hz) at 1000 Hz. The flash round-trip
  wrote 800 DPI, 2000 Hz and Low lift-off, and read each back.

Receiver (firmware 1.0.7 / 1.0.8 / 1.0.5):

- Every tab reads correctly through the relay, in the vendor app's order.
- Receiver light effect, brightness and on/off read back correctly. The final
  `88` reply equals the first.
- On macOS:
  - Scroll Down → Disabled → restore defaults: `50 00 0F` with `00 00 00 00`,
    then only slot 15 rewritten with `01 00 F5 FF`. The final `D0` equals the
    first.
  - Back → Volume Up → Back: `50 00 04` with `03 00 E9 00`, read back at
    offset 16. The restore write equals the vendor app's.
  - DPI stage count 8 → 4 → 8: `54 00 03 04`, with stages 5-8 unchanged. The
    final `D4` equals the first.
  - Angle snapping and ripple off → on → off: `53` changed only byte 53, then
    only byte 12. Each `D3` read-back matched.
  - Mouse light `#d0021b` → `#ffffff`: bytes 54-59 `FF`, byte 60 `01`, read
    back.
  - Profile 1 → 2 → 1: `05 01 02`, `85` confirmed, `62 00`. Profile 2 read
    polling code `01` (1000 Hz) and profile 1 read `81` (8000 Hz). `D4`, the
    light and standby read the same on both.
  - Mouse off: OpenMouse showed the receiver alone (firmware and light) with
    the mouse settings disabled. Switching the mouse back on brought the full
    page back without reconnecting.
  - Hardware test: pass, 13 checks OK, polling sampling skipped (224 Hz
    averaged at 8000 Hz through the browser). The flash round-trip wrote
    800 DPI, 4000 Hz and Low lift-off, and read each back.

Bluetooth (macOS):

- Device ID 2222, SoC `0x0318`. `D4`, `D3` and `D0` use the cable layout. The
  battery comes from `D6` with its charge state.
- Hardware test: pass, 13 checks OK, polling sampling skipped (no movement).
  The flash round-trip wrote 800 DPI, 4000 Hz and Low lift-off, and read each
  back.

Sensor output, lift-off height and the delivered polling rate were not
measured.

## Automated tests

`npm run check` runs them. They decode the captured replies, send each captured
change through the driver and compare all 64 bytes with the vendor app's write.
They also check that no other driver claims the Angry Miao IDs.

## Appendix: other drivers on vendor ID 0x3151

- This driver shares no code with the driver for the other Yichip brands
  (`src/drivers/gearhub/`, named after the GearHub-V5 web tool). A change in
  one driver cannot affect the other.
- The Lingbao (Yichip) and Fantech drivers also match these product IDs. The
  registry makes both skip a device that this driver claims. Before that,
  0x402A went to Fantech, and OpenMouse reported "Fantech command 144 was not
  answered (all-zero response)".
- The AJAZZ AJ179 PRO uses the same Bluetooth product ID and framing.
- The other Yichip brands use bit 2 of byte 12 for ripple control, and their
  settings writer sets bytes 17 and 18 to 255 and 8.
