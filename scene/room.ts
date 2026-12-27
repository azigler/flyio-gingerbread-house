import * as THREE from 'three'

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.getContext('2d')!
}

export function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function canvasMap(context: CanvasRenderingContext2D, mipmaps = true) {
  const texture = new THREE.CanvasTexture(context.canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = mipmaps
  if (!mipmaps) texture.minFilter = THREE.LinearFilter
  return texture
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(rx, ry)
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, 'transparent')
  ctx.fillStyle = gradient
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}

const width = 768
const height = 512

function brickOpening(ctx: CanvasRenderingContext2D) {
  ctx.beginPath()
  ctx.moveTo(62, 426)
  ctx.lineTo(62, 294)
  ctx.bezierCurveTo(62, 211, 287, 211, 287, 294)
  ctx.lineTo(287, 426)
  ctx.closePath()
}

function paintHearth(ctx: CanvasRenderingContext2D) {
  const rng = randomStream(4927)
  glow(ctx, 175, 401, 124, 64, '#87331d')
  glow(ctx, 175, 422, 112, 22, '#f4541a')
  for (let i = 0; i < 62; i++) {
    const x = 81 + rng() * 187
    const y = 409 + rng() * 16
    const radius = 1 + rng() * 5
    ctx.fillStyle = ['#fb9a3d', '#d94e21', '#52231a', '#2b1917'][i % 4]!
    ctx.beginPath()
    ctx.ellipse(x, y, radius, radius * .46, rng() - .5, 0, Math.PI * 2)
    ctx.fill()
  }
  for (const [x, y, length, angle] of [
    [100, 404, 112, .075], [146, 402, 93, .14], [113, 422, 137, -.069],
  ] as const) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    const bark = ctx.createLinearGradient(0, -8, 0, 8)
    bark.addColorStop(0, '#713723')
    bark.addColorStop(.45, '#271615')
    bark.addColorStop(.85, '#321916')
    bark.addColorStop(1, '#cd582b')
    ctx.fillStyle = bark
    ctx.beginPath()
    ctx.roundRect(0, -8, length, 16, [4, 7, 4, 3])
    ctx.fill()
    for (let i = 0; i < 4; i++) {
      const sx = 6 + rng() * length * .43
      const sy = -6 + rng() * 12
      ctx.strokeStyle = i % 2 ? '#6e3221' : '#a64b26'
      ctx.lineWidth = .8 + rng()
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(sx + 17, sy + 2)
      ctx.lineTo(sx + 38, sy + 1)
      ctx.stroke()
    }
    ctx.fillStyle = '#945234'
    ctx.beginPath()
    ctx.ellipse(3, 0, 5, 7, -.12, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

const swag = (t: number) => Math.sin(Math.PI * t)
const mantel = (t: number) => [14 + 329 * t, 145 + 38 * swag(t) - 6 * t] as const
const windowSwag = (t: number) => [428 + 303 * t, 309 + 32 * swag(t)] as const

function paintGarland(ctx: CanvasRenderingContext2D, path: (t: number) => readonly [number, number], seed: number) {
  const rng = randomStream(seed)
  ctx.strokeStyle = '#253322'
  ctx.lineWidth = 16
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let i = 0; i <= 24; i++) {
    const [x, y] = path(i / 24)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.stroke()
  for (let i = 0; i < 230; i++) {
    const [x, y] = path(rng())
    ctx.fillStyle = ['#344430', '#4c5739', '#293a2c', '#595c39'][i % 4]!
    ctx.beginPath()
    ctx.ellipse(x, y + (rng() - .5) * 21, 5 + rng() * 8, 1.2 + rng() * 2.3, (rng() - .5) * 2, 0, Math.PI * 2)
    ctx.fill()
  }
}

function paintRoom() {
  const ctx = surface(width, height)
  const rng = randomStream(6216)
  const fill = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  const wall = ctx.createLinearGradient(0, 0, width, 0)
  wall.addColorStop(0, '#322322')
  wall.addColorStop(.54, '#444038')
  wall.addColorStop(1, '#263648')
  ctx.fillStyle = wall
  ctx.fillRect(0, 0, width, height)
  for (let x = 7; x < width; x += 39) {
    fill('#23272c', x, 0, 2, 512)
    fill('#5a5550', x + 3, 0, 1.5, 512)
  }
  glow(ctx, 392, 177, 193, 210, '#805533')
  glow(ctx, 659, 160, 218, 190, '#567490')
  fill('#2a2627', 0, 400, width, 112)
  fill('#3c3434', 0, 401, width, 9)
  for (let x = 12; x < width; x += 61) {
    fill('#383133', x, 422, 48, 83)
    fill('#29252a', x + 5, 427, 38, 77)
  }

  // Brick hearth, soot-dark inside the arched opening.
  fill('#352521', 19, 168, 332, 287)
  for (let row = 0; row < 11; row++) {
    for (let col = 0; col < 8; col++) {
      const x = 28 + col * 39 - (row % 2) * 15
      const y = 174 + row * 25
      const n = rng()
      fill(`rgb(${77 + n * 37} ${43 + n * 16} ${35 + n * 13})`, x, y, 36, 21)
      fill('#815b49', x + 2, y + 2, 30, 1.5)
    }
  }
  glow(ctx, 174, 365, 190, 131, 'rgba(197,65,26,.39)')
  brickOpening(ctx)
  ctx.fillStyle = '#120d14'
  ctx.fill()
  ctx.lineWidth = 12
  ctx.strokeStyle = '#714236'
  ctx.stroke()
  fill('#231b1b', 10, 158, 339, 23)
  fill('#86594c', 10, 160, 339, 7)
  fill('#51372e', 30, 430, 289, 13)
  fill('#79503e', 31, 430, 287, 3)
  paintHearth(ctx)

  // Indigo dusk and silhouettes behind the panes.
  fill('#171820', 433, 32, 291, 306)
  const glass = ctx.createLinearGradient(0, 45, 0, 320)
  glass.addColorStop(0, '#263f69')
  glass.addColorStop(.66, '#587ead')
  glass.addColorStop(1, '#9bafc8')
  ctx.fillStyle = glass
  ctx.fillRect(452, 48, 251, 271)
  ctx.save()
  ctx.beginPath()
  ctx.rect(452, 48, 251, 271)
  ctx.clip()
  glow(ctx, 573, 281, 144, 94, '#a9bac7')
  for (let tree = 0; tree < 32; tree++) {
    const x = 446 + rng() * 264
    const y = 239 + rng() * 83
    const h = 12 + rng() * 91
    ctx.fillStyle = tree % 2 ? '#354867' : '#44587a'
    for (let branch = 0; branch < 4; branch++) {
      const length = 9 + 3 * branch
      const top = y - h + h * branch * .20
      ctx.beginPath()
      ctx.moveTo(x, top)
      ctx.lineTo(x + length, top + h * .43)
      ctx.lineTo(x - length, top + h * .43)
      ctx.fill()
    }
  }
  ctx.fillStyle = '#a5b8ce'
  ctx.beginPath()
  ctx.moveTo(445, 302)
  ctx.bezierCurveTo(520, 274, 564, 325, 710, 290)
  ctx.lineTo(710, 327)
  ctx.lineTo(445, 327)
  ctx.fill()
  ctx.restore()
  fill('#493934', 441, 37, 274, 11)
  fill('#584744', 441, 319, 274, 16)
  fill('#3f3437', 569, 48, 13, 275)
  fill('#7b6470', 570, 48, 3, 275)
  fill('#55424a', 443, 172, 265, 12)
  fill('#806570', 444, 173, 263, 3)
  fill('#604948', 423, 329, 311, 14)
  fill('#92736c', 423, 329, 311, 4)

  // Gathered oxblood curtains. Small distinct folds survive the lens blur.
  for (const [side, flip] of [[433, -1], [713, 1]] as const) {
    for (let fold = 0; fold < 12; fold++) {
      const offset = fold * 4.3
      const n = rng()
      ctx.fillStyle = `rgb(${61 + n * 27} ${25 + n * 13} ${37 + n * 17})`
      ctx.beginPath()
      ctx.moveTo(side + flip * offset, -13)
      ctx.bezierCurveTo(side + flip * (offset + 1), 111, side + flip * (offset + 26), 243, side + flip * (offset * .8 + 8), 398)
      ctx.lineTo(side + flip * (offset * .8 + 16), 401)
      ctx.bezierCurveTo(side + flip * (offset + 31), 239, side + flip * (offset + 11), 111, side + flip * (offset + 9), -13)
      ctx.fill()
    }
  }

  // The candle sits behind the garland on the sill.
  glow(ctx, 659, 300, 84, 58, 'rgba(255,165,76,.53)')
  const wax = ctx.createLinearGradient(646, 0, 671, 0)
  wax.addColorStop(0, '#8c5441')
  wax.addColorStop(.45, '#e2b77d')
  wax.addColorStop(1, '#c08457')
  ctx.fillStyle = wax
  ctx.beginPath()
  ctx.roundRect(649, 290, 20, 43, [6, 6, 2, 2])
  ctx.fill()
  fill('#694438', 658, 284, 3, 8)
  paintGarland(ctx, mantel, 6621)
  paintGarland(ctx, windowSwag, 2248)
  fill('#302221', 340, 351, 81, 94)
  fill('#594135', 333, 345, 93, 8)
  glow(ctx, 380, 262, 90, 98, '#9a633d')
  fill('#6c4a36', 377, 273, 6, 65)
  fill('#6f513d', 363, 335, 34, 6)
  ctx.fillStyle = '#c5915c'
  ctx.beginPath()
  ctx.moveTo(365, 235)
  ctx.lineTo(393, 235)
  ctx.lineTo(407, 272)
  ctx.lineTo(352, 272)
  ctx.fill()
  glow(ctx, 380, 268, 28, 23, '#e7b777')
  const baked = surface(width, height)
  baked.filter = 'blur(4px)'
  baked.drawImage(ctx.canvas, -5, -5, width + 10, height + 10)
  return baked
}

function paintFire() {
  const ctx = surface(width, height)
  glow(ctx, 174, 349, 213, 156, 'rgba(233,65,14,.52)')
  glow(ctx, 61, 366, 44, 127, 'rgba(247,72,27,.40)')
  ctx.save()
  brickOpening(ctx)
  ctx.clip()
  glow(ctx, 171, 400, 97, 33, 'rgba(233,66,16,.48)')
  ctx.filter = 'blur(5px)'
  for (const [x, y, w, h, lean, tip, core] of [
    [123, 410, 26, 85, -13, '#eb662c', '#ffbe62'],
    [219, 409, 35, 108, 17, '#f7652c', '#ffd477'],
    [153, 413, 35, 172, -9, '#ff652a', '#ffdc92'],
    [185, 410, 35, 126, 13, '#ff9340', '#ffdf89'],
    [142, 411, 31, 101, 10, '#ffaa55', '#fff2bd'],
    [176, 408, 33, 76, -9, '#ffb55c', '#fff6c6'],
    [202, 412, 24, 55, 12, '#ffb75a', '#ffe9a9'],
  ] as const) {
    const gradient = ctx.createLinearGradient(0, y - h, 0, y)
    gradient.addColorStop(0, tip)
    gradient.addColorStop(.77, core)
    gradient.addColorStop(.90, core)
    gradient.addColorStop(1, 'transparent')
    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.moveTo(x - w, y)
    ctx.bezierCurveTo(x - w, y - h * .4, x + lean - w * .44, y - h * .48, x + lean, y - h)
    ctx.bezierCurveTo(x + lean - w * .18, y - h * .66, x + w * .88, y - h * .57, x + w * .67, y - h * .32)
    ctx.bezierCurveTo(x + w * .49, y - h * .18, x + w * .87, y - h * .09, x + w, y)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  return ctx
}

function createGarlandLights(band: { value: number }, time: { value: number }, aspect: { value: number }, spread: { value: number }) {
  const rng = randomStream(1771)
  const centers: number[] = []
  const corners: number[] = []
  const indices: number[] = []
  const signals: number[] = []
  function bulb(x: number, y: number, radius: number, phase: number, candle = false) {
    const first = centers.length / 3
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      centers.push(x / width, 1 - y / height, radius / width)
      corners.push(cx, cy)
      signals.push(phase, Number(candle))
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
  for (const [path, count] of [[mantel, 12], [windowSwag, 10]] as const) {
    for (let i = 0; i < count; i++) {
      const [x, y] = path((i + .19 + rng() * .62) / count)
      bulb(x, y + (rng() - .5) * 26, 20 + rng() * 17, i % 3 ? -1 : rng() * Math.PI * 2)
    }
  }
  bulb(659, 279, 18, .8, true)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(centers, 3))
  geometry.setAttribute('corner', new THREE.Float32BufferAttribute(corners, 2))
  geometry.setAttribute('signal', new THREE.Float32BufferAttribute(signals, 2))
  geometry.setIndex(indices)
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { band, time, aspect, spread },
    vertexShader: /* glsl */ `
      attribute vec2 corner, signal;
      uniform float band, time, aspect, spread;
      varying vec2 disc;
      varying float brightness, candle;
      void main() {
        disc = corner;
        candle = signal.y;
        brightness = signal.x < 0. ? 1. : .91 + .09 * sin(time * 1.32 + signal.x);
        vec2 center = vec2(.5 + (position.x - .5) * spread, 1. - band + band * position.y);
        vec2 radius = position.z * vec2(1., aspect * mix(1., 1.35, candle));
        gl_Position = vec4(2. * (center + corner * radius) - 1., .99998, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 disc;
      varying float brightness, candle;
      void main() {
        float r = length(disc);
        float core = 1. - smoothstep(.09, .58, r);
        float halo = .34 * (1. - smoothstep(.17, 1., r));
        vec3 color = mix(vec3(.81, .24, .046), vec3(1., .84, .52), core);
        color = mix(color, vec3(1., .9, .67), candle * core);
        gl_FragColor = vec4(color, (core + halo * (1. - core)) * brightness);
        #include <colorspace_fragment>
      }
    `,
  })
  const lights = new THREE.Mesh(geometry, material)
  lights.frustumCulled = false
  lights.renderOrder = -8
  return { lights, dispose() { geometry.dispose(); material.dispose() } }
}

export function createRoom() {
  const ambient = canvasMap(paintRoom(), false)
  const fire = canvasMap(paintFire(), false)
  const band = { value: .78 }
  const time = { value: 0 }
  const heat = { value: 1 }
  const aspect = { value: .6 }
  const spread = { value: 1 }
  const geometry = new THREE.PlaneGeometry(2, 2)
  const material = new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false, toneMapped: false,
    uniforms: { ambient: { value: ambient }, fire: { value: fire }, band, time, heat, spread },
    vertexShader: /* glsl */ `
      varying vec2 tex;
      void main() { tex = uv; gl_Position = vec4(position.xy, .9999, 1.); }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 tex;
      uniform sampler2D ambient;
      uniform sampler2D fire;
      uniform float time, band, heat, spread;
      void main() {
        vec2 p = vec2(.5 + (tex.x - .5) / spread, clamp((tex.y + band - 1.) / band, .0, 1.));
        vec3 base = texture2D(ambient, p).rgb;
        float sway = .016 * sin(time*2.8+p.y*24.) + .006 * sin(time*4.1-p.y*13.);
        float lift = .014 * sin(time*2.1+p.x*10.);
        float rise = smoothstep(.18,.5,p.y);
        vec4 flame = texture2D(fire, p + vec2(sway, lift) * rise);
        vec3 color = base + flame.rgb * flame.a * heat * vec3(1., .91 + .09*heat, .85 + .15*heat);
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }
    `,
  })
  const room = new THREE.Mesh(geometry, material)
  room.frustumCulled = false
  room.renderOrder = -10
  const garland = createGarlandLights(band, time, aspect, spread)
  room.add(garland.lights)

  const rng = randomStream(5916)
  const seeds = new Float32Array(105 * 3)
  for (let i = 0; i < seeds.length; i++) seeds[i] = rng()
  const flakeGeo = new THREE.BufferGeometry()
  flakeGeo.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
  const pixels = { value: 400 }
  const extraSnow = { value: 1 }
  const halfSnow = Math.floor(seeds.length / 6)
  const flakeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { band, time, pixels, spread, extraSnow },
    vertexShader: /* glsl */ `
      uniform float band, time, pixels, spread, extraSnow;
      varying float alpha;
      void main() {
        float age = fract(position.y + time / mix(11.5,22.,position.z));
        float fall = clamp(age * 1.45, 0., 1.);
        float x = mix(.596,.906,position.x) + .008*sin(fall * 6. + position.y*12.) * sin(fall*1.57);
        float y = mix(.90,.377,fall);
        float bars = smoothstep(.008,.014,abs(x-.750)) * smoothstep(.011,.022,abs(y-.652));
        alpha = bars * smoothstep(0.,.045,age) * (1.-smoothstep(.88,.997,age)) * mix(.28,.74,position.z);
        if (gl_VertexID >= ${halfSnow}) alpha *= extraSnow;
        gl_Position = vec4((x*2.-1.)*spread, (1.-band+band*y)*2.-1., .999, 1.);
        gl_PointSize = max(1.3, pixels * mix(.0023,.006,position.z));
      }
    `,
    fragmentShader: /* glsl */ `
      varying float alpha;
      void main() {
        float r = length(gl_PointCoord-.5);
        gl_FragColor = vec4(.67,.78,.94, alpha*(1.-smoothstep(.13,.5,r)));
        #include <colorspace_fragment>
      }
    `,
  })
  const flakes = new THREE.Points(flakeGeo, flakeMat)
  flakes.frustumCulled = false
  flakes.renderOrder = -9

  return {
    room, flakes,
    update(seconds: number, extra: number) {
      extraSnow.value = extra
      flakeGeo.setDrawRange(0, extra === 0 ? halfSnow : seeds.length / 3)
      time.value = seconds
      heat.value = 1 + .08 * Math.sin(seconds * 2.8) + .035 * Math.sin(seconds * 4.1)
    },
    resize(horizon: number, physicalHeight: number, viewportAspect: number, roomSpread: number) {
      // At close range, keep the hearth and the window to either side of the house.
      band.value = Math.max(.16, horizon / .89)
      spread.value = roomSpread
      pixels.value = physicalHeight * band.value
      aspect.value = viewportAspect
    },
    dispose() {
      ambient.dispose()
      fire.dispose()
      geometry.dispose()
      material.dispose()
      garland.dispose()
      flakeGeo.dispose()
      flakeMat.dispose()
    },
    textureBytes: width * height * 8,
  }
}
