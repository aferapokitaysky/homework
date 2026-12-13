import {categoryCode, type EventCategory} from "@/lib/events";

const palettes:Record<string,[string,string,string]>={
 music:["#fa572d","#341932","#ffcaca"], sport:["#c9ed66","#1d452e","#fbf7d7"], it:["#3553d9","#b3dbff","#100f38"], art:["#f2aacd","#a72032","#feec90"], food:["#ffc050","#78252c","#fdf3db"],party:["#45265b","#ff92ce","#f15934"],festival:["#f5dc31","#ec4324","#282124"],gathering:["#a9dfce","#156459","#fdf5d9"]
};
export function Poster({category}:{category:EventCategory}){
const key=categoryCode(category);
const [paper,ink,accent]=palettes[key]??palettes.gathering;
return <svg className="poster" viewBox="0 0 100 112" aria-hidden="true" style={{background:paper}}>
{key==="music"||key==="party"?<g transform="rotate(-24 50 56)">{Array.from({length:9},(_,i)=><ellipse key={i} cx={50} cy={10+i*12} rx={43} ry={14} fill={ink} stroke={paper} strokeWidth="1.6"/>)}<ellipse cx="50" cy="46" rx="14" ry="5" fill={accent}/></g>:
key==="sport"||key==="festival"?<g transform="rotate(35 50 56)">{Array.from({length:7},(_,i)=><rect key={i} x={-9+i*6} y={-40+i*6} width={106-i*12} height={204-i*12} rx={53-i*6} stroke={ink} strokeWidth="3" fill="none"/>)}<circle cx="43" cy="42" r="22" fill={accent}/></g>:
key==="it"?<g transform="rotate(-16 50 56)">{Array.from({length:6},(_,i)=><path key={i} d={`M8 ${40+i*11}l42 -24 42 24 -42 24Z`} fill={i===0?accent:ink} stroke={paper} strokeWidth="2"/> )}</g>:
key==="food"?<g><circle cx="38" cy="66" r="53" fill={accent}/><circle cx="38" cy="66" r="43" stroke={ink} strokeWidth="2" fill="none"/><circle cx="38" cy="66" r="28" fill={ink}/><path d="M80 0v58l-9 6v49h7V64l9-6V0" fill={ink}/></g>:
<g>{Array.from({length:12},(_,i)=><ellipse key={i} cx="50" cy="19" rx="12" ry="31" fill={ink} transform={`rotate(${i*30} 50 56)`}/>)}<circle cx="50" cy="56" r="22" fill={accent}/></g>}
</svg>
}