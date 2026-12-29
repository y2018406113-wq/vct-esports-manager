// 瞬态反馈。所有声源共用可淡出的总线，用户手势前不创建音频上下文。
type Cue='tear'|'hit'|'drop'|'peak'|'prism'|'lock'|'fusion'|'bond'|'spotlight'
let ctx:AudioContext|undefined
let bus:GainNode|undefined
export function unlock(){
  const Context=window.AudioContext || (window as typeof window & {webkitAudioContext?:typeof AudioContext}).webkitAudioContext
  if(!Context)return
  try{
    if(!ctx)ctx=new Context()
    if(ctx.state!=='running')void ctx.resume().catch(()=>{})
  }catch{ /* 音频不可用时不影响开包。 */ }
}
export function silence(){
  if(!ctx || !bus)return
  const t=ctx.currentTime
  bus.gain.setTargetAtTime(0,t,.005)
  const old=bus
  window.setTimeout(()=>old.disconnect(),50)
  bus=undefined
}
export function play(cue:Cue){
  const ac=ctx
  if(!ac)return
  silence()
  const master=ac.createGain()
  bus=master
  master.gain.value=.34
  master.connect(ac.destination)
  const t=ac.currentTime
  function pulse(from:number,to:number,duration:number,volume:number,shape:OscillatorType='sine',delay=0){
    const osc=ac!.createOscillator(),gain=ac!.createGain(),start=t+delay
    osc.type=shape
    osc.frequency.setValueAtTime(from,start)
    osc.frequency.exponentialRampToValueAtTime(to,start+duration)
    gain.gain.setValueAtTime(.0001,start)
    gain.gain.linearRampToValueAtTime(volume,start+(to>from?duration*.8:.007))
    gain.gain.exponentialRampToValueAtTime(.0001,start+duration)
    osc.connect(gain).connect(master)
    osc.start(start)
    osc.stop(start+duration)
  }
  if(cue==='spotlight'){
    pulse(225,60,.28,.58)
    pulse(1750,710,.18,.18,'triangle')
  }else if(cue==='tear'){
    pulse(95,930,.72,.52,'triangle')
    for(let i=0;i<14;i++)pulse(800+i*155,240,.046,.12,'sawtooth',i*.021)
  }else if(cue==='prism'){
    // Walkout 4.0 幻彩永恒专属三音阶全息和弦
    pulse(110,26,2.3,.98,'sine',0)
    pulse(220,880,.85,.30,'sawtooth',.03)
    const chords=[[523.25,659.25,783.99,1046.5],[587.33,739.99,880,1174.66],[659.25,830.61,987.77,1318.51]]
    chords.forEach((notes,step)=>{
      notes.forEach((f,idx)=>{
        pulse(f,f*1.008,.75,.16/(idx*.35+1),'triangle',.12+step*.26+idx*.03)
        pulse(f*2,f*1.99,.55,.08/(idx*.4+1),'sine',.16+step*.26+idx*.035)
      })
    })
  }else if(cue==='peak'){
    pulse(140,28,1.9,.98)
    pulse(220,880,.75,.34,'sawtooth',.04)
    for(let i=0;i<7;i++){
      pulse(1174.66+i*180,1046.5+i*120,.65,.22/(i+1),'triangle',.07*i)
      pulse(2637+i*240,2093,.55,.13/(i+1),'sine',.09*i)
    }
  }else if(cue==='drop'){
    pulse(176,34,1.4,.94)
    for(let i=0;i<5;i++){
      pulse(1477,1363,.53,.18/(i+1),'triangle',.084*i)
      pulse(3470,3220,.45,.11/(i+1),'sine',.095*i)
    }
  }else if(cue==='lock' || cue==='hit'){
    pulse(430,65,cue==='lock' ? 0.085 : 0.34,.62,'triangle')
    pulse(2750,780,.08,.18,'square',.036)
  }else{
    // 分别用于融合与羁绊的单次和弦提示，无旋律或进行。
    const tones=cue==='bond'?[440,554.37,659.25]:[329.63,392,493.88]
    tones.forEach(f=>pulse(f,f,.82,.26,'triangle'))
  }
}
