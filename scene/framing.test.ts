import assert from 'node:assert/strict'
import test from 'node:test'
import { BoxGeometry, MeshBasicMaterial, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import type { Piece, Vec3 } from '../rules/types.ts'
import { cameraElevation, fitHouse, frontAngle, houseBounds } from './framing.ts'

const definition = [{ geometry: new BoxGeometry(1, 1, 1).translate(0, .5, 0), material: new MeshBasicMaterial() }]
const verticalFov = 35
const phoneAspect = 390 / 246
const halfFov = Math.tan(verticalFov * Math.PI / 360)
const empty = { aim: 14, distance: 110 }

function piece(part: string, size: Vec3, pos: Vec3 = [0, 0, 0]): Piece {
  return { id: part, part, size, pos, on: 'board', face: 'top', side: 'front', quat: [0, 0, 0, 1] }
}

test('fits 38 cm tall and long structures through a whole turn at four canvas shapes', () => {
  const scenarios = [
    piece('gable wall', [12, 38, 2], [7, 0, -4]),
    piece('plain wall', [38, 10, 2], [0, 0, -8]),
  ]
  const yAxis = new Vector3(0, 1, 0)
  const yaw = new Quaternion().setFromAxisAngle(yAxis, .37)
  for (const scenario of scenarios) {
    scenario.quat = yaw.toArray()
    const scale = new Vector3().fromArray(scenario.size)
    const pos = new Vector3().fromArray(scenario.pos)
    const corners = [-.5, .5].flatMap(x => [0, 1].flatMap(y => [-.5, .5].map(z =>
      new Vector3(x, y, z).multiply(scale).applyQuaternion(yaw).add(pos))))
    for (const aspect of [phoneAspect, 390 / 664, 844 / 390, 1016 / 768]) {
      const { home } = fitHouse(houseBounds([scenario], () => definition), aspect, halfFov, empty)
      const { aim, distance } = home
      const camera = new PerspectiveCamera(verticalFov, aspect, .5, 250)
      camera.position.set(0, aim + distance * cameraElevation.sine, distance * cameraElevation.cosine)
      camera.lookAt(0, aim, 0)
      camera.updateMatrixWorld()
      const project = (point: Vector3, turn: number) =>
        point.clone().applyAxisAngle(yAxis, turn).project(camera)
      for (let degrees = 0; degrees < 360; degrees++) {
        for (const corner of corners) {
          const point = project(corner, degrees * Math.PI / 180)
          assert(Math.abs(point.x) <= .90 + 1e-9)
          assert(Math.abs(point.y) <= .95 + 1e-9)
          assert(Math.abs(point.z) < 1)
        }
      }
      const frontY = corners.map(corner => project(corner, frontAngle).y)
      const fraction = (Math.max(...frontY) - Math.min(...frontY)) / 2
      assert(fraction <= .66 + 1e-9)
      if (aspect === phoneAspect && scenario === scenarios[0]) assert(fraction > .65)
    }
  }
})

test('decorations affect the safety distance, leaving the normal framing to the house', () => {
  const wall = piece('wall', [18, 16, 2])
  const gumdrop = piece('lemon gumdrop', [2, 2, 2], [0, 0, 0])
  const lamp = piece('lamp post', [2, 2, 2], [0, 36, 0])
  const frame = (pieces: Piece[]) => fitHouse(houseBounds(pieces, () => definition), phoneAspect, halfFov, empty)
  assert.deepEqual(frame([]).home, empty)
  assert.deepEqual(frame([gumdrop]).home, empty)
  assert.deepEqual(frame([wall, gumdrop]).home, frame([wall]).home)
  const guarded = frame([wall, lamp])
  assert.equal(guarded.home.aim, frame([wall]).home.aim)
  assert(guarded.home.distance > frame([wall]).home.distance)
  assert.equal(guarded.home.distance, guarded.safeDistance(guarded.home.aim))
})
