# Angry Miao Infinity .100

The Angry Miao Infinity .100 (model AM30) is a wireless mouse. It is sold as
"AM Infinity", and the vendor app calls it "AM Infinity .100". Yichip makes its
chip and owns vendor ID 0x3151, so the mouse speaks the Yichip protocol.

- `AngryMiaoHidClient` (`src/drivers/angry-miao/hid.ts`) and its codec
  (`src/angry-miao/`) handle everything for this mouse: sending reports,
  passing commands through the receiver, and the settings layout.
- Other brands use the same product IDs. The driver claims a device only when
  the product ID and the product name both say Angry Miao.
- Before any write, the driver reads the device ID with `8F`. It writes only
  when the ID is **2222** (`0x08AE`). For any other ID, settings are read-only.

How to read this page:

- A command is named by its first byte, in hex, such as `D3`.
- Byte numbers start at 0 in the 64-byte reply.
- A write gets no reply. The driver reads the value back to check it.
- The vendor app is Angry Miao's own configurator.

## Connections

| Connection | VID:PID | Control collection |
| --- | --- | --- |
| USB cable | 3151:402A | FFFF:0002, unnumbered 64-byte feature report |
| 2.4 GHz receiver | 3151:5007 | FFFF:0002, unnumbered 64-byte feature report |
| Bluetooth ("AM INFINITY BT MOUSE") | 3151:402C | FF55:0202, output and input report 6 |

### Bluetooth

- The driver sends the cable command with a `55` byte in front, as output
  report 6. The reply comes back as input report 6.
- `77` asks for the battery. It works on Bluetooth only. Byte 1 is the percent,
  and `88` means the mouse is asleep. `D6` also returns the battery.
- The vendor web app does not offer Bluetooth for this mouse.

### 2.4 GHz receiver

The receiver does not pass USB traffic straight to the mouse. The driver asks
the receiver to send each command to the mouse over 2.4 GHz, then to hand back
the reply. The vendor app does the same.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="diagrams/angry-miao-relay-dark.svg">
  <img alt="The driver selects the mouse with F6 05, waits for F7, sets the length with FE 40, sends the command, waits for F7 again and reads the reply with FC, up to three times, then sends F6 00 if every try failed." src="diagrams/angry-miao-relay.svg">
</picture>

For each mouse command, the driver:

1. Sends `F6 05` to select the mouse.
2. Polls `F7` until byte 5 is 1 (the receiver can take a command).
3. Sends `FE 40` to set the length.
4. Sends the command.
5. Polls `F7` until byte 0 is 1 (the reply is ready).
6. Sends `FC` and reads the reply.

If a try fails, the driver tries again, up to three times in total, 100 ms
apart. After the last failure it sends `F6 00` to release the receiver. A write
is retried only if it failed before the driver sent it. A relayed reply is
byte for byte the same as the reply on the cable.

A second app that polls the receiver at the same time mixes up the replies.
Cutting one app off in the middle of a relay left `F7` byte 5 at 0 until the
receiver was unplugged.

The receiver answers some commands itself, with no relay:

| Command | What it returns or does |
| --- | --- |
| `F7` byte 2 | Battery in the mouse. Same as `D6` byte 3 |
| `F7` byte 4 | Not 0 when the mouse is asleep, off or on another link |
| `F7` byte 10 | Charge of the spare battery: 1 to 100. The vendor app reads 100 as full, lower as charging and 0 as no battery |
| `F0`, `AE` | USB and LED firmware versions, as a 16-bit little-endian number at bytes 1 and 2. Wait 500 ms after `F0` |
| `FB` | RF firmware version, at byte 3. The reply does not repeat the command byte |
| `87` / `07` | Receiver light on or off: read / write |
| `88` / `08` | Receiver light effect, speed, brightness and colour: read / write |

- The receiver has no battery of its own. It charges a spare mouse battery that
  you can swap in and out.
- On the receiver, the mouse's own `AD` firmware read returns 0. OpenMouse shows
  the receiver versions instead: `Receiver USB 0x0008`, `Receiver RF 0xf0` and
  `Receiver LED 0x0109`.
- When `F7` byte 4 is not 0, OpenMouse shows only the receiver (firmware, light
  and spare battery) and sends nothing to the mouse.

## Settings

The manual lists 50 to 30000 DPI, eight DPI stages and 125 to 8000 Hz polling.
The values the mouse reports match.

### Main settings (`D3`)

| Byte | Setting |
| --- | --- |
| 8 | Active profile. It follows a profile switch |
| 9 | Polling rate (codes below) |
| 10, 61, 62 | Debounce time for USB, 2.4 GHz and Bluetooth |
| 12 | Ripple control: 1 is on |
| 17, 18 | Not changed. A write sends back the values it read |
| 40, 41 | Bluetooth standby time |
| 44, 45 | 2.4 GHz standby time |
| 52 | Lift-off distance: 0 Low, 1 Medium, 2 High |
| 53 | Angle snapping |
| 54 to 56, 57 to 59 | Mouse light colour (RGB). The vendor app has one colour control and writes it to both |
| 60 | Mouse light: 1 is on |
| 63 | Motion sync: 1 is on |

Polling rate codes:

| Rate | 125 Hz | 250 Hz | 500 Hz | 1000 Hz | 2000 Hz | 4000 Hz | 8000 Hz |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code | 8 | 4 | 2 | 1 | 132 | 130 | 129 |

Debounce is one slider with seven stops: 30, 25, 20, 15, 10, 5 and 0 ms. The
byte value for each stop depends on the polling rate:

| Rate | Byte value for 30, 25, 20, 15, 10, 5 and 0 ms |
| --- | --- |
| 125 to 1000 Hz | 10, 8, 6, 4, 3, 2, 0 |
| 2000 Hz | 20, 16, 12, 8, 4, 2, 0 |
| 4000 Hz | 39, 31, 23, 15, 7, 3, 0 |
| 8000 Hz | 79, 63, 47, 31, 15, 7, 0 |

- A write sets bytes 10 and 61 from the row for the current rate.
- Byte 62 (Bluetooth) always uses the 125 to 1000 Hz row.
- When the rate changes, the stop stays the same.
- A value that is not in the row shows as the nearest stop.

Standby time is a 16-bit little-endian number of seconds. `0xFFFF` means never.
OpenMouse offers 15 s, 30 s, 1 min, 10 min, 30 min, 1 h and never. A write
changes only the timer for the link in use, as the vendor app does.

### DPI (`D4` read, `54` write)

- The range is 50 to 30000 DPI in steps of 50. There are 8 stages, each with a
  colour, and one active stage.
- `D4` byte 3 is the number of stages in use (1 to 8). If the active stage is
  past the new count, it moves to the last stage in use.
- A write always sends all 8 stages, so stages past the count keep their
  values. A stage that reads 0 gets 800 DPI and red, as in the vendor app.

### Buttons (`D0` read, `50 <profile> <slot>` write)

A write is the `50` command, the profile, the button slot, then a 4-byte action.

- Slots: Left, Right, Middle, Back (slot 4), Forward (slot 3), Scroll Up
  (slot 14) and Scroll Down (slot 15).
- Left always stays Left Click, as in the vendor app.
- Slot 5 reads DPI Loop, but the mouse has no DPI button, so OpenMouse does not
  offer it.
- Slots 12 and 13 hold a second pair of wheel actions (`F9`). The vendor app
  does not show them.
- Restore defaults rewrites each button that differs from its factory action.

| Action | Bytes |
| --- | --- |
| Scroll up / down | `01 00 F5 01` / `01 00 F5 FF` |
| DPI loop / up / down | `14 00 00 00` / `14 00 01 00` / `14 00 02 00` |
| Media key | `03 00 <usage> 00`. Usages: `E9` volume up, `EA` volume down, `E2` mute, `CD` play/pause |
| Disabled | `00 00 00 00` |

Mouse button actions (left, right, middle, back and forward click) are offered
too.

### Other commands

- **Battery (`D6`).** Byte 1 is 0 on battery, 1 when charging and 2 when full.
  Byte 2 says whether the percent is valid. Byte 3 is the percent.
- **Blast Mode.** This runs the sensor at its top frame rate. OpenMouse calls
  it Turbo mode. Write `62 <0|1>` and read `E2` byte 1. On SoC firmware 1.1.1,
  `E2` read 0 even right after `62 01`. The driver therefore keeps the last
  value it wrote, as the vendor app does.
- **Profiles.** The mouse has 2.
  - `85` byte 1 is the active profile. The driver reads it before `D0`.
  - To switch, send `05 <profile> 02`, confirm with `85`, then send `62 00`, as
    the vendor app does.
  - The `D0` request names the profile. `D3`, `D4` and `54` have no profile
    byte.
  - The vendor app says each profile has its own DPI table, polling rate and
    buttons. The polling rate is confirmed on hardware. The light and standby
    read the same on both profiles.
- **Receiver light write.** The format is
  `08 effect speed brightness 07 R G B checksum`, with the checksum in byte 8.
  - Effects 1 to 8: always on, breathing, neon, light wave, marquee, ring,
    buffer, chase.
  - Speed 1 to 5 is stored as 4 down to 0. Brightness 0 to 100 % is stored as
    0 to 4.
  - Colour option 7 is a custom RGB value. Options 0 to 6 are presets.

## Status against the vendor app

Done and confirmed on the mouse:

- Cable, receiver and Bluetooth connections.
- Buttons: mouse, DPI, media and Disabled actions, wheel up and down, and
  restore defaults.
- DPI stage values, colours, active stage and number of stages.
- Polling rate, debounce, lift-off, motion sync, angle snapping and ripple
  control.
- Standby for the link in use, with the presets only.
- Mouse light and receiver light.
- Mouse battery and charge state.
- Receiver firmware, and the receiver without the mouse.
- Both profiles.

Done, but not yet confirmed on the mouse:

- Left stays Left Click. This is a driver rule.
- Blast Mode. `E2` cannot confirm it (see above).
- Spare battery in the receiver, shown as `spareBattery`. OpenMouse shows it
  (kennedy/openmouse#8).

Not done yet:

| Feature | What we know | Next step |
| --- | --- | --- |
| Mute and Play/Pause keys | `03 00 E2 00` and `03 00 CD 00` | Send them from OpenMouse. Volume Up was read back, and Volume Down on Back worked when set by hand |
| Spare battery | `F7` byte 10 | Read byte 10 with the spare battery removed |
| DPI quick switch | `63 <0\|1>`, then the vendor app rewrites `54` unchanged. `E3` byte 1 is the read (from a capture) | Add a switch. Check whether `E3` follows the write (`E2` does not) |
| Sensor rotation (-90 to 90°) | `65 <signed angle>`. `E5` byte 1 is the read (from a capture) | Add an angle control. Check the `E5` read-back |
| Auto-click | `0B <key> <interval ms> <repeat>` (from the vendor app's code) | Add a small form and test it on the mouse |
| Standby for the other link, and custom times | Same bytes. Custom times run from 15 to 65535 s (from a capture) | Add a second sleep control and free entry in OpenMouse |
| Clear Bluetooth pairings | `61` (from the vendor app's code) | Add a button and test it on the mouse |
| Receiver pairing | Not known | Record the vendor app pairing a mouse with the receiver (see "How to capture") |

Not planned:

- **Keyboard keys and key combinations.** One key is `00 <usage> 00 00`. One
  modifier is `00 00 <mod> <key>`. Two modifiers are `00 <mod1> <mod2> <key>`.
  One key was confirmed on the mouse. Contributors are welcome: OpenMouse's
  remap card needs a key picker.
- **Macros.** The action is `09 <mode> <index> 00`, and storage uses `16` and
  offsets `57` and `D7`. Contributors are welcome: record the vendor app
  creating, saving and deleting one macro.
- **Import and export of settings.** This is a file format in the vendor app,
  not a device command.
- **Firmware version check.** It needs the vendor's version server.
- **Factory reset and firmware upgrade.** These use `02` and the bootloader
  commands.

### How to capture

Use a passive WebHID logger. Change one setting in the vendor app, record the
reports, then change it back.

## Evidence

- Mouse: PixArt PAW3950 sensor. Firmware USB `0x0101` and SoC `0x0318`, which
  the vendor app shows as 1.0.3 and 1.1.1 (package 1.6). OpenMouse shows the raw
  codes (`Mouse SoC 0x0318 · Mouse USB 0x0101`) because the vendor's names come
  from a table on its server.
- Receiver firmware: USB 1.0.7, RF 1.0.8, LED 1.0.5.
- Host: Windows 11, except where a capture or result says macOS.

The captures are in `captures/angry-miao-infinity/`. They record these
versions. They hold only the full 64-byte reports, with no HID paths, serial
numbers or vendor files.

| File | What it holds |
| --- | --- |
| `cable-reads.json` | First read-only session: `8F 80 D4 D3 D0` |
| `cable-vendor-writes.json` | The vendor web configurator (ammaster.angrymiao.com) changing one setting at a time and restoring it, recorded with a passive WebHID logger |
| `dongle-reads.json` | The same configurator reading through the receiver |
| `bluetooth-reads.json` | First Bluetooth reads on macOS (`8F 80 D4 D3 D0` and the `77` battery), recorded with a passive WebHID logger |
| `openmouse-hardware-test-wired.json` | OpenMouse hardware test on the cable |
| `openmouse-hardware-test-wireless.json` | OpenMouse hardware test on the receiver. Recorded before the driver family and the `Mouse` firmware prefix were renamed |
| `openmouse-hardware-test-bluetooth.json` | OpenMouse hardware test on Bluetooth |

The three hardware test files are the test's Download log.

## Hardware results

All results use a local OpenMouse build. Each change was set back afterwards.
"Same bytes as the vendor app" means the driver's write matched the vendor
app's write for the same change.

Cable (SoC firmware 1.1.1):

- Every read shows correctly: identity, DPI table, rate, debounce, lift-off,
  angle snapping, ripple control, standby, buttons, battery and firmware.
- These changes sent the same bytes as the vendor app and read back correctly:
  DPI stage 8 colour, Back to Middle click and back, rate 1000 to 8000 and
  back to 1000 Hz, debounce 10 to 5 and back to 10 ms, and standby 30 s to
  1 min and back to 30 s.
- Lift-off Medium to Low and back changed only byte 52.
- Motion sync and the mouse light colour and on/off changed only the bytes
  they should.
- Blast Mode sent `62 01` and `62 00` as the vendor app does. There was no
  read-back.
- Hardware test: pass, 13 checks OK, with the receiver-link check skipped.
  Measured polling averaged 854 Hz (peak 1000 Hz) at a 1000 Hz setting. The
  write test set 800 DPI, 2000 Hz and Low lift-off, read each back and
  restored the old values.

Receiver (firmware 1.0.7 / 1.0.8 / 1.0.5):

- Every tab reads correctly through the relay, in the vendor app's order.
- Receiver light effect, brightness and on/off read back correctly. The final
  `88` reply equals the first.
- On macOS:
  - Scroll Down to Disabled, then restore defaults: `50 00 0F` with
    `00 00 00 00`, then only slot 15 rewritten with `01 00 F5 FF`. The final
    `D0` equals the first.
  - Back to Volume Up and back: `50 00 04` with `03 00 E9 00`, read back at
    offset 16. The restore write has the same bytes as the vendor app's.
  - DPI stages 8 to 4 and back to 8: `54 00 03 04`, with stages 5 to 8
    unchanged. The final `D4` equals the first.
  - Angle snapping and ripple control, each off to on and back: `53` changed
    only byte 53, then only byte 12. Each `D3` read-back matched.
  - Mouse light `#d0021b` to `#ffffff`: bytes 54 to 59 became `FF` and byte 60
    became `01`. It read back correctly.
  - Profile 1 to 2 and back: `05 01 02`, `85` confirmed, `62 00`. Profile 2
    read polling code `01` (1000 Hz) and profile 1 read `81` (8000 Hz). `D4`,
    the light and standby read the same on both.
  - Mouse switched off: OpenMouse showed only the receiver (firmware and light)
    and disabled the mouse settings. Switching the mouse back on restored the
    full page without reconnecting.
  - Hardware test: pass, 13 checks OK, with polling measurement skipped
    (224 Hz averaged at an 8000 Hz setting, measured through the browser). The
    write test set 800 DPI, 4000 Hz and Low lift-off, read each back and
    restored the old values.

Bluetooth (macOS):

- Device ID 2222 and SoC `0x0318`. `D4`, `D3` and `D0` use the cable layout.
  The battery and its charge state come from `D6`.
- Hardware test: pass, 13 checks OK, with polling measurement skipped (no
  movement). The write test set 800 DPI, 4000 Hz and Low lift-off, read each
  back and restored the old values.

Not measured: sensor output, lift-off height and the polling rate the mouse
delivers.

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
