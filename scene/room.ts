import * as THREE from 'three'

export function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

type Plan = typeof import('../web/public/room/layers.json')
type Layer = Plan['layers'][number]
type Manifest = Pick<Plan, 'layers'> & Partial<Pick<Plan, 'room' | 'light'>>
type Fire = typeof import('../web/public/room/fire.json')
type Maps = Map<string, THREE.Texture<ImageBitmap>>
type Panel = THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
type Scalar = { value: number }

async function request(name: string, signal: AbortSignal) {
  const response = await fetch('/room/' + name, { signal })
  if (!response.ok) throw Error(name)
  return response
}

async function picture(name: string, width: number, height: number, signal: AbortSignal) {
  const blob = await (await request(name, signal)).blob()
  signal.throwIfAborted()
  const bitmap = await createImageBitmap(blob, {
    imageOrientation: 'flipY', premultiplyAlpha: 'none', resizeWidth: width, resizeHeight: height,
  })
  if (signal.aborted) bitmap.close()
  signal.throwIfAborted()
  const map = new THREE.Texture(bitmap)
  map.generateMipmaps = false
  map.minFilter = THREE.LinearFilter
  map.needsUpdate = true
  map.addEventListener('dispose', () => bitmap.close())
  return map
}

const plain = { transparent: true, depthWrite: false, toneMapped: false }

function dusk(fade: Scalar) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    ...plain, uniforms: { fade },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: `
      uniform float fade;
      void main() { gl_FragColor = vec4(.087, .046, .057, fade); }
    `,
  }))
  mesh.frustumCulled = false
  mesh.name = 'dusk'
  mesh.renderOrder = -8
  return mesh
}

function standing(name: string, order: number, place: Fire['place'], material: THREE.ShaderMaterial) {
  const { x, y, z, width, height } = place
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material)
  mesh.name = name
  mesh.position.set(x, y, z)
  mesh.renderOrder = order
  return mesh
}

const vertexShader = `
  varying vec2 tex;
  void main() {
    tex = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`

// The studio supplied finished sRGB. Mix and blend in display space.
function layer(p: Layer, order: number, maps: Maps, heat: Scalar, fade: Scalar) {
  const border = p.name === 'wall' || p.name === 'outside' ? .055 : .018
  const crop = { value: new THREE.Vector4(0, 0, 1, 1) }
  const edge = new THREE.Vector2(border, border)
  const panel = standing(p.name, order, p, new THREE.ShaderMaterial({
    ...plain, vertexShader,
    uniforms: { offMap: { value: maps.get(p.off) }, onMap: { value: maps.get(p.on) }, heat, fade, crop, border: { value: edge } },
    fragmentShader: `
      varying vec2 tex;
      uniform sampler2D onMap, offMap;
      uniform float heat, fade;
      uniform vec2 border;
      uniform vec4 crop;
      void main() {
        vec2 edge = smoothstep(vec2(0.), border, min(tex - crop.xy, crop.zw - tex));
        gl_FragColor = mix(texture2D(offMap, tex), texture2D(onMap, tex), heat);
        gl_FragColor.a *= edge.x * edge.y * fade;
      }
    `,
  }))
  // In portrait the sight line past the cloth can fall below the bricks.
  // Reflect the margins into the dark without shifting the painted window.
  if (p.name === 'wall') {
    panel.scale.y = 1.5
    const uv = panel.geometry.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1.5 * uv.getY(i) - .25)
    for (const name of [p.off, p.on]) maps.get(name)!.wrapT = THREE.MirroredRepeatWrapping
    crop.value.set(0, -.25, 1, 1.25)
    edge.y = .3
  }
  return panel
}

function flame(fire: Fire, sheet: THREE.Texture<ImageBitmap>, tile: THREE.Vector2, fade: Scalar) {
  return standing('flame', -4, fire.place, new THREE.ShaderMaterial({
    ...plain, vertexShader,
    uniforms: {
      sheet: { value: sheet }, tile: { value: tile }, fade,
      grid: { value: new THREE.Vector2(fire.columns, fire.rows) },
      inset: { value: .5 * fire.columns / sheet.image.width },
    },
    fragmentShader: `
      varying vec2 tex;
      uniform sampler2D sheet;
      uniform vec2 tile, grid;
      uniform float fade, inset;
      void main() {
        vec2 cell = clamp(tex, inset, 1. - inset);
        gl_FragColor = texture2D(sheet, (tile + cell) / grid);
        gl_FragColor.a *= fade * smoothstep(0., .04, tex.y);
      }
    `,
  }))
}

function snow(outside: Layer, wall: Layer, fade: Scalar, pixels: Scalar) {
  const rng = randomStream(5916)
  const seeds = Float32Array.from({ length: 240 * 3 }, rng)
  const half = seeds.length / 6
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
  const time = { value: 0 }, extra = { value: 1 }
  const mat = new THREE.ShaderMaterial({
    ...plain, uniforms: { time, pixels, fade, extra, crop: { value: new THREE.Vector4() } },
    vertexShader: `
      uniform float time, pixels, fade, extra;
      uniform vec4 crop;
      varying float alpha;
      void main() {
        float age = fract(position.y + time / mix(11.5,22.,position.z));
        float x = position.x + .008*sin(age * 6. + position.y*12.);
        vec2 uvFlake = vec2(x, 1.-age);
        vec2 edge = min(uvFlake - crop.xy, crop.zw - uvFlake);
        alpha = fade * smoothstep(0., .08, min(edge.x, edge.y)) * mix(.32,.81,position.z);
        if (gl_VertexID >= ${half}) alpha *= extra;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(x-.5,.5-age,0.,1.);
        gl_PointSize = max(1.3, pixels * mix(.0023,.006,position.z));
      }
    `,
    fragmentShader: `
      varying float alpha;
      void main() {
        gl_FragColor = vec4(.84,.90,.98,alpha*(1.-smoothstep(.13,.5,length(gl_PointCoord-.5))));
      }
    `,
  })
  const flakes = new THREE.Points(geo, mat)
  flakes.name = 'snow'
  flakes.renderOrder = -6
  flakes.frustumCulled = false
  flakes.position.set(outside.x, outside.y, THREE.MathUtils.lerp(outside.z, wall.z, .2))
  flakes.scale.set(outside.width, outside.height, 1)
  return { flakes, update(seconds: number, amount: number, calm: boolean) {
    flakes.visible = !calm
    time.value = seconds
    extra.value = amount
    geo.setDrawRange(0, amount === 0 ? half : seeds.length / 3)
  } }
}

// Project the inside of the wall onto both outdoor planes. Otherwise the sky
// peeks over the wall when the camera backs away in a tall window.
function cropToWall(eye: THREE.Vector3, back: Panel, sky: Panel, plane: Panel | THREE.Points) {
  const wall = back.position, outside = sky.position
  const { width, height } = sky.geometry.parameters
  const scale = (eye.z - plane.position.z) / (eye.z - wall.z)
  const u = .5 + (eye.x + (wall.x - eye.x) * scale - outside.x) / width
  const v = .5 + (eye.y + (wall.y - eye.y) * scale - outside.y) / height
  const du = .44 * back.geometry.parameters.width * scale / width
  const dv = .44 * back.geometry.parameters.height * scale / height
  const crop: THREE.Vector4 = (plane.material as THREE.ShaderMaterial).uniforms.crop!.value
  crop.set(Math.max(0, u-du), Math.max(0, v-dv), Math.min(1, u+du), Math.min(1, v+dv))
}

function movement(planes: THREE.Object3D[], layout?: Plan['room']) {
  const shift = new THREE.Vector3()
  if (!layout) return { shift, place() {} }
  const { moves, tall, wide } = layout
  const from = new THREE.Vector3(tall.dx, tall.dy, tall.dz)
  const to = new THREE.Vector3(wide.dx, wide.dy, wide.dz)
  const moving = planes.filter(p => moves.includes(p.name === 'snow' ? 'outside' : p.name))
    .map(p => ({ p, base: p.position.clone() }))
  function place(aspect: number) {
    const t = THREE.MathUtils.smoothstep(aspect, tall.aspect, wide.aspect)
    shift.lerpVectors(from, to, t)
    for (const { p, base } of moving) p.position.copy(base).add(shift)
  }
  return { shift, place }
}

export function createRoom(maxSize = Infinity, eye = new THREE.Vector3()) {
  const room = new THREE.Group()
  const fade = { value: 0 }, heat = { value: 1 }, pixels = { value: 1 }
  const tile = new THREE.Vector2()
  let aspect = 1
  let start: number | undefined
  let pending: AbortController | undefined
  let current: ReturnType<typeof assemble> | undefined

  function assemble({ layers, room: layout, light }: Manifest, fire: Fire, maps: Maps, weak: boolean) {
    const get = (name: string) => layers.find(p => p.name === name)!
    const outside = get('outside'), wall = get('wall')
    const drift = snow(outside, wall, fade, pixels)
    const sky = layer(outside, -7, maps, heat, fade)
    const back = layer(wall, -5, maps, heat, fade)
    const planes = [
      dusk(fade), sky, drift.flakes, back,
      flame(fire, maps.get(fire.sheet)!, tile, fade), layer(get('mantel'), -3, maps, heat, fade),
      layer(get('near'), -1, maps, heat, fade),
    ]
    const { shift, place } = movement(planes, layout)
    function frame() {
      place(aspect)
      cropToWall(eye, back, sky, sky)
      cropToWall(eye, back, sky, drift.flakes)
    }
    frame()
    const bytes = [...maps.values()].reduce((n, m) => n + m.image.width * m.image.height * 4, 0)
    const lighting = { hearth: fire.place, outside, heat, fade, light, shift }
    function dispose() {
      room.remove(...planes)
      for (const p of planes) {
        p.geometry.dispose()
        p.material.dispose()
      }
      for (const map of maps.values()) map.dispose()
    }
    return { fire, lighting, frame, drift, planes, bytes, weak, dispose,
      get depth() { return Math.hypot(sky.position.z, sky.position.y - outside.height / 2) },
    }
  }

  async function load(weak: boolean) {
    pending?.abort()
    if (current?.weak === weak) return
    const controller = pending = new AbortController()
    const maps = new Map<string, THREE.Texture<ImageBitmap>>()
    const { signal } = controller
    const json = async (name: string) => (await request(name, signal)).json()
    async function add(name: string, w: number, h: number) {
      const scale = Math.min(weak ? .5 : 1, maxSize / Math.max(w, h))
      const map = await picture(name, Math.floor(w * scale), Math.floor(h * scale), signal)
      if (signal.aborted) map.dispose()
      else maps.set(name, map)
    }
    try {
      const [plan, fire]: [Manifest, Fire] = await Promise.all([json('layers.json'), json('fire.json')])
      await Promise.all([
        ...plan.layers.flatMap(p => [p.off, p.on].map(name => add(name, p.pixels[0]!, p.pixels[1]!))),
        add(fire.sheet, fire.columns * fire.size, fire.rows * fire.size),
      ])
      signal.throwIfAborted()
      const next = assemble(plan, fire, maps, weak)
      current?.dispose()
      current = next
      room.add(...next.planes)
    } catch {
      controller.abort()
      for (const map of maps.values()) map.dispose()
    } finally {
      if (pending === controller) pending = undefined
    }
  }

  return {
    room, load,
    frame(height: number, canvasAspect: number) {
      aspect = canvasAspect
      pixels.value = height
      current?.frame()
      return current?.lighting
    },
    get depth() { return current?.depth ?? 0 },
    get textureBytes() { return current?.bytes ?? 0 },
    pause() { pending?.abort() },
    update(seconds: number, extra: number, calm: boolean) {
      if (!current) return
      start ??= seconds
      fade.value = Math.max(fade.value, THREE.MathUtils.smoothstep(seconds - start, 0, .6))
      const { fire, drift } = current
      const frame = calm ? 0 : Math.floor(seconds * fire.fps) % fire.frames
      tile.set(frame % fire.columns, fire.rows - 1 - Math.floor(frame / fire.columns))
      heat.value = .75 + .25 * fire.brightness[frame]!
      drift.update(seconds, extra, calm)
      return current.lighting
    },
    dispose() {
      pending?.abort()
      current?.dispose()
      current = undefined
    },
  }
}
