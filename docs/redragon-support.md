# Redragon K721WRB (M82, M484)

The catalog entry covers retail **Redragon K721WRB** for the Redragon web database's
**M82**, OEM `fengrun_redragon`, product `7272USZAXNHJHERGB`. The reference
capture identifies board `M484`, hardware code `22`, class `KB`, and maker
code `FR`. It reports firmware `V1_13_00`, built August 19, 2024 at 13:42:28.
The database also calls products under `2e3c:c365` with identifiers
`7502USHEXYXK721JCARGB` and `7502USHEXYXAK721JCARGB` **K721WRB-RGB-M**. They
are distinct hardware and have no catalog entries here. Other M82 and
`0416:7372` products have no catalog entries either.

## Transport and addressing

Use USB interface 2, vendor HID collection `ff1b:91`. Its input and output
reports are ID `01` and contain 63 bytes each. A native HID handle passes the
ID as the first byte of the 64-byte frame. WebHID passes the ID separately.
Interrupt IN is `83` and OUT is `04`. Discover the interface by descriptor.
Configuration uses input and output reports.

Offsets here start at the first **payload** byte. Byte 0 is the opcode,
1 is an operation or bank flag, and 2–3 form a big-endian page or sequence
number when used. Byte 4 is often the body length. For magnetic commands it
can be a selector in the request, or a legacy format byte in the reply.
The rest of the report is zero padded on short requests.

The driver checks the descriptor, sends a single `0d` identification request,
and collects both pages. The catalog matches board, hardware, class, maker and
product. Name and USB ID are insufficient. Configuration writes and native
sensor operations additionally require the exact verified firmware version
and build timestamp. A different build is not implicitly writable. Every request
has a one-second send deadline; requests expecting decoded replies also install
an input listener before sending and await the reply within the same deadline.
Managed uploads collect acknowledgements through a separate upload listener.
Only one active Redragon client may own a given HIDDevice object.
The capture's 82 per-key queries answered in 0.4–3.8 ms. Requests are serialized
because there is no transaction ID. In particular, per-key settings replies
carry no matrix address. A timeout ends the session to prevent a late answer
from being assigned to another key. Opcode, header, format and subcommand
filter unrelated reports.

The matrix has 6 rows by 22 columns. Convert the sparse index into row
`floor(index / 22)` and column `index % 22`. Geometry is model-specific.
Escape is slot 0, W 46, A 68, S 69, D 70, Enter 80, Fn 121 and the rotary
knob 15. Factory keyboard-page usages describe keys and the layout describes
their physical positions. Current logical bindings would have to come from a
keymap read. The vendor queries the knob's trigger slot during its sweep, but
the reply looks like a placeholder and gives no rotary behavior.

## Capture-backed read operations

| Payload prefix | Reply and interpretation |
| --- | --- |
| `0d 00 00 00 00` | Pages 0 and 1, each with length `32` hex. Data starts at 5. Page 0 contains six comma-separated fields ending in product and firmware. Page 1 begins with build date and time. Both are ASCII, ending at the first NUL. |
| `01` | Heartbeat and status. Nominal length 6 in the capture. The vendor also checks fixed offsets 17 and 18 for extension flags, which were both zero. Offset 17 bits 0–4 are per-key calibration, custom lighting, switch selection, polling rate and dead zones. Offset 18 bit 0 selects high-precision units and bit 2 advertises native gamepad support. |
| `0a`, `02` | Main and side lighting effect lists. The declared body ends in `a5 5a`, maximum speed, maximum brightness. The side list was empty. |
| `07 01`, `08 01` | Main and side lighting registers. Body of 12 bytes starts at 5. Effect, brightness, speed, foreground RGB, background RGB, direction, colour mode, power. Power byte 0 enables lighting. Numeric brightness and speed are device steps. The side read did return a register in the capture. The driver requires a nonempty side effect list before offering side lighting. |
| `0e` | Fn protection mask. 22 column bytes, each holding six row bits. The vendor uses set bits to mark positions that cannot be remapped on the Fn layer. The mask conveys neither current bindings nor a layer count. |
| `21 00 00 00 18 04` | With reply byte 4 equal to 2, maximum steps are low at payload 6 and high at 9. Unit code at 7 uses 10 when encoded as zero, divided by 100 or 1000 depending on high precision. Minimum at 10 can be unspecified (zero). The capture gives 40 steps of 0.1 mm. |
| `21 00 00 00 18 05 <row> <col>` | With reply byte 4 equal to 4, mode at 6 and four unsigned 16-bit values with split low/high bytes at 7/11, 8/12, 9/13, 10/14. Values are actuation, second actuation field, rapid press and rapid release. The capture has identical first and second actuation fields. The vendor uses modes 0 (rapid trigger off), `0c` and `0d` (rapid trigger on), and displays the press and release values separately. |
| `21 00 00 00 01 09` | Polling query. Reply `21 00 00 00 02 09 08` reports a configured 8 kHz. The setting is in kHz at byte 6. |
| `21 00 00 00 18 0a 00` | Global anti-shake query. One matching ID-1 reply began `21 00 00 00 02 0a 03`. Byte 6 contains the setting value. Range 0–7 and writes verified; see Supported writes and safety. Physical units are not established. |
| asynchronous `21 00 00 00 03 01` | Row and column at 6 and 7, with little-endian travel at 8–9 in the reported travel units. This family produced 2,607 frames in the capture, with a peak of 40 steps. A generic capture ACK was `21 00 00 00 01 00`. |

Reference read-back includes main effect 2, brightness step 0, speed step 3,
red foreground, black background, and **W/A/S/D** at 0.1 mm actuation with
0.1 mm press and 0.3 mm release sensitivity. Escape and Enter reported
0.5 mm actuation with 0.1 mm press and 0.2 mm release. All 81 key records and
the other decoded fields matched a fresh Linux hidraw session. The hardware
probe then read **8 kHz** using the vendor query despite the clear polling
flag. The driver queries this firmware on that evidence. The reported rate is
the configured value. It is not a measurement of keyboard interrupt delivery.

## Feature matrix for M82 firmware V1_13_00 (current support)

The vendor app is shared by many products. The table distinguishes verified
functionality, unsupported firmware features and implementation scope.
The model entry sets `hasLight`. Its status replies set none of the optional
bits at offsets 17 and 18.

| Feature | Vendor configurator on this product | Driver and OpenMouse | Validation and evidence |
| --- | --- | --- | --- |
| Identity and firmware | Product match and firmware display | Read and display | Live identity and reference capture agree |
| Actuation and independent rapid trigger | Per-key, multiple keys, all-key edits | Single-key and selection edits, using verified one-key writes per target | F2 actuation, enable/disable, press and release validated and restored. A separate two-key mask test also passed for equal settings |
| Linked rapid trigger | Offers linked thresholds in mode `0c` | Toggle linked mode or edit a shared threshold with full record confirmation | A linked-mode write on F1 read back equal press and release thresholds and was restored |
| Live travel | Travel test sends an arm mask, with explicit disarm | Selected keys have live meters | 206 D samples while armed, none after stop. The earlier capture contains 2,607 samples across 16 slots with the full layout armed |
| Main lighting | Mode list from firmware, brightness, power, speed, direction and colour controls chosen by mode | Fourteen effects and the applicable controls listed in Supported writes and safety | All 116 trials read back and restored the baseline. Radar animation and brightness were confirmed visually |
| Side lighting | Side-effect menu hidden when the device list is empty | Omitted | Side effect list is empty. A generic register reply exists |
| Per-key RGB | Custom mode inserted in the generic effect list, but custom register reads gated by status bit 1. UI also hides the custom tile when this bit is clear | Omitted | Model has clear custom-lighting flag and no `0x0a` custom effect in its main effect reply |
| Polling | Exposed by the Windows driver, not the web driver on this product; web menu gated by status bit 3, which is clear | Read and write the configured 1, 2, 4 and 8 kHz rates | All four read back and restored. The 8 → 4 kHz change persisted across USB reconnect |
| Configurable top/bottom dead zones | Controls gated by status bit 4 | Unsupported | V1.13.01 dispatcher rejects opcode `0x26`; Windows-format query silent on V1_13_00 |
| Switch selection | Controls gated by status bit 2 | Unsupported | V1.13.01 dispatcher rejects opcode `0x25`; Windows switch catalogue query silent on V1_13_00 |
| Calibration | General calibration page has separate all-key and per-key paths. Clear per-key bit selects the all-key variant | Native all-key calibration in Diagnostics, with explicit confirmation and progress | 81/81 positions and terminal completion confirmed. Coefficient readback, rollback and accuracy are unverified |
| Base and Fn mappings | Generic editor and per-product browser cache. Default immediately runs Apply and can stop keyboard input | Host-managed complete image with Fn protection mask and recovery journal | No onboard map readback. Full 110-report uploads retained tested base and ordinary Fn remaps across USB reconnection; consecutive replacement verified (see below) |
| Rotary knob | Remapping not exposed by the vendor web driver; geometry 15, reserved records at sparse slots 16–21 | Media-mode press and rotation in the managed image | Isolated page writes reverted; full managed upload retained F13 press. Mouse wheel output in both directions verified by owner, including reconnect |
| Anti-shake | Undocumented control not exposed in the vendor configurator UI; Windows driver contains a global one-byte register with distinct read and write selectors | Verified integer control 0–7 | Writes to 0 and 7, readback, restoration to 3 and persistence of 7 verified |
| Macros | Generic editor, browser-local profile data, and ten slot queries `19 80`–`19 89` | Managed base/Fn play-once keyboard macros | No slot readback. Base and Fn execution, replacement, removal and slot reuse verified |
| DKS, MT, TGL | General advanced editor for magnetic models with 40 records referenced from the base/Fn map | Managed base/Fn single-key advanced assignments; DKS taps only | Base DKS, MT and TGL persisted through OpenMouse upload and reconnect. Fn DKS, MT and TGL execution verified by the contributor; no bank readback |
| Snap Tap (PRCS/SOCD), Rappy Snappy (RS), Rapid Keystroke (RKRT) | Generic editors use separate capability gates and command families | Unsupported on the reference firmware; RS records retained only for legacy image recovery | PRCS queries silent; RS trial suppressed A/D input until removed. Static analysis of V1.13.01 rejects PRCS commands and shows no execution branch for RS or RKRT (see below) |
| Profiles | Five browser-local profiles. Vendor switches via `21 12` when firmware reports a preset; otherwise it reapplies cached bindings, lighting and triggers | Portable OpenMouse files for Hall settings, polling and main lighting | No onboard profile switching identified. The active-preset query `21 11` was silent in both traces; fixed persistent keymap storage in V1.13.01 is consistent with one onboard configuration. The five vendor presets are host-managed |
| Analog gamepad | Firmware-gated mode | Omitted | Clear gamepad flag and no gamepad collection on this USB configuration |
| Raw Hall diagnostics | Separate sensor stream | Read-only capture with bounded per-key statistics in Diagnostics | Native capture confirmed six ordered rows per nominal millisecond; contributor reports completed WebHID regression testing |

## Firmware limitations (static analysis of V1.13.01)

The separately obtained M484 V1.13.01 firmware image was decompiled and
examined alongside the hardware results for V1_13_00. These are findings
about this firmware family, not general restrictions of the Redragon
protocol or proof that all M484 revisions behave identically.

- The vendor HID command dispatcher at image offset `0x10098` reads the
  opcode after the report ID and returns immediately for values above
  `0x23`, before looking up a handler. The generic vendor software's Snap
  Tap/PRCS (`0x24`), switch selection (`0x25`) and configurable top/bottom
  dead-zone (`0x26`) command families are therefore rejected by this
  dispatcher regardless of their remaining payload. On V1_13_00, both
  WebHID- and Windows-format PRCS queries were silent, as were the Windows
  switch catalogue and dead-zone queries. Configurable top/bottom dead
  zones, switch selection and PRCS are therefore classified as unsupported.
- The advanced-key event handler at image offset `0x2e62` dispatches
  record types `01` (DKS), `02` (MT) and `03` (TGL), and returns
  without emitting an action for other types. The vendor-format RS
  (Rappy Snappy/depth priority, `04`) and RKRT (rapid keystroke, `05`)
  records have no execution branch in this handler. Accepting an advanced
  record or acknowledging its upload does not demonstrate executable
  support. The V1_13_00 RS trial suppressed A/D input until the assignment
  was removed, corroborating the same rejection path used for RKRT.
  Both record types are unsupported according to the identified firmware
  handler; no live installation is offered.
- The keymap handler and persistent storage routines in V1.13.01 use
  fixed base and Fn regions without a profile selector. Together with the
  silent active-preset query on V1_13_00, this supports treating the
  vendor's five profiles as host-side presets rather than independently
  stored onboard profiles. No onboard profile-switching support is exposed.
- The status response builder at image offset `0xf1bc` declares a
  six-byte body and does not populate the extended RS, RKRT and dead-zone
  advertisement fields. The V1_13_00 capture has those flags clear.
  Advertisement alone is not authoritative, as configured polling-rate
  support demonstrates.

The firmware findings are scoped to the analyzed V1.13.01 image and the
hardware-tested V1_13_00 build. Generic vendor editors and upload ACKs
are not evidence of executable firmware support. The firmware binary
and decompiled source are not distributed.

## Supported writes and safety

- Per-key writes preserve independent fields and confirm each record by read-back. Multi-key edits preflight every target; a failed write may leave the confirmed prefix changed and the failed key unconfirmed. No ambiguous transaction is automatically replayed.
- All fourteen main lighting effects use the firmware's returned limits and effect-specific fields. The complete 12-byte register is verified after writes, with attempted verified restoration on mismatch. The 116 hardware trials restored the baseline. Radar and Striation normalize direction selectors 0/1 to read-back 6/7; see the linked research notebook for other captured transitions.
- Configured polling rates of 1, 2, 4 and 8 kHz and anti-shake values 0–7 are verified by read-back. The configured USB rate is independent of the approximately 1 kHz complete matrix telemetry rate measured in native captures. The configured rate does not establish USB interrupt delivery, fresh key reports or latency; the telemetry rate does not establish the ADC conversion frequency.
- Static analysis of V1.13.01 indicates that anti-shake applies directional persistence filtering, with a configurable counter threshold of the register value plus three and additional fixed adaptive thresholds. The setting is dimensionless, not a latency in milliseconds. Configuration and persistence are verified on V1_13_00; practical filtering effectiveness and exact algorithm equivalence across firmware builds have not been quantified.
- Settings backups contain per-key Hall settings, polling and the main lighting register. They do not contain anti-shake, calibration coefficients or onboard bindings. Restore matches identity and key positions, preflights forward and reverse changes, and verifies that anti-shake remains unchanged. On a confirmed mismatch, rollback is planned from observed current records; ambiguous transport failures stop further writes.

## Host-managed keymaps

The exact reference firmware did not answer attempted map or bank reads.
A host-side configuration image is therefore required for editing and
recovery. During development, the manufacturer's configurator repeatedly
left the contributor's keyboard in a nonfunctional input state. OpenMouse
uses explicit replacement authorization and a recovery journal rather than
assuming that a cached image is a hardware backup.
The factory base template is derived from the physical layout and vendor compiler;
zero Fn records clear editable Fn assignments. The firmware preserves protected
Fn shortcuts during plane writes. A zero base record intentionally disables a
physical key only when listed in the host image's explicit `disabledBase`
metadata; this retains the guard against accidentally uploading a sparse vendor
Default image. The metadata is not transmitted.
The image includes two 528-byte planes, ten 256-byte macro slots and forty
50-byte advanced records. A complete replacement sends 20 keymap pages
(opcode 18, bank 0 or 2), 50 macro pages (19) and 40 advanced records (22).
Isolated pages were not reliable across reconnection. A live upload requires
explicit authorization, validates the entire image and a fresh Fn protection
mask, and requires 20/50/40 acknowledgments plus status response.
The first macro write erases the macro flash sector; reference captures show
its first ACK arriving about 91 ms after transmission. The earlier 50 ms
pacing window allowed a subsequent page to be sent before that reply.
Native A/B testing with identical 110-report images reproduced a separate
failure: 38 of 40 advanced acknowledgments despite functional macro output.
The trace contains advanced writes spaced roughly 0.32 ms apart. Every
managed write now waits up to 250 ms for its ACK and a settling interval
before proceeding. An unconfirmed write faults the session without retry
or further writes.

The corrected synchronization was physically verified using two distinct
configuration images submitted consecutively through OpenMouse/WebHID.
Both transactions sent all 110 reports with exact expected payloads,
received 20/50/40 acknowledgments and had no overlapping unacknowledged
writes. The contributor confirmed the following input behavior without a
factory reset or reconnection between uploads:

| Input | First image | Replacement image |
| --- | --- | --- |
| Fn + J | Macro `abc` | Macro `def` |
| Fn + K | F13 | Macro `adsd` |
| L | Macro `xyz` | Factory L |
| Media-mode knob press | F13 | F13 |

This verifies full-image replacement for the tested mappings, including
macro replacement, removal, slot reuse, ordinary-to-macro Fn reassignment
and preservation of unrelated assignments.
Acknowledgments alone do not constitute onboard readback or prove persistence.
Interrupted uploads fault the session; the previous host-managed image is kept
for explicit recovery, not automatic replay.

Supported ordinary assignments include keyboard usages, single-modifier
combinations, media codes 10–16 hex, five mouse buttons and wheel directions
on both editable layers. Physical keys may be disabled using the zero binding;
clearing an editable Fn assignment writes the same zero binding. Base W disable
was tested using the experimental single-page trial. The analyzed V1.13.01
firmware selects the Fn or base record before the shared output dispatch
(`0x10df8`); tag `0x12` uses the common mouse press/release handlers at
`0x10782`/`0x107be`, OR-ing and clearing the button mask without a layer or
individual-button gate, or writing the wheel byte. Its HID mouse descriptor
at `0x2001c` declares five buttons. The vendor key catalog also lists all five
button masks and both wheel directions. The contributor subsequently confirmed
key disabling and Fn-layer mouse inputs, including Mouse 4 and Mouse 5,
through the OpenMouse web UI on the reference hardware.
Media rotary slots 16–18 are editable; lighting-mode rotary slots are reserved.
Macro slots hold balanced keyboard press/release events with delay-after,
play once. MT, TGL and tap-only DKS use one owner per slot across both layers.
DKS thresholds are checked against reported travel. Play-once macros and
DKS, MT and TGL assignments are supported on both base and unprotected Fn
positions, sharing their respective banks across layers. RS remains parseable
for editing older recovery images, but live installation is blocked regardless
of capability advertisement or authorization. Recovery removes RS pairs while
preserving valid base and Fn assignments. PRCS and RKRT are not exposed.

Physical persistence was confirmed for tested ordinary base/Fn remaps, Ctrl+A,
rotary press/scroll, macro, MT, TGL and DKS. Left/right mouse click writes
produced the expected native input; the contributor reports completion of
the subsequent mouse-button persistence checks. An unsupported RS trial
suppressed A/D until the pair was removed.

## Diagnostics

Travel uses magnetic subcommand 2 to arm a selection and 3 to disarm.
Native all-key calibration uses subcommand 08, selector 0 to start and 1 to
stop. Status 1 contains the 22-column progress mask; 0 is terminal completion
or stop, 2/4 indicate failure. Hardware completed 81/81 positions, leaving
readable settings unchanged. Calibration coefficients, accuracy and rollback
are not verified; cancellation can retain changed coefficients.

Raw Hall telemetry is volatile: opcode 23, payload 23 00 00 00 01 01 starts
and 23 00 00 00 01 00 stops. Each input row is
23 00 00 <row 1–6> 2c followed by 22 big-endian unsigned 16-bit counts.
Native capture confirmed approximately 1,000 six-row sweeps per second.
This is the observed rate of complete raw Hall telemetry sweeps, not the
configured USB polling rate or a direct ADC timing measurement.
Counts are not millimetres. Exclusive monitoring installs a listener before
start, times out if no sample arrives, stops and checks a quiet window.
The contributor reports completion of the production WebHID monitoring
and calibration regression checks.

## Provenance and verification

Format the local vendor JavaScript for inspection and use `wmIndex.min.js`
for initialization and product selection and `agreement.min.js` for packet
senders and response handlers. Independently implemented codecs and a layout
table of dimensions and addresses are included here. The vendor bundles and
complete capture are kept out of the repository.

- Redragon [configurator](https://30135.redragonzone.com/),
  [device catalog](https://30135.redragonzone.com/config/device.json) and
  [layout measurements](https://30135.redragonzone.com/config/keys/7272USZAXNHJHERGB.json?t=v1).
- [Womier M68 HE notes](https://github.com/gtalusan/womier-m68-webhid/tree/main/notes)
  document shared transport, identification and several register formats.
  Its tested product ID, feature behavior and firmware are different. The reference
  was used for comparison without vendoring code.
- [KeyAxis protocol notes](https://github.com/RigZeeel/KeyAxis/blob/main/PROTOCOL.md)
  corroborate the travel framing and usage page on their hardware. Its warnings
  about WebHID access are model/platform-dependent. The Redragon configurator
  obtained this capture through WebHID on Linux.

The owner-supplied capture contains 178 output and 2,777 input reports, all ID 1
with 63-byte payloads. Register and transport tests exercise compact examples from
it. A live Linux hidraw session matched the reference values. The owner's
write and travel results are summarized above. Raw reports and validation
artifacts are kept outside the repository. Firmware update and factory reset
commands were outside the original capture validation scope.


See [the reverse-engineering notebook](https://github.com/SigmaSkid/keyboard-protocol/blob/f1f5fe97cdcd65604ff53ad018de2c84b966aad6/docs/m484-research.md) on the experimental branch for detailed packet evidence, historical experiments and failed
approaches. Experimental planners remain on that branch. No vendor bundles, binaries or raw captures
are distributed.

## Validation scope

Physical hardware validation targets the K721WRB with the exact reference
V1_13_00 firmware build. Physical validation covers the previously tested supported features, including WebHID
diagnostics, managed-upload recovery, mouse-button persistence and base/Fn
macros, MT, DKS and TGL. The final synchronized-upload regression test
confirmed consecutive full-image replacement through OpenMouse as detailed
above. MT, DKS and TGL were validated in earlier hardware trials, not
separately rerun in that final replacement test. Subsequent hardware testing
confirmed key disabling and Fn-layer mouse inputs, including Mouse 4 and
Mouse 5. The additional base-layer mouse buttons use the same firmware output
handler; no separate per-button base-layer test is claimed.

RS, RKRT, PRCS, switch selection and configurable dead zones are classified
as unsupported for the reference firmware, not outstanding validation tasks.
Onboard profile switching is not supported by this implementation. Other
firmware builds and keyboard models are outside the verified scope.
The following are measurement and readback limits, not pending validation
requirements for supported controls: calibration coefficients cannot be read
back or restored by this implementation; absolute travel accuracy has not
been measured. Configured USB polling rate and observed raw Hall sweep rate
are distinct; no USB interrupt scheduling or ADC timing measurement is
claimed here.
