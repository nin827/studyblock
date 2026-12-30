// These experiments receive only the topic and language. Never use a quiz answer or its data.
import { button, slider, val } from './lab-controls.js';
import { geometryLab, motionLab } from './lab-motion.js';
import { statsLab, networkLab, ledgerLab } from './lab-data.js';
import { algorithmLab } from './lab-algorithms.js';
import { esc } from './ui.js';
import { E, S, program, render, run } from '../lib/codelang.js';
import { runQuery } from '../lib/sql.js';

export function mountExample(slot, module, topic, lang) {
  const lab = {
    algorithms: ['Visualize an algorithm', algorithmLab],
    statistics: ['Plot a dataset', statsLab],
    networking: ['Follow a packet', networkLab],
    'role-network-engineer': ['Follow a packet', networkLab],
    'accounting-theory': ['Post to a ledger', ledgerLab],
    'accounting-terms': ['Post to a ledger', ledgerLab],
    'role-accountant': ['Post to a ledger', ledgerLab],
    geometry: ['Drag a shape', geometryLab],
    'forces-energy': ['Explore motion', motionLab],
    kinematics: ['Explore motion', motionLab],
    'sql-queries': ['Try a query', sqlLab],
    'code-writing': ['Trace a program', codeLab],
    'code-reviewing': ['Trace a program', codeLab],
    algebra: ['Explore a graph', graphLab],
  }[module];
  if (!slot || !Array.isArray(lab)) return;
  slot.hidden = false;
  slot.replaceChildren();
  addPanel(slot,lab,topic,lang);
  if (lab[1] === codeLab) addPanel(slot,['Visualize an algorithm',algorithmLab],topic,lang);
}

function addPanel(slot,lab,topic,lang) {
  const details = document.createElement('details');
  details.className = 'example';
  details.innerHTML = `<summary>${lab[0]} <span>Separate example</span></summary>
    <div class="example-body"></div>`;
  slot.append(details);
  const el = details.lastElementChild;
  function reset() {
    lab[1](el, topic, lang || 'python');
    el.querySelector('[data-act="reset"]').onclick = () => {
      reset();
      el.querySelector('[data-act="reset"]').focus();
    };
  }
  details.addEventListener('toggle', () => {
    if (details.open && !el.childElementCount) reset();
  });
  el.addEventListener('input', e => {
    if (e.target.type === 'range') e.target.nextElementSibling.value = e.target.value;
  });
}

const tables = {
  sales: { cols: ['item', 'units'], rows: [['Tea', 4], ['Jam', 2], ['Tea', 3], ['Rice', 1]] },
  prices: { cols: ['item', 'cost'], rows: [['Tea', 3], ['Jam', 5], ['Rice', 2]] },
};
const samples = {
  Filter: 'SELECT item, units FROM sales WHERE units >= 3',
  Sort: 'SELECT item, units FROM sales ORDER BY units DESC LIMIT 2',
  Total: 'SELECT SUM(units) FROM sales',
  Group: 'SELECT item, SUM(units) FROM sales GROUP BY item',
  Join: 'SELECT sales.item, units, cost FROM sales JOIN prices ON sales.item = prices.item',
};
function grid(title, cols, rows) {
  const row = (values, tag) => '<tr>'+values.map(v => `<${tag}>${esc(String(v))}</${tag}>`).join('')+'</tr>';
  return `<div class="table-wrap"><table class="run-table"><caption>${esc(title)}</caption>
    <thead>${row(cols, 'th')}</thead><tbody>${rows.map(r => row(r, 'td')).join('')}</tbody></table></div>`;
}

function sqlLab(el, topic) {
  const initial = ({ 'order-limit': 'Sort', aggregates: 'Total', 'group-join': 'Group' })[topic] || 'Filter';
  el.innerHTML = `<div class="example-pair">${Object.entries(tables).map(([k,t]) => grid(k,t.cols,t.rows)).join('')}</div>
    <label>Start with <select>${Object.keys(samples).map(k => `<option>${k}</option>`).join('')}</select></label>
    <label>Edit this SELECT query<textarea rows="3" maxlength="2000" spellcheck="false"></textarea></label>
    <div>${button('run','Preview query')} ${button('reset','Reset example')}</div>
    <div role="status"></div>`;
  const select = el.querySelector('select'), input = el.querySelector('textarea'), result = el.querySelector('[role=status]');
  function preview() {
    const r = runQuery(tables, input.value);
    if (r.error) result.textContent = r.error;
    else result.innerHTML = grid('Result · '+r.rows.length+(r.rows.length === 1 ? ' row' : ' rows'), r.columns, r.rows);
  }
  input.oninput = () => { result.textContent = 'Edited · preview again to see the result.'; };
  input.onkeydown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); preview(); }
  };
  el.querySelector('[data-act=run]').onclick = preview;
  select.onchange = () => { input.value = samples[select.value]; preview(); };
  select.value = initial;
  select.onchange();
}

function codeLab(el, topic, lang) {
  const modes = ['Running total', 'Branch', 'Expression', 'List', 'Function', 'Sum even values'];
  const initial = ({ conditionals: 1, expressions: 2, 'lists-strings': 3, functions: 4 })[topic] || 0;
  el.innerHTML = `<label>Trace <select>${modes.map(m => `<option>${m}</option>`).join('')}</select></label>
    ${slider('n','Input n',1,8,4)}<pre></pre>
    <div>${button('prev','Back')} ${button('step','Step')} ${button('end','Run to end')} ${button('reset','Reset example')}</div>
    <div role="status"></div>`;
  const select = el.querySelector('select'), pre = el.querySelector('pre'), status = el.querySelector('[role=status]');
  const [prev, next, end] = el.querySelectorAll('button');
  let index, frames, source;
  function show(i) {
    index = Math.min(frames.length-1, Math.max(0,i));
    const [id, text] = frames[index];
    const active = source.lineOf.get(id);
    pre.innerHTML = source.code.split('\n').map((l,j) => j+1 === active ? '<mark>'+esc(l)+'</mark>' : esc(l)).join('\n');
    status.textContent = `Step ${index+1} of ${frames.length} · Line ${active} · ${text}`;
    prev.disabled = !index;
    next.disabled = end.disabled = index === frames.length-1;
  }
  function build() {
    const n = val(el,'n'), v = E.var, bin = E.bin;
    const main = [S.decl('n',n,null,'start')], fns = [];
    frames = [['start','n = '+n]];
    let printed = v('total');
    switch (select.value) {
      case 'Branch':
        main.push(S.if(bin('>=',v('n'),5),[S.print(1,'yes')],[],[S.print(0,'no')],'test'));
        frames.push(['test','n ≥ 5 is '+(n>=5)]);
        printed = null;
        break;
      case 'Expression':
        main.push(S.decl('total',bin('+',bin('*',v('n'),2),1),null,'calc'));
        frames.push(['calc',`Multiply first. ${n} × 2 + 1 = ${n*2+1}`]);
        break;
      case 'Function':
        fns.push(S.fn('double_it',['x'],[S.return(bin('*',v('x'),2),'ret')],'int','fn'));
        printed = E.call('double_it',[v('n')]);
        frames.push(['out','Call the function with '+n],['fn','x = '+n],['ret','Return '+n*2]);
        break;
      default: {
        const list = select.value === 'List';
        const values = list ? [2,n,3] : Array.from({length:n},(_,i)=>i+1);
        if (list) {
          main.push(S.decl('nums',E.list([2,v('n'),3]),null,'list'));
          frames.push(['list','Values in order · '+values.join(', ')]);
        }
        const filtered = select.value === 'Sum even values';
        const add = S.augAssign('total','+',v('i'),'add');
        const body = filtered ? [S.if(bin('==',bin('%',v('i'),2),0),[add],[],null,'test')] : [add];
        main.push(S.decl('total',0,null,'init'), list ? S.forEach('i','nums',body,'loop')
          : S.forRange('i',1,bin('+',v('n'),1),1,body,'loop'));
        frames.push(['init','total = 0']);
        let sum = 0;
        for (const i of values) {
          frames.push(['loop',`i = ${i}, total = ${sum}`]);
          if (filtered) {
            frames.push(['test', i%2 ? `${i} is odd. Skip it. The total stays ${sum}.` : `${i} is even. Add it next.`]);
            if (i%2) continue;
          }
          frames.push(['add',`total = ${sum} + ${i} = ${sum+i}`]);
          sum += i;
        }
      }
    }
    if (printed) main.push(S.print(printed,'out'));
    const p = program(fns,main);
    source = render(p,lang,{lineNumbers:true});
    frames.push([printed ? 'out' : n>=5 ? 'yes' : 'no','Output · '+run(p).output.join(', ')]);
    show(0);
  }
  prev.onclick = () => show(index-1);
  next.onclick = () => show(index+1);
  end.onclick = () => show(frames.length-1);
  select.selectedIndex = initial;
  select.onchange = el.querySelector('input').oninput = build;
  build();
}

function graphLab(el, topic) {
  const quad = topic === 'quadratic-roots';
  el.innerHTML = `<p>${quad ? 'Slide the vertex. Where does the curve cross or touch the x-axis?' : 'Change the slope and intercept. Watch where the line crosses each axis.'}</p>
    <div class="example-pair"><div>${quad ? slider('a','Vertex x',-3,3,1) : slider('a','Slope',-3,3,2)}
    ${slider('b',quad ? 'Vertex y' : 'Intercept',-4,4,-2)}${slider('x','Probe x',-5,5,0)}
    ${button('reset','Reset example')}</div><div class="plot"></div></div><div role="status"></div>`;
  function draw() {
    const a = val(el,'a'), b = val(el,'b'), x = val(el,'x');
    const f = t => (quad ? (t-a)**2 : a*t)+b;
    const term = n => (n < 0 ? ' − ' : ' + ')+Math.abs(n);
    const eq = (quad ? '(x'+term(-a)+')²' : a+'x')+term(b);
    const label = `y = ${eq} · At x = ${x}, y = ${f(x)}`;
    const path = Array.from({length:241},(_,i) => `${i-120},${-20*f((i-120)/20)}`).join(' ');
    el.querySelector('.plot').innerHTML = `<svg viewBox="-132 -132 264 264" role="img" aria-label="${esc(label)}">
      <g stroke="currentColor" opacity=".14">${Array.from({length:13},(_,i)=>`<path d="M-120 ${20*i-120}h240 M${20*i-120} -120v240"/>`).join('')}</g>
      <path stroke="currentColor" d="M-120 0h240 M0 -120v240"/>
      <g fill="currentColor" font-size="12"><text x="120" y="-5">x</text><text x="6" y="-118">y</text>
      <text x="-111" y="14">−5</text><text x="96" y="14">5</text><text x="5" y="-96">5</text><text x="5" y="105">−5</text></g>
      <polyline points="${path}" fill="none" stroke="var(--accent)" stroke-width="3"/>
      <path d="M${20*x} 0V${-20*f(x)}" stroke="currentColor" stroke-dasharray="4 3"/>
      <circle cx="${20*x}" cy="${-20*f(x)}" r="5" stroke="var(--surface)" fill="currentColor"/></svg>`;
    el.querySelector('[role=status]').textContent = label+(Math.abs(f(x))>6 ? ' · Point outside grid' : '');
  }
  el.oninput = draw;
  draw();
}
