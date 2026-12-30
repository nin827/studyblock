const num = (id,label,ask,answer,hint) => ({id,label,ask,answer,hint,answerType:"number",fuzzyNumber:0});
const choice = (rng,id,label,ask,answer,choices,hint) =>
  ({id,label,ask,answer,choices:rng.shuffle(choices),hint,answerType:"choice"});

import { releaseCase, verifyCase } from '../../js/lib/cases.js';

export function generate({rng,subtopic,difficulty}) {
  if (subtopic.startsWith('case-')) return releaseCase(subtopic, rng);
  const count = {medium:2,hard:3,expert:4,"expert-plus":4}[difficulty];
  const top = difficulty==="expert-plus";
  if (subtopic==="limits") {
    const lo=rng.int(2,50), hi=lo+rng.int(10,150), lower=rng.next()<0.5;
    const boundary=lower?lo:hi;
    const prompt = (top ? "A new release adds an exclusion policy after the original validation step. Review both rules separately. " : "") + "A form accepts whole quantities from "+lo+" through "+hi+" inclusive. The implementation uses "+
      (lower?"strictly greater than "+lo+" and at most "+hi:"at least "+lo+" and strictly less than "+hi)+
      ".";
    const parts=[
      num("edge","Rejected input","Which valid value does the implementation reject?",boundary,"Compare equality on each edge."),
      num("size","Valid inputs","How many different whole quantities should pass?",hi-lo+1,"Count both endpoints."),
      num("outside","Negative test","What is the nearest invalid integer outside the faulty edge?",lower?lo-1:hi+1,"Step away from the accepted range."),
      choice(rng,"fix","Repair","Which comparison replaces the faulty check?",lower?"At least":"At most",
        ["At least","At most","Less than","Greater than"],"Keep equality at the faulty edge.")
    ];
    if (top) {
      const step=rng.int(3,8);
      parts[3]=num("blocked","Extra policy","A new policy now also blocks multiples of "+step+". How many originally valid values does this remove?",Math.floor(hi/step)-Math.floor((lo-1)/step),"Subtract the multiples below the range.");
      return make(prompt,parts,{lo,hi,lower,step},["The strict comparison excludes "+boundary+".","Count both ends to get "+(hi-lo+1)+".","Step one unit outside that edge.","Count multiples up to "+hi+" and subtract those below "+lo+"."]);
    }
    return make(prompt,parts.slice(0,count),{lo,hi,lower},["The strict comparison excludes "+boundary+".","Count both ends to get "+(hi-lo+1)+".","Step one unit outside that edge.","Include equality without reversing direction."]);
  }
  const total=rng.int(50,180), skipped=rng.int(1,12), failed=rng.int(2,15), fixed=rng.int(1,failed);
  const remaining=failed-fixed, budget=rng.int(0,6), repeats=rng.int(2,10);
  const subject = {release:"Release candidate",coverage:"Feature coverage",retest:"Regression suite"}[subtopic];
  const prompt="**"+subject+"** · Of "+total+" planned checks, "+skipped+" were skipped and "+failed+" failed. All other checks passed."+
    (count>=3?" After repairs, "+fixed+" failed checks now pass. No other result changes.":"")+
    (top?" The log also contains "+repeats+" extra runs of already passing checks. Count each check only once.":"")+
    (count===4?" Ship only if at most "+budget+" failures remain"+(top?" and at least "+(total-6)+" distinct checks ran":"")+".":"");
  const parts=[
    num("ran","Executed","How many distinct checks ran?",total-skipped,"Exclude skipped checks."),
    num("passed","First pass","How many passed before repairs?",total-skipped-failed,"Remove initial failures from the executed checks."),
    num("left","After repair","How many failures remain?",remaining,"Only repaired failures change."),
    choice(rng,"ship","Release gate","Can this version ship?",remaining<=budget && (!top || skipped<=6)?"Ship":"Hold",["Ship","Hold"],"Check every condition.")
  ];
  if (subtopic==="coverage") parts[1]=num("gap","Coverage","How many runs would be needed to cover every skipped check and rerun each initial failure once?",skipped+failed,"Count untested checks and initial failures separately.");
  if (subtopic==="retest" && count>=3) parts[2]=num("after","Updated result","How many distinct checks now pass?",total-skipped-remaining,"Add successful repairs to the original passes.");
  return make(prompt,parts.slice(0,count),{total,skipped,failed,fixed,budget,top},[
    "Subtract skipped checks from the plan.",subtopic==="coverage"?"Add skipped checks and initial failures to plan one run per outstanding check.":"Subtract original failures from executed checks.",
    "Move "+fixed+" checks from failed to passed. "+remaining+" failures remain.",
    "Compare "+remaining+" to the limit of "+budget+(top?" and "+(total-skipped)+" executed to the minimum of "+(total-6):"")+"."]);
}
function make(prompt,parts,params,steps) {
  return {prompt,parts,answerType:"multi",params,hints:[parts[0].hint],
    explanation:parts.map((p,i)=>(i+1)+". "+steps[i]+" **"+p.answer+"**").join("\n")};
}
export function verify(q,answer) {
  if (q.params?.kind === 'release') return verifyCase(q,answer);
  const {lo,hi,lower,step,total,skipped,failed,fixed,budget,top}=q.params;
  const valid=lo?Array.from({length:hi-lo+1},(_,i)=>lo+i):[];
  const passed=total-failed-skipped;
  const truth={edge:lower?lo:hi,size:valid.length,outside:lower?lo-1:hi+1,fix:lower?"At least":"At most",
    blocked:valid.filter(x=>x%step===0).length,ran:passed+failed,passed,gap:total-passed,after:passed+fixed,left:failed-fixed,
    ship:failed>budget+fixed || (top && skipped>6)?"Hold":"Ship"};
  return q.parts.every(p=>String(answer[p.id])===String(truth[p.id]));
}
