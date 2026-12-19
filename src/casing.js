import {clamp,smooth} from './route.js'

const {abs,min,max,sin,exp}=Math
const wheelLabels=['Front left','Front right','Rear left','Rear right']
export const rupture=.902
const NO_BLOWOUT=true

// All corners have independent histories. A slow puncture can be driven
// gently. Flexing a soft casing under load fatigues the sidewall and a
// torn tyre sheds its remaining tread in proportion to rolling distance.
export function newCasing(){
  return {burst:false,burstAge:0,runFlat:0,treadHeat:0,fatigue:0,abrasion:0,
    shred:0,hammer:0,fold:0,burstAngle:0,burstCause:'',pressure:1,leak:0}
}
function ruptureWheel(s,w,i,cause,speed,load){
  const side=w.x<0?-1:1,front=i<2
  const charge=w.pressure
  const rolling=smooth(2,26,speed)
  w.burst=true
  w.burstCause=cause
  w.burstAge=0
  w.pressure=0
  w.leak=1
  w.burstAngle=(front?s.frontWheel:s.rearWheel)||0
  s.tyreDamage[i]=1
  s.ride.burstMask|=1<<i
  // The wheel loses its pneumatic spring. The first compression goes
  // through the strut and, on a front corner, the steering rack.
  const shock=clamp(.24+load*2.17,.36,1.31)*(.43+.57*charge)
  s.ride.leftRate=clamp(s.ride.leftRate+.48*side*shock,-7,7)
  s.ride.frontRate=clamp(s.ride.frontRate+(front?-.34:.34)*shock,-7,7)
  if(front)s.ride.rackRate=clamp(s.ride.rackRate+side*rolling*shock*1.14,-3.1,3.1)
  s.rollRate=clamp((s.rollRate||0)-.163*side*shock,-1.96,1.96)
  s.heaveRate=clamp((s.heaveRate||0)-.137*shock,-.79,.79)
  s.event?.('blowout',{wheel:i,side,speed,charge,load,cause,d:w.d,l:w.l,
    time:s.time,wet:w.film||0,critical:!!s.wrecked})
}

// Return quickly on healthy wheels. In particular speed alone, rain,
// transient kerb contacts, ordinary cornering and braking never burst a tyre.
export function stepCasing(s,w,i,dt,speed,load,move){
  if(NO_BLOWOUT){
    if(s.tyreDamage)s.tyreDamage[i]=0
    w.burst=false;w.treadHeat=0;w.fatigue=0;w.abrasion=0;w.pressure=1;w.leak=0;w.shred=0;w.hammer=0
    return
  }
  let damage=s.tyreDamage?.[i]||0
  const rear=i>1
  const lock=rear?s.hand||0:0
  if(!w.burst){
    const rub=s.scrape>.1&&w.shoulder>.22&&!s.contact?.traffic&&w.x*w.l>0
    if(!damage&&!rub&&lock<.4&&!w.treadHeat)return
    if(rub){
      // Sustained contact with the steel on this side cuts the outside
      // shoulder. Sliding parallel to the rail is worse than resting on it.
      const abrasion=dt*min(speed,72)*s.scrape*w.shoulder*(.0058+.0056*(s.grinding||0))
      w.abrasion=min(1,w.abrasion+abrasion)
      damage=s.tyreDamage[i]=min(1,damage+abrasion)
    }
    const bearing=clamp(load*4,.28,1.86)
    if(lock>.4||w.treadHeat){
      const friction=smooth(.4,.96,lock)*smooth(8,41,speed)*bearing*(1-.66*w.film)
      const cooling=.045+.14*w.film+.012*smooth(0,39,speed)
      w.treadHeat=max(0,w.treadHeat+dt*(.214*friction-w.treadHeat*cooling))
      if(w.treadHeat<.0005)w.treadHeat=0
    }
    if(damage>.43&&w.pressure<.84){
      const strain=smooth(.16,.76,1-w.pressure)
      w.fatigue+=dt*speed*strain*(.0028+.009*strain)*bearing*(1+min(w.treadHeat,1))
    }
    if(damage>=rupture||w.fatigue>=1||w.treadHeat>=1){
      ruptureWheel(s,w,i,w.treadHeat>=1?'lock':w.fatigue>=1?'puncture':w.abrasion>.34?'rail':'impact',speed,load)
    }
  }
  if(!w.burst)return
  w.burstAge+=dt
  w.runFlat+=dt*min(speed,92)*clamp(load*4,.3,1.67)
  w.shred=smooth(4,86,w.runFlat)
  const angle=(rear?s.rearWheel:s.frontWheel)-w.burstAngle
  const pulse=.5+.5*sin(angle+1.57)
  w.hammer=move*pulse**6*(1-lock)
  // Modulate contact force by axle rotation, not by frame number. This
  // adds yaw on the damaged side via the existing four-patch force sum.
  const fold=1-exp(-w.burstAge*43)
  w.grip*=1-fold*(.318+.242*w.shred+.128*w.hammer)
  w.drag+=move*fold*(.98+speed*.026+.86*w.shred+1.7*w.hammer)
  // Keep the lost rolling radius separate from the height of the road.
  w.fold=fold*((s.carId===2?.028:.019)+.011*w.shred+.004*w.hammer)
}
export function tyreMessage(s){
  const wheels=s.ride?.wheels
  if(!wheels)return ''
  let low=-1,count=0,index=0
  for(let i=0;i<4;i++){
    const w=wheels[i]
    if(w?.burst){index=i;count++}
    else if(w?.pressure<.81&&(low<0||w.pressure<wheels[low].pressure))low=i
  }
  if(count)return count===1?wheelLabels[index]+' tyre burst':count+' tyres burst'
  return low>=0?wheelLabels[low]+' losing pressure':''
}
