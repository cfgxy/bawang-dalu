import type { StrategicSeason } from './strategicMap.js';

const width = 540;
const height = 338;
const seed = 231197102;
const coast = [[0, .858], [.065, .902], [.11, .983], [.165, .954], [.244, .865], [.327, .985], [.46, .951], [.6, .974], [.765, .942], [.855, .926], [.906, .866], [1, .739]] as const;
const ranges = [
  [[.62,.055],[.72,.075],[.81,.09],[.89,.04]], [[.46,.09],[.47,.17],[.435,.28],[.405,.34]],
  [[.04,.373],[.13,.405],[.245,.397],[.337,.416],[.40,.437]], [[.29,.684],[.33,.739],[.36,.788],[.35,.866]],
  [[.35,.94],[.47,.918],[.60,.926],[.686,.91],[.75,.88]], [[.725,.79],[.79,.765],[.843,.798],[.877,.831]],
] as const;
const rivers = [
  [[.006,.299],[.12,.28],[.26,.321],[.308,.281],[.295,.18],[.32,.135],[.367,.154],[.365,.275],[.405,.325],[.484,.33],[.561,.31],[.642,.26],[.72,.23],[.81,.235],[.891,.247]],
  [[0,.795],[.089,.824],[.156,.853],[.245,.876],[.306,.849],[.38,.808],[.454,.765],[.532,.77],[.583,.754],[.64,.708],[.708,.699],[.774,.651],[.834,.597],[.897,.558],[.973,.559]],
  [[.145,.453],[.213,.457],[.273,.481],[.326,.548],[.392,.586],[.437,.617],[.477,.685],[.513,.754],[.532,.77]],
  [[.516,.506],[.573,.528],[.641,.565],[.713,.551],[.785,.503],[.856,.479],[.955,.48]],
  [[.545,.979],[.57,.938],[.587,.884],[.614,.846],[.599,.795],[.583,.754]],
  [[.035,.353],[.114,.338],[.198,.325],[.258,.339],[.292,.334],[.324,.295]],
] as const;
const palettes: Record<StrategicSeason, number[][]> = {
  spring: [[121,143,72],[81,120,65],[58,96,59],[131,130,97],[188,195,176],[80,151,144],[32,76,83]],
  summer: [[95,140,59],[54,120,63],[40,87,62],[108,118,87],[167,185,158],[71,156,144],[29,82,90]],
  autumn: [[153,145,66],[137,111,60],[90,103,57],[145,116,82],[185,175,145],[100,157,144],[45,81,91]],
  winter: [[143,151,123],[122,138,119],[83,112,107],[148,154,150],[209,219,211],[117,160,155],[52,92,105]],
};
const regions = [[.566,.104,.25,.18,[164,157,111]],[.525,.402,.24,.20,[176,162,102]],[.775,.458,.21,.22,[141,166,104]],[.386,.692,.23,.21,[81,141,104]],[.166,.812,.26,.24,[130,155,85]],[.793,.899,.24,.27,[83,152,123]]] as const;
type Relief = { z: Float32Array; moist: Float32Array; shore: Float32Array; light: Float32Array; valley: Float32Array };
let relief: Relief | undefined;
const cache = new Map<StrategicSeason, HTMLCanvasElement>();
export let firstFrameTerrainMs = 0;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x-a)/(b-a)); return t*t*(3-2*t); };
const lerp = (a: number, b: number, t: number) => a+(b-a)*t;
function hash(x: number, y: number) { let n = Math.imul(x,374761393)^Math.imul(y,668265263)^seed; n=Math.imul(n^(n>>>13),1274126177); return ((n^(n>>>16))>>>0)/4294967295; }
function noise(x: number, y: number) { const ix=Math.floor(x),iy=Math.floor(y),u=smooth(0,1,x-ix),v=smooth(0,1,y-iy); return lerp(lerp(hash(ix,iy),hash(ix+1,iy),u),lerp(hash(ix,iy+1),hash(ix+1,iy+1),u),v); }
function lineDistance(x: number,y: number,points: readonly (readonly number[])[]) { let best=Infinity; for(let i=1;i<points.length;i++){const [ax,ay]=points[i-1]!,[bx,by]=points[i]!;const dx=bx!-ax!,dy=(by!-ay!)*height/width,px=x-ax!,py=y*height/width-ay!*height/width,t=clamp((px*dx+py*dy)/(dx*dx+dy*dy||1));best=Math.min(best,(px-t*dx)**2+(py-t*dy)**2);}return best; }
function coastAt(y:number) { let i=1;while(i<coast.length-1&&coast[i]![0]<y)i++;const [a,b]=coast[i-1]!,[c,d]=coast[i]!;return lerp(b,d,smooth(a,c,y)); }
function makeRelief(): Relief {
  const n=width*height,z=new Float32Array(n),moist=new Float32Array(n),shore=new Float32Array(n),light=new Float32Array(n),valley=new Float32Array(n);
  const octaves = [[5.2,.16],[12.7,.095],[29.1,.047],[63,.025],[141,.013]] as const;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*width+x,u=x/(width-1),v=y/(height-1);shore[i]=coastAt(v)-u+(noise(x*85/width,y*54/height)-.5)*.009;if(shore[i]<0)continue;let ridge=0;for(const r of ranges){const d=lineDistance(u,v,r);ridge+=.35*Math.exp(-d/.0012);}let ravine=0;for(const r of rivers)ravine=Math.max(ravine,Math.exp(-lineDistance(u,v,r)/.000025));let elev=.09+.18*(1-u)**2;for(const [f,a] of octaves)elev+=(noise(u*f+13,v*f*.625+6)-.5)*a*(1+ridge*.72);z[i]=Math.max(.12,(elev+ridge*.69)*(1-.14*ravine));moist[i]=clamp(.13+.51*v+noise(u*5+54,v*5+48)*.34+.16*ravine);valley[i]=ravine;}
  const az=315*Math.PI/180,alt=38*Math.PI/180,lx=Math.sin(az)*Math.cos(alt),ly=-Math.cos(az)*Math.cos(alt),lz=Math.sin(alt);
  for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){const i=y*width+x;if(shore[i]!<0)continue;const dx=(z[i+1]!-z[i-1]!)*18,dy=(z[i+width]!-z[i-width]!)*18;const sun=clamp((-dx*lx-dy*ly+lz)/Math.hypot(dx,dy,1));let occ=0;for(let s=2;s<=8;s+=2){const xx=x+Math.round(Math.sin(az)*s),yy=y-Math.round(Math.cos(az)*s);if(xx<0||xx>=width||yy<0||yy>=height)break;occ=Math.max(occ,smooth(0,.07,z[yy*width+xx]!-z[i]!-s*Math.tan(alt)/36));}light[i]=.68+sun*.77-occ*.38;}
  return {z,moist,shore,light,valley};
}
export function getV3Terrain(season: StrategicSeason): HTMLCanvasElement {
  const firstFrame=cache.size===0, start=performance.now();
  if(firstFrame)performance.mark('v3-terrain-first-frame-start');
  const hit=cache.get(season);if(hit)return hit;
  const data=relief??=makeRelief(),canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas 2D is unavailable');const image=ctx.createImageData(width,height),palette=palettes[season];
  for(let i=0;i<width*height;i++){let rgb:number[];if(data.shore[i]!<0){const t=smooth(0,.043,-data.shore[i]!);rgb=palette[5]!.map((v,k)=>lerp(v,palette[6]![k]!,t));}else{const h=data.z[i]!,m=data.moist[i]!;const mix=(a:readonly number[],b:readonly number[],t:number)=>a.map((v,k)=>lerp(v,b[k]!,t));rgb=mix(palette[0]!,palette[1]!,smooth(.27,.76,m));rgb=mix(rgb,palette[2]!,smooth(.22,.48,h)*(.55+.32*m));rgb=mix(rgb,palette[3]!,smooth(.4,.72,h));rgb=mix(rgb,palette[4]!,smooth(season==='winter'?.37:.65,season==='winter'?.67:.86,h));rgb=mix(rgb,palette[1]!,data.valley[i]!*.21);const x=i%width,y=(i/width)|0;for(const [cx,cy,rx,ry,tint] of regions){const d=((x/(width-1)-cx)/rx)**2+((y/(height-1)-cy)/ry)**2;if(d<1)rgb=mix(rgb,tint,(1-smooth(0,1,d))*.22);}const shade=data.light[i]||.99;rgb=rgb.map((v,k)=>v*shade+(1-shade)*(k===2?17:k===1?12:6));}const j=i*4;image.data[j]=rgb[0]!;image.data[j+1]=rgb[1]!;image.data[j+2]=rgb[2]!;image.data[j+3]=255;}
  ctx.putImageData(image,0,0);cache.set(season,canvas);if(firstFrame){firstFrameTerrainMs=performance.now()-start;performance.mark('v3-terrain-first-frame-ready');performance.measure('v3-terrain-first-frame','v3-terrain-first-frame-start','v3-terrain-first-frame-ready');}return canvas;
}
