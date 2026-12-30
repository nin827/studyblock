const num = (id,label,ask,answer,hint) => ({id,label,ask,answer,hint,answerType:"number",fuzzyNumber:0});
const choice = (rng,id,label,ask,answer,choices,hint) =>
  ({id,label,ask,answer,choices:rng.shuffle(choices),hint,answerType:"choice"});

import { releaseCase, verifyCase } from '../../js/lib/cases.js';

// Expert+ uses distinct IDs so previously saved questions keep their meaning.
function advanced(topic,rng) {
  const gate = (ok,ask,hint) => choice(rng,"gate","Decision",ask,ok?"Yes":"No",["Yes","No"],hint);
  if (topic==="coverage-plan") {
    const a=rng.int(25,60), b=rng.int(20,50), overlap=rng.int(4,16);
    const covered=a+b-overlap, total=covered+rng.int(8,30);
    const target=rng.int(85,99), missing=Math.max(0,Math.ceil(total*target/100)-covered);
    const rate=rng.int(3,7), hours=Math.ceil(missing/rate), capacity=Math.max(1,hours+rng.int(-2,1));
    const prompt="**Coverage plan** · Of "+total+" requirements, suite A covers "+a+" and suite B covers "+b+
      ". They share exactly "+overlap+" requirements. The target is at least "+target+
      "% of all requirements. Each one-hour session covers up to "+rate+" previously uncovered requirements. Available time is "+capacity+(capacity===1?" hour.":" hours.");
    return make(prompt,[
      num("union","Combined coverage","How many distinct requirements are covered?",covered,"Count the common requirements once."),
      num("missing","Shortfall","How many additional requirements are needed to meet the target?",missing,"Round the target count up before subtracting."),
      num("hours","Schedule","What is the minimum number of whole sessions needed?",hours,"Allow a session for any remainder."),
      gate(hours<=capacity,"Can the team meet the target in the time available?","Compare the required sessions with the hours available.")
    ],{kind:topic,a,b,overlap,total,target,rate,capacity},[
      a+" + "+b+" minus the shared "+overlap+" gives the distinct count.",
      "The target requires at least "+Math.ceil(total*target/100)+" covered. Only add what is missing.",
      "Divide "+missing+" by "+rate+" and round up.",
      "The team needs "+hours+" sessions and has time for "+capacity+"."
    ]);
  }
  const total=rng.int(65,160), failed=rng.int(6,18), repaired=rng.int(2,failed);
  const limit=topic==='run-log' ? rng.int(2,9) : rng.int(5,14), left=failed-repaired;
  const repairText=repaired+" of the original failures now pass.";
  if (topic==="run-log") {
    const skipped=rng.int(1,10), ran=total-skipped, duplicates=rng.int(3,12);
    const rows=ran+duplicates+failed, minimum=total-rng.int(3,10);
    const prompt="**Release log** · The plan includes "+total+" checks. The log has "+rows+
      " rows. Each executed check ran once initially. All "+failed+" initial failures were retested once each. The log also includes "+
      duplicates+" extra runs of checks that already passed. "+repairText+
      " All other results stayed the same. Shipping requires at least "+minimum+" distinct checks executed and at most "+limit+" unresolved failures.";
    return make(prompt,[
      num("ran","Unique checks","How many distinct checks ran?",ran,"Remove both types of repeat run from the log."),
      num("skipped","Unexecuted","How many planned checks never ran?",skipped,"Compare unique checks with the plan."),
      num("passes","Final passes","How many distinct checks now pass?",ran-left,"Exclude failures still unresolved."),
      gate(ran>=minimum && left<=limit,"May this version ship?","Both the coverage and failure limits must hold.")
    ],{kind:topic,total,rows,duplicates,failed,repaired,minimum,limit},[
      "Remove "+failed+" retests and "+duplicates+" extra passes from "+rows+" rows.",
      "Subtract "+ran+" unique checks from "+total+" planned.",
      "Of "+ran+" executed, the unresolved count is "+left+".",
      "Compare "+ran+" with the minimum of "+minimum+" and "+left+" with the maximum of "+limit+"."
    ]);
  }
  const regressions=rng.int(1,8), tolerance=rng.int(1,8), now=left+regressions;
  const prompt="**Regression review** · Both builds ran the same "+total+" checks once each. In the first build "+failed+
    " failed. In the second, "+repairText+" The total failure count in the second build is "+now+
    ". Every check either passes or fails. Approval requires at most "+limit+" total failures and at most "+
    tolerance+" newly failing checks.";
  return make(prompt,[
    num("persistent","Persistent failures","How many checks failed in both builds?",left,"Subtract repairs from the original failures."),
    num("new","Regressions","How many checks changed from pass to fail?",regressions,"Remove persistent failures from the latest total."),
    num("stable","Stable passes","How many checks passed in both builds?",total-failed-regressions,"Exclude every check that failed in either build."),
    gate(now<=limit && regressions<=tolerance,"Can the second build be approved?","Test the overall limit and the new-failure limit separately.")
  ],{kind:topic,total,failed,repaired,now,limit,tolerance},[
    "Subtract "+repaired+" repairs from "+failed+" initial failures.",
    "Subtract "+left+" persistent failures from the latest count of "+now+".",
    "Of "+(total-failed)+" initial passes, "+regressions+" now fail.",
    "Compare "+now+" with the overall limit of "+limit+" and "+regressions+" with the regression limit of "+tolerance+"."
  ]);
}

function verifyAdvanced(p,answer) {
  const yes = condition => condition ? "Yes" : "No";
  let expected;
  if (p.kind==="coverage-plan") {
    const union=p.a+(p.b-p.overlap);
    if (!(p.total>0 && p.total<=200 && p.rate>0 && p.target<=100 && union>0)) return false;
    let missing=0;
    while ((union+missing)*100<p.target*p.total) missing++;
    let hours=0;
    while (hours*p.rate<missing) hours++;
    expected={union,missing,hours,gate:yes((union+p.capacity*p.rate)*100>=p.total*p.target)};
  } else if (p.kind==="run-log") {
    const initialPasses=p.rows-p.duplicates-2*p.failed;
    const passes=initialPasses+p.repaired, ran=initialPasses+p.failed;
    expected={ran,skipped:p.total-ran,passes,gate:yes(ran>=p.minimum && ran-passes<=p.limit)};
  } else {
    const stable=p.total-p.now-p.repaired;
    const changed=p.total-p.failed-stable;
    expected={persistent:p.now-changed,new:changed,stable,gate:yes(changed<=p.tolerance && p.now<=p.limit)};
  }
  return Object.entries(expected).every(([k,v])=>String(answer[k])===String(v));
}

export function generate({rng,subtopic,difficulty}) {
  if (["run-log","coverage-plan","regression-gate"].includes(subtopic)) return advanced(subtopic,rng);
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
  if (["run-log","coverage-plan","regression-gate"].includes(q.params?.kind)) return verifyAdvanced(q.params,answer);
  const {lo,hi,lower,step,total,skipped,failed,fixed,budget,top}=q.params;
  const valid=lo?Array.from({length:hi-lo+1},(_,i)=>lo+i):[];
  const passed=total-failed-skipped;
  const truth={edge:lower?lo:hi,size:valid.length,outside:lower?lo-1:hi+1,fix:lower?"At least":"At most",
    blocked:valid.filter(x=>x%step===0).length,ran:passed+failed,passed,gap:total-passed,after:passed+fixed,left:failed-fixed,
    ship:failed>budget+fixed || (top && skipped>6)?"Hold":"Ship"};
  return q.parts.every(p=>String(answer[p.id])===String(truth[p.id]));
}
