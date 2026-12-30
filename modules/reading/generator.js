const places = ["studio","gallery","library","workshop","theatre","garden","museum","pool"];
export function generate({difficulty,rng}) {
  const place=rng.pick(places), day=rng.pick(["Monday","Tuesday","Wednesday","Thursday","Friday"]);
  const [a,b,c,d]=rng.shuffle(["Blue","Green","Amber","Red","Purple","Silver","Orange","Gold"]);
  const easy=difficulty==="easy", hard=difficulty==="hard";
  const rule = easy ? "Only teams with a booking can enter." :
    "Teams need a booking unless they have a guest pass." + (hard ? " A guest pass is invalid on "+day+" unless it is signed." : "");
  const lines = [a+" has a booking and no pass.",b+" has no booking and "+(hard?"an unsigned":"a")+" guest pass.",
    c+" has neither a booking nor a pass.",d+" has no booking and "+(hard?"a signed":"a")+" guest pass."];
  const answer=easy?a:hard?[a,d].sort().join(" and "):[a,b,d].sort().join(" and ");
  const wrong = easy ? { [b]:"A pass alone is insufficient under this notice.",[c]:"This team has no booking.",[d]:"The notice requires a booking even for pass holders." }
    : hard ? { [a]:"Check the exception for signed passes.", [[a,c].sort().join(" and ")]:"The "+c+" team has neither credential.",
        [[a,b].sort().join(" and ")]:"An unsigned pass is invalid that day. The signed pass still counts." }
      : { [[a,b,c].sort().join(" and ")]:"The "+c+" team has neither credential.",
          [[a,c,d].sort().join(" and ")]:"Check which teams hold passes.",
          [[b,c,d].sort().join(" and ")]:"A booking alone still qualifies." };
  return { prompt:"**"+place.toUpperCase()+" · "+day+"**\n\n"+rule+"\n\n"+rng.shuffle(lines).join(" ")+"\n\nWhich option lists everyone who can enter today?",
    answerType:"choice",answer,choices:rng.shuffle([answer,...Object.keys(wrong)]),choiceWhy:wrong,
    hints:["First identify the team with a booking. Then read the rule about passes."],
    explanation:"1. "+a+" qualifies by booking. "+c+" has no credentials.\n2. "+(easy?"Passes do not replace bookings.":hard?"Only "+d+" has a signed pass.":b+" and "+d+" both qualify by pass."),
    params:{a,b,d,easy,hard} };
}
export function verify(q,answer) {
  const {a,b,d,easy,hard}=q.params;
  const allowed=[a,...(easy?[]:hard?[d]:[d,b])];
  return new Set(q.choices).size===4 && answer.split(" and ").length===allowed.length && allowed.every(x=>answer.split(" and ").includes(x));
}
