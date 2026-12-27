// Paints a house from its pieces on a plain 2D canvas: for the village, and for a browser without 3D.
import type { Piece, Quat, Vec3 } from '../rules/types.ts';
import { ICING, type Kind, lookOf, tinted } from './looks.ts';

type Pen = CanvasRenderingContext2D;
type Flat = [x: number, y: number];

// Same front corner and elevation as scene/framing, with an orthographic lens.
const TURN = -0.31;
const TILT = Math.asin(0.32);

export function turned([x, y, z]: Vec3, [qx, qy, qz, qw]: Quat): Vec3 {
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [
    x + qw * tx + qy * tz - qz * ty,
    y + qw * ty + qz * tx - qx * tz,
    z + qw * tz + qx * ty - qy * tx,
  ];
}

/** From the world to the eye: x right, y up, z towards the person. */
function seen([x, y, z]: Vec3): Vec3 {
  const a = x * Math.cos(TURN) + z * Math.sin(TURN);
  const b = -x * Math.sin(TURN) + z * Math.cos(TURN);
  return [
    a,
    y * Math.cos(TILT) - b * Math.sin(TILT),
    y * Math.sin(TILT) + b * Math.cos(TILT),
  ];
}

const mix = (hex: string, to: string, t: number): string => {
  const part = (h: string, i: number) =>
    Number.parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(part(hex, i) * (1 - t) + part(to, i) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
};
const samples = (count: number, point: (t: number) => Vec3) =>
  Array.from({ length: count + 1 }, (_, i) => point(i / count));
const tau = 2 * Math.PI;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function cutout(p: Piece) {
  const look = lookOf(p.part);
  const [w, h, d] = p.size;
  const base = seen(p.pos);
  const across = seen(turned([w, 0, 0], p.quat));
  const up = seen(turned([0, h, 0], p.quat));
  const normal = seen(turned([0, 0, 1], p.quat));
  // Like the scene prototypes, coordinates run from foot to head and are
  // centred across the width and thickness. Keep depth until the last step.
  const project = ([x, y, z]: Vec3): Vec3 => [
    base[0] + x * across[0] + y * up[0] + z * d * normal[0],
    base[1] + x * across[1] + y * up[1] + z * d * normal[1],
    base[2] + x * across[2] + y * up[2] + z * d * normal[2],
  ];
  const centre = project([0, 0.5, 0]);
  const panel = look.kind === 'gable' || look.kind === 'slab';
  return { p, look, project, normal, centre, panel, across, up };
}

function isRoof(piece: Piece) {
  const look = lookOf(piece.part);
  return look.kind === 'slab' && look.trim === ICING;
}

type Cutout = ReturnType<typeof cutout>;

// Split at the most face-on biscuit first. A high chimney can have a nearer
// centre than the middle of a gable while still lying behind its entire plane.
function paintInOrder(parts: Cutout[], draw: (part: Cutout) => void) {
  let plane: Cutout | undefined;
  for (const part of parts) {
    if (
      (part.panel || part.look.kind === 'door') &&
      (!plane || Math.abs(part.normal[2]) > Math.abs(plane.normal[2]))
    )
      plane = part;
  }
  if (!plane) {
    for (const part of parts) draw(part);
    return;
  }
  const far: Cutout[] = [],
    near: Cutout[] = [];
  const { normal, centre } = plane;
  for (const part of parts) {
    if (part === plane) continue;
    const side = (dot(normal, part.centre) - dot(normal, centre)) * normal[2];
    const closer =
      Math.abs(side) < 0.001 ? part.centre[2] > centre[2] : side > 0;
    if (closer) near.push(part);
    else far.push(part);
  }
  paintInOrder(far, draw);
  draw(plane);
  paintInOrder(near, draw);
}

export function paintHouse(canvas: HTMLCanvasElement, pieces: Piece[]): void {
  // Prefer a CPU backing store for these small, static canvases. This also
  // avoids paying for software GPU startup on the first batch of houses.
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) return;
  const box = canvas.getBoundingClientRect();
  const ratio = Math.min(globalThis.devicePixelRatio || 1, 2);
  const width = box.width || canvas.width;
  const height = box.height || canvas.height;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  if (!pieces.length) return;

  const byId = new Map(pieces.map((p) => [p.id, p]));
  // At the table a drift is part of the white board. It casts no separate
  // shadow and shouldn't move the house in its frame.
  const parts = pieces
    .filter((p) => p.part !== 'deep snow' || p.on !== 'board')
    .map(cutout);
  let [left, right, low, high] = [-14, 14, -6, 20];
  let bottom = Infinity;
  for (const part of parts) {
    for (const cx of [-0.5, 0.5])
      for (const cy of [0, 1])
        for (const cz of [-0.5, 0.5]) {
          const [x, y] = part.project([cx, cy, cz]);
          left = Math.min(left, x);
          right = Math.max(right, x);
          low = Math.min(low, y);
          bottom = Math.min(bottom, y);
          high = Math.max(high, y);
        }
  }
  const scale = Math.max(
    0.01,
    Math.min((width - 36) / (right - left), (height - 24) / (high - low)),
  );
  // Keep the foot of a small house on the existing snow line in a wide canvas.
  const middle = (left + right) / 2;
  const lowest = Math.min(
    0,
    ...parts
      .filter((part) => part.panel || part.look.kind === 'tube')
      .map((part) => part.project([0, 0, 0])[1]),
  );
  const settle = Math.min(
    (bottom - low) * scale,
    Math.max(0, (lowest - low) * scale - 34),
  );
  const screen = ([x, y]: Vec3): Flat => [
    width / 2 + (x - middle) * scale,
    height - 8 - (y - low) * scale + settle,
  ];
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  pen.lineJoin = 'round';
  pen.lineCap = 'round';

  for (const { p } of parts) {
    if (p.on !== 'board') continue;
    const [x, y] = screen(seen([p.pos[0], 0, p.pos[2]]));
    const r = (Math.max(p.size[0], p.size[2]) / 2 + 1.5) * scale;
    const g = pen.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgb(40 50 90 / .38)');
    g.addColorStop(1, 'rgb(40 50 90 / 0)');
    pen.fillStyle = g;
    pen.save();
    pen.translate(0, y * 0.68);
    pen.scale(1, 0.32);
    pen.beginPath();
    pen.arc(x, y, r, 0, 7);
    pen.fill();
    pen.restore();
  }

  // On a round wall compare at the height of the decoration, not halfway
  // up the tower. Tangent backs on the far arc disappear behind the body.
  const depth = (part: Cutout) => {
    const parent = byId.get(part.p.on);
    if (
      part.p.face !== 'top' &&
      (parent?.part === 'round tower' || parent?.part === 'waffle cone')
    ) {
      return (
        seen([
          parent.pos[0],
          parent.pos[1] + parent.size[1] / 2,
          parent.pos[2],
        ])[2] +
        (part.normal[2] * parent.size[0]) / 2
      );
    }
    return part.centre[2];
  };
  parts.sort((a, b) => depth(a) - depth(b));
  paintInOrder(parts, (part) =>
    draw[part.look.kind](
      brush(pen, part, byId.get(part.p.on), parts, screen, scale),
    ),
  );
}

function brush(
  pen: Pen,
  part: Cutout,
  parent: Piece | undefined,
  parts: Cutout[],
  screen: (point: Vec3) => Flat,
  scale: number,
) {
  const { p, project, look, normal, across, up } = part;
  const [w, h, d] = p.size;
  const { kind, colour } = look;
  const at = (point: Vec3) => screen(project(point));
  const ink = (c: string) => tinted(c, p.material);
  const path = (points: Vec3[]) => {
    pen.beginPath();
    for (const [i, v] of points.entries()) {
      if (i) pen.lineTo(...at(v));
      else pen.moveTo(...at(v));
    }
  };
  const fill = (points: Vec3[], c: string | CanvasGradient) => {
    path(points);
    pen.closePath();
    pen.fillStyle = typeof c === 'string' ? ink(c) : c;
    pen.fill();
  };
  const line = (points: Vec3[], c: string, thickness: number) => {
    path(points);
    pen.strokeStyle = ink(c);
    pen.lineWidth = Math.max(0.45, thickness * scale);
    pen.stroke();
  };
  const rect = (
    x: number,
    y: number,
    width: number,
    height: number,
    z: number,
    c: string,
  ) =>
    fill(
      [
        [x, y, z],
        [x + width, y, z],
        [x + width, y + height, z],
        [x, y + height, z],
      ],
      c,
    );
  const disk = (
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    c: string,
  ) =>
    fill(
      samples(20, (t) => [
        x + rx * Math.cos(tau * t),
        y + ry * Math.sin(tau * t),
        z,
      ]),
      c,
    );
  const ring = (y: number, r: number, start = 0, end = tau) =>
    samples(20, (t) => {
      const a = start + t * (end - start);
      return [r * Math.sin(a), y, r * Math.cos(a)];
    });
  // Project the three radii separately. A pebble can be broad, low and deep.
  const oval = (
    v: Vec3,
    rx: number,
    ry: number,
    rz: number,
    c: string | CanvasGradient,
  ) => {
    const [x, y] = at(v);
    const radius = (i: 0 | 1) =>
      scale * Math.hypot(rx * across[i], ry * up[i], rz * d * normal[i]);
    pen.fillStyle = typeof c === 'string' ? ink(c) : c;
    pen.beginPath();
    pen.ellipse(x, y, radius(0), radius(1), 0, 0, tau);
    pen.fill();
  };
  const glaze = (v: Vec3, radius: number, c: string) => {
    const [x, y] = at(v);
    const r = scale * radius;
    const g = pen.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r);
    g.addColorStop(0, mix(ink(c), '#fffaf0', 0.48));
    g.addColorStop(0.5, ink(c));
    g.addColorStop(1, mix(ink(c), '#1c2340', 0.4));
    return g;
  };
  const faces = normal[2] > 0;

  return {
    pen,
    scale,
    p,
    parent,
    parts,
    w,
    h,
    d,
    kind,
    colour,
    look,
    project,
    across,
    normal,
    faces,
    at,
    ink,
    path,
    fill,
    line,
    rect,
    disk,
    ring,
    oval,
    glaze,
  };
}
type Brush = ReturnType<typeof brush>;

function panel({
  at,
  pen,
  p,
  parent,
  parts,
  w,
  h,
  d,
  kind,
  colour,
  look,
  project,
  normal,
  faces,
  ink,
  path,
  fill,
  line,
  rect,
  disk,
}: Brush) {
  const logs = p.part === 'pretzel logs';
  const roof = !!look.trim;
  const outline: Flat[] = [
    [-0.5, 0],
    [0.5, 0],
  ];
  if (p.part === 'stepped front') {
    const steps: Flat[] = [
      [0.5, 0.57],
      [0.375, 0.57],
      [0.375, 0.67],
      [0.25, 0.67],
      [0.25, 0.77],
      [0.14, 0.77],
      [0.14, 0.88],
      [0.07, 0.88],
      [0.07, 1],
    ];
    outline.push(
      ...steps,
      ...steps.toReversed().map(([x, y]): Flat => [-x, y]),
    );
  } else if (kind === 'gable')
    outline.push([0.5, 0.562], [0, 1], [-0.5, 0.562]);
  else outline.push([0.5, 1], [-0.5, 1]);
  const side = faces ? 0.5 : -0.5;
  const face = (z: number) => outline.map(([x, y]): Vec3 => [x, y, z]);
  const near = face(side),
    back = face(-side);
  const edge = mix(colour, '#32170f', roof || logs ? 0.68 : 0.52);
  fill(back, edge);
  for (const [i, a] of near.entries()) {
    const b = near[(i + 1) % near.length];
    if (b) fill([a, b, [b[0], b[1], -side], [a[0], a[1], -side]], edge);
  }
  const tone = faces
    ? mix(colour, '#421b18', 0.14 + 0.38 * (1 - normal[2]))
    : edge;
  if (roof || logs) fill(near, tone);
  else {
    const gradient = pen.createLinearGradient(
      ...at([0, 0, side]),
      ...at([0, 1, side]),
    );
    gradient.addColorStop(0, ink(mix(tone, '#682908', 0.15)));
    gradient.addColorStop(0.42, ink(Math.abs(normal[2]) > 0.7 ? colour : tone));
    gradient.addColorStop(1, ink(edge));
    fill(near, gradient);
  }
  if (roof) {
    if (faces) {
      pen.save();
      path(near);
      pen.clip();
      const buttons = ['#c44256', '#ebad42', '#88a947', '#8755a7', '#427f95'];
      const chocolate = p.part === 'chocolate squares';
      const almond = p.part === 'almond slices';
      const rows = chocolate
        ? 4
        : p.part === 'ginger shingles'
          ? 7
          : p.part === 'wheat thatch'
            ? 3
            : 5;
      const cols = almond ? 8 : rows;
      for (let row = 0; row < rows; row++) {
        const y = (row + 0.5) / rows;
        if (rows === 3) {
          for (let k = 0; k < 32; k++) {
            const x = k / 32 - 0.5;
            line(
              [
                [x, y - 0.17, side],
                [x + 0.012, y + 0.14, side],
              ],
              k % 2 ? '#ecbc77' : '#ba7c3d',
              0.23,
            );
          }
        } else if (p.part === 'candy button tiles') {
          for (let k = 0; k < 5; k++)
            disk(
              (k - 2) * 0.194,
              y,
              side,
              0.075,
              0.068,
              buttons[(k * 3 + row * 2) % 5] ?? colour,
            );
        } else {
          for (let k = 0; k <= cols; k++) {
            const x = (k + (chocolate || row % 2 === 0 ? 0.5 : 0)) / cols - 0.5;
            if (almond)
              disk(x, y, side, 0.071, 0.115, k % 2 ? '#f6dcac' : '#e8c18c');
            else {
              const tile = chocolate ? '#5b2c25' : '#995130';
              rect(
                x - 0.46 / cols,
                y - 0.46 / rows,
                0.92 / cols,
                0.92 / rows,
                side,
                (row + k) % 3 ? tile : tone,
              );
              line(
                [
                  [x - 0.5 / cols, y + 0.5 / rows, side],
                  [x - 0.5 / cols, y - 0.5 / rows, side],
                  [x + 0.5 / cols, y - 0.5 / rows, side],
                ],
                edge,
                0.19,
              );
            }
          }
        }
      }
      pen.restore();
    }
    if (near[0] && (!parent || !isRoof(parent))) {
      line([...near, near[0]], '#f7e6d2', 0.78);
      if (normal[2] > 0.2)
        for (const x of [-0.37, -0.14, 0.14, 0.33])
          line(
            [
              [x, 0, side],
              [x, -0.7 / h, side - 0.56 / d],
            ],
            ICING,
            0.42,
          );
    }
  } else {
    if (logs) {
      for (let i = 1; i < 7; i++)
        line(
          [
            [-0.5, i / 7, side],
            [0.5, i / 7, side],
          ],
          edge,
          0.24,
        );
    }
    // The kitchen pipes vertical seams only where perpendicular walls meet.
    if (p.on === 'board')
      for (const x of [-0.5, 0.5]) {
        const foot = project([x, 0, 0]);
        const joint = parts.find(
          (other) =>
            other.panel &&
            other.p.on === 'board' &&
            Math.abs(dot(normal, other.normal)) < 0.1 &&
            [-0.5, 0.5].some((end) => {
              const v = other.project([end, 0, 0]);
              return (
                Math.hypot(v[0] - foot[0], v[1] - foot[1], v[2] - foot[2]) <
                (d + other.p.size[2]) / 2 + 0.2
              );
            }),
        );
        if (joint && Math.abs(joint.normal[2]) < Math.abs(normal[2])) {
          const end = x * (1 + (0.38 * joint.p.size[2]) / w);
          line(
            [
              [end, 0, side],
              [end, kind === 'gable' ? 4 / 7 : 1, side],
            ],
            '#f7e6d2',
            0.44 + 0.65 * d,
          );
        }
      }
  }
}

function chimney({ w, colour, across, faces, fill, line }: Brush) {
  const course = (y: number, x: number, z: number): Vec3 => [
    x + 0.27 * y,
    y,
    z,
  ];
  const side = across[2] > 0 ? 1 : -1;
  const front = faces ? 0.42 : -0.42;
  for (let i = 0; i < 7; i++) {
    const y = 0.117 * i,
      r = 0.44 - 0.0125 * i;
    const a = course(y, side * r, front),
      b = course(y + 0.117, side * r, front);
    fill(
      [a, b, course(y + 0.117, side * r, -front), course(y, side * r, -front)],
      colour,
    );
    fill(
      [a, b, course(y + 0.117, -side * r, front), course(y, -side * r, front)],
      i % 2 ? '#aa6141' : '#a45537',
    );
    line(
      [course(y, -side * r, front), a, course(y, side * r, -front)],
      '#c5936a',
      0.12,
    );
  }
  for (const z of [front, -front]) {
    fill(
      [
        course(0.81, -0.38, z),
        course(0.81, 0.38, z),
        course(0.88, 0.38, z),
        course(0.88, -0.38, z),
      ],
      '#f7e6d2',
    );
  }
  fill(
    [
      course(0.81, side * 0.38, front),
      course(0.81, side * 0.38, -front),
      course(0.88, side * 0.38, -front),
      course(0.88, side * 0.38, front),
    ],
    '#f7e6d2',
  );
  const rim = [
    course(0.88, -0.38, front),
    course(0.88, 0.38, front),
    course(0.88, 0.38, -front),
    course(0.88, -0.38, -front),
  ];
  fill(rim, '#4e2c26');
  line([...rim, course(0.88, -0.38, front)], '#f7e6d2', 0.13 * w);
}

function opening({
  p,
  w,
  h,
  kind,
  colour,
  look,
  faces,
  fill,
  line,
  rect,
  disk,
}: Brush) {
  if (!faces) return;
  const trim = look.trim ?? ICING;
  if (p.part === 'arched door') {
    const arch = (
      width: number,
      low: number,
      high: number,
      z: number,
      c: string,
    ) => {
      const rise = 0.27 * (high - low);
      fill(
        [
          [-width / 2, low, z],
          [width / 2, low, z],
          ...samples(16, (t) => [
            width * (0.5 - t * t * (3 - 2 * t)),
            high - rise + 3 * t * (1 - t) * rise,
            z,
          ]),
        ],
        c,
      );
    };
    arch(0.985, 0.012, 1.045, 0.62, '#883d22');
    arch(0.88, 0.025, 1.022, 0.71, trim);
    arch(0.745, 0.028, 0.938, 0.74, colour);
    for (const x of [-0.187, 0, 0.187])
      line(
        [
          [x, 0.05, 0.743],
          [x, 0.79, 0.743],
        ],
        '#2f463e',
        0.016 * w,
      );
    disk(0.216, 0.44, 0.818, 0.047, 0.027, '#e2af58');
  } else if (p.part === 'barn door') {
    rect(-0.48, 0.018, 0.96, 0.96, 0.27, '#61352c');
    for (let k = 0; k < 6; k++)
      rect(
        -0.45 + k * 0.15,
        0.06,
        0.14,
        0.86,
        0.38,
        k % 2 ? colour : '#b14e3f',
      );
    for (const s of [-1, 1]) {
      for (const x of [0.047, 0.428])
        line(
          [
            [s * x, 0.107, 0.41],
            [s * (0.475 - x), 0.876, 0.41],
          ],
          trim,
          0.064 * w,
        );
      line(
        [
          [s * 0.428, 0.085, 0.4],
          [s * 0.428, 0.906, 0.4],
        ],
        trim,
        0.07 * w,
      );
      line(
        [
          [-0.44, 0.5 + s * 0.42, 0.42],
          [0.44, 0.5 + s * 0.42, 0.42],
        ],
        trim,
        0.077 * h,
      );
      disk(s * 0.094, 0.54, 0.47, 0.045, 0.045, '#603229');
    }
  } else {
    const shutter = p.part === 'shuttered window';
    const rx = shutter ? 0.182 : 0.338,
      ry = shutter ? 0.308 : kind === 'round' ? 0.338 : 0.36;
    const z = p.part === 'sugar window' ? 0.85 : 0.45;
    if (kind === 'round') {
      disk(0, 0.5, 0.25, 0.5, 0.5, '#995130');
      disk(0, 0.5, 0.36, 0.442, 0.442, trim);
      disk(0, 0.5, z, rx, ry, colour);
    } else {
      const half = shutter ? 0.27 : 0.48;
      rect(-half, 0.025, 2 * half, 0.94, z - 0.22, '#914b31');
      rect(-half * 0.88, 0.06, 1.76 * half, 0.887, z - 0.1, trim);
      rect(-rx, 0.5 - ry, 2 * rx, 2 * ry, z, colour);
      line(
        [
          [-half, 0.1, z],
          [half, 0.1, z],
        ],
        trim,
        0.068 * h,
      );
      if (shutter)
        for (const s of [-1, 1]) {
          rect(s * 0.375 - 0.112, 0.13, 0.225, 0.725, 0.26, '#234d41');
          for (let k = 0; k < 5; k++)
            rect(
              s * 0.375 - 0.09,
              0.23 + k * 0.11,
              0.18,
              0.078,
              0.385,
              '#558368',
            );
        }
    }
    line(
      [
        [-rx, 0.5, z],
        [rx, 0.5, z],
      ],
      trim,
      0.055 * h,
    );
    line(
      [
        [0, 0.5 - ry, z],
        [0, 0.5 + ry, z],
      ],
      trim,
      0.055 * w,
    );
  }
}

function tower({
  pen,
  scale,
  w,
  kind,
  colour,
  across,
  normal,
  faces,
  at,
  ink,
  fill,
  line,
  rect,
  ring,
}: Brush) {
  const angle = Math.atan2(across[2] / w, normal[2]);
  const arc = (y: number, r: number) =>
    ring(y, r, angle - Math.PI / 2, angle + Math.PI / 2);
  const [cx] = at([0, 0, 0]);
  const g = pen.createLinearGradient(
    cx - (w * scale) / 2,
    0,
    cx + (w * scale) / 2,
    0,
  );
  g.addColorStop(0, mix(ink(colour), '#fff0d0', 0.22));
  g.addColorStop(0.45, ink(colour));
  g.addColorStop(1, mix(ink(colour), '#1c2340', 0.5));
  if (kind === 'tube') {
    fill([...arc(0, 0.44), ...arc(1, 0.44).reverse()], g);
    for (const y of [0, 0.92])
      fill([...arc(y, 0.49), ...arc(y + 0.07, 0.49).reverse()], '#8d4d30');
    fill(ring(0.99, 0.475), '#b57543');
    if (faces) {
      rect(-0.05, 0.57, 0.1, 0.19, 0.435, '#502b22');
      rect(-0.07, 0.56, 0.14, 0.022, 0.45, '#f0c593');
    }
  } else {
    fill([...arc(0, 0.494), [0, 1, 0]], g);
    pen.save();
    pen.clip();
    // Clip the diamond lattice to the visible half of the cone.
    for (let i = -8; i <= 2; i++)
      for (const s of [-1, 1]) {
        const low = Math.max(0, (-2.5 - i) / 6),
          high = Math.min(1, (2.5 - i) / 6);
        line(
          samples(12, (t) => {
            const y = low + (high - low) * t;
            const a = angle + (s * (i + 6 * y) * Math.PI) / 5;
            const r = 0.494 - 0.463 * y;
            return [r * Math.sin(a), y, r * Math.cos(a)];
          }),
          '#9e5927',
          0.14,
        );
      }
    pen.restore();
    line(arc(0.012, 0.49), ICING, 0.76);
  }
}

function piping({ p, parent, w, h, d, colour, fill, line }: Brush) {
  if (p.part === 'red icing') {
    const top = p.face === 'top';
    for (const [height, radius, c] of [
      [0.34, 0.23, colour],
      [0.727, 0.135, ICING],
    ] as const) {
      line(
        samples(24, (t) => {
          const y = height + 0.085 * Math.cos(2 * tau * t);
          if (top) return [t - 0.5, radius, 0.5 - y];
          if (parent?.part === 'round tower') {
            const r =
              Math.hypot(p.pos[0] - parent.pos[0], p.pos[2] - parent.pos[2]) -
              d / 2;
            const a = Math.atan2((t - 0.5) * w, r);
            const raised = r + radius * d;
            return [
              (Math.sin(a) * raised) / w,
              y,
              (Math.cos(a) * raised - r) / d - 0.5,
            ];
          }
          return [t - 0.5, y, radius - 0.5];
        }),
        c,
        2 * radius * (top ? d : h),
      );
    }
  } else if (p.part === 'long drips') {
    const offset = parent && p.face === 'top' && isRoof(parent) ? -0.74 : 0;
    line(
      [
        [-0.46, 0.89 + offset, 0],
        [0, 0.92 + offset, 0],
        [0.46, 0.89 + offset, 0],
      ],
      colour,
      0.126 * h,
    );
    for (const [x, y, r] of [
      [-0.29, 0.32, 0.101],
      [-0.06, 0.05, 0.139],
      [0.29, 0.45, 0.128],
    ] as const) {
      fill(
        [
          [x - r, 0.9 + offset, 0],
          [x, y + offset, 0.13],
          [x + r, 0.9 + offset, 0],
        ],
        colour,
      );
    }
  } else if (p.part === 'loops') {
    line(
      samples(48, (t) => [
        0.92 * t - 0.46 + 0.08 * Math.sin(3 * tau * t),
        0.48 - 0.36 * Math.cos(3 * tau * t),
        0.062 * Math.sin(3 * tau * t),
      ]),
      colour,
      0.082 * w,
    );
  } else {
    for (const s of [-1, 1])
      line(
        samples(16, (t) => {
          const a = -0.43 + t * 1.91 * Math.PI,
            r = 0.22 - t * 0.18;
          return [
            s * (0.245 + r * Math.cos(a)),
            0.53 + r * 1.84 * Math.sin(a),
            0.16,
          ];
        }),
        colour,
        0.096 * w,
      );
    line(
      [
        [-0.47, 0.33, 0],
        [-0.23, 0.15, 0],
        [0, 0.25, 0],
        [0.22, 0.15, 0],
        [0.47, 0.37, 0],
      ],
      '#f1d2b8',
      0.1 * w,
    );
  }
}

function shells({ colour, oval }: Brush) {
  for (let i = 0; i < 5; i++)
    oval([-0.39 + i * 0.193, 0.44, 0], 0.097, 0.44, 0.4, colour);
}

function mound({ colour, oval }: Brush) {
  oval([0, 0.29, 0], 0.46, 0.61, 0.44, colour);
}

function pretzel({ w, h, d, kind, colour, line }: Brush) {
  // The same crossed strand lies flat on a tray or stands up three times in a fence.
  const knot: Vec3[] = [
    [-0.26, 0.64, -0.22],
    [-0.07, 0.61, 0.04],
    [0.13, 0.64, 0.28],
    [0.32, 0.56, 0.38],
    [0.43, 0.45, 0.21],
    [0.43, 0.43, -0.13],
    [0.27, 0.4, -0.36],
    [0, 0.36, -0.39],
    [-0.28, 0.42, -0.35],
    [-0.43, 0.47, -0.12],
    [-0.43, 0.49, 0.22],
    [-0.29, 0.53, 0.38],
    [-0.11, 0.5, 0.27],
    [0.08, 0.52, 0.04],
    [0.28, 0.65, -0.22],
  ];
  for (const offset of kind === 'knot' ? [0] : [-0.325, 0, 0.325]) {
    const strand = knot.map(
      ([x, y, z]): Vec3 =>
        kind === 'knot'
          ? [x, (y - 0.305) * 2.25, z]
          : [
              offset + 0.36 * x,
              0.46 + 0.93 * z,
              0.35 - 0.77 * (y - 0.305) * 2.25,
            ],
    );
    const thick =
      kind === 'knot' ? 0.13 * Math.min(w, 2 * h, 2 * d) : 0.036 * w;
    line(strand, '#814127', thick * 1.25);
    line(strand, colour, thick);
    line(strand.slice(0, 4), '#b87545', thick * 0.72);
    line(strand.slice(-3), '#b87545', thick * 0.72);
  }
}

function stones({ colour, oval }: Brush) {
  for (const [x, z, rx, height, rz, c] of [
    [-0.22, -0.34, 0.24, 0.78, 0.14, '#704133'],
    [0.2, -0.19, 0.27, 0.96, 0.16, '#4c2923'],
    [-0.17, -0.01, 0.29, 0.83, 0.16, colour],
    [0.21, 0.15, 0.23, 0.78, 0.14, '#885439'],
    [-0.15, 0.3, 0.28, 0.9, 0.17, '#552b26'],
    [0.25, 0.39, 0.2, 0.63, 0.095, '#733f30'],
  ] as const)
    oval([x, height / 2, z], rx, height / 2, rz, c);
}

function lantern({ w, h, kind, colour, fill, line, rect, oval }: Brush) {
  const post = kind === 'post';
  const frame = '#593330';
  const y = post ? 0.815 : 0.436,
    sy = post ? 0.375 : 1.15,
    sx = post ? 0.919 : 1.15;
  if (post) {
    oval([0, 0.036, 0], 0.5, 0.036, 0.5, frame);
    line(
      [
        [0, 0.04, 0],
        [0, 0.73, 0],
      ],
      frame,
      0.28 * w,
    );
  } else {
    line(
      samples(16, (t) => [
        0.119 * Math.cos(t * tau),
        0.882 + 0.119 * Math.sin(t * tau),
        0,
      ]),
      frame,
      0.068 * w,
    );
  }
  const base = y - 0.24 * sy,
    top = y + 0.24 * sy;
  for (const s of [-1, 1]) {
    const pane: [Vec3, Vec3, Vec3, Vec3] = [
      [-0.18 * sx, base, s * 0.18 * sx],
      [0.18 * sx, base, s * 0.18 * sx],
      [0.23 * sx, top, s * 0.23 * sx],
      [-0.23 * sx, top, s * 0.23 * sx],
    ];
    fill(pane, colour);
    line([pane[0], pane[3]], frame, 0.07 * sx * w);
    line([pane[1], pane[2]], frame, 0.07 * sx * w);
  }
  rect(-0.28 * sx, base - 0.03 * sy, 0.56 * sx, 0.06 * sy, 0.24 * sx, frame);
  fill(
    [
      [-0.33 * sx, top, 0.23 * sx],
      [0.33 * sx, top, 0.23 * sx],
      [0.09 * sx, top + 0.15 * sy, 0],
      [-0.09 * sx, top + 0.15 * sy, 0],
    ],
    frame,
  );
  line(
    [
      [-0.33 * sx, top, 0.25 * sx],
      [0.33 * sx, top, 0.25 * sx],
    ],
    '#b97848',
    0.06 * h * sy,
  );
}

function lights({ w, colour, line, oval }: Brush) {
  line(
    [
      [-0.48, 0.685, 0],
      [-0.24, 0.53, 0],
      [0, 0.44, 0.074],
      [0.25, 0.53, 0],
      [0.48, 0.655, 0],
    ],
    colour,
    0.072 * w,
  );
  for (const [x, y, c] of [
    [-0.36, 0.476, '#ef806c'],
    [-0.115, 0.292, '#fdbb60'],
    [0.126, 0.291, '#a1d994'],
    [0.359, 0.47, '#8fdce8'],
  ] as const)
    oval([x, y, 0], 0.081, 0.196, 0.172, c);
}

function striped({
  pen,
  scale,
  p,
  w,
  kind,
  colour,
  fill,
  line,
  ring,
  oval,
}: Brush) {
  const cane = kind === 'cane',
    candle = kind === 'candle';
  const twist = p.part === 'licorice twist';
  const rod: Vec3[] = cane
    ? [
        [-0.3, 0.1, 0],
        [-0.31, 0.7, 0],
        [-0.23, 0.86, 0],
        [0, 0.89, 0],
        [0.23, 0.81, 0],
        [0.31, 0.66, 0],
      ]
    : [
        [0, 0.05, 0],
        [0, candle ? 0.69 : 0.95, 0],
      ];
  const thick = (cane ? 0.34 : 0.9) * w;
  line(rod, colour, thick);
  if (cane || candle || twist) {
    pen.setLineDash([thick * 0.85 * scale, thick * 0.8 * scale]);
    line(rod, twist ? '#793d52' : candle ? '#f9dbad' : '#fff0d7', thick);
    pen.setLineDash([]);
  } else fill(ring(0.98, 0.45), '#593023');
  if (candle) oval([0, 0.87, 0], 0.2, 0.11, 0.2, '#ffe8a6');
}

function fire({ colour, oval }: Brush) {
  for (const s of [-1, 1]) {
    oval([s * 0.24, 0.16, 0], 0.24, 0.16, 0.2, '#604038');
    oval([s * 0.21, 0.35, 0], 0.13, 0.3, 0.13, '#e17d38');
  }
  oval([0.04, 0.54, 0], 0.16, 0.425, 0.19, colour);
}

function tablet({ p, colour, fill, ring, oval }: Brush) {
  const mint = p.part === 'peppermint';
  oval([0, 0.5, 0], 0.5, 0.5, 0.5, mint ? '#eed0ad' : '#a33349');
  fill(ring(0.95, 0.45), colour);
  if (mint)
    for (let i = 0; i < 5; i++) {
      const a = (tau * i) / 5;
      fill([[0, 1, 0], ...ring(0.96, 0.45, a, a + 0.35)], '#d63b46');
    }
  else
    for (const x of [-0.14, 0.14])
      oval([x, 0.98, 0.05], 0.058, 0.029, 0.064, '#843146');
}

function pillow({ colour, across, faces, fill, rect }: Brush) {
  rect(-0.48, 0.02, 0.96, 0.96, faces ? 0.46 : -0.46, colour);
  const x = across[2] > 0 ? 0.48 : -0.48;
  fill(
    [
      [x, 0.02, -0.46],
      [x, 0.98, -0.46],
      [x, 0.98, 0.46],
      [x, 0.02, 0.46],
    ],
    '#fae3d4',
  );
  fill(
    [
      [-0.48, 0.98, -0.46],
      [0.48, 0.98, -0.46],
      [0.48, 0.98, 0.46],
      [-0.48, 0.98, 0.46],
    ],
    colour,
  );
}

function drop({ w, colour, across, normal, fill, glaze }: Brush) {
  const a = Math.atan2(across[2] / w, normal[2]);
  const profile = [
    [0.41, 0],
    [0.5, 0.23],
    [0.46, 0.49],
    [0.36, 0.755],
    [0.22, 0.925],
    [0, 1],
  ] as const;
  const half = (s: number) =>
    profile.map(
      ([r, y]): Vec3 => [s * r * Math.cos(a), y, -s * r * Math.sin(a)],
    );
  fill(
    [...half(1), ...half(-1).reverse()],
    glaze([0, 0.48, 0], 0.56 * w, colour),
  );
}

function ball({ w, colour, oval, glaze }: Brush) {
  oval([0, 0.5, 0], 0.49, 0.5, 0.49, glaze([0, 0.5, 0], w / 2, colour));
}

function tree({ w, colour, fill, line, ring }: Brush) {
  line(
    [
      [0, 0.02, 0],
      [0, 0.19, 0],
    ],
    '#7a4a32',
    0.2 * w,
  );
  for (let i = 0; i < 6; i++) {
    const y = 0.16 + i * 0.143,
      r = 0.465 - i * 0.069;
    const tip: Vec3 = [0, Math.min(1, y + 0.27), 0];
    fill(ring(y, r * 0.8), '#304f39');
    for (let k = 0; k < 7; k++) {
      const a = (tau * k) / 7 + i * 2.4;
      fill(
        [
          tip,
          ...samples(4, (t) => [
            r * Math.sin(a + 0.9 * t),
            y - 0.035 * Math.sin(Math.PI * t),
            r * Math.cos(a + 0.9 * t),
          ]),
        ],
        (i + k) % 3 ? colour : '#62834c',
      );
    }
  }
}

function scarf({ w, kind, colour, fill, line, disk, oval, glaze }: Brush) {
  const mouse = kind === 'mouse';
  const scarf = '#b7293b';
  if (mouse) {
    oval([-0.025, 0.287, -0.083], 0.32, 0.286, 0.344, colour);
    for (const s of [-1, 1]) {
      oval([s * 0.206, 0.81, 0.09], 0.166, 0.139, 0.109, colour);
      disk(s * 0.206, 0.81, 0.154, 0.113, 0.097, '#e1a5a0');
    }
    oval([0.018, 0.589, 0.145], 0.267, 0.222, 0.273, '#bc9985');
    oval([0.022, 0.533, 0.32], 0.147, 0.11, 0.146, '#eed3bc');
    disk(0.029, 0.566, 0.448, 0.071, 0.045, '#773e49');
  } else {
    oval(
      [-0.015, 0.235, -0.01],
      0.408,
      0.235,
      0.395,
      glaze([0, 0.235, 0], w * 0.42, colour),
    );
    oval([0.025, 0.557, 0.025], 0.31, 0.197, 0.319, '#f6ebdf');
    oval([0.015, 0.823, 0.065], 0.253, 0.175, 0.262, '#fff3e4');
    fill(
      [
        [-0.06, 0.83, 0.28],
        [0.07, 0.83, 0.28],
        [0.012, 0.8, 0.47],
      ],
      '#eb783a',
    );
    for (const y of [0.476, 0.564]) disk(0, y, 0.33, 0.034, 0.02, '#462622');
  }
  const y = mouse ? 0.405 : 0.69;
  line(
    [
      [0.17, y, 0.26],
      [0.18, y - 0.16, 0.27],
    ],
    scarf,
    0.115 * w,
  );
  oval([0, y, 0.04], 0.3, 0.05, 0.31, scarf);
  for (const s of [-1, 1])
    disk(
      s * 0.1,
      mouse ? 0.657 : 0.876,
      mouse ? 0.37 : 0.28,
      0.04,
      0.026,
      '#462622',
    );
}

function baker({ w, colour, line, rect, disk }: Brush) {
  disk(0, 0.8, 0, 0.29, 0.18, colour);
  rect(-0.17, 0.24, 0.34, 0.4, 0, colour);
  for (const s of [-1, 1]) {
    line(
      [
        [s * 0.1, 0.58, 0],
        [s * 0.4, 0.52, 0],
      ],
      colour,
      0.22 * w,
    );
    line(
      [
        [s * 0.06, 0.28, 0],
        [s * 0.26, 0.07, 0],
      ],
      colour,
      0.28 * w,
    );
    disk(s * 0.12, 0.79, 0.4, 0.04, 0.027, '#3a231e');
  }
  for (const y of [0.35, 0.45, 0.55]) disk(0, y, 0.38, 0.056, 0.032, '#a93338');
  line(
    [
      [-0.1, 0.72, 0.4],
      [0, 0.69, 0.4],
      [0.13, 0.73, 0.4],
    ],
    ICING,
    0.04 * w,
  );
}

const draw: Record<Kind, (brush: Brush) => void> = {
  slab: panel,
  gable: panel,
  chimney,
  door: opening,
  pane: opening,
  round: opening,
  tube: tower,
  cone: tower,
  piping,
  shells,
  mound,
  knot: pretzel,
  fence: pretzel,
  stones,
  lantern,
  post: lantern,
  lights,
  cane: striped,
  candle: striped,
  stick: striped,
  fire,
  tablet,
  pillow,
  drop,
  ball,
  tree,
  snowman: scarf,
  mouse: scarf,
  figure: baker,
};
