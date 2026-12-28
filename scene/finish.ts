import * as T from 'three'
import type { Stuff } from '../sculpt/types.ts'
import { PATTERNS } from '../sculpt/types.ts'
import type { Layer } from './shapes.ts'

// Tint, roughness, finish, light from within.
const pantry: Record<Stuff, [string, number, number, number]> = {
  gingerbread: ['#c47236', .83, 1, .015],
  'dark gingerbread': ['#824223', .85, 1, .02],
  shortbread: ['#efbf7a', .82, 1, .02],
  wafer: ['#e4a654', .79, 1, .02],
  chocolate: ['#602e20', .36, 2, 0],
  'white chocolate': ['#ffe4b8', .38, 2, .04],
  icing: ['#fff9ee', .29, 2, .14],
  candy: ['#e61d3d', .17, 3, .04],
  'candy glass': ['#ffad32', .16, 3, .58],
  gumdrop: ['#e92245', .49, 4, .11],
  marshmallow: ['#fff1ec', .96, 5, .09],
  licorice: ['#301927', .32, 2, 0],
  caramel: ['#d67b23', .22, 3, .03],
  'gold leaf': ['#ffc236', .25, 6, .21],
  'sugar snow': ['#fffaff', .83, 7, .14],
}

export function recipe(layer: Layer) {
  const [base, rough, finish, light] = pantry[layer.of]
  const pattern = layer.pattern ?? (layer.of === 'wafer' ? 'waffle' : undefined)
  const color = new T.Color(layer.color ?? base)
  const stamp = pattern ? PATTERNS.indexOf(pattern) + 1 : 0
  return { color, rough, finish, light: Math.max(light, (layer.glow ?? 0) * 1.55), stamp }
}

const fields = /* glsl */`
  varying float elevation;
  varying vec3 cm, axis;
  varying vec4 recipe;
  varying vec2 detail;
`

const press = /* glsl */`
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float stamp(vec2 p, float kind) {
    // The distance to the nearest seam of the stamp, in cm.
    float d;
    if (kind < 1.5 || abs(kind - 5.) < .4) {
      p.y /= 1.43;
      float row = floor(p.y);
      p.x = p.x / 3.05 + .5 * mod(row, 2.);
      if (kind > 4.) p.x += .37 * hash(vec2(row));
      vec2 q = abs(fract(p) - .5);
      d = kind < 2. ? min((.5-q.x)*3., (.5-q.y)*1.43)
        : (.49 - pow(pow(q.x, 4.) + pow(q.y, 4.), .25)) * 1.55;
    } else if (abs(kind - 3.) < .4) {
      d = abs(fract(p.y / 1.65 + .5) - .5)*1.65;
    } else if (abs(kind - 4.) < .4) {
      vec2 q = abs(fract(p/.92) - .5);
      return 1. - smoothstep(.22, .44, max(q.x,q.y));
    } else {
      p /= kind < 3. ? 1.22 : .87;
      float row = floor(p.y);
      float x = 2.*fract(p.x*.5 + row*.5)-1.;
      float y = fract(p.y);
      float arc = kind < 3. ? .43 : .74;
      d = min(abs(y - arc*x*x), abs(1.+y - arc*(1.-abs(x))*(1.-abs(x))));
      d = min(d, max(1.-abs(x), abs(y-.5)-.17));
    }
    return 1. - smoothstep(.005,.15,d);
  }
  float crumbs(vec3 p) {
    vec3 b = floor(p);
    vec3 f = fract(p);
    f *= f*(3.-2.*f);
    vec2 a = b.xy + vec2(23.,41.)*b.z;
    vec2 c = a + vec2(23.,41.);
    return mix(mix(mix(hash(a),hash(a+vec2(1,0)),f.x),mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y),
               mix(mix(hash(c),hash(c+vec2(1,0)),f.x),mix(hash(c+vec2(0,1)),hash(c+1.),f.x),f.y), f.z);
  }
`

const glaze = /* glsl */`
  if (elevation < 0.) discard;
  float finish = recipe.y;
  float relief = 0.;
  vec3 view = normalize(vViewPosition);
  float rim = pow(max(0.,1.-abs(dot(normal,view))), 2.);
  float pixel = length(fwidth(cm));
  if (recipe.w > .5) {
    vec3 blend = pow(abs(axis),vec3(6.));
    blend /= max(.0001,dot(blend,vec3(1.)));
    float dent = dot(blend,vec3(stamp(cm.zy,recipe.w),stamp(cm.xz,recipe.w),stamp(cm.xy,recipe.w)));
    dent = mix(dent, .16, smoothstep(.25, .82, pixel));
    diffuseColor.rgb *= 1.-.55*dent;
    relief -= .078*dent;
  }
  if (finish < 1.5) {
    float fleck = mix(crumbs(cm*6.),.5,smoothstep(.14,.42,pixel));
    float toast = crumbs(cm*.78);
    float pore = smoothstep(.62,.85,fleck);
    diffuseColor.rgb *= (.76 + .30*toast + .22*fleck - .38*pore) *
      mix(vec3(1.), vec3(.54,.33,.22), min(1.,rim + detail.y));
    relief += .021*(fleck - 1.57*pore) + .045*toast;
  } else if (abs(finish-4.) < .4 || finish > 6.5) {
    // From far away a crystal is smaller than a pixel. Its average keeps the village from flickering.
    float sugar = mix(hash(floor(cm.xy*9.)+floor(cm.z*9.)*vec2(7.,13.)), .5, smoothstep(.09,.2,pixel));
    float glint = smoothstep(.88,.98,sugar);
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(1.),.21*glint);
    totalEmissiveRadiance += vec3(.59*glint*glint);
    relief += .032*sugar;
  } else if (abs(finish-5.) < .4) {
    relief += .012*crumbs(cm*5.);
  } else {
    if (detail.x >= 0.) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.,.93,.81), smoothstep(.41,.46,fract(detail.x)));
    if (abs(finish-6.) < .4) metalnessFactor = .48;
    if (opacity < 1.) diffuseColor.a = min(.92, .33 + .38*recipe.z + .32*rim);
    // Broad window reflection on the wet skin, above the fire's smaller pin light.
    vec3 reflected = reflect(-view, normal);
    float glint = max(0., dot(reflected, normalize(vec3(.68,.5,.57))));
    totalEmissiveRadiance += rim * vec3(.21,.16,.13) + vec3(.41,.48,.60)*pow(glint, 20./recipe.x);
    relief += .012*crumbs(cm*2.);
  }
  // Convert height differences to slopes in the tangent plane, including on cutout sides.
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 a = cross(dy,normal), b = cross(normal,dx);
  float det = dot(dx,a);
  vec3 grad = (dFdx(relief)*a + dFdy(relief)*b) * sign(det) / max(abs(det),.00001);
  normal = normalize(normal - grad / (1. + length(grad)));
  roughnessFactor = recipe.x;
  totalEmissiveRadiance += diffuseColor.rgb * recipe.z;
`

export function pastry(glass: boolean) {
  const material = new T.MeshStandardMaterial({
    clippingPlanes: [new T.Plane(new T.Vector3(0, 1, 0), 0)], clipShadows: true,
    vertexColors: true, transparent: glass, opacity: glass ? .74 : 1, depthWrite: !glass,
  })
  material.onBeforeCompile = shader => {
    shader.vertexShader = fields + `
      attribute vec3 localCm, localAxis;
      attribute vec4 surface;
      attribute vec2 accent;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      elevation = position.y;
      cm = localCm;
      axis = localAxis;
      recipe = surface;
      detail = accent;
    `)
    shader.fragmentShader = fields + press + shader.fragmentShader.replace('#include <normal_fragment_maps>', glaze)
  }
  return material
}
