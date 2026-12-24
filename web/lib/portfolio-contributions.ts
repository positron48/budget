import type {GetTrackerContributionsResponse,TrackerContribution} from "@/proto/budget/v1/investment_nav_pb";
import {positionSum,positionDecimal,type Fraction} from "@/lib/investment-positions";
import {historySelectionEqual} from "./portfolio-history";
import {add,negate,divide} from "@/lib/portfolio-tracker";
export type ContributionScope={ledgerIds:string[];groupIds:string[];instrumentKeys?:string[];currency:string;fxPolicyKey:string;fromDate:string;toDate:string;fxPolicyVersion:bigint;fxMode:string;classificationVersion:bigint};
type API={getTrackerContributions(input:Omit<ContributionScope,"fxPolicyVersion"|"fxMode"|"classificationVersion">,options:{signal:AbortSignal}):Promise<GetTrackerContributionsResponse>};
const equal=(a:Fraction,b:Fraction)=>BigInt(a.numerator)*BigInt(b.denominator)===BigInt(b.numerator)*BigInt(a.denominator);
export async function loadPortfolioContributions(api:API,scope:ContributionScope,signal:AbortSignal){
 const {fxPolicyVersion,fxMode,classificationVersion,...q}=scope;signal.throwIfAborted();const p=await api.getTrackerContributions(q,{signal});signal.throwIfAborted();
 const valid=(v?:Fraction)=>!v||/^-?[0-9]+$/.test(v.numerator)&&/^[1-9][0-9]*$/.test(v.denominator);
 if(p.convention!=="recorded_securities_pnl_attribution_v1"||p.fromDate!==q.fromDate||p.toDate!==q.toDate||p.currency!==q.currency||p.fxPolicyKey!==q.fxPolicyKey||p.fxPolicyVersion!==fxPolicyVersion||p.fxMode!==fxMode||!/^[a-f0-9]{64}$/.test(p.basisKey)||p.rows.length>10020||!p.knownProfit||![p.profit,p.knownProfit].every(valid)||!p.reason&&!p.profit)throw new Error("invalid_contributions");
 if(q.groupIds.length&&p.classificationVersion!==classificationVersion)throw new Error("history_changed");
 if(!historySelectionEqual(p.instrumentKeys,q.instrumentKeys)||!historySelectionEqual(p.groupIds,q.groupIds))throw new Error("invalid_contribution_scope");
 const selection=q.groupIds.length>0||!!q.instrumentKeys?.length;
 const seen=new Set<string>();for(const r of p.rows){const id=r.ledgerId+"\0"+r.instrumentKey;if(seen.has(id)||!q.ledgerIds.includes(r.ledgerId)||![r.opening,r.closing,r.flow,r.profit,r.openingQuantity,r.closingQuantity,r.profitShare].every(valid)||[r.opening,r.closing,r.openingQuantity,r.closingQuantity].some(v=>v&&BigInt(v.numerator)<0n)||!r.reason&&(!r.profit||!r.flow||!r.opening||!r.closing)||!r.inScope&&(!selection||r.instrumentKey!=="")||r.inScope&&(q.groupIds.length&&!q.groupIds.includes(r.groupId)||q.instrumentKeys?.length&&!q.instrumentKeys.includes(r.instrumentKey))||r.profitShare&&(!r.inScope||p.reason||!p.profit||BigInt(p.profit.numerator)===0n))throw new Error("invalid_contribution_row");seen.add(id);if(r.profit&&r.opening&&r.closing&&r.flow&&!equal(r.profit,add(r.closing,negate(r.opening),negate(r.flow))))throw new Error("invalid_contribution_identity");if(r.profitShare&&r.profit&&(!contributionShare(r.profit,p.profit!)||positionDecimal(r.profitShare,12)!==positionDecimal(contributionShare(r.profit,p.profit!),12)))throw new Error("invalid_contribution_share");}
 const total=positionSum(p.rows.filter(r=>r.inScope).map(r=>r.profit));if(!equal(total.known,p.knownProfit)||p.profit&&(!total.complete||!equal(p.profit,p.knownProfit)))throw new Error("invalid_contribution_total");return p;
}
export function contributionCSV(p:GetTrackerContributionsResponse){const pair=(v?:Fraction)=>[v?.numerator||"",v?.denominator||""];const rows=[["from","through","currency","fx_policy","fx_version","fx_mode","classification_version","convention","ledger_id","ledger_name","instrument","group_id","group_name","in_scope","opening_num","opening_den","closing_num","closing_den","flow_num","flow_den","profit_num","profit_den","opening_quantity_num","opening_quantity_den","closing_quantity_num","closing_quantity_den","share_num","share_den","reason"],...p.rows.map(r=>[p.fromDate,p.toDate,p.currency,p.fxPolicyKey,p.fxPolicyVersion.toString(),p.fxMode,p.classificationVersion.toString(),p.convention,r.ledgerId,r.ledgerName,r.instrumentKey,r.groupId,r.groupName,String(r.inScope),...pair(r.opening),...pair(r.closing),...pair(r.flow),...pair(r.profit),...pair(r.openingQuantity),...pair(r.closingQuantity),...pair(r.profitShare),r.reason])];return rows.map(row=>row.map(c=>'"'+(/^[=+@\-\t\r]/.test(c)&&!/^-[0-9]+$/.test(c)?"'"+c:c).replaceAll('"','""')+'"').join(",")).join("\r\n");}
export type ContributionView={id:string;instrument?:string;accounts:string[];groups:string[];opening?:Fraction;closing?:Fraction;flow?:Fraction;profit?:Fraction;quantity?:Fraction;share?:Fraction;inScope:boolean;active:boolean;incomplete:boolean};
export function contributionViews(p:GetTrackerContributionsResponse,mode:"instrument"|"group"){
 const sets=new Map<string,TrackerContribution[]>();for(const r of p.rows){const id=r.instrumentKey===""?"unallocated":mode==="group"?"group:"+r.groupId:"instrument:"+r.instrumentKey;sets.set(id,[...sets.get(id)||[],r]);}
 return [...sets].map(([id,rs]):ContributionView=>{const sum=(get:(r:TrackerContribution)=>Fraction|undefined)=>{const s=positionSum(rs.map(get));return s.complete?s.known:undefined;};const profit=sum(r=>r.profit),inScope=rs.every(r=>r.inScope);return{id,instrument:mode==="instrument"?rs[0].instrumentKey:undefined,accounts:[...new Set(rs.map(r=>r.ledgerName))],groups:[...new Set(rs.map(r=>r.groupName))],opening:sum(r=>r.opening),closing:sum(r=>r.closing),flow:sum(r=>r.flow),profit,quantity:mode==="instrument"?sum(r=>r.closingQuantity):undefined,share:profit&&inScope&&p.profit&&BigInt(p.profit.numerator)!==0n?contributionShare(profit,p.profit):undefined,inScope,active:rs.some(r=>[r.openingQuantity,r.closingQuantity].some(v=>v&&BigInt(v.numerator)!==0n)),incomplete:rs.some(r=>r.reason!=="")};});
}

// Cross-multiplying two valid multi-year FX fractions can exceed the parser's
// 2048-digit input bound. Round only the final share, like big.Rat.FloatString.
export function contributionShare(profit:Fraction,total:Fraction):Fraction|undefined{
 const ratio=divide(profit,total);
 if(!ratio)return;
 const n=BigInt(ratio.numerator),d=BigInt(ratio.denominator);
 const magnitude=n<0n?-n:n,scale=1000000000000n;
 if(d<=0n||magnitude>d*scale)return;
 const rounded=(magnitude*scale*2n+d)/(2n*d);
 return {numerator:(n<0n?-rounded:rounded).toString(),denominator:scale.toString()};
}
