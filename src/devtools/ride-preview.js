/** Rapier ride chambers (#448 Phase 0). Dev-only: no online rooms or shipped configuration are changed here. */
import * as THREE from 'three';
import {TUNING,TUNING_FIELDS,createTuning} from '../shared/tuning.js';
import {DISPLAY} from '../shared/display.js';
import {unitsOf} from '../shared/config-meta.js';
import {SimulationEngine} from '../simulation/engine.js';
import {initRides,setRideFeelOverride} from '../simulation/rides.js';
import {createRideChamberCourse} from '../courses/ride-chambers.js';
import {createGameRenderer,createGameView} from '../render/index.js';
import {createInputAdapter} from '../input/adapter.js';

if (!import.meta.env.DEV) throw new Error('Ride preview requires the development server');
const $=id=>document.getElementById(id),canvas=document.querySelector('canvas');
const keys=Object.keys(TUNING.rides);
// "More physical": real ball-on-track contact with little artificial drag, so the ball keeps far more speed through the ride.
const PHYSICAL={friction:0.8,restitution:0.3,rollingDrag:3,linearDamping:0.05,angularDamping:0.02};
const feel={...TUNING.rides};
const course=createRideChamberCourse();
const display=structuredClone(DISPLAY);
const renderer=createGameRenderer({THREE,canvas,display});
const view=createGameView({renderer});
let puttIndex=0,engine,player,accumulator=0,last=performance.now(),disposed=false,raf,ready=false,maxZ=0,rideNote='';
const status=text=>{$('status').textContent=text;};
function reset(){
  engine?.dispose();engine=new SimulationEngine(course,puttIndex,{hazardTime:0});player=engine.addPlayer('preview','Preview',0);
  accumulator=0;maxZ=0;rideNote='';input?.cancel();input?.setAimAngle(0);
}
// Each chamber is drawn on its own so the other chamber's tee and cup markers do not float over it.
const chamberView=index=>({...course,putts:[{...course.putts[index],index:0}]});
function selectPutt(index){puttIndex=index;view.setCourse(chamberView(index),0);reset();}
const ray=new THREE.Raycaster();
const input=createInputAdapter({canvas,camera:view.rig,display,aimSettings:{...TUNING.aim},
  pickGround(x,y){const r=canvas.getBoundingClientRect();ray.setFromCamera(new THREE.Vector2((x-r.left)/r.width*2-1,-(y-r.top)/r.height*2+1),renderer.camera);return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-5),new THREE.Vector3());},
  getState:()=>({active:ready,mode:player?.mode ?? 'play',moving:!!player?.moving,connected:true,transitioning:false}),
  dispatch:c=>{if(c.type==='shot')shoot(c.angle,c.power);else if(c.type==='cycle-camera')view.rig.cycleView();},
});
function shoot(angle,power){if(!ready||player.moving||player.mode!=='play')return;maxZ=0;rideNote='';engine.launch('preview',angle,power);}
const TEST_SHOTS=[[0,0.7,'soft'],[0,0.9,'firm'],[1,0.8,'measured'],[1,1,'full'],[2,0.35,'soft'],[2,0.55,'measured'],[2,0.8,'hard']];
for(const [p,power,name] of TEST_SHOTS){const b=document.createElement('button');b.type='button';b.textContent=`${['Loop','Pipe','Bank'][p]} ${name} (${Math.round(power*100)}%)`;b.onclick=()=>{if(puttIndex!==p){$('putt').value=String(p);selectPutt(p);}else reset();shoot(0,power);};$('shots').append(b);}
$('putt').onchange=()=>selectPutt(Number($('putt').value));$('reset').onclick=reset;$('camera').onclick=()=>view.rig.cycleView();

const rows=[];
for(const [path,min,max,description] of TUNING_FIELDS.filter(([p])=>p.startsWith('rides.'))){
  const key=path.split('.')[1],label=document.createElement('label'),output=document.createElement('output'),range=document.createElement('input'),note=document.createElement('small'),button=document.createElement('button');
  range.type='range';range.min=min;range.max=max;range.step=max<=2?0.01:max<=10?0.05:1;range.dataset.setting=path;
  note.textContent=`${unitsOf('tuning',path)} · ${min}–${max} · shipped ${TUNING.rides[key]}. ${description}`;
  button.textContent='Reset';button.type='button';
  const change=value=>{try{apply({...feel,[key]:value});status(`${key} = ${value}; ball reset.`);}catch(e){status(e.message);refresh();}};
  range.oninput=()=>change(Number(range.value));button.onclick=()=>change(TUNING.rides[key]);
  label.append(`${key} `,output,range,note,button);$('fields').append(label);rows.push({key,range,output});
}
function refresh(){for(const row of rows){row.range.value=feel[row.key];row.output.textContent=String(feel[row.key]);}}
/** Validates the whole ride block through createTuning before changing anything. */
function apply(rides){
  if(!rides||typeof rides!=='object'||Array.isArray(rides)||Object.keys(rides).some(k=>!keys.includes(k)))throw new Error(`Only ${keys.join(', ')} are editable ride settings`);
  const next=createTuning({rides}).rides;
  Object.assign(feel,next);
  const changed=keys.some(k=>feel[k]!==TUNING.rides[k]);
  setRideFeelOverride(changed?feel:null);refresh();reset();
}
$('today').onclick=()=>{apply({...TUNING.rides});status("Preset: today's roll (shipped defaults).");};
$('physical').onclick=()=>{apply(PHYSICAL);status('Preset: more physical (temporary override).');};
$('defaults').onclick=()=>{apply({...TUNING.rides});status('Restored shipped defaults and reset the ball.');};
$('export').onclick=()=>{const rides=Object.fromEntries(keys.filter(k=>feel[k]!==TUNING.rides[k]).map(k=>[k,feel[k]]));$('json').value=JSON.stringify({version:1,rides},null,2);status('Exported temporary overrides.');};
$('import').onclick=()=>{try{const v=JSON.parse($('json').value);if(v?.version!==1||Object.keys(v).some(k=>!['version','rides'].includes(k)))throw new Error('Expected version 1 ride overrides');apply({...TUNING.rides,...(v.rides??{})});status('Imported validated overrides and reset the ball.');}catch(e){status('Import rejected: '+e.message);}};
refresh();

selectPutt(0);
initRides().then(()=>{ready=true;$('readout').textContent='Pull to set power';}).catch(e=>{$('readout').textContent='Rapier failed to load: '+e.message;});
function frame(now){
  if(disposed)return;const dt=Math.min(0.05,(now-last)/1000);last=now;
  if(ready){accumulator+=dt;while(accumulator>=1/240){const r=engine.step();for(const e of r.events)if(e.hazardType==='ride')rideNote=e.action==='enter'?'on the ride':'left the ride';accumulator-=1/240;}}
  if(player.moving)maxZ=Math.max(maxZ,player.z);
  renderer.resize(canvas.parentElement.clientWidth);
  const guide=input.frameAim(now/1000);
  $('fill').style.width=(input.charge*100)+'%';
  if(ready){
    const speed=Math.hypot(player.vx,player.vy,player.vz ?? 0);
    $('readout').textContent=input.charging?`${(input.charge*100).toFixed(0)}% power`:player.mode==='sunk'?`Sunk! Peak height ${maxZ.toFixed(0)} units · Reset ball to go again`:player.moving?`${player.rideState?'Rapier':'Golf rules'} · ${speed.toFixed(0)} units/s · height ${player.z.toFixed(0)} · ${rideNote}`:`Pull to set power${maxZ?` · last peak height ${maxZ.toFixed(0)}`:''}`;
  }
  view.frame({now,dt,local:{...player,color:0},remotes:[],aim:guide,keys:input.keys});raf=requestAnimationFrame(frame);
}
raf=requestAnimationFrame(frame);
window.addEventListener('pagehide',()=>{disposed=true;cancelAnimationFrame(raf);setRideFeelOverride(null);input.dispose();engine.dispose();view.dispose();},{once:true});
