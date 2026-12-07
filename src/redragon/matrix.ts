export const M484_MATRIX_ROWS = 6;
export const M484_MATRIX_COLUMNS = 22;

export function m484MatrixAddress(index: number): { row: number; column: number } {
  if (!Number.isInteger(index) || index < 0 || index >= M484_MATRIX_ROWS * M484_MATRIX_COLUMNS) {
    throw new RangeError("Invalid M484 matrix index.");
  }
  return { row: Math.floor(index / M484_MATRIX_COLUMNS), column: index % M484_MATRIX_COLUMNS };
}
