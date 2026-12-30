import { button, slider, val, plot, note, num, playback } from './lab-controls.js';

export function geometryLab(el, topic) {
  el.innerHTML = `<label>Shape <select><option>Right triangle</option><option>Rectangle</option><option>Box</option></select></label>
    <div class="example-pair"><div>${slider('w','Base',1,12,6)}${slider('h','Height',1,8,4)}${slider('d','Depth',1,6,3)}
    Drag the top right dot or use the sliders.</div><div class="lab-figure"></div></div>
    <div role="status"></div><div>${button('reset','Reset example')}</div>`;
  const select = el.querySelector('select'), fig = el.querySelector('.lab-figure');
  select.selectedIndex = topic === 'volume' ? 2 : topic === 'perimeter-area' ? 1 : 0;
  fig.style.touchAction = 'none';
  function draw() {
    const w = val(el,'w'), h = val(el,'h'), d = val(el,'d');
    const x = 44+16*w, y = 164-16*h, z = 6*d;
    const triangle = !select.selectedIndex, box = select.selectedIndex === 2;
    el.querySelector('[data-var=d]').parentElement.hidden = !box;
    const angle = Math.atan2(h,w)*180/Math.PI;
    const radius = Math.min(24,10*w);
    const theta = angle*Math.PI/180;
    const result = triangle
      ? `Angles 90°, ${num(angle)}°, ${num(90-angle)}° · Hypotenuse √(${w}² + ${h}²) = ${num(Math.hypot(w,h))} · Area ${num(w*h/2)}`
      : box ? `Volume ${w} × ${h} × ${d} = ${w*h*d} · Surface area ${2*(w*h+w*d+h*d)}`
      : `Area ${w} × ${h} = ${w*h} · Perimeter 2 × (${w} + ${h}) = ${2*(w+h)}`;
    const sides = box ? `<path d="M44 ${y} l${z} -${z/2} H${x+z} V${164-z/2} L${x} 164 M${x} ${y} l${z} -${z/2}" fill="none" stroke="currentColor"/>${note(x+z+16,y,d)}` : '';
    fig.innerHTML = plot(result,`${sides}<path d="M44 164 H${x} V${y} ${triangle?'':'H44'} Z" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="2"/>
      ${triangle ? `<path d="M${x-9} 164v-9h9 M${44+radius} 164 A${radius} ${radius} 0 0 0 ${44+radius*Math.cos(theta)} ${164-radius*Math.sin(theta)}" stroke="currentColor" fill="none"/>${note(44+8*w,148-8*h,num(angle)+'°')}` : ''}
      ${note(44+8*w,182,w)}${note(x+14,164-8*h,h)}
      <circle cx="${x}" cy="${y}" r="7" fill="var(--accent)"/>`);
    el.querySelector('[role=status]').textContent = result;
  }
  function drag(e) {
    const svg = fig.firstElementChild;
    const p = new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    for (const [name,n] of [['w',(p.x-44)/16],['h',(164-p.y)/16]]) {
      const input = el.querySelector('[data-var='+name+']');
      input.value = Math.round(n);
      input.nextElementSibling.value = input.value;
    }
    draw();
  }
  fig.onpointerdown = e => { fig.setPointerCapture(e.pointerId); drag(e); };
  fig.onpointermove = e => { if (fig.hasPointerCapture(e.pointerId)) drag(e); };
  el.oninput = draw;
  draw();
}

export function motionLab(el, topic) {
  el.innerHTML = `<label>Simulation <select><option>Forces and motion</option><option>Projectile</option></select></label>
    <div class="example-pair"><div class="lab-inputs"></div><div class="lab-figure"></div></div>
    <div class="lab-play"></div><div role="status"></div><div>${button('reset','Reset example')}</div>`;
  const select = el.querySelector('select'), inputs = el.querySelector('.lab-inputs');
  select.selectedIndex = topic === 'motion-equations' ? 1 : 0;
  function setup() {
    inputs.innerHTML = select.selectedIndex
      ? slider('v','Speed (m/s)',1,30,20)+slider('a','Angle (°)',5,85,45)+'Level ground, no drag. Gravity = 9.81 m/s². The grid fits the flight, with equal scales on both axes.'
      : slider('m','Mass (kg)',1,10,2)+slider('r','Right (N)',0,20,10)+slider('l','Left (N)',0,20,4)+'Starts at rest. Horizontal forces only. The track fits the final displacement.';
    build();
  }
  function build() {
    const projectile = select.selectedIndex === 1;
    const fig = el.querySelector('.lab-figure'), status = el.querySelector('[role=status]');
    if (projectile) {
      const angle = val(el,'a')*Math.PI/180, speed = val(el,'v');
      const vx = speed*Math.cos(angle), vy = speed*Math.sin(angle), duration = 2*vy/9.81;
      const range = duration*vx, peak = vy*vy/19.62;
      const scale = Math.min(280/range,120/peak);
      const point = p => `${20+range*scale*p},${162-4*peak*scale*p*(1-p)}`;
      const path = Array.from({length:41},(_,i)=>point(i/40)).join(' ');
      playback(el,41,i => {
        const t = duration*i/40, y = vy*t-4.905*t*t;
        const text = `${num(t)} s · x = ${num(vx*t)} m · height = ${num(y)} m · vertical velocity = ${num(vy-9.81*t)} m/s`;
        fig.innerHTML = plot(text,`<path d="M20 22V162H300" fill="none" stroke="currentColor"/>
          <polyline points="${path}" stroke="var(--accent)" fill="none" stroke-dasharray="4 3" stroke-width="2"/>
          ${note(160,24,'Peak '+num(peak)+' m')+note(160,182,'Range '+num(range)+' m')}
          <circle cx="${20+range*scale*i/40}" cy="${162-y*scale}" r="7" fill="var(--accent)"/>`);
        status.textContent = text;
      },120);
    } else {
      const r = val(el,'r'), l = val(el,'l'), m = val(el,'m'), a = (r-l)/m;
      const arrow = (n,s) => n ? `<g transform="translate(${160+22*s} 55) scale(${s} 1)" fill="var(--accent)">
        <rect width="${5*n}" y="-2" height="4"/><path d="M${5*n} -6l9 6-9 6Z"/></g>` : '';
      playback(el,31,i => {
        const t = i/10, x = a*t*t/2;
        const text = `Net force ${r-l} N ÷ ${m} kg = ${num(a)} m/s² · ${num(t)} s · velocity ${num(a*t)} m/s · displacement ${num(x)} m`;
        fig.innerHTML = plot(text,`${note(85,28,l+' N')+note(235,28,r+' N')+arrow(l,-1)+arrow(r,1)}
          <rect x="138" y="35" width="44" height="40" rx="4" fill="var(--accent-soft)"/>${note(160,60,m+' kg')}
          <path d="M20 145H300M160 139v12" stroke="currentColor"/>
          <rect x="${149+125*Math.sign(a)*(i/30)**2}" y="123" width="22" height="22" rx="3" fill="var(--accent)"/>
          ${note(160,174,'Start · 0 m')}`);
        status.textContent = text;
      },100);
    }
  }
  inputs.oninput = build;
  select.onchange = setup;
  setup();
}
