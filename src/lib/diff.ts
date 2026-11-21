export type DiffLine = {
  type: "same" | "add" | "remove";
  text: string;
};

const MAX_LINES = 800;

export function diffLines(before: string, after: string): DiffLine[] {
  const left = before.replace(/\r\n/g, "\n").split("\n").slice(0, MAX_LINES);
  const right = after.replace(/\r\n/g, "\n").split("\n").slice(0, MAX_LINES);

  const rows = left.length;
  const cols = right.length;
  const matrix: number[][] = Array.from({ length: rows + 1 }, () =>
    new Array<number>(cols + 1).fill(0),
  );

  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      matrix[i][j] =
        left[i] === right[j]
          ? matrix[i + 1][j + 1] + 1
          : Math.max(matrix[i + 1][j], matrix[i][j + 1]);
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (left[i] === right[j]) {
      result.push({ type: "same", text: left[i] });
      i += 1;
      j += 1;
    } else if (matrix[i + 1][j] >= matrix[i][j + 1]) {
      result.push({ type: "remove", text: left[i] });
      i += 1;
    } else {
      result.push({ type: "add", text: right[j] });
      j += 1;
    }
  }
  while (i < rows) {
    result.push({ type: "remove", text: left[i] });
    i += 1;
  }
  while (j < cols) {
    result.push({ type: "add", text: right[j] });
    j += 1;
  }
  return result;
}

export function diffSummary(diff: DiffLine[]): { added: number; removed: number } {
  return diff.reduce(
    (acc, line) => {
      if (line.type === "add") acc.added += 1;
      if (line.type === "remove") acc.removed += 1;
      return acc;
    },
    { added: 0, removed: 0 },
  );
}
