// A case is a series of independently replayable stages. All facts are drawn
// before selecting a stage, so each question can be reconstructed from one seed.
function number(id, label, ask, answer, hint) {
  return { id, label, ask, answerType: 'number', answer, fuzzyNumber: 0, tolerance: 0, hint };
}
function verdict(id, ask, allowed, hint) {
  return { id, label: 'Decision', ask, answerType: 'choice', answer: allowed ? 'Yes' : 'No', choices: ['Yes','No'], hint };
}
function stage(kind, facts, prompt, parts, steps) {
  return {
    answerType: 'multi', prompt, parts, params: { kind, facts },
    hints: [parts[0].hint],
    explanation: steps.map((step,i) => (i+1) + '. ' + step + ' **' + parts[i].answer + '**.').join('\n')
  };
}

export function shopCase(id, rng) {
  const days = rng.int(4,8), rate = rng.int(15,40), stock = rng.int(10,45);
  const pack = rng.int(5,14), cost = rng.int(12,30), delay = rng.int(2,4);
  const price = rng.int(9,14), rush = cost + rng.int(2,7);
  const facts = {days,rate,stock,pack,cost,delay,price,rush};
  const demand = days*rate, gap = demand-stock, boxes = Math.ceil(gap/pack);
  const spare = boxes*pack-gap, extra = delay*rate-spare, express = Math.ceil(extra/pack);
  const bill = boxes*cost + express*rush, revenue = (days+delay)*rate*price;
  const brief = '**Weekend pop-up** · You have '+stock+' prepaid units and expect to sell '+rate+' units a day for '+days+' days. ';
  const order = 'Regular packs contain '+pack+' units and cost $'+cost+' each. Buy just enough whole packs to cover the original forecast. ';
  const change = 'The event now runs '+delay+' additional days at the same sales rate. Only express packs of the same size are available at $'+rush+' each. ';
  const final = 'Use leftover units first and buy the minimum express packs. ';
  switch (id) {
    case 'case-forecast': return stage('shop',facts,brief,[
      number('demand','Forecast','How many units are needed?',demand,'Multiply daily sales by days.'),
      number('gap','Shortfall','How many additional units are needed?',gap,'Use the prepaid units first.')
    ],['Multiply '+rate+' by '+days+' to get','Subtract '+stock+' from '+demand+' to get']);
    case 'case-order': return stage('shop',facts,brief+order,[
      number('boxes','Order','How many regular packs should you buy?',boxes,'Round the number of packs up.'),
      number('spare','Remainder','How many units will remain after the original event?',spare,'Subtract expected sales from all available units.')
    ],['Round '+gap+' ÷ '+pack+' up to','Subtract '+gap+' from '+boxes*pack+' to get']);
    case 'case-delay': return stage('shop',facts,brief+order+change,[
      number('extra','Additional shortfall','After using leftovers, how many units are missing?',extra,'Deduct the original surplus from the extra demand.'),
      number('express','Express order','How many express packs cover this?',express,'Use the original pack size.')
    ],['Subtract the '+spare+' spare units from '+delay*rate+' to get','Round '+extra+' ÷ '+pack+' up to']);
    case 'case-cost': return stage('shop',facts,brief+order+change+final,[
      number('bill','Purchases','How many dollars do all regular and express packs cost together?',bill,'Price each order separately.'),
      number('premium','Rush premium','How many dollars would you save if all those packs had the regular price?',express*(rush-cost),'Only express packs carry the surcharge.')
    ],['Add '+boxes+' × '+cost+' and '+express+' × '+rush+' to get','Multiply '+express+' by the price difference of '+(rush-cost)+' to get']);
    case 'case-close': {
      const rent = revenue - bill + rng.int(-40,40);
      return stage('shop',{...facts,rent},brief+order+change+final+'Every forecast sale occurs at $'+price+' per unit. Rent is $'+rent+'. Ignore other costs and any value of unsold stock.',[
        number('revenue','Receipts','How many dollars did customers spend?',revenue,'Include every day of the extended event.'),
        verdict('surplus','Do receipts strictly exceed rent plus pack purchases?',revenue>rent+bill,'Compare receipts with both cash expenses.')
      ],['Multiply '+(days+delay)*rate+' sales by $'+price+' to get','Compare $'+revenue+' with $'+(rent+bill)+' in expenses.']);
    }
  }
}

export function releaseCase(id, rng) {
  const plan=rng.int(80,200), skipped=rng.int(6,15), failed=rng.int(6,18);
  const fixed=rng.int(2,failed-2), added=rng.int(2,skipped-1), found=rng.int(1,added);
  const minutes=rng.int(3,8), staff=rng.int(2,5), limit=rng.int(3,12);
  const facts={plan,skipped,failed,fixed,added,found,minutes,staff,limit};
  const ran=plan-skipped, initial=ran-failed, open=failed-fixed+found, left=skipped-added;
  const brief='**Release review** · Of '+plan+' planned checks, '+skipped+' were skipped and '+failed+' failed. The others passed. ';
  const repairs='All failures were retested once. Exactly '+fixed+' now pass. ';
  const extension='The team then ran '+added+' previously skipped checks. Of these, '+found+' failed. ';
  switch (id) {
    case 'case-baseline': return stage('release',facts,brief,[
      number('ran','Initial coverage','How many distinct checks ran?',ran,'Exclude skipped checks.'),
      number('initial','Initial passes','How many passed?',initial,'Exclude both skipped and failed checks.')
    ],['Subtract '+skipped+' from '+plan+' to get','Subtract '+failed+' from '+ran+' to get']);
    case 'case-repair': return stage('release',facts,brief+repairs,[
      number('runs','Log entries','How many executions have been logged, including retests?',ran+failed,'Each initial failure ran twice.'),
      number('now','Passing','How many distinct checks now pass?',initial+fixed,'Only successful repairs add passes.')
    ],['Add '+failed+' reruns to '+ran+' initial checks to get','Add '+fixed+' repairs to '+initial+' passes to get']);
    case 'case-expand': return stage('release',facts,brief+repairs+extension,[
      number('open','Failures','How many distinct checks are still failing?',open,'Combine old failures still open with new failures.'),
      number('left','Unrun','How many are still untested?',left,'Only the newly executed checks reduce this count.')
    ],['Combine '+(failed-fixed)+' unresolved and '+found+' new failures to get','Subtract '+added+' from '+skipped+' to get']);
    case 'case-resources': return stage('release',facts,brief+repairs+extension+'Schedule one run per failing or untested check. Each takes '+minutes+' minutes. '+staff+' testers work in parallel, one check each at a time.',[
      number('jobs','Queue','How many checks need a run?',open+left,'Count both groups.'),
      number('duration','Window','Minimum elapsed minutes to finish?',Math.ceil((open+left)/staff)*minutes,'Count whole rounds even if the last one is partly empty.')
    ],['Add '+open+' failures and '+left+' untested checks to get','Allow '+Math.ceil((open+left)/staff)+' rounds of '+minutes+' minutes to get']);
    case 'case-gate': return stage('release',facts,brief+repairs+extension+'Before the proposed extra runs, release requires at most '+limit+' failures and at least 95% of the plan executed.',[
      number('covered','Coverage','How many distinct checks have run?',ran+added,'Count retests only once.'),
      verdict('ship','Can this version ship now?',open<=limit && 100*(ran+added)>=95*plan,'Check both conditions without rounding the percentage.')
    ],['Add '+added+' new checks to '+ran+' to get','There are '+open+' failures and the minimum coverage is '+Math.ceil(95*plan/100)+' checks.']);
  }
}

// Recompute from inventory balances and test status counts.
export function verifyCase(q, answer) {
  const f=q.params.facts;
  let truth;
  if (q.params.kind==='shop') {
    const demand=f.days*f.rate, gap=demand-f.stock;
    const boxes=Math.floor((gap+f.pack-1)/f.pack), spare=f.stock+boxes*f.pack-demand;
    const extra=(f.days+f.delay)*f.rate-(f.stock+boxes*f.pack);
    const express=Math.floor((extra+f.pack-1)/f.pack);
    const bill=boxes*f.cost+express*f.rush, revenue=demand*f.price+f.delay*f.rate*f.price;
    truth={demand,gap,boxes,spare,extra,express,bill,revenue,premium:bill-(boxes+express)*f.cost,
      surplus:revenue-bill>f.rent?'Yes':'No'};
  } else {
    const initial=f.plan-f.skipped-f.failed, now=initial+f.fixed;
    const left=f.skipped-f.added, covered=f.plan-left, open=covered-(now+f.added-f.found);
    const jobs=f.plan-(now+f.added-f.found);
    truth={ran:initial+f.failed,initial,runs:initial+2*f.failed,now,open,left,covered,jobs,
      duration:Math.floor((jobs+f.staff-1)/f.staff)*f.minutes,ship:open>f.limit||left*20>f.plan?'No':'Yes'};
  }
  return q.parts.every(p=>Object.hasOwn(truth,p.id) && String(answer[p.id])===String(truth[p.id]));
}
