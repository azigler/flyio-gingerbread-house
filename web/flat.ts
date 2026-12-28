// A browser without WebGL gets a still painting. Keep the old illustration for old houses.
import { Box3, Color, Mesh, Vector3 } from 'three'
import { empty } from '../sculpt/index.ts'
import type { State2 } from '../sculpt/types.ts'
import { model } from '../scene/model.ts'
import type { CreateScene } from '../scene/types.ts'
import { paintHouse } from './paint.ts'

function paint(canvas: HTMLCanvasElement, state: State2) {
  if (!state.board.lines.length) return paintHouse(canvas, state.board.old)
  const pen = canvas.getContext('2d')
  if (!pen) return
  const { group, dispose } = model(state, 'village')
  try {
    const faces: { a: Vector3; b: Vector3; c: Vector3; depth: number; fill: string }[] = []
    group.rotation.set(.28, -.3, 0)
    group.updateMatrixWorld()
    const bounds = new Box3()
    group.traverse(mesh => {
      if (!(mesh instanceof Mesh)) return
      const { position, color } = mesh.geometry.attributes
      const index = mesh.geometry.index
      const vertex = (i: number) => new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
      const sun = new Vector3(-.45, .6, .65).normalize()
      for (let i = 0; i < (index?.count ?? position.count); i += 3) {
        const j = index?.getX(i) ?? i
        const a = vertex(j), b = vertex(index?.getX(i + 1) ?? i + 1), c = vertex(index?.getX(i + 2) ?? i + 2)
        const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
        if (normal.z <= 0) continue
        bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c)
        const ink = color ? new Color().fromBufferAttribute(color, j) : mesh.material.color?.clone() ?? new Color('#ad6333')
        faces.push({ a, b, c, depth: a.z + b.z + c.z, fill: ink.multiplyScalar(.55 + .55 * Math.max(0, normal.dot(sun))).getStyle() })
      }
    })
    const width = canvas.width = canvas.clientWidth
    const height = canvas.height = canvas.clientHeight
    const size = bounds.getSize(new Vector3()), middle = bounds.getCenter(new Vector3())
    const scale = Math.min(width * .87 / Math.max(size.x, 32), height * .68 / Math.max(size.y, 22))
    pen.translate(width / 2, height * .82)
    pen.scale(scale, -scale)
    pen.translate(-middle.x, -bounds.min.y)
    pen.lineWidth = .6 / scale
    for (const { a, b, c, fill } of faces.sort((a, b) => a.depth - b.depth)) {
      pen.beginPath()
      pen.moveTo(a.x, a.y)
      pen.lineTo(b.x, b.y)
      pen.lineTo(c.x, c.y)
      pen.closePath()
      pen.fillStyle = pen.strokeStyle = fill
      pen.fill()
      pen.stroke()
    }
  } finally {
    dispose()
  }
}

export const createScene: CreateScene = (canvas) => {
  let state = empty()
  let timer: ReturnType<typeof setTimeout> | undefined
  function draw() {
    clearTimeout(timer)
    timer = undefined
    paint(canvas, state)
  }
  function schedule() {
    timer ??= setTimeout(draw, 250)
  }
  return {
    load(next) { state = next; draw() },
    play(_, next) { state = next; schedule() },
    stop: draw,
    show() {},
    onSide() {},
    onLand() {},
    async settled() { if (timer) draw() },
    async picture() { return '' },
    resize: schedule,
    dispose() { clearTimeout(timer) },
  }
}
