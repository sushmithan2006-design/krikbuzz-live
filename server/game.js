export const BAT=['A. Rao','K. Iyer','S. Khan','M. Das','R. Nair','V. Gill','H. Shah','J. Roy','P. Sen','D. Kaul','N. Jain'];
export const BOWL=['T. Bose','Y. Pillai','F. Ali','G. Mehta','L. Dutt'];
const fresh=()=>({runs:0,wkts:0,legal:0,s:0,n:1,next:2});
export const bucket=r=>r<=5?0:r<=10?1:2;
export const points=(pick,actual)=>pick===actual?10:Math.abs(pick-actual)===1?3:0;
export const ended=st=>st.legal>=120||st.wkts>=10||(!!st.target&&st.runs>=st.target);
export function bowl(prev,rand=Math.random){
  const newInn=!prev||ended(prev.state), innings=newInn?(prev?.innings??0)+1:prev.innings;
  const st={...(newInn?{...fresh(),target:innings%2===0?prev.state.runs+1:null}:prev.state)}, over=Math.floor(st.legal/6);
  const r=rand(); let runs=0,extra='',wicket=false;
  if(r<.04){extra='wd';runs=1}else if(r<.06){extra='nb';runs=1}else if(r<.11)wicket=true;
  else if(r<.13){extra=r<.12?'b':'lb';runs=1}
  else runs=[0,0,0,1,1,1,1,2,2,3,4,4,6][Math.floor(rand()*13)];
  const batter=BAT[st.s], bowler=BOWL[over%5];
  const legal=extra!=='wd'&&extra!=='nb';
  st.runs+=runs; if(legal)st.legal++;
  if(wicket){st.wkts++;st.s=st.next++}else if(legal&&runs%2)[st.s,st.n]=[st.n,st.s];
  const ball=!legal?st.legal%6+1:(st.legal-1)%6+1;
  if(legal&&st.legal%6===0)[st.s,st.n]=[st.n,st.s];
  return {type:'ball',seq:(prev?.seq??0)+1,innings,over:over+1,ball,batter,bowler,runs,extra,wicket,
    target:st.target,score:st.runs,wickets:st.wkts,overs:`${Math.floor(st.legal/6)}.${st.legal%6}`,
    runRate:st.legal?+(st.runs*6/st.legal).toFixed(2):0,state:st};
}
export const nextOver=b=>!b?{innings:1,over:1}:ended(b.state)||b.over>=20?{innings:b.innings+1,over:1}:{innings:b.innings,over:b.over+1};
export const template=b=>`${b.bowler} to ${b.batter}: ${b.wicket?'OUT! The batter has to go.':b.extra==='wd'?'wide down the side.':b.extra==='nb'?'no-ball!':b.extra==='b'?'a bye taken.':b.extra==='lb'?'a leg bye.':b.runs===6?'SIX, into the crowd!':b.runs===4?'FOUR, finds the rope.':b.runs?`${b.runs} taken.`:'no run.'}`;
export function stats(balls){
  const bat={},bwl={}; let fours=0,sixes=0;
  for(const b of balls){
    bat[b.batter]??=0; bwl[b.bowler]??=0;
    if(!b.extra){bat[b.batter]+=b.runs; if(b.runs===4)fours++; if(b.runs===6)sixes++}
    if(b.wicket)bwl[b.bowler]++;
  }
  const l=balls.at(-1), done=l?Math.floor(l.state.legal/6):0;
  const prev=done?balls.filter(b=>b.over===done).reduce((n,b)=>n+b.runs,0):null;
  return {bat,bwl,fours,sixes,prev,last:l};
}
export function summary(balls){
  const s=stats(balls), top=o=>Object.entries(o).sort((a,b)=>b[1]-a[1])[0], overs={};
  for(const b of balls)overs[b.over]=(overs[b.over]??0)+b.runs;
  const [bn,br]=top(s.bat), [wn,ww]=top(s.bwl), [on,or]=top(overs), l=s.last;
  return `Innings ${l.innings}: ${l.score}/${l.wickets} in ${l.overs} overs. Best batting: ${bn}, ${br} runs. Best bowling: ${wn}, ${ww} wickets. Turning point: over ${on}, ${or} runs.`;
}
export function answer(intent,s,player){
  const l=s.last; if(!l)return 'No balls have been bowled yet.';
  if(intent==='batting')return `${l.batter} faced the latest ball.`;
  if(intent==='bowling')return `${l.bowler} bowled the latest ball.`;
  if(intent==='previous_over')return s.prev===null?'No over has been completed this innings.':`The previous over went for ${s.prev} runs.`;
  const top=o=>{const m=Math.max(...Object.values(o));return [Object.keys(o).filter(k=>o[k]===m).join(' and '),m]};
  if(intent==='score')return `${l.score}/${l.wickets} after ${l.overs} overs (innings ${l.innings}).`;
  if(intent==='top_scorer'){const[n,v]=top(s.bat);return `Top scorer this innings: ${n}, ${v} runs.`}
  if(intent==='top_bowler'){const[n,v]=top(s.bwl);return v?`Most wickets this innings: ${n}, ${v}.`:'No wickets yet this innings.'}
  if(intent==='run_rate')return `The run rate is ${l.runRate}.`;
  if(intent==='boundaries')return `${s.fours} fours and ${s.sixes} sixes this innings.`;
  if(intent==='player'&&player in s.bat)return `${player} has ${s.bat[player]} runs this innings.`;
  if(intent==='player'&&player in s.bwl)return `${player} has ${s.bwl[player]} wickets this innings.`;
  return "I can't answer that from this innings' data. Try the score, top scorer, wickets, run rate or boundaries.";
}
export function scorecard(balls){
  const bat={},bwl={};
  for(const b of balls){
    const a=bat[b.batter]??={name:b.batter,runs:0,balls:0,fours:0,sixes:0,out:false};
    const w=bwl[b.bowler]??={name:b.bowler,legal:0,runs:0,wickets:0};
    if(b.extra!=='wd'&&b.extra!=='nb')w.legal++;
    if(b.extra!=='wd')a.balls++;
    if(b.extra!=='b'&&b.extra!=='lb')w.runs+=b.runs;
    if(!b.extra){a.runs+=b.runs; if(b.runs===4)a.fours++; if(b.runs===6)a.sixes++}
    if(b.wicket){a.out=true;w.wickets++}
  }
  return {batting:Object.values(bat),bowling:Object.values(bwl)};
}
