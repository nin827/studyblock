// Synthetic archives. Keep the original author separate from later publishers.
const events = [
  ['a station opening','stationmaster','platform'],
  ['a market opening','stallholder','square'],
  ['a canal opening','lock keeper','wharf'],
  ['a fair opening','vendor','showground'],
  ['a library opening','librarian','reading room'],
  ['a theatre opening','usher','auditorium']
];
const labels = ['A','B','C','D'];
function pickPart(id,label,ask,records,target,hint) {
  const answer=labels[records.indexOf(target)];
  const choiceWhy=Object.fromEntries(records.map((r,i)=>[labels[i],r.reason]).filter(([k])=>k!==answer));
  return {id,label,ask,answer,answerType:'choice',choices:labels,choiceWhy,hint};
}
function record(author,year,note,reason,kind) {
  return {author,year,note,reason,kind};
}
export function generate({subtopic,difficulty,rng}) {
  const [event,job,place]=rng.pick(events);
  const year=rng.int(1835,1910), later=year+rng.int(15,45), total=rng.int(10,95)*10;
  const witness=record(job,year,'I saw the first visitors arrive at the '+place+'.',
    'This witness wrote about a personal observation in the year of the event.','witness');
  const plan=record('Committee',year-1,'We plan to open next year and expect '+(total+40)+' visitors.',
    'An estimate made before the opening cannot establish how many arrived.','plan');
  const ledger=record('Gate clerk',year,'I counted '+total+' visitors on opening day.',
    'The gate clerk counted visitors directly.','count');
  const copy=record('Local paper',year+1,'According to the gate clerk, '+total+' visitors came.',
    'The newspaper repeats the clerk’s figure. It adds no independent count.','copy');
  const laterCopy=record('Town history',later,'The local paper reported '+total+' visitors.',
    'The town history draws on the newspaper, which quotes the clerk.','history');
  const memory=record('Visitor',later,'I walked into the '+place+' on opening day.',
    'This is a personal memory recorded years after the event.','memory');
  const accounts=subtopic==='witness';
  const advanced=difficulty==='hard'||difficulty==='expert';
  const secondCount=rng.pick([total,total,total+10,total-10]);
  const independent=record('Ticket clerk',year,'My own tally was '+secondCount+' visitors.',
    'The ticket clerk made a separate count.','independent');
  const records=rng.shuffle(accounts?[witness,plan,memory,copy]:advanced?[ledger,copy,laterCopy,independent]:[plan,ledger,copy,laterCopy]);
  const visual={kind:'table',caption:'Archive catalogue',columns:['Record','Author','Written'],rows:records.map((r,i)=>[labels[i],r.author,r.year])};
  const prompt='**Fictional archive** · A researcher is studying '+event+' in '+year+'. Use the catalogue to match each extract with its author and writing date.\n\n'+
    records.map((r,i)=>'**'+labels[i]+'** “'+r.note+'”').join('\n\n');
  const parts=[], steps=[], targets={};
  function ask(id,label,text,target,hint,why) {
    const part=pickPart(id,label,text,records,target,hint);
    parts.push(part);
    targets[id]=target.kind;
    steps.push('Record **'+part.answer+'**. '+why);
  }
  if (accounts) {
    if (difficulty==='easy') ask('plan','Planning','Which record describes an intention before the event?',plan,'Find an estimate made in advance.','The committee describes what it expects.');
    else ask('direct','Contemporary witness','Which eyewitness wrote in the year of the opening?',witness,'Check both the date and the author’s own observation.','The '+job+' describes seeing visitors that year.');
    if (advanced) ask('memory','Later testimony','Which later record is still a first-hand account?',memory,'A witness can write many years later.','The visitor recalls a personal experience.');
    if (difficulty==='expert') {
      parts.push({id:'interval',label:'Time gap',ask:'How many years after the opening was the personal recollection written?',answerType:'number',answer:later-year,fuzzyNumber:0,hint:'Subtract the event year from the year of the recollection.'});
      steps.push('The recollection was written '+later+' − '+year+' = **'+(later-year)+'** years later.');
    }
  } else {
    if (difficulty==='easy') ask('copy','Reporting','Which record explicitly cites the gate clerk?',copy,'Look for the named source.','The local paper names the gate clerk as its source.');
    else ask('origin','Original evidence','Which record is the original source of the visitor count in the town history?',ledger,'Trace the quotation back through the paper.','The history cites the paper, which cites the gate clerk.');
    if (advanced) ask('independent','Independent count','Which other record supplies an independent count?',independent,'Check who counted directly rather than quoting an earlier report.','The ticket clerk recorded a separate tally.');
    if (difficulty==='expert') {
      const same=secondCount===total;
      parts.push({id:'agree',label:'Corroboration',ask:'Do the two independent counts agree exactly?',answerType:'choice',choices:['Yes','No'],answer:same?'Yes':'No',hint:'Ignore copies when comparing the counts.'});
      steps.push('The direct tallies are '+total+' and '+secondCount+'. **'+(same?'Yes':'No')+'**.');
    }
  }
  const params={records,targets,year,later,total,secondCount};
  const explanation=steps.map((s,i)=>(i+1)+'. '+s).join('\n');
  const common={visual,params,explanation,hints:[parts[0].hint]};
  if (parts.length===1) {
    const {ask,answer,choices,answerType,choiceWhy}=parts[0];
    return {...common,prompt:prompt+'\n\n'+ask,answer,choices,answerType,choiceWhy};
  }
  return {...common,prompt,answerType:'multi',parts};
}
export function verify(q,answer) {
  const {records,targets,year,later,total,secondCount}=q.params;
  const given=q.answerType==='multi'?answer:{[Object.keys(targets)[0]]:answer};
  if (!Object.entries(targets).every(([id,kind])=>records[labels.indexOf(given[id])]?.kind===kind)) return false;
  if (q.parts?.some(p=>p.id==='interval') && year+Number(given.interval)!==later) return false;
  if (q.parts?.some(p=>p.id==='agree') && given.agree!==(Math.abs(secondCount-total)>0?'No':'Yes')) return false;
  return true;
}
