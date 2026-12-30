// Every adjacent relation is present, so there is exactly one ordering.
function lockers(rng, difficulty) {
  const n = difficulty === "easy" ? 3 : 4;
  const items = rng.shuffle(["The book","The shoe box","The towel","The lamp","The toy","The clock","The pen","The hat"]).slice(0,n);
  const bins = items.map((_,i) => String(i+1));
  const clues = items.slice(1).map((item,i) => difficulty === "easy"
    ? item + " is in locker " + (i+2) + "."
    : item + " is in a higher-numbered locker than " + items[i].toLowerCase() + ".");
  if (difficulty === "hard") {
    clues[0] = items[0] + " is two locker numbers below " + items[2].toLowerCase() + ".";
    clues[1] = items[1] + " is in neither the first nor the last locker.";
  }
  const parts = rng.shuffle(items).map((name,i) => ({
    id:"slot"+i,label:name,ask:"Which locker holds this delivery?",answerType:"choice",
    choices:bins,answer:String(items.indexOf(name)+1),hint:"Remove lockers already assigned to other deliveries."
  }));
  const reasoning = difficulty === "hard" ? "The two-locker gap cannot end at 4 because another delivery is higher. It runs from 1 to 3."
    : difficulty === "easy" ? "Fill the stated positions first. The remaining delivery takes the free locker." : "Link all comparisons from lowest to highest.";
  return { answerType:"multi", parts, params:{items}, prompt:"Match one delivery to each locker, numbered 1 to "+n+".\n\n- "+rng.shuffle(clues).join("\n- "),
    hints:["Use each locker exactly once. Compare all the clues before choosing."], explanation:"1. "+reasoning+"\n2. "+items.map((v,i)=>v+" → "+(i+1)).join(", ")+"." };
}
export function generate({ subtopic, difficulty, rng }) {
  if (subtopic === "lockers") return lockers(rng,difficulty);
  const n = { easy: 4, medium: 5, hard: 7 }[difficulty];
  const order = rng.shuffle(["Draft","Check","Plan","Build","Import","Export","Review","Archive","Print","Edit"]).slice(0,n);
  const pairs = order.slice(1).map((next,i) => [order[i], next]);
  const clues = pairs.map(([a,b],i) => difficulty !== "easy" && i % 2 ? b+" happens after "+a : a+" comes before "+b);
  if (difficulty === "hard") {
    // Replace one edge by a position constraint. The endpoints of the two chains are fixed by ranks.
    clues.splice(2,1,order[2]+" is third",order[3]+" is fourth");
    clues.push(order[5]+" follows "+order[1]);
  }
  return { prompt: "Arrange these independent tasks from first to last. Use only the clues.\n\n- "+rng.shuffle(clues).join("\n- "),
    answerType:"tiles", answer:order.join(" "), tiles:rng.shuffle(order), useAll:true, fuzzy:false,
    hints:["Rewrite every clue as an arrow from the earlier task to the later one."],
    explanation:"1. Link the tasks in pairs. "+pairs.map(p=>p.join(" → ")).join(", ")+".\n2. Read the chain from its starting point. **"+order.join(" → ")+"**.",
    params:{pairs} };
}
export function verify(q,answer) {
  if (q.params.items) return q.parts.every(p=>q.params.items[Number(answer[p.id])-1]===p.label);
  const list=answer.split(" ");
  return new Set(list).size===q.tiles.length && q.params.pairs.every(([a,b])=>list.includes(a) && list.indexOf(b)===list.indexOf(a)+1);
}

export function diagnose(q, value) {
  if (q.answerType === "multi") return null;
  const tasks = value.trim().split(/\s+/);
  for (const line of q.prompt.split("\n")) {
    const clue = /^- (\w+) (comes before|happens after|follows) (\w+)$/.exec(line);
    if (!clue) continue;
    const first = tasks.indexOf(clue[1]), last = tasks.indexOf(clue[3]);
    if (first >= 0 && last >= 0 && (first < last) !== (clue[2] === "comes before"))
      return "Your order reverses this clue. " + line.slice(2) + ".";
  }
  return null;
}
