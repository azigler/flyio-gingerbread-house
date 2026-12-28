import * as T from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
const rad=Math.PI/180
const MAT={gingerbread:['#a8622f',.88],'dark gingerbread':['#6e3a1c',.9],shortbread:['#dcb67a',.9],wafer:['#d9a45f',.85],chocolate:['#4a2413',.42],'white chocolate':['#f3e3c3',.5],icing:['#fdf6ec',.45],candy:['#d42a35',.12],'candy glass':['#ffb845',.05],gumdrop:['#d8334a',.55],marshmallow:['#fff4ee',.95],licorice:['#1f1720',.35],caramel:['#c67a24',.25],'gold leaf':['#e2b13c',.28],'sugar snow':['#ffffff',.9]}
function noise(){const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');const d=x.createImageData(256,256);for(let i=0;i<d.data.length;i+=4){const v=150+Math.random()*90;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255}x.putImageData(d,0,0);const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(2,2);return t}
const bump=noise()
function pattern(kind){const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,256,256);x.strokeStyle='#555';x.lineWidth=7;
 if(kind==='bricks'||kind==='stones')for(let r=0;r<8;r++)for(let k=-1;k<5;k++)x.strokeRect(k*64+(r%2)*32,r*32,64,32)
 else if(kind==='shingles'||kind==='scales')for(let r=0;r<8;r++)for(let k=-1;k<9;k++){x.beginPath();x.arc(k*32+(r%2)*16,r*32,17,0,Math.PI);x.stroke()}
 else if(kind==='planks')for(let r=0;r<8;r++)x.strokeRect(-4,r*32,264,32)
 else if(kind==='waffle')for(let r=0;r<8;r++)for(let k=0;k<8;k++)x.strokeRect(k*32,r*32,32,32)
 const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;return t}
const cache=new Map()
function material(p){const k=[p.of,p.color,p.glow,p.pattern].join('|');if(cache.has(k))return cache.get(k)
 let of=String(p.of||'gingerbread').toLowerCase();let hue
 if(!MAT[of]){const m=Object.keys(MAT).sort((a,b)=>b.length-a.length).find(n=>of.includes(n));if(m){hue=of.replace(m,'').trim();of=m}else of='gingerbread'}
 const [base,rough]=MAT[of];const col=new T.Color(base);const word=p.color||hue;if(word){try{const c=new T.Color();c.setStyle(word);if(/^#|^[a-z]+$/i.test(word))col.copy(c)}catch{}}
 const glass=of==='candy glass';const m=new T.MeshPhysicalMaterial({color:col,roughness:rough,clearcoat:['candy','caramel','chocolate'].includes(of)?.6:0,metalness:of==='gold leaf'?.55:0,transparent:glass,opacity:glass?.72:1,sheen:of==='gumdrop'?1:0})
 if(rough>.5){m.bumpMap=bump;m.bumpScale=of.includes('ginger')||of==='shortbread'?1.1:.35}
 if(p.pattern){const t=pattern(p.pattern);m.map=t;m.bumpMap=t;m.bumpScale=2}
 const g=glass?Math.max(+p.glow||0,.35):+p.glow||0;if(g){m.emissive.copy(col);m.emissiveIntensity=g*1.1}
 cache.set(k,m);return m}
const v2=a=>new T.Vector2(+a[0]||0,+a[1]||0),v3=a=>new T.Vector3(+a[0]||0,+a[1]||0,+a[2]||0)
function size(p){let s=p.size;if(typeof s==='number')s=[s,s,s];if(!Array.isArray(s))s=SWEET[p.shape]||[4,4,4];return[Math.abs(+s[0])||1,Math.abs(+s[1])||1,Math.abs(+(s[2]??s[0]))||1]}
const SWEET={gumdrop:[2,2,2],'candy cane':[3,6,1],peppermint:[2.5,2.5,.8],marshmallow:[3,3,3],pretzel:[4,4,1],lollipop:[3,8,1],star:[3,3,.8],'cinnamon stick':[1,8,1],'chocolate button':[1.5,.6,1.5],'sugar pearl':[.8,.8,.8],snowman:[4,7,4],'ginger person':[4,6,1],'pine tree':[5,9,5],window:[3,4,.6],door:[4,7,.8]}
function lathe(pr,n=40){return new T.LatheGeometry(pr.map(([r,h])=>new T.Vector2(Math.max(+r,0.001),+h)),n)}
function flat(o,p){const pts=o.map(v2);let s;if(p.smooth){const c=new T.CatmullRomCurve3([...pts].map(q=>new T.Vector3(q.x,q.y,0)),true,'centripetal');s=new T.Shape(c.getPoints(pts.length*8).map(q=>new T.Vector2(q.x,q.y)))}else s=new T.Shape(pts)
 for(const h of p.holes||[])if(h.length>2)s.holes.push(new T.Path(h.map(v2)));const t=Math.max(+p.thick||1,.2),b=Math.min(.12,t/4);const g=new T.ExtrudeGeometry(s,{depth:t-2*b,bevelEnabled:true,bevelSize:b,bevelThickness:b,bevelSegments:2,curveSegments:16});g.translate(0,0,-t/2+b);return g}
const foot=g=>{g.computeBoundingBox();return g.translate(0,-g.boundingBox.min.y,0)}
const unit=g=>{g.computeBoundingBox();const b=g.boundingBox,s=new T.Vector3();b.getSize(s);g.translate(-(b.min.x+b.max.x)/2,-b.min.y,-(b.min.z+b.max.z)/2);return g.scale(1/s.x,1/s.y,1/s.z)}
function body(p){const k=p.shape,[w,h,d]=size(p),fit=g=>unit(g).scale(w,h,d)
 switch(k){
 case'box':return p.round?fit(flat([[-w/2,0],[w/2,0],[w/2,h],[-w/2,h]],{thick:d})):fit(new T.BoxGeometry(1,1,1,1,1,1))
 case'cylinder':case'prism':return new T.CylinderGeometry(Math.max(p.top??1,.001)/2,.5,1,p.sides||40).rotateY(p.sides?Math.PI/p.sides:0).translate(0,.5,0).scale(w,h,d)
 case'cone':return new T.ConeGeometry(.5,1,p.sides||40).translate(0,.5,0).scale(w,h,d)
 case'pyramid':return new T.ConeGeometry(Math.SQRT1_2,1,p.sides||4).rotateY(Math.PI/4).translate(0,.5,0).scale(w,h,d)
 case'wedge':{const s=new T.Shape([new T.Vector2(-.5,0),new T.Vector2(.5,0),new T.Vector2(0,1)]);return new T.ExtrudeGeometry(s,{depth:1,bevelEnabled:false}).translate(0,0,-.5).scale(w,h,d)}
 case'ball':case'sugar pearl':return new T.SphereGeometry(.5,32,20).translate(0,.5,0).scale(w,h,d)
 case'dome':return new T.SphereGeometry(.5,40,16,0,Math.PI*2,0,Math.PI/2).scale(w,2*h,d)
 case'onion':return lathe([[.36,0],[.46,.1],[.5,.25],[.47,.4],[.36,.54],[.2,.67],[.09,.78],[.035,.9],[.001,1]].map(a=>a)).scale(w,h,d)
 case'ring':{const t=Math.min(h,w/2.2)/2;return new T.TorusGeometry(w/2-t,t,14,48).rotateX(Math.PI/2).translate(0,t,0).scale(1,1,d/w)}
 case'lathe':return Array.isArray(p.profile)&&p.profile.length>1?lathe(p.profile):null
 case'cutout':return Array.isArray(p.outline)&&p.outline.length>2?flat(p.outline,p):null
 case'tube':{if(!Array.isArray(p.path)||p.path.length<2)return null;const c=new T.CatmullRomCurve3(p.path.map(v3),!!p.closed,'centripetal'),n=Math.min(200,p.path.length*12),r=(+p.thick||1)/2,g=new T.TubeGeometry(c,n,r,12,!!p.closed);if(p.end!=null){const q=g.attributes.position,e=Math.max(+p.end/(+p.thick||1),.02),a=new T.Vector3();for(let i=0;i<=n;i++){const o=c.getPointAt(Math.min(i/n,1));for(let j=0;j<=12;j++){const x=i*13+j;a.fromBufferAttribute(q,x).sub(o).multiplyScalar(1+(e-1)*i/n).add(o);q.setXYZ(x,a.x,a.y,a.z)}}g.computeVertexNormals()}return g}
 case'arch':{const t=+p.thick||w/5,i=w/2-t,s=h-Math.max(h-w/2,h*.45);const y=h-w/2>0?h-w/2:h*.4,out=[[-w/2,0],[-w/2,y]],inn=[];for(let a=180;a>=0;a-=12)out.push([Math.cos(a*rad)*w/2,y+Math.sin(a*rad)*(h-y)]);out.push([w/2,0],[i,0]);for(let a=0;a<=180;a+=12)out.push([Math.cos(a*rad)*i,y+Math.sin(a*rad)*(h-y-t)]);out.push([-i,0]);return flat(out,{thick:d})}
 case'gumdrop':return lathe([[.001,0],[.46,0],[.5,.08],[.47,.4],[.38,.7],[.22,.92],[.001,1]]).scale(w,h,d)
 case'marshmallow':return lathe([[.001,0],[.42,0],[.5,.12],[.5,.88],[.42,1],[.001,1]]).scale(w,h,d)
 case'peppermint':case'chocolate button':return k==='peppermint'?new T.CylinderGeometry(.5,.5,1,32).rotateX(Math.PI/2).translate(0,.5,0).scale(w,h,d):new T.CylinderGeometry(.42,.5,1,28).translate(0,.5,0).scale(w,h,d)
 case'candy cane':{const c=new T.CatmullRomCurve3([[0,0,0],[0,.6,0],[.02,.82,0],[.25,1,0],[.5,.85,0],[.5,.68,0]].map(v3));return fit(new T.TubeGeometry(c,40,.09,10))}
 case'cinnamon stick':return new T.CylinderGeometry(.5,.5,1,14).translate(0,.5,0).scale(w,h,d)
 case'star':{const o=[];for(let i=0;i<10;i++){const r=i%2?.22:.5,a=(90+i*36)*rad;o.push([Math.cos(a)*r,Math.sin(a)*r])}return fit(flat(o,{thick:.3}))}
 case'window':case'door':return fit(flat([[-.5,0],[.5,0],[.5,.7],[.36,.9],[0,1],[-.36,.9],[-.5,.7]],{thick:.3}))
 case'ginger person':return fit(flat([[-.18,0],[-.34,.05],[-.2,.42],[-.5,.5],[-.46,.62],[-.16,.62],[-.24,.82],[0,1],[.24,.82],[.16,.62],[.46,.62],[.5,.5],[.2,.42],[.34,.05],[.18,0],[0,.24]],{thick:.2,smooth:true}))
 case'pretzel':{const c=new T.CatmullRomCurve3([[-.1,.1,0],[.3,.5,.05],[.42,.85,0],[.15,.95,0],[0,.6,0],[-.15,.95,0],[-.42,.85,0],[-.3,.5,-.05],[.1,.1,0]].map(v3));return fit(new T.TubeGeometry(c,60,.07,8))}
 }return null}
const DEF={gumdrop:'gumdrop','candy cane':'candy',peppermint:'candy',marshmallow:'marshmallow',pretzel:'caramel',star:'gold leaf','cinnamon stick':'gingerbread','chocolate button':'chocolate','sugar pearl':'icing',window:'candy glass',door:'chocolate','ginger person':'gingerbread'}
function many(m){if(!m||typeof m!=='object')return[[0,0,0,0,1]];const out=[],n=(x,d=8)=>Math.min(200,Math.max(1,Math.round(+x||d)))
 if(m.ring){const c=n(m.ring),r=m.radius==null?10:+m.radius,arc=+m.arc||360,f=+m.from||0;for(let i=0;i<c;i++){const a=f+arc*i/(arc>=360?c:Math.max(c-1,1));out.push([Math.sin(a*rad)*r,0,Math.cos(a*rad)*r,a,1])}}
 else if(m.grid){const g=m.grid.map(x=>n(x,1)),s=m.step||[4,4,4];for(let y=0;y<(g[1]||1);y++)for(let z=0;z<(g[2]||1);z++)for(let x=0;x<g[0];x++)out.push([(x-(g[0]-1)/2)*s[0],y*(s[1]||0),(z-((g[2]||1)-1)/2)*(s[2]||0),0,1])}
 else if(m.along){const c=m.along.length>2?new T.CatmullRomCurve3(m.along.map(v3),false,'centripetal'):new T.LineCurve3(v3(m.along[0]),v3(m.along[1]));const k=n(m.count,10);for(let i=0;i<k;i++){const q=c.getPointAt(k>1?i/(k-1):0);out.push([q.x,q.y,q.z,0,1])}}
 else if(m.spiral){const c=n(m.spiral),r=m.radius==null?8:+m.radius,to=m.to??r;for(let i=0;i<c;i++){const u=i/Math.max(c-1,1),a=360*(+m.turns||1)*u;const q=r+(to-r)*u;out.push([Math.sin(a*rad)*q,(+m.rise||0)*u,Math.cos(a*rad)*q,a,1])}}
 else if(m.spots)for(const s of m.spots)out.push([s[0],s[1],s[2],s[3]||0,s[4]||1])
 else out.push([0,0,0,0,1])
 let q=1;for(const o of out){o[4]*=q;if(m.grow)q*=+m.grow;if(m.rock)o[3]+=(Math.random()-.5)*2*m.rock}
 return out}
function mirrors(m){const k=m?.mirror;return k==='x'?[[1,1],[-1,1]]:k==='z'?[[1,1],[1,-1]]:k==='xz'?[[1,1],[-1,1],[1,-1],[-1,-1]]:[[1,1]]}
// Some models write along and spots from at, others write the real places and repeat one of them in at.
// Real places: a point lies close to at, and closer to at than to the middle.
export function ownPlaces(p){const q=p.many?.spots||p.many?.along;if(!Array.isArray(q)||!Array.isArray(p.at)||!q.length)return false
 const V=a=>new T.Vector3(+a[0]||0,+a[1]||0,+a[2]||0),pts=q.map(V),far=(c)=>pts.length<2?pts[0].distanceTo(c):Math.min(...pts.slice(1).map((e,i)=>new T.Line3(pts[i],e).closestPointToPoint(c,true,new T.Vector3()).distanceTo(c)))
 const near=far(V(p.at)),mid=far(V([0,0,0])),wide=Math.max(...pts.map(a=>a.distanceTo(pts[0])))
 if(q.some(b=>[0,1,2].filter(i=>+p.at[i]&&Math.abs(b[i]-p.at[i])<.01).length>=2))return true
 return near<mid&&near<=Math.max(4.5,wide/3)}
export function read(text){const i=text.indexOf('---');return(i<0?text:text.slice(i+3)).split('\n').map(l=>l.trim().replace(/,$/,'')).filter(l=>l.startsWith('{')).flatMap(l=>{try{return[JSON.parse(l)]}catch{return[{bad:l}]}})}
export function build(lines,stats={}){const root=new T.Group(),own=new Map();stats.bad=0;stats.pieces=0
 function make(p){const holder=new T.Group()
  const at=ownPlaces(p)?v3([0,0,0]):v3(p.at||[0,0,0]);const turn=Array.isArray(p.turn)?p.turn:[0,+p.turn||0,0]
  function one(){if(p.use){const parts=own.get(p.use);if(!parts){stats.bad++;return null}const g=new T.Group();for(const q of parts){const m=make(q);if(m)g.add(m)}const s=p.scale??1;Array.isArray(s)?g.scale.set(...s):g.scale.setScalar(+s||1);return g}
   if(p.shape==='snowman'){const[w,h]=size(p),g=new T.Group();for(const[y,r]of[[0,.5],[.42,.38],[.74,.26]]){const b=new T.Mesh(new T.SphereGeometry(r*w,20,14).translate(0,y*h+r*w,0),material({of:'icing'}));g.add(b)}return g}
   if(p.shape==='pine tree'){const[w,h,d]=size(p),g=new T.Group();for(let i=0;i<4;i++)g.add(new T.Mesh(new T.ConeGeometry(.5*(1-i*.2),.42,24).translate(0,.2+i*.22,0).scale(w,h,d),material({of:'icing',color:p.color||'#2f7d3b'})));return g}
   if(p.shape==='lollipop'){const[w,h,d]=size(p),g=new T.Group();g.add(new T.Mesh(new T.CylinderGeometry(.06*w,.06*w,h*.7,10).translate(0,h*.35,0),material({of:'icing'})),new T.Mesh(new T.CylinderGeometry(w/2,w/2,Math.min(d,w/3),32).rotateX(Math.PI/2).translate(0,h-w/2,0),material({of:'candy',color:p.color})));return g}
   const g=body(p);if(!g){stats.bad++;return null}const m=new T.Mesh(g,material({...p,of:p.of||DEF[p.shape]}));m.castShadow=m.receiveShadow=true;const gr=new T.Group();gr.add(m)
   if(p.piped){const e=new T.EdgesGeometry(mergeVertices(g.clone().deleteAttribute('normal').deleteAttribute('uv')),35);const q=e.attributes.position;const n=Math.min(q.count/2,140);const inst=new T.InstancedMesh(new T.CylinderGeometry(.17,.17,1,6),material({of:'icing'}),n);const a=new T.Vector3(),b=new T.Vector3(),o=new T.Object3D();for(let i=0;i<n;i++){a.fromBufferAttribute(q,2*i);b.fromBufferAttribute(q,2*i+1);o.position.copy(a).add(b).multiplyScalar(.5);o.scale.set(1,a.distanceTo(b)+.15,1);o.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.sub(a).normalize());o.updateMatrix();inst.setMatrixAt(i,o.matrix)}gr.add(inst)}
   return gr}
  for(const[sx,sz]of mirrors(p.many))for(const[x,y,z,a,s]of many(p.many)){const m=one();if(!m)return null;stats.pieces++;const pivot=new T.Group();m.traverse(o=>{if(o.isMesh)o.castShadow=o.receiveShadow=true})
   const box=new T.Box3().setFromObject(m),mid=p.shape==='tube'||p.shape==='cutout'||p.shape==='lathe'||p.use?new T.Vector3():box.getCenter(new T.Vector3());
   m.position.sub(mid);pivot.add(m);pivot.scale.setScalar(s);pivot.rotation.set(turn[0]*rad,turn[1]*rad,turn[2]*rad,'YXZ');const outer=new T.Group();outer.add(pivot);pivot.position.set(mid.x*s,mid.y*s,mid.z*s);outer.rotation.y=a*rad;outer.position.set(at.x+x,at.y+y,at.z+z)
   if(sx<0||sz<0){const f=new T.Group();f.add(outer);f.scale.set(sx,1,sz);holder.add(f)}else holder.add(outer)}
  return holder}
 for(const p of lines){if(p.bad){stats.bad++;continue}if(p.make){(own.get(p.make)||own.set(p.make,[]).get(p.make)).push(p);continue}const m=make(p);if(m)root.add(m)}
 return root}
