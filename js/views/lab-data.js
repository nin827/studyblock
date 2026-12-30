import { button, slider, val, plot, note, num, playback } from './lab-controls.js';
import { maskOctets, formatIPv4, subnetOctets, usableHosts, bin8 } from '../lib/net.js';

export function statsLab(el) {
  el.innerHTML = `<label>Sample values (2–30 numbers from −1000 to 1000)
    <textarea rows="2" maxlength="300" spellcheck="false">2, 3, 3, 4, 4, 4, 5, 6</textarea></label>
    <div>${button('outlier','Add 100') } ${button('reset','Reset example')}</div>
    <div class="lab-figure"></div><div role="status"></div>
    <small>Each dot represents one value. The box spans Q1 to Q3 and the solid mark shows the median. Quartiles exclude the middle value for odd samples. Compare the mean and median after adding an outlier.</small>`;
  const input = el.querySelector('textarea'), fig = el.querySelector('.lab-figure');
  const status = el.querySelector('[role=status]'), add = el.querySelector('[data-act=outlier]');
  function draw() {
    const tokens = input.value.trim().split(/[,\s]+/);
    const data = tokens.map(Number).sort((a,b)=>a-b);
    add.disabled = data.length >= 30 || input.value.length > 294;
    if (data.length < 2 || data.length > 30 || tokens.some(s=>!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(s)) ||
        data.some(v => !Number.isFinite(v) || Math.abs(v)>1000)) {
      fig.replaceChildren();
      add.disabled = true;
      status.textContent = 'Enter 2–30 decimal numbers between −1000 and 1000, separated by commas or spaces.';
      return;
    }
    const n = data.length, lo = data[0], hi = data[n-1];
    const mean = data.reduce((s,x)=>s+x,0)/n;
    const sd = Math.sqrt(data.reduce((s,x)=>s+(x-mean)**2,0)/n);
    const median = xs => (xs[Math.floor((xs.length-1)/2)]+xs[Math.floor(xs.length/2)])/2;
    const mid = median(data), half = Math.floor(n/2);
    const q1 = median(data.slice(0,half)), q3 = median(data.slice(-half));
    const px = v => hi===lo ? 160 : 30+260*((v-lo)/(hi-lo));
    const stacks = [];
    const dots = data.map(v=>{
      const x = px(v);
      let row = stacks.findIndex(last=>x-last>=10);
      if (row===-1) row=stacks.length;
      stacks[row]=x;
      return {x,row};
    });
    const spacing = Math.min(11,100/stacks.length);
    const text = `n = ${n} · Mean ${num(mean)} · Median ${num(mid)} · Population SD ${num(sd)} · Range ${num(hi-lo)} · Q1 ${num(q1)} · Q3 ${num(q3)} · IQR ${num(q3-q1)}`;
    fig.innerHTML = plot(text,`<path d="M30 134H290 M${px(mean)} 24V134" stroke="currentColor" stroke-dasharray="4 3"/>
      ${dots.map(({x,row})=>`<circle cx="${x}" cy="${128-row*spacing}" r="${spacing*.43}" fill="var(--accent)"/>`).join('')}
      ${note(160,16,'Dashed line = mean')+note(px(lo),151,num(lo))+(lo===hi?'':note(px(hi),151,num(hi)))}
      <path d="M${px(lo)} 173H${px(hi)}" stroke="currentColor"/>
      <rect x="${px(q1)}" y="163" width="${px(q3)-px(q1)}" height="20" fill="var(--accent-soft)" stroke="var(--accent)"/>
      <path d="M${px(mid)} 160v26" stroke="currentColor" stroke-width="3"/>`);
    status.textContent = text;
  }
  input.oninput = draw;
  add.onclick = () => { input.value = input.value.trim()+', 100'; draw(); };
  draw();
}

export function networkLab(el) {
  el.innerHTML = `<div class="example-pair"><div>${slider('prefix','Prefix /',24,30,26)}
    ${slider('src','Source host',1,254,10)}${slider('dst','Destination host',1,254,80)}</div>
    <div class="net-info"></div></div><div class="lab-figure"></div>
    <div class="lab-play"></div><div role="status"></div>
    <small>Example network 192.0.2.0/24 split into equal subnets. Each subnet reserves its first usable address for the router. Assume connected routes and no address translation.</small>
    <div>${button('reset','Reset example')}</div>`;
  const info = el.querySelector('.net-info'), fig = el.querySelector('.lab-figure');
  function build() {
    const p = val(el,'prefix'), src = val(el,'src'), dst = val(el,'dst');
    const addr = n => [192,0,2,n];
    const a = subnetOctets(addr(src),p), b = subnetOctets(addr(dst),p);
    const local = a.net[3]===b.net[3];
    const bits = bin8(src), split = p-24;
    info.innerHTML = `<strong>192.0.2.${src}/${p}</strong><br>Last byte <code><b>${bits.slice(0,split)}</b> | ${bits.slice(split)}</code>
      <br>Network bits | host bits<br>Mask ${formatIPv4(maskOctets(p))}<br>Network .${a.net[3]} · Broadcast .${a.bc[3]}<br>${usableHosts(p)} usable addresses`;
    const invalid = (n,sub) => n===sub.net[3] ? 'network' : n===sub.bc[3] ? 'broadcast' : n===sub.net[3]+1 ? 'router' : '';
    const issue = invalid(src,a) ? `Source .${src} is the ${invalid(src,a)} address.` :
      invalid(dst,b) ? `Destination .${dst} is the ${invalid(dst,b)} address.` : src===dst ? 'Both addresses are the same.' : '';
    const path = local ? [[42,99],[160,99],[278,99]] : [[42,99],[101,99],[160,99],[219,99],[278,99]];
    const steps = issue ? [issue+' Choose two distinct end hosts.'] : local
      ? ['Both hosts are on the same subnet.', 'Send a frame directly to the destination host on the local link.', 'Delivered without a router.']
      : ['Different subnet. Select the default gateway.', `Send the frame to gateway .${a.net[3]+1}.`, 'The router checks the destination network and reduces TTL by one.', 'The router sends a new frame on the destination link.', `Delivered to .${dst}. The destination IP stayed the same.`];
    playback(el,steps.length,i=>{
      const text = steps[i];
      fig.innerHTML = plot(text,`${note(160,24,issue?'Choose hosts':local?'Local delivery':'Routed delivery')}
        <path d="M42 99H278" stroke="currentColor" stroke-width="2" stroke-dasharray="5 3"/>
        ${[42,278,...(local?[]:[160])].map(x=>`<rect x="${x-26}" y="78" width="52" height="42" rx="8" stroke="currentColor" fill="var(--accent-soft)"/>`).join('')}
        ${note(42,60,'Source')+note(278,60,'Target')+note(42,144,'.'+src)+note(278,144,'.'+dst)}
        ${local?'':note(160,60,'Router')+note(160,144,'.'+(a.net[3]+1)+' → .'+(b.net[3]+1))}
        ${issue?'':`<circle cx="${path[i][0]}" cy="99" r="9" fill="var(--accent)"/>`}`);
      el.querySelector('[role=status]').textContent = text;
    });
    el.querySelector('.lab-play').hidden = !!issue;
  }
  el.oninput = build;
  build();
}

export function ledgerLab(el) {
  // Each transaction is a pair of account names, debit first. Positive balances are debits.
  const rules = [
    ['Owner invests cash','Cash','Capital'], ['Borrow cash','Cash','Loan'],
    ['Buy equipment for cash','Equipment','Cash'], ['Earn cash revenue','Cash','Revenue'],
    ['Pay rent','Rent','Cash'], ['Repay loan principal','Loan','Cash'],
  ];
  el.innerHTML = `<label>Transaction <select>${rules.map(([s])=>`<option>${s}</option>`).join('')}</select></label>
    ${slider('amount','Amount',1,500,100)}
    <div>${button('post','Post entry')} ${button('undo','Undo last')} ${button('reset','Reset example')}</div>
    <div role="status"></div><div class="ledger-view"></div>
    <small>Start with zero balances. Equity includes capital and current earnings. Each posting adds an equal debit and credit.</small>`;
  const history = [], select = el.querySelector('select');
  const [post,undo] = el.querySelectorAll('button');
  function draw() {
    const balances = { Cash:0, Equipment:0, Rent:0, Capital:0, Loan:0, Revenue:0 };
    for (const [dr,cr,n] of history) { balances[dr]+=n; balances[cr]-=n; }
    const [,dr,cr] = rules[select.selectedIndex], amount = val(el,'amount');
    const error = cr==='Cash' && amount>balances.Cash ? 'Insufficient cash.' :
      dr==='Loan' && amount> -balances.Loan ? 'Amount exceeds outstanding loan.' : '';
    post.disabled = !!error;
    undo.disabled = !history.length;
    const assets = balances.Cash+balances.Equipment, debt = -balances.Loan;
    const equity = -balances.Capital-balances.Revenue-balances.Rent;
    el.querySelector('[role=status]').textContent = `Assets ${assets} = Liabilities ${debt} + Equity ${equity} · Next entry: debit ${dr} ${amount}, credit ${cr} ${amount}. ${error}`;
    const max = Math.max(1,...Object.values(balances).map(Math.abs));
    const last = history.at(-1);
    el.querySelector('.ledger-view').innerHTML = `<div class="table-wrap"><table class="run-table"><caption>Account balances · ${history.length} posted</caption>
      <thead><tr><th>Account</th><th>Debit</th><th>Credit</th></tr></thead><tbody>
      ${Object.entries(balances).map(([name,n])=>`<tr><th scope="row">${name}</th>
        ${[n,-n].map(v=>`<td>${v>0?`${v}<meter aria-label="${name} balance" min="0" max="${max}" value="${v}"></meter>`:'—'}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>${last?`Last posted · Debit ${last[0]} ${last[2]} · Credit ${last[1]} ${last[2]}`:''}`;
  }
  post.onclick = () => { history.push([...rules[select.selectedIndex].slice(1),val(el,'amount')]); draw(); };
  undo.onclick = () => { history.pop(); draw(); };
  el.oninput = draw;
  draw();
}
