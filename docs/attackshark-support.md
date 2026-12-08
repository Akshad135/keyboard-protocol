# Attack Shark R82 HE

The first RY5088 entry identifies the wired R82 HE and implements per-key
magnetic actuation and release point settings. The HID client requires VID:PID
`3151:502D`, usage `FFFF:0002`, and a matching GET_INFOR device ID (`2844`)
before presenting the product name. Feature report ID 0 uses 64-byte reports.

## Hardware evidence

The contributor's Windows USBPcap capture shows the R82 HE returning device ID
2844 and version bytes `07 05` from GET_INFOR. Windows lists the same USB
identity as `VID_3151&PID_502D&REV_0507`. Because the version-byte interpretation
has not been reconciled for this firmware, OpenMouse does not display a firmware
version yet. The model name comes from the contributor's device identification.
The public [RY5088 firmware protocol](https://github.com/dot-agi/ry5088-flasher/blob/main/docs/firmware.md)
describes GET_INFOR, and the [Attack Shark family registry](https://github.com/PashOK7/HallJoy/blob/main/docs/current/ATTACK_SHARK_FAMILY_SUPPORT_2026-09-20.md)
maps device ID 2844 / PID 502D to R82HE. The local hardware capture is what
confirms this contributor's unit.

## Settings

The contributor's capture shows `0x65` writes for the actuation column at
1.335 mm (267 counts), 1.4 mm (280 counts), and 1.5 mm (300 counts). This
matches the 0.005 mm scale documented for firmware 5.x. The codec and HID client
now support reading the 128 raw actuation values through `0xE5` and writing the
column through five `0x65` pages, committing only on the final page. The driver
also reads the active profile with `0x84` and its base keymap through eight
read-only `0x8A` pages. Both tables contain 128 entries indexed alike; each
four-byte keymap entry exposes the current HID usage assignment. This can label
a slot by its assigned key, but a remapped assignment is not proof of the
physical key location. A `0x65` single-slot write is now implemented with a
read-before/write/read-after check that verifies both the selected value and
that all other slots in that magnetic column stayed unchanged. The same
read/write shape supports release point sub-op 1 as well as actuation sub-op 0.
OpenMouse reads the keymap and release column only on request.
The observed value `0` is retained for unused keymap slots in board-wide writes;
configured slots are limited to 20–660 counts (0.100–3.300 mm).

The contributor's individual-key tests confirm A at UI position 10 and Space at
position 42. The R82 HE accepted an OpenMouse single-slot actuation change for A
to 1.000 mm, and the resulting read shows that value. The user independently
changed Space to 1.420 mm in the official driver, and OpenMouse reads that too.
This validates the keymap labels and actuation per-slot read/write on the unit.
For release, OpenMouse changed A · 10 from 0.910 mm to 0.915 mm; the contributor
confirmed that the official Attack Shark software showed 0.915 mm for
“Release” while retaining 1.000 mm for “Press”. OpenMouse continued to report
Space · 42 at 1.420 mm for both values. This confirms release per-slot
read/write on this unit. The USB capture shows writes for
additional magnetic columns (including sub-ops 2–7 and 9) but no `0xE5` reads
for them. Rapid Trigger, lighting, remapping, profiles, macros, and wireless
remain out of scope until their commands are implemented and confirmed.

## Attack Shark K85 (YC3121/YC500)

The K85 is a second Attack Shark protocol family in this package. On the
reference unit it enumerated as `3151:4015` with the vendor collection
`FFFF:0002` (64-byte feature reports, report id 0) and answered GET_INFOR
(`0x8F`) with internal model id `1466` (`0x05BA`) and USB version `0x0201`.
The vendor's Attack Shark Driver v4 bundle maps id 1466 to the K85
(`yc3121_sg8948_dm_hall`), so the internal id, not the USB product id, is what
the HID client verifies. The same bundle also lists a newer K85 entry with id
2552 on the RY5088 command set; that is a different firmware family and is not
claimed here.

The K85 command set comes from the YC3121 base class in the vendor bundle:
GET_VERSION `0x80`, GET/SET_PROFILE `0x85`/`0x05`, GET_KEYMAP `0x89`,
GET_LEDPARAM `0x87`, GET_SLEDPARAM `0x88`, GET_DEBOUNCE `0x91`,
GET_SLEEPTIME `0x92`, GET_MULTI_MAGNETISM `0xE5` / SET `0x65`, and
GET/SET_KEY_MAGNETISM_MODE `0x9D`/`0x1D`. Each request carries the one's
complement checksum of bytes 0-6 in byte 7.

Magnetic values are one byte per key, not the little-endian u16 pairs the R82
HE uses. Travel and rapid-trigger values decode as `(raw + 1) / 10` mm, and the
dead zone as `(40 - (raw + 1)) / 10` mm. Read-only requests on the reference unit
returned 0.5 mm travel (raw 4), 0.3 mm dead zone (raw 36), and a 120 s / 1680 s
sleep profile. A single-slot `0x65` write with commit, followed by a read-back,
is implemented for travel, lift, rapid-trigger press/release and dead zone. The
client also reads the active profile, the 128-slot keymap, lighting, debounce,
sleep, the magnetism mode and the per-key calibration values and maximums, and
can start or stop the two-point calibration sequence.

Whole-column writes use the three-page form of `0x65` (page flag set, 56 values
per page, commit only on the last page) and are verified by reading the column
back. Main key lighting is written with `0x07`; this command puts its checksum
at byte 8, and the K85 has no side-lighting command to implement. Macro slots
are read with `0x8B` (four 64-byte pages) and written with `0x16` in 56-byte
chunks, then verified by reading the slot back.

Profile names are not implemented because no onboard name command exists in
the YC3121 vendor code: the official application stores configuration names in
its host database, and the keyboard only exposes a numeric profile slot. The
same applies to per-profile lighting presets that live on the host.

On the reference unit, same-value writes were accepted and read back unchanged
for the main lighting, the full travel column and macro slot 0. Calibration
reads were exercised; a calibration start was not run because it requires the
user to press every key to its minimum and maximum.

### Cross-check with OpenRGB

OpenRGB's `RoyuanKeyboardController` registers the same `3151:4015` USB ID
(as "Attack Shark K86 (USB Cable)") on the legacy ROYUAN profile. That profile
uses the same `0x07`/`0x87` LED frames, a five-level brightness range (0-4) and
six speeds (0-5), which matches the values observed on this K85. OpenRGB's
legacy effect table also matches the K85's `LightList`, and the custom-colour
slot is effect `0x42` (66). The K85 key layout follows the vendor's
`Common82_SG9000` definition: 82 keys plus a three-action knob.
