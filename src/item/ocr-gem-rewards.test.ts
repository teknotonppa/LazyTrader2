import {describe,it,expect} from "vitest";
import {gemReward,matchNames,rewardRows,unpricedRewards,inList,type ScreenLine} from "./screen-read";
// Visible game names from Runeshape Combinations, also public game data.
// These are text-level regression inputs, not a claim that Windows OCR was executed.
const names=["Support: Healing Runes","Skill: Skyfall","Skill: Triskelion Cascade","Skill: Runic Reprieve","Skill: Leylines","Skill: Animus Exchange"];
const lines:ScreenLine[]=names.map((text,i)=>({text,x:300,y:80+i*47,width:220,height:20}));
it("does not price Skill/Support names as a homonymous rune or incomplete gem variant",()=>{
 const priced=matchNames(lines,["Healing Runes","Skyfall","Animus Exchange (Level 16)","Rune of Healing"]);
 expect(priced).toEqual([]);
 expect(unpricedRewards(lines,priced)).toHaveLength(6);
 expect(inList(unpricedRewards(lines,priced))).toHaveLength(6);
});
it("can retain an all-unquoted gem list without requiring one priced currency row",()=>{
 expect(matchNames(lines,names).map(m=>m.name)).toEqual(names);
});
it("does not use a tooltip level to assign a price to a different reward row",()=>{
 const tooltip={text:"Level: 16",x:580,y:236,width:100,height:20};
 expect(matchNames([...lines,tooltip],["Animus Exchange (Level 16)"])).toEqual([]);
});

// What Windows' English OCR read on a real capture of the window: the same engine as LazyPoe2, called from
// PowerShell. LazyPoe2 enlarges the screen twice up to 1600 px high, and reads it as it is above that.
const at=(text:string,x:number,y:number,width:number,height:number):ScreenLine=>({text,x,y,width,height});
const rows=(fragments:ScreenLine)=>[
 at("Skill Level 20: Conductive Runes",525,278,548,30),
 at("Skill Level 20: Repulsion",664,373,407,39),
 at("Skill Level 20: Frostflame Nova",552,468,522,30),
 fragments,
 at("Skill Level 20: Eternal March",591,658,481,30),
 at("Skill Level 20: Detonate Living",564,753,510,39),
 at("Verisium Pile",848,848,225,30),
 at("Support: Concussive Runes",614,945,460,37),
 at("Skill: Conductive Runes",675,1038,399,30),
 at("Skill: Repulsion",814,1133,258,39),
 at("Skill: Frostflame Nova",702,1228,373,30),
];
const READS={
 enlarged:[at("Ruwesbape Combim\ufffdows",412,192,341,44),...rows(at("Skill Level 20: Fragments Of The Past",516,564,559,35))],
 // The word "Skill" of one row is lost.
 "as it is":[at("Ruweshape C00imt10L6",411,180,342,56),...rows(at("Level 20: Fragments Of The Past",592,564,483,35))],
};
const QUOTED=["Verisium Pile","Conductive Runes","Concussive Runes","Greater Conductive Runes","Uncut Skill Gem (Level 20)","Repulsion (Level 19)","Skill Level 19: Repulsion","Support Level 20: Repulsion"];
const labelled=(read:ScreenLine[],quoted=QUOTED)=>{
 const priced=matchNames(read,quoted);
 const kept=new Set(rewardRows<ScreenLine>(read,[...priced,...unpricedRewards(read,priced)]));
 return {priced:priced.filter(m=>kept.has(m)),rows:[...kept].sort((a,b)=>a.y-b.y).map(l=>l.text)};
};
const LOOT=["GREATER STORM RUNE","EXALTED ORB","DIVINE ORB","CHAOS ORB","REGAL SHARD","ORB OF AUGMENTATION","ORB OF TRANSMUTATION","VAAL ORB","ORB OF ALCHEMY","ORB OF CHANCE","ORB OF ANNULMENT","MIRROR OF KALANDRA"];
describe.each(Object.entries(READS))("a whole Runeshape window with gems of a level, read %s",(_,read)=>{
 const all=read.slice(1).map(l=>l.text);
 it("labels its eleven rows, in order, and prices only the one quoted",()=>{
  const found=labelled(read);
  expect(found.rows).toEqual(all);
  expect(found.priced.map(m=>m.name)).toEqual(["Verisium Pile"]);
 });
 it("keeps them all with more loot than rows on the ground",()=>{
  const loot=LOOT.map((text,i)=>at(text,1500-5*text.length,300+30*i,10*text.length,16));
  const found=labelled([...read,...loot],[...QUOTED,"Greater Storm Rune","Exalted Orb","Divine Orb","Chaos Orb","Regal Shard","Orb of Augmentation","Orb of Transmutation","Vaal Orb","Orb of Alchemy","Orb of Chance","Orb of Annulment","Mirror of Kalandra"]);
  expect(found.rows).toEqual(all);
 });
 it("prices a gem quoted at that very level, on its row only",()=>{
  for(const name of ["Repulsion (Level 20)","Skill Level 20: Repulsion"])
   expect(labelled(read,[...QUOTED,name]).priced.map(m=>[m.name,m.y])).toEqual([[name,373],["Verisium Pile",848]]);
 });
});
it("knows a gem reward through the OCR's usual slips",()=>{
 const skill=(level:number|undefined,name="Eternal March")=>({kind:"skill",level,name});
 for(const text of ["Skill Level 20: Eternal March","Ski11 Leve1 2O; Eternal March","SkiIl LeveI 20 : Eternal March","SkillLevel20:Eternal March","Skill Level 20. Eternal March","Skill Level 20 Eternal March"]) expect(gemReward(text),text).toEqual(skill(20));
 expect(gemReward("Support Level 3: Rain of Blades")).toEqual({kind:"support",level:3,name:"Rain of Blades"});
 expect(gemReward("Skill: Eternal March")).toEqual(skill(undefined));
 expect(gemReward("Level 20: Eternal March")).toEqual({kind:undefined,level:20,name:"Eternal March"});
 for(const text of ["Level: 16","Level 78, 100 Str","Level up: buying orbs","Skill Level 20","Skill Gems","Supported Skills: none","Grants Skill: Level 17 Malice","Uncut Skill Gem (Level 20)"]) expect(gemReward(text),text).toBeUndefined();
});
it("never takes a price when the level or the name isn't surely the same",()=>{
 const one=(text:string,name:string)=>matchNames([at(text,0,0,300,30)],[name]).map(m=>m.name);
 // A level that can't be read is no level at all, not a gem without one.
 expect(one("Skill Level Z0: Eternal March","Skill: Eternal March")).toEqual([]);
 expect(one("Skill Level Z0: Eternal March","Eternal March (Level 20)")).toEqual([]);
 expect(one("Skill Level 20: Conductive Runes","Concussive Runes (Level 20)")).toEqual([]);
 expect(one("Skill Level 20: Rapid Attacks II","Rapid Attacks I (Level 20)")).toEqual([]);
 expect(one("Level 20: Eternal March","Skill Level 20: Eternal March")).toEqual([]);
 expect(one("Skill Level 2O: EternaI March","Eternal March (Level 20)")).toEqual(["Eternal March (Level 20)"]);
});
