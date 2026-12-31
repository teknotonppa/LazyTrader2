import { isTrialKey, type ParsedItem } from "./parser";
/** The gem's own numbers to search for; one left out isn't asked. */
export interface GemWants { level?: number; quality?: number; sockets?: number }
/** What the copy shows. Lineage gems have no level, no sockets and no quality. */
export const gemWants = (item:ParsedItem):GemWants => ({level:item.gem?.level,quality:item.quality||undefined,sockets:item.gem?.supportSockets});
/** Official trade2 filter IDs were read from /api/trade2/data/filters. */
export function gemQuery(item:ParsedItem,status:string="securable",corrupted:"any"|"true"|"false"="any",want:GemWants=gemWants(item)):object{
 const misc:Record<string,unknown>={};
 // Only when the user asks for it: Corrupted gems are searched with the others.
 if(corrupted!=="any")misc.corrupted={option:corrupted};
 if(want.level!==undefined)misc.gem_level={min:want.level,max:want.level};
 if(want.sockets!==undefined)misc.gem_sockets={min:want.sockets};
 return {query:{status:{option:status},type:item.baseType,stats:[{type:"and",filters:[]}],filters:{
  type_filters:{filters:{category:{option:"gem"},...(want.quality?{quality:{min:want.quality}}:{})}},misc_filters:{filters:misc},
 }},sort:{price:"asc"}};
}
/** An unidentified item too: searched by its base and rarity, among unidentified ones (see tradeQuery). */
export function canPriceCheck(item:ParsedItem):boolean{
 // Trial keys (Inscribed Ultimatum, Barya: Currency rarity) too, by their area level (LazyTrader 2).
 return (!!item.gem || isTrialKey(item) || ["Normal","Magic","Rare","Unique"].includes(item.rarity));
}
