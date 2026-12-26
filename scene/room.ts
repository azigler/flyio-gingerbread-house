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
  fill('#352521', 19, 203, 332, 271)
  for (let row = 0; row < 11; row++) {
    for (let col = 0; col < 8; col++) {
      const x = 28 + col * 39 - (row % 2) * 15
      const y = 209 + row * 24
      const n = rng()
      fill(`rgb(${77 + n * 37} ${43 + n * 16} ${35 + n * 13})`, x, y, 36, 21)
      fill('#815b49', x + 2, y + 2, 30, 1.5)
    }
  }
  ctx.beginPath()
  ctx.moveTo(86, 461)
  ctx.lineTo(86, 329)
  ctx.bezierCurveTo(86, 241, 271, 241, 271, 329)
  ctx.lineTo(271, 461)
  ctx.closePath()
  ctx.fillStyle = '#120d14'
  ctx.fill()
  ctx.lineWidth = 12
  ctx.strokeStyle = '#714236'
  ctx.stroke()
  fill('#231b1b', 10, 192, 339, 23)
  fill('#86594c', 10, 194, 339, 7)
  fill('#51372e', 30, 464, 289, 12)
  for (let i = 0; i < 7; i++) {
    ctx.save()
    ctx.translate(100 + rng() * 146, 446 + rng() * 13)
    ctx.rotate(rng() * .58 - .29)
    fill('#231716', -16, 0, 53, 10)
    fill('#49231e', -13, 1, 47, 3)
    ctx.restore()
  }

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

  // Garland, little bulbs and a shaded lamp. The late hour stays quiet.
  ctx.strokeStyle = '#243028'
  ctx.lineWidth = 18
  ctx.beginPath()
  ctx.moveTo(11, 168)
  ctx.bezierCurveTo(102, 213, 233, 184, 330, 164)
  ctx.stroke()
  for (let i = 0; i < 220; i++) {
    const x = 10 + rng() * 324
    const y = 174 + 21 * Math.sin(Math.PI * x / 333) - .1 * x + rng() * 21
    ctx.fillStyle = ['#303c31', '#47594a', '#28362b', '#4f4d34'][i % 4]!
    ctx.beginPath()
    ctx.ellipse(x, y, 4 + rng() * 7, 1 + rng() * 3, (rng() - .5) * 2, 0, Math.PI * 2)
    ctx.fill()
  }
  for (let i = 0; i < 13; i++) {
    const x = 13 + 25.3 * i
    const y = 180 + 22 * Math.sin(Math.PI * x / 330) - .10 * x + rng() * 9
    glow(ctx, x, y, 13, 13, '#c69554')
    glow(ctx, x, y, 5.5, 5.5, '#ffe1a1')
  }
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
  glow(ctx, 177, 394, 244, 161, 'rgba(153, 48, 22, .37)')
  glow(ctx, 176, 418, 139, 99, 'rgba(233, 75, 24, .23)')
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(88, 266, 181, 183, 61)
  ctx.clip()
  glow(ctx, 175, 434, 89, 29, '#bc4723')
  ctx.filter = 'blur(6px)'
  for (const [x, y, w, h, color] of [
    [125, 440, 33, 78, '#c85829'],
    [206, 456, 45, 96, '#dd6a2e'],
    [161, 448, 41, 147, '#df713a'],
    [189, 447, 35, 112, '#ff994f'],
    [168, 447, 29, 97, '#ffd58a'],
    [205, 456, 24, 71, '#ffbc6c'],
    [138, 455, 21, 58, '#ffaf60'],
  ] as const) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(x - w, y)
    ctx.bezierCurveTo(x - w * 1.08, y - h * .5, x + 2, y - h * .37, x - 3, y - h)
    ctx.bezierCurveTo(x + w * .21, y - h * .72, x + w * .15, y - h * .57, x + w * .59, y - h * .39)
    ctx.bezierCurveTo(x + w * .88, y - h * .16, x + w * .44, y - h * .11, x + w, y)
    ctx.fill()
  }
  ctx.restore()
  return ctx
}

export function createRoom() {
  const ambient = canvasMap(paintRoom(), false)
  const fire = canvasMap(paintFire(), false)
  const band = { value: .78 }
  const time = { value: 0 }
  const heat = { value: 1 }
  const geometry = new THREE.PlaneGeometry(2, 2)
  const material = new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false, toneMapped: false,
    uniforms: { ambient: { value: ambient }, fire: { value: fire }, band, time, heat },
    vertexShader: /* glsl */ `
      varying vec2 tex;
      void main() { tex = uv; gl_Position = vec4(position.xy, .9999, 1.); }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 tex;
      uniform sampler2D ambient;
      uniform sampler2D fire;
      uniform float time, band, heat;
      void main() {
        vec2 p = vec2(tex.x, clamp((tex.y + band - 1.) / band, .0, 1.));
        vec3 base = texture2D(ambient, p).rgb;
        float hearth = smoothstep(.03,.12,p.x) * (1.-smoothstep(.30,.39,p.x));
        float sway = .010 * sin(time*7.4+p.y*24.) + .004 * sin(time*14.-p.y*13.);
        vec4 flame = texture2D(fire, p + vec2(sway * hearth, .006 * sin(time*8.2)*hearth));
        vec3 color = base + flame.rgb * flame.a * heat * vec3(1., .91 + .09*heat, .85 + .15*heat);
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }
    `,
  })
  const room = new THREE.Mesh(geometry, material)
  room.frustumCulled = false
  room.renderOrder = -10

  const rng = randomStream(5916)
  const seeds = new Float32Array(105 * 3)
  for (let i = 0; i < seeds.length; i++) seeds[i] = rng()
  const flakeGeo = new THREE.BufferGeometry()
  flakeGeo.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
  const pixels = { value: 400 }
  const flakeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { band, time, pixels },
    vertexShader: /* glsl */ `
      uniform float band, time, pixels;
      varying float alpha;
      void main() {
        float age = fract(position.y + time / mix(11.5,22.,position.z));
        float fall = clamp(age * 1.45, 0., 1.);
        float x = mix(.596,.906,position.x) + .008*sin(fall * 6. + position.y*12.) * sin(fall*1.57);
        float y = mix(.90,.386,fall);
        float bars = smoothstep(.008,.014,abs(x-.750)) * smoothstep(.011,.022,abs(y-.652));
        alpha = bars * smoothstep(0.,.045,age) * (1.-smoothstep(.88,.997,age)) * mix(.28,.74,position.z);
        gl_Position = vec4(x*2.-1., (1.-band+band*y)*2.-1., .999, 1.);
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
    update(seconds: number) {
      time.value = seconds
      heat.value = 1 + .08 * Math.sin(seconds * 9.6) + .035 * Math.sin(seconds * 56.2)
    },
    resize(aspect: number, physicalHeight: number) {
      band.value = THREE.MathUtils.lerp(.76, .94, THREE.MathUtils.smoothstep(aspect, .58, 1.6))
      pixels.value = physicalHeight * band.value
    },
    dispose() {
      ambient.dispose()
      fire.dispose()
      geometry.dispose()
      material.dispose()
      flakeGeo.dispose()
      flakeMat.dispose()
    },
    textureBytes: width * height * 8,
  }
}
