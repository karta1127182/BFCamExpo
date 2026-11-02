export type PerspectivePoint = {x: number; y: number};

const clamp = (value: number) => Math.max(-1, Math.min(1, Number.isFinite(value) ? value : 0));

function solveLinear(matrix: number[][], values: number[]) {
  const rows = matrix.map((row, index) => [...row, values[index]]);
  for (let column = 0; column < values.length; column++) {
    let pivot = column;
    for (let row = column + 1; row < rows.length; row++) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    const divisor = rows[column][column];
    if (Math.abs(divisor) < 1e-10) throw new Error('Perspective points are degenerate');
    for (let item = column; item <= values.length; item++) rows[column][item] /= divisor;
    for (let row = 0; row < rows.length; row++) {
      if (row === column) continue;
      const factor = rows[row][column];
      for (let item = column; item <= values.length; item++) rows[row][item] -= factor * rows[column][item];
    }
  }
  return rows.map(row => row[values.length]);
}

export function homographyFromPoints(source: PerspectivePoint[], destination: PerspectivePoint[]) {
  if (source.length !== 4 || destination.length !== 4) throw new Error('Four source and destination points are required');
  const equations: number[][] = [];
  const values: number[] = [];
  source.forEach((point, index) => {
    const target = destination[index];
    equations.push([point.x, point.y, 1, 0, 0, 0, -target.x * point.x, -target.x * point.y]);
    values.push(target.x);
    equations.push([0, 0, 0, point.x, point.y, 1, -target.y * point.x, -target.y * point.y]);
    values.push(target.y);
  });
  return [...solveLinear(equations, values), 1] as [number, number, number, number, number, number, number, number, number];
}

export function perspectiveMatrix(width: number, height: number, vertical: number, horizontal: number) {
  const safeWidth = Math.max(1, Math.abs(width));
  const safeHeight = Math.max(1, Math.abs(height));
  const v = clamp(vertical);
  const h = clamp(horizontal);
  if (Math.abs(v) < 1e-6 && Math.abs(h) < 1e-6) return [1, 0, 0, 0, 1, 0, 0, 0, 1] as const;
  const xInset = Math.abs(v) * safeWidth * .16;
  const yInset = Math.abs(h) * safeHeight * .16;
  const topInset = v > 0 ? xInset : 0;
  const bottomInset = v < 0 ? xInset : 0;
  const leftInset = h > 0 ? yInset : 0;
  const rightInset = h < 0 ? yInset : 0;
  const source = [
    {x: topInset, y: leftInset},
    {x: safeWidth - topInset, y: rightInset},
    {x: safeWidth - bottomInset, y: safeHeight - rightInset},
    {x: bottomInset, y: safeHeight - leftInset},
  ];
  const destination = [{x: 0, y: 0}, {x: safeWidth, y: 0}, {x: safeWidth, y: safeHeight}, {x: 0, y: safeHeight}];
  return homographyFromPoints(source, destination);
}

export function projectPerspectivePoint(matrix: readonly number[], point: PerspectivePoint) {
  const denominator = matrix[6] * point.x + matrix[7] * point.y + matrix[8];
  return {x: (matrix[0] * point.x + matrix[1] * point.y + matrix[2]) / denominator, y: (matrix[3] * point.x + matrix[4] * point.y + matrix[5]) / denominator};
}

export function invertPerspectiveMatrix(matrix: readonly number[]) {
  const [a,b,c,d,e,f,g,h,i] = matrix;
  const determinant = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(determinant) < 1e-10) throw new Error('Perspective matrix is not invertible');
  return [(e*i-f*h)/determinant,(c*h-b*i)/determinant,(b*f-c*e)/determinant,(f*g-d*i)/determinant,(a*i-c*g)/determinant,(c*d-a*f)/determinant,(d*h-e*g)/determinant,(b*g-a*h)/determinant,(a*e-b*d)/determinant] as const;
}
