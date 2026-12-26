import * as THREE from 'three'
import type { Answer, Piece, Side, State } from '../rules/types.ts'
import type { CreateScene } from './types.ts'
import { createStage } from './stage.ts'

export const createScene: CreateScene = (canvas) => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const stage = createStage()
  const material = new THREE.MeshStandardMaterial({ color: '#98532f', roughness: .93 })
  const geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0)
  const positions = new Map<string, THREE.Mesh>()
  const inAir = new Map<string, { mesh: THREE.Mesh; y: number; at: number }>()
  let frame = 0

  function put(piece: Piece, drop: boolean) {
    positions.get(piece.id)?.removeFromParent()
    inAir.delete(piece.id)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.fromArray(piece.pos)
    mesh.quaternion.fromArray(piece.quat)
    mesh.scale.fromArray(piece.size)
    mesh.castShadow = mesh.receiveShadow = true
    stage.board.add(mesh)
    positions.set(piece.id, mesh)
    if (drop) inAir.set(piece.id, { mesh, y: piece.pos[1], at: performance.now() })
    stage.key.shadow.needsUpdate = true
  }

  function stop() {
    for (const drop of inAir.values()) drop.mesh.position.y = drop.y
    inAir.clear()
    stage.key.shadow.needsUpdate = true
  }

  function load(state: State) {
    for (const mesh of positions.values()) mesh.removeFromParent()
    positions.clear()
    inAir.clear()
    for (const piece of state.pieces) put(piece, false)
    stage.key.shadow.needsUpdate = true
  }

  function play(answer: Answer) {
    if (answer.status === 'refused') return
    for (const id of answer.gone) {
      positions.get(id)?.removeFromParent()
      positions.delete(id)
      inAir.delete(id)
    }
    for (const piece of answer.moved) put(piece, false)
    for (const piece of answer.pieces) put(piece, true)
    stage.key.shadow.needsUpdate = true
  }

  function resize() {
    const width = Math.max(1, canvas.clientWidth)
    const height = Math.max(1, canvas.clientHeight)
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio))
    renderer.setSize(width, height, false)
    stage.resize(width, height, canvas.height)
  }

  function draw(time: number) {
    for (const [id, drop] of inAir) {
      const progress = Math.min(1, (time - drop.at) / 1200)
      drop.mesh.position.y = drop.y + 15 * (1 - progress) ** 2
      stage.key.shadow.needsUpdate = true
      if (progress === 1) inAir.delete(id)
    }
    stage.update(time / 1000)
    renderer.render(stage.world, stage.camera)
    frame = requestAnimationFrame(draw)
  }

  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  stage.board.rotation.y = -.32
  frame = requestAnimationFrame(draw)
  return {
    load, play, stop, resize,
    show(where) {
      if (typeof where !== 'string') return
      const angle: Record<Side, number> = { front: -.32, right: -Math.PI / 2, back: Math.PI, left: Math.PI / 2 }
      stage.board.rotation.y = angle[where]
      stage.key.shadow.needsUpdate = true
    },
    onSide() {},
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      geometry.dispose()
      material.dispose()
      stage.dispose()
      renderer.dispose()
    },
  }
}
