// Counts represent separate groups. Keep both denominators visible.
function numeric(id,label,ask,answer,hint) {
  return {id,label,ask,answerType:'number',answer,
    tolerance:0,fuzzyNumber:0,hint};
}
function question(prompt,visual,parts,steps,params) {
  const explanation=steps.map((s,i)=>(i+1)+'. '+s).join('\n');
  const common={prompt,visual,explanation,params,hints:[parts[0].hint]};
  if (parts.length>1) return {...common,parts,answerType:'multi'};
  const {answer,answerType,tolerance}=parts[0];
  return {...common,prompt:prompt+' '+parts[0].ask,answer,answerType,tolerance};
}
function chart(level,rng) {
  const names=rng.shuffle(['North','South','West','East']).slice(0,2);
  // The larger group has more completions but a lower rate. Shuffle its position.
  const x=rng.int(5,10), y=rng.int(20,30);
  const rows=rng.shuffle([[10*x,rng.int(7,9)*x],[10*y,rng.int(5,6)*y]]);
  const [[a,b],[c,d]]=rows;
  const visual={kind:'bar',categories:names,series:[{name:'Enrolled',values:[a,c]},
    {name:'Completed',values:[b,d]}],showValues:true,caption:'Separate courses in two districts',yLabel:'Learners'};
  const params={kind:'chart',a,b,c,d,level};
  const brief='Each learner enrolled in one course. Completion rate is the percentage of enrolled learners who finished.';
  if (level==='easy') return question(brief,visual,[
    numeric('count','Completions','How many learners completed the course in '+names[0]+'? ',b,'Read the Completed series for the first district.')
  ],['Use the Completed bar for '+names[0]+'. Its label is **'+b+'**.'],params);
  if (level==='medium') return question(brief,visual,[
    numeric('left','Unfinished','How many learners across both districts did not finish?',a+c-b-d,'Subtract completions from enrolment in each district.')
  ],['Subtract completions in each district to get '+(a-b)+' and '+(c-d)+'. Add them to get **'+(a+c-b-d)+'**.'],params);
  const parts=names.map((name,i)=>numeric(i?'second':'first',name,'What percentage finished in '+name+'?',100*rows[i][1]/rows[i][0],'Divide completions by enrolment in this district.'));
  const steps=names.map((name,i)=>name+' had '+rows[i][1]+' completions out of '+rows[i][0]+', or **'+parts[i].answer+'%**.');
  if (level==='expert') {
    const cutoff=rng.int(55,75);
    const yes=(b+d)*100>=(a+c)*cutoff;
    params.cutoff=cutoff;
    parts.push({id:'claim',label:'Combined target',ask:'Did at least '+cutoff+'% of all enrolled learners finish?',
      answerType:'choice',choices:['Yes','No'],answer:yes?'Yes':'No',hint:'Pool the counts before calculating the percentage.',
      choiceWhy:{[yes?'No':'Yes']:'The districts have different enrolments. Divide total completions by total enrolment to weight each learner equally.'}});
    steps.push('Compare '+(b+d)+' completions with the minimum of '+Math.ceil((a+c)*cutoff/100)+' required. **'+(yes?'Yes':'No')+'**.');
  }
  return question(brief,visual,parts,steps,params);
}
function missing(level,rng,saved) {
  const [a,b,c,d]=Array.from({length:4},()=>rng.int(11,95));
  const hard=level==='hard'||level==='expert';
  const visual={kind:'table',caption:'Orders by shift',columns:['Shift','Pickup','Delivery','Total'],
    rows:[['AM','?',hard?'?':b,a+b],['PM',c,d,c+d],['Total',a+c,b+d,a+b+c+d]]};
  // Medium needs a derived subtotal. Leaving a pickup column total visible
  // would allow the same single subtraction as Easy.
  const legacy=level==='medium' && saved?.visual?.rows?.[2]?.[1]===a+c;
  if (level==='medium') {
    visual.rows[0][3]=null;
    if (!legacy) {
      visual.rows[2][1]=null;
      visual.rows[2][2]=null;
    }
  }
  if (hard) visual.rows[2][1]=null;
  const parts=[numeric('pickup','Morning pickup','How many morning orders were pickups?',a,level==='medium'&&!legacy?'Start with the full day and remove the afternoon shift.':'Find a total with only one missing value.')];
  const steps=[level==='easy'?'Subtract '+b+' from '+(a+b)+' to get **'+a+'**.':legacy?'Subtract '+c+' from '+(a+c)+' to get **'+a+'**.':level==='medium'?'Morning orders total '+(a+b+c+d)+' − '+(c+d)+' = '+(a+b)+'. Remove '+b+' deliveries to get **'+a+'** pickups.':'First find morning deliveries from '+(b+d)+' − '+d+' = '+b+'. Subtract this from '+(a+b)+' to get **'+a+'** pickups.'];
  if (hard) {
    parts.push(numeric('delivery','Morning delivery','How many morning orders were deliveries?',b,'Use the delivery column total.'));
    steps.push('The delivery column balances with **'+b+'** morning orders and '+d+' afternoon orders.');
  }
  let moved=0;
  if (level==='expert') {
    moved=rng.int(2,10);
    parts.push(numeric('adjust','Correction','A correction moves '+moved+' morning pickups to delivery. What is the new full-day delivery total?',b+d+moved,'Only the classification changes.'));
    steps.push('Increase '+(b+d)+' by '+moved+' to get **'+(b+d+moved)+'**.');
  }
  return question('Complete the missing values marked ?. Blank cells are omitted totals. Use the original records unless a correction is requested.',visual,parts,steps,{kind:'missing',a,b,c,d,moved});
}
export function generate({subtopic,difficulty,rng,saved}) {
  return subtopic==='comparisons'?chart(difficulty,rng):missing(difficulty,rng,saved);
}
export function verify(q,answer) {
  const {a,b,c,d,kind,cutoff,moved,level}=q.params;
  if (q.answerType==='number') {
    if (kind==='missing') {
      const [am,pm,day]=q.visual.rows;
      return +answer+am[2]+pm[3]===day[3] && (am[3]===null || +answer+am[2]===am[3]);
    }
    return level==='medium' ? +answer+b+d===a+c : +answer===q.visual.series[1].values[0];
  }
  if (kind==='missing') return +answer.pickup + +answer.delivery===a+b && +answer.delivery+d===b+d &&
    (!moved || +answer.adjust-moved+a+c===a+b+c+d);
  return +answer.first*a===100*b && +answer.second*c===100*d &&
    (!cutoff || answer.claim===(b+d>=Math.ceil((a+c)*cutoff/100)?'Yes':'No'));
}
