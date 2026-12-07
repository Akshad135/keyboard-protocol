export interface M484PhysicalKey {
  /** Device matrix index, including holes between physical keys. */
  index: number;
  code: string;
  label: string;
  shape: "key" | "knob";
  /** Coordinates in the model's layout view box. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Keyboard-page factory usage if defined. The live binding is separate. */
  factoryUsage: number | null;
}

/** Knob geometry placeholder plus the six entries reserved by both vendor compilers. */
export const REDRAGON_K721WRB_ROTARY_SLOTS: readonly number[] = Object.freeze([15, 16, 17, 18, 19, 20, 21]);

type KeyGeometry = readonly [index: number, code: string, label: string, usage: number | null,
  x: number, y: number, width?: number, height?: number];

// Physical measurements and slot assignments for product 7272USZAXNHJHERGB.
const geometry: readonly KeyGeometry[] = [
  [0, "Escape", "Esc", 0x29, 15, 15],
  [2, "F1", "F1", 0x3a, 91, 15],
  [3, "F2", "F2", 0x3b, 129, 15],
  [4, "F3", "F3", 0x3c, 167, 15],
  [5, "F4", "F4", 0x3d, 205, 15],
  [7, "F5", "F5", 0x3e, 262, 15],
  [8, "F6", "F6", 0x3f, 300, 15],
  [9, "F7", "F7", 0x40, 338, 15],
  [10, "F8", "F8", 0x41, 376, 15],
  [11, "F9", "F9", 0x42, 433, 15],
  [12, "F10", "F10", 0x43, 471, 15],
  [13, "F11", "F11", 0x44, 509, 15],
  [14, "F12", "F12", 0x45, 547, 15],
  [15, "RotaryKnob", "Knob", null, 598, 10, 38, 38],
  [22, "Backquote", "`~", 0x35, 15, 60],
  [23, "Digit1", "1!", 0x1e, 53, 60],
  [24, "Digit2", "2@", 0x1f, 91, 60],
  [25, "Digit3", "3#", 0x20, 129, 60],
  [26, "Digit4", "4$", 0x21, 167, 60],
  [27, "Digit5", "5%", 0x22, 205, 60],
  [28, "Digit6", "6^", 0x23, 243, 60],
  [29, "Digit7", "7&", 0x24, 281, 60],
  [30, "Digit8", "8*", 0x25, 319, 60],
  [31, "Digit9", "9(", 0x26, 357, 60],
  [32, "Digit0", "0)", 0x27, 395, 60],
  [33, "Minus", "-_", 0x2d, 433, 60],
  [34, "Equal", "=+", 0x2e, 471, 60],
  [36, "Backspace", "Back", 0x2a, 509, 60, 73],
  [37, "Insert", "Ins", 0x49, 604, 60],
  [44, "Tab", "Tab", 0x2b, 15, 98, 54],
  [45, "KeyQ", "Q", 0x14, 72, 98],
  [46, "KeyW", "W", 0x1a, 110, 98],
  [47, "KeyE", "E", 0x8, 148, 98],
  [48, "KeyR", "R", 0x15, 186, 98],
  [49, "KeyT", "T", 0x17, 224, 98],
  [50, "KeyY", "Y", 0x1c, 262, 98],
  [51, "KeyU", "U", 0x18, 300, 98],
  [52, "KeyI", "I", 0xc, 338, 98],
  [53, "KeyO", "O", 0x12, 376, 98],
  [54, "KeyP", "P", 0x13, 414, 98],
  [55, "BracketLeft", "[{", 0x2f, 452, 98],
  [56, "BracketRight", "]}", 0x30, 490, 98],
  [58, "Backslash", "\\|", 0x31, 528, 98, 54],
  [59, "Delete", "Del", 0x4c, 604, 98],
  [66, "CapsLock", "Caps", 0x39, 15, 136, 63],
  [68, "KeyA", "A", 0x4, 81, 136],
  [69, "KeyS", "S", 0x16, 119, 136],
  [70, "KeyD", "D", 0x7, 157, 136],
  [71, "KeyF", "F", 0x9, 195, 136],
  [72, "KeyG", "G", 0xa, 233, 136],
  [73, "KeyH", "H", 0xb, 271, 136],
  [74, "KeyJ", "J", 0xd, 309, 136],
  [75, "KeyK", "K", 0xe, 347, 136],
  [76, "KeyL", "L", 0xf, 385, 136],
  [77, "Semicolon", ";:", 0x33, 423, 136],
  [78, "Quote", "\" '", 0x34, 461, 136],
  [80, "Enter", "Enter", 0x28, 499, 136, 83],
  [81, "PageUp", "PgUp", 0x4b, 604, 136],
  [88, "ShiftLeft", "L-Shift", 0xe1, 15, 174, 83],
  [90, "KeyZ", "Z", 0x1d, 101, 174],
  [91, "KeyX", "X", 0x1b, 139, 174],
  [92, "KeyC", "C", 0x6, 177, 174],
  [93, "KeyV", "V", 0x19, 215, 174],
  [94, "KeyB", "B", 0x5, 253, 174],
  [95, "KeyN", "N", 0x11, 291, 174],
  [96, "KeyM", "M", 0x10, 329, 174],
  [97, "Comma", ",<", 0x36, 367, 174],
  [98, "Period", ".>", 0x37, 405, 174],
  [99, "Slash", "/?", 0x38, 443, 174],
  [101, "ShiftRight", "R-Shift", 0xe5, 481, 174, 63],
  [102, "ArrowUp", "Up", 0x52, 558, 179],
  [103, "PageDown", "PgDn", 0x4e, 604, 174],
  [110, "ControlLeft", "L-Ctrl", 0xe0, 15, 212, 47],
  [111, "MetaLeft", "L-Win", 0xe3, 65, 212, 47],
  [112, "AltLeft", "L-Alt", 0xe2, 115, 212, 47],
  [116, "Space", "Space", 0x2c, 165, 212, 227],
  [120, "AltRight", "R-Alt", 0xe6, 395, 212],
  [121, "KeyFn", "Fn", null, 433, 212],
  [122, "ControlRight", "R-Ctrl", 0xe4, 471, 212],
  [123, "ArrowLeft", "Left", 0x50, 520, 217],
  [124, "ArrowDown", "Down", 0x51, 558, 217],
  [125, "ArrowRight", "Right", 0x4f, 596, 217],
];

export const REDRAGON_K721WRB_LAYOUT = Object.freeze({
  width: 653,
  height: 265,
  keys: Object.freeze(geometry.map(([index, code, label, factoryUsage, x, y, width = 35, height = 35]): Readonly<M484PhysicalKey> => Object.freeze({
    index, code, label, factoryUsage, x, y, width, height, shape: code === "RotaryKnob" ? "knob" : "key",
  }))),
} as const);
