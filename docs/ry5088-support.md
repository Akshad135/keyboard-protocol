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
