import { button, slider, val, plot, note, playback } from './lab-controls.js';

// Snapshots are bounded by the controls. The learner can go backwards without rerunning a quiz.
function sortFrames(input, mode) {
  const a = input.slice(), frames = [];
  let comparisons = 0, swaps = 0;
  const save = (text, i=-1, j=-1) => frames.push({ values:a.slice(), i, j,
    text: `${text} · Comparisons ${comparisons} · Swaps ${swaps}` });
  function compare(i,j) {
    comparisons++;
    save(`Compare ${a[i]} and ${a[j]}`,i,j);
    return a[i]>a[j];
  }
  function swap(i,j) {
    [a[i],a[j]] = [a[j],a[i]];
    swaps++;
    save(`Swap positions ${i+1} and ${j+1}`,i,j);
  }
  save('Sort from smallest to largest.');
  for (let k=0;k<a.length-1;k++) {
    if (mode==='Bubble sort') {
      for (let i=0;i<a.length-k-1;i++) if (compare(i,i+1)) swap(i,i+1);
      save(`Pass ${k+1} · The largest remaining value is in position ${a.length-k}.`);
    } else if (mode==='Selection sort') {
      let min=k;
      for (let i=k+1;i<a.length;i++) if (compare(min,i)) min=i;
      if (min!==k) swap(k,min);
      save(`Pass ${k+1} · Position ${k+1} holds the smallest remaining value.`);
    } else {
      for (let i=k+1;i>0 && compare(i-1,i);i--) swap(i-1,i);
      save(`Pass ${k+1} · The first ${k+2} values are sorted.`);
    }
  }
  save('Sorted · '+a.join(', '));
  return frames;
}

function sorting(el, mode) {
  const raw = el.querySelector('input').value.trim().split(/[\s,]+/);
  const fig = el.querySelector('.lab-figure'), status = el.querySelector('[role=status]');
  const bar = el.querySelector('.lab-play');
  bar.hidden = raw.length<2 || raw.length>9 || raw.some(s=>!/^\d{1,2}$/.test(s) || Number(s)<1);
  if (bar.hidden) {
    bar.replaceChildren();
    fig.replaceChildren();
    status.textContent = 'Enter 2–9 whole numbers from 1 to 99, separated by commas or spaces.';
    return;
  }
  const input = raw.map(Number), frames = sortFrames(input,mode);
  const width = 300/input.length, max = Math.max(...input);
  playback(el,frames.length,k=>{
    const {values,i,j,text} = frames[k];
    fig.innerHTML = plot(text+' · '+values.join(', '),values.map((v,p)=>{
      const x = 10+width*p, h = v/max*132, active = p===i || p===j;
      return `<rect x="${x+4}" y="${158-h}" width="${width-8}" height="${h}" rx="3"
        fill="${active?'var(--accent)':'var(--accent-soft)'}" stroke="var(--accent)"/>
        ${note(x+width/2,151-h,v)}${note(x+width/2,180,active?'▲':p+1)}`;
    }).join(''));
    status.textContent = text;
  },480);
}

function recursion(el) {
  const nodes = [], frames = [];
  let leaves = 0;
  function visit(n,depth,parent) {
    const id = nodes.length;
    const node = { n, parent, y:20+depth*37, enter:frames.length };
    nodes.push(node);
    frames.push({id,text:`Call F(${n})`});
    let value;
    if (n<2) {
      value = n;
      node.x = leaves++;
    } else {
      const left = visit(n-1,depth+1,node), right = visit(n-2,depth+1,node);
      value = left.value+right.value;
      node.x = (left.x+right.x)/2;
      node.sum = left.value+' + '+right.value;
    }
    node.value = value;
    node.exit = frames.length;
    frames.push({id,text:`${n<2?'Base case':'Return'} · F(${n}) = ${node.sum ? node.sum+' = ' : ''}${value}`});
    return node;
  }
  visit(val(el,'n'),0,null);
  for (const node of nodes) node.x = 22+node.x*276/(leaves-1);
  playback(el,frames.length,k=>{
    const {id,text} = frames[k];
    const visible = nodes.filter(node=>node.enter<=k);
    const edges = visible.map(({x,y,parent})=>parent ?
      `<path d="M${parent.x} ${parent.y}L${x} ${y}" fill="none" stroke="currentColor"/>` : '').join('');
    const calls = visible.map(({x,y,n,value,exit},j)=>`<rect x="${x-18}" y="${y-13}" width="36" height="26" rx="8"
      fill="${k>=exit?'var(--accent-soft)':'var(--surface)'}" stroke="${j===id?'var(--accent)':'var(--line)'}" stroke-width="${j===id?3:1}"/>
      ${note(x,y+4,k>=exit?'='+value:'F'+n)}`).join('');
    el.querySelector('.lab-figure').innerHTML = plot(text,edges+calls);
    el.querySelector('[role=status]').textContent = `${text} · ${visible.length} ${visible.length===1?'call':'calls'} so far`;
  });
}

function memoryLab(el) {
  const n = val(el,'value');
  const steps = ['Create list A and point x at it.', 'Assign y = x. Both names refer to list A.',
    'Copy x into z. List B has its own storage.', `Set y[0] to ${n}. The change is visible through x as well.`,
    'Set z[1] to 8. Only list B changes.'];
  playback(el,steps.length,i=>{
    const a = [i>=3?n:2,5], b = [2,i>=4?8:5];
    const cell = (x,y,v) => `<rect x="${x}" y="${y-17}" width="45" height="34" fill="var(--accent-soft)" stroke="var(--accent)"/>${note(x+22,y+4,v)}`;
    const list = (name,y,values) => note(165,y+4,name)+cell(190,y,values[0])+cell(235,y,values[1]);
    const link = (name,y,to) => note(38,y+4,name)+`<path d="M52 ${y} L126 ${to}h16m-7 -6l7 6-7 6" stroke="currentColor" stroke-width="2" fill="none"/>`;
    el.querySelector('.lab-figure').innerHTML = plot(steps[i],
      link('x',30,58)+list('A',58,a)+(i>=1?link('y',86,58):'')+(i>=2?link('z',145,145)+list('B',145,b):''));
    el.querySelector('[role=status]').textContent = steps[i]+' A = ['+a.join(', ')+']'+(i>=2?' · B = ['+b.join(', ')+']':'');
  },1200);
}

export function algorithmLab(el,topic) {
  el.innerHTML = `<label>Model <select><option>Bubble sort</option><option>Insertion sort</option><option>Selection sort</option>
    <option>Recursion tree</option><option>Shared memory</option></select></label>
    <div class="lab-inputs"></div><div class="lab-figure"></div><div class="lab-play"></div>
    <div role="status"></div><div>${button('reset','Reset example')}</div>`;
  const select = el.querySelector('select'), inputs = el.querySelector('.lab-inputs');
  select.selectedIndex = ['functions','complexity'].includes(topic) ? 3 :
    ['lists-strings','data-structures'].includes(topic) ? 4 : 0;
  function setup() {
    const index = select.selectedIndex;
    el.querySelector('.lab-play').hidden = false;
    if (index===3) {
      inputs.innerHTML = slider('n','Fibonacci input',2,5,4)+'F(0) = 0, F(1) = 1. Each larger call adds F(n − 1) and F(n − 2). The outline follows the current call. Returned values begin with =.';
      inputs.oninput = () => recursion(el);
    } else if (index===4) {
      inputs.innerHTML = slider('value','New first item',6,99,9)+'Reference model with zero-based indexing. Arrows connect names to lists. Copying a list of numbers creates independent storage.';
      inputs.oninput = () => memoryLab(el);
    } else {
      if (!inputs.querySelector('input[type=text]')) {
        inputs.innerHTML = `<label>Values <input type="text" maxlength="50" value="5, 2, 4, 1, 3"></label>Triangles mark the active pair. Positions start at 1.`;
      }
      inputs.oninput = () => sorting(el,select.value);
    }
    inputs.oninput();
  }
  select.onchange = setup;
  setup();
}
