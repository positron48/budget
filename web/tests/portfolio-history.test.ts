import {describe,it,expect,vi} from "vitest";
import {create,toBinary} from "@bufbuild/protobuf";
import {gzipSync} from "node:zlib";
import {Blob as NodeBlob} from "node:buffer";
import {Code,ConnectError} from "@connectrpc/connect";
import {GetTrackerChartResponseSchema, GetTrackerHistoryResponseSchema, TrackerHistoryPointSchema, GetInvestmentPerformanceResponseSchema} from "@/proto/budget/v1/investment_nav_pb";
import {loadPortfolioHistory,loadPortfolioPerformanceHistory,historyPointVisible,type HistoryScope} from "@/lib/portfolio-history";
const scope:HistoryScope={ledgerIds:["ledger"],currency:"RUB",fxPolicyKey:"market",fxPolicyVersion:1n,fxMode:"market",fromDate:"2020-01-01",toDate:"2020-01-02"};
function page(date:string,nextDate:string,generation=1n){return create(GetTrackerHistoryResponseSchema,{currency:"RUB",fxPolicyKey:"market",fxPolicyVersion:1n,fxMode:"market",reportingTimezone:"Europe/Moscow",priceConvention:"retrospective_close_next_utc_day_v1",generation,basisKey:"d".repeat(64),nextDate,points:[{date,state:"ready",knownValue:{numerator:"2",denominator:"3"},positions:1,pricedPositions:1,coverageKey:"a".repeat(64)}]});}
describe("tracker historical page coherence",()=>{
 it("assembles exact contiguous pages without converting fractions",async()=>{const api={getTrackerHistory:vi.fn().mockResolvedValueOnce(page("2020-01-01","2020-01-02")).mockResolvedValueOnce(page("2020-01-02",""))};const result=await loadPortfolioHistory(api,scope,new AbortController().signal,vi.fn());expect(result).toHaveLength(2);expect(result[0].knownValue?.denominator).toBe("3");expect(api.getTrackerHistory.mock.calls[1][0].fromDate).toBe("2020-01-02");});
 it.each(["basis","policy","mode","cursor","truncated","missing_point","fraction","compact_ready_issue_count"])("rejects %s",async kind=>{
  const first=page("2020-01-01","2020-01-02"),second=page("2020-01-02","");
  if(kind==="basis")second.basisKey="e".repeat(64);
  if(kind==="policy")second.fxPolicyVersion=2n;
  if(kind==="mode")second.fxMode="cbr";
  if(kind==="cursor")first.nextDate="2020-01-01";
  if(kind==="truncated")first.nextDate="";
  if(kind==="missing_point")second.points[0].date="2020-01-03";
  if(kind==="fraction")first.points[0].knownValue!.denominator="0";
  if(kind==="compact_ready_issue_count")first.points[0].issueCount=1;
  const api={getTrackerHistory:vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)};
  await expect(loadPortfolioHistory(api,scope,new AbortController().signal,vi.fn())).rejects.toThrow();
 });
 it("does not plot an entirely unpriced portfolio as zero",()=>{
  const p=create(TrackerHistoryPointSchema,{state:"incomplete",knownValue:{numerator:"0",denominator:"1"},positions:2,pricedPositions:0});expect(historyPointVisible(p)).toBe(false);
  p.pricedPositions=1;expect(historyPointVisible(p)).toBe(true);
  p.positions=p.pricedPositions=0;p.state="ready";expect(historyPointVisible(p)).toBe(true);
 });
});

function performanceFixture() {return create(GetInvestmentPerformanceResponseSchema,{currency:"RUB",fxPolicyKey:"market",fromDate:scope.fromDate,toDate:scope.toDate,historyScope:"recorded_securities_strategy",twrConvention:"securities_daily_end_of_day_flows",reportingTimezone:"Europe/Moscow",profit:{numerator:"-2",denominator:"3"},netContributions:{numerator:"10",denominator:"1"},twr:{numerator:"-1",denominator:"10"},xirr:0.1,xirrAnnualized:true,xirrDays:2});}
function performanceAPI() {
 const first=page("2020-01-01","2020-01-02"),second=page("2020-01-02","");first.performanceSnapshot="signed-first";second.performanceSnapshot="signed-second";
 return {getTrackerHistory:vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second),getTrackerPerformance:vi.fn().mockResolvedValue(performanceFixture())};
}
describe("cashless tracker performance",()=>{
 it("uses every chart page and retains the root period across pagination",async()=>{
  const api=performanceAPI();const result=await loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn());
  expect(result.performance?.profit?.numerator).toBe("-2");expect(api.getTrackerPerformance.mock.calls[0][0].snapshotTokens).toEqual(["signed-first","signed-second"]);
  expect(api.getTrackerHistory.mock.calls[1][0].performanceFromDate).toBe(scope.fromDate);
 });
 it("keeps the chart without inventing returns from unsigned old pages",async()=>{
  const api=performanceAPI();api.getTrackerHistory.mockReset().mockResolvedValueOnce(page("2020-01-01","2020-01-02")).mockResolvedValueOnce(page("2020-01-02",""));
  const result=await loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn());expect(result.points).toHaveLength(2);expect(result.performance).toBeUndefined();expect(api.getTrackerPerformance).not.toHaveBeenCalled();
 });
 it.each(["currency","timezone","fraction","infinity","annualized","missing_profit","missing_return"])("rejects malformed %s",async kind=>{
  const api=performanceAPI(),value=performanceFixture();
  if(kind==="currency")value.currency="USD";
  if(kind==="timezone")value.reportingTimezone="UTC";
  if(kind==="fraction")value.profit!.denominator="0";
  if(kind==="infinity")value.xirr=Infinity;
  if(kind==="annualized")value.xirrAnnualized=false;
  if(kind==="missing_profit")value.profit=undefined;
  if(kind==="missing_return")value.twr=undefined;
  api.getTrackerPerformance.mockResolvedValue(value);
  await expect(loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn())).rejects.toThrow("invalid_performance");
 });
 it("preserves explicit unknown returns rather than showing zero",async()=>{
  const api=performanceAPI(),value=performanceFixture();value.twr=undefined;value.xirr=undefined;value.twrReason="gap";value.xirrReason="unknown_flow";api.getTrackerPerformance.mockResolvedValue(value);
  const result=await loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn());expect(result.performance?.twr).toBeUndefined();expect(result.performance?.xirr).toBeUndefined();
 });
});

it("asks to refresh after a corrected or expired signed chart snapshot",async()=>{
 const api=performanceAPI();api.getTrackerPerformance.mockRejectedValue(new ConnectError("snapshot changed",Code.FailedPrecondition));
 await expect(loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn())).rejects.toThrow("history_changed");
});

it.each(["source", "dates", "currency", "fraction"])("rejects a mismatched benchmark %s", async kind => {
 const api=performanceAPI(),value=performanceFixture();
 value.trackerBenchmarks=[{ $typeName:"budget.v1.TrackerBenchmarkLine",key:"imoex",title:"IMOEX",kind:"price_index",nativeCurrency:"RUB",provider:"moex",sourceUrl:"https://www.moex.com/ru/index/IMOEX",baseDate:"2019-12-31",reason:"",points:["2019-12-31","2020-01-01","2020-01-02"].map(date=>({$typeName:"budget.v1.TrackerBenchmarkPoint",virtualReason:"",date,index:{$typeName:"budget.v1.InvestmentNAVAmount",numerator:"100",denominator:"1",decimal:"100"},reason:""}))}];
 const line=value.trackerBenchmarks[0];
 if(kind==="source")line.sourceUrl="https://example.test";
 if(kind==="dates")line.points.pop();
 if(kind==="currency")line.nativeCurrency="USD";
 if(kind==="fraction")line.points[0].index!.denominator="0";
 api.getTrackerPerformance.mockResolvedValue(value);
 await expect(loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn())).rejects.toThrow("invalid_performance");
});

it("loads group value history without requesting whole-account returns",async()=>{
 const api=performanceAPI();const first=page("2020-01-01","2020-01-02"),second=page("2020-01-02","");first.classificationVersion=2n;second.classificationVersion=2n;first.groupIds=second.groupIds=["a"];first.monetaryOnly=second.monetaryOnly=true;
 api.getTrackerHistory.mockReset().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
 const result=await loadPortfolioPerformanceHistory(api,{...scope,groupIds:["a"],classificationVersion:2n},new AbortController().signal,vi.fn());
 expect(result.points).toHaveLength(2);expect(result.performance).toBeUndefined();expect(api.getTrackerPerformance).not.toHaveBeenCalled();expect(api.getTrackerHistory.mock.calls[0][0].performanceFromDate).toBe(scope.fromDate);expect(api.getTrackerHistory.mock.calls[0][0].monetaryOnly).toBe(true);
});
it("rejects group reclassification during historical pagination",async()=>{
 const api=performanceAPI(),first=page("2020-01-01","2020-01-02"),second=page("2020-01-02","");first.classificationVersion=2n;second.classificationVersion=3n;first.groupIds=second.groupIds=["a"];first.monetaryOnly=second.monetaryOnly=true;
 api.getTrackerHistory.mockReset().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
 await expect(loadPortfolioPerformanceHistory(api,{...scope,groupIds:["a"],classificationVersion:2n},new AbortController().signal,vi.fn())).rejects.toThrow("history_changed");
});
it.each(["date","fraction","convention","missing_profit","period"])("rejects malformed monetary analytics %s",async kind=>{
 const api=performanceAPI(),p=performanceFixture();p.analyticsConvention="retrospective_cashless_strategy_v1";p.analyticsPoints=["2019-12-31","2020-01-01","2020-01-02"].map(date=>create(GetInvestmentPerformanceResponseSchema,{analyticsPoints:[{date,value:{numerator:"2",denominator:"3"},contributions:{numerator:"0",denominator:"1"},profit:{numerator:"0",denominator:"1"}}]}).analyticsPoints[0]);p.monthlyProfit=create(GetInvestmentPerformanceResponseSchema,{monthlyProfit:[{key:"2020-01",fromDate:"2020-01-01",toDate:"2020-01-02",profit:{numerator:"0",denominator:"1"}}]}).monthlyProfit;p.yearlyProfit=create(GetInvestmentPerformanceResponseSchema,{yearlyProfit:[{key:"2020",fromDate:"2020-01-01",toDate:"2020-01-02",profit:{numerator:"0",denominator:"1"}}]}).yearlyProfit;
 if(kind==="date")p.analyticsPoints[1].date="2020-01-03";if(kind==="fraction")p.analyticsPoints[1].profit!.denominator="0";if(kind==="convention")p.analyticsConvention="unknown";if(kind==="missing_profit")p.analyticsPoints[1].profit=undefined;if(kind==="period")p.monthlyProfit[0].toDate="2020-01-01";
 api.getTrackerPerformance.mockResolvedValue(p);await expect(loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn())).rejects.toThrow("invalid_analytics");
});

function selectedAPI(group = true) {
 const api=performanceAPI();
 const groups=group?["g"]:[],keys=["S"];
 api.getTrackerHistory.mockReset();
 for (const [date,next] of [["2020-01-01","2020-01-02"],["2020-01-02",""]]) {
  const p=page(date,next);p.groupIds=groups;p.instrumentKeys=keys;p.monetaryOnly=group;p.classificationVersion=2n;p.performanceSnapshot="signed-selection";api.getTrackerHistory.mockResolvedValueOnce(p);
 }
 const value=performanceFixture();value.groupIds=groups;value.instrumentKeys=keys;value.monetaryOnly=group;value.classificationVersion=2n;
 if(group){value.historyScope="recorded_group_securities_strategy";value.twr=undefined;value.xirr=undefined;value.twrReason=value.xirrReason="group_returns_unavailable";}
 api.getTrackerPerformance.mockResolvedValue(value);
 return {api,value,selected:{...scope,groupIds:groups,instrumentKeys:keys,classificationVersion:2n}};
}
it("accepts signed own-scope group profit without inventing percentage returns",async()=>{
 const {api,selected}=selectedAPI();const result=await loadPortfolioPerformanceHistory(api,selected,new AbortController().signal,vi.fn());expect(result.performance?.profit?.numerator).toBe("-2");expect(result.performance?.twr).toBeUndefined();expect(api.getTrackerPerformance.mock.calls[0][0]).toMatchObject({groupIds:["g"],instrumentKeys:["S"],monetaryOnly:true});
});
it.each(["twr","xirr","points","classification","scope","mode"])("rejects broad or unsupported group result: %s",async kind=>{
 const {api,selected,value}=selectedAPI();
 if(kind==="twr")value.twr={...performanceFixture().twr!};if(kind==="xirr")value.xirr=0.1;if(kind==="points")value.twrPoints=create(GetInvestmentPerformanceResponseSchema,{twrPoints:[{date:"2020-01-01",state:"calculated",segment:1}]}).twrPoints;if(kind==="classification")value.classificationVersion=3n;if(kind==="scope")value.groupIds=[];if(kind==="mode")value.monetaryOnly=false;
 await expect(loadPortfolioPerformanceHistory(api,selected,new AbortController().signal,vi.fn())).rejects.toThrow();
});
it("rejects a broad old-backend instrument page before showing any preview",async()=>{
 const {api,selected}=selectedAPI(false),progress=vi.fn();api.getTrackerHistory.mockReset().mockResolvedValue(page("2020-01-01","2020-01-02"));
 await expect(loadPortfolioPerformanceHistory(api,selected,new AbortController().signal,progress)).rejects.toThrow("invalid_history_scope");expect(progress).not.toHaveBeenCalled();expect(api.getTrackerPerformance).not.toHaveBeenCalled();
});
it("accepts large exact money fractions whose quotient remains finite",async()=>{
 const {api,selected,value}=selectedAPI(false);value.profit!.numerator="1"+"0".repeat(350);value.profit!.denominator="1"+"0".repeat(349);
 expect((await loadPortfolioPerformanceHistory(api,selected,new AbortController().signal,vi.fn())).performance?.profit).toEqual(value.profit);
});

it("excludes the union of incomplete instruments for the whole range using a separate signed scope",async()=>{
 const api=performanceAPI();
 const original=[page("2020-01-01","2020-01-02"),page("2020-01-02","")];
 const partial=[page("2020-01-01","2020-01-02"),page("2020-01-02","")];
 for(const p of original){p.analyticsInstrumentKeys=["GOOD","BAD"];p.performanceSnapshot="original";}
 original[1].analyticsExcludedKeys=["BAD"];original[1].monetaryExcludedKeys=["BAD"];
 for(const p of partial){p.instrumentKeys=["GOOD"];p.analyticsInstrumentKeys=["GOOD"];p.performanceSnapshot="subset";}
 api.getTrackerHistory.mockReset();for(const p of [...original,...partial,original[1]])api.getTrackerHistory.mockResolvedValueOnce(p);
 const known=performanceFixture();known.instrumentKeys=["GOOD"];
 api.getTrackerPerformance.mockResolvedValueOnce(performanceFixture()).mockResolvedValueOnce(known);
 const result=await loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn());
 expect(result.excludedKeys).toEqual(["BAD"]);expect(result.partialPerformance?.profit?.numerator).toBe("-2");
 expect(result.performance?.instrumentKeys).toEqual([]);
 expect(api.getTrackerHistory.mock.calls[2][0].instrumentKeys).toEqual(["GOOD"]);
 expect(api.getTrackerHistory.mock.calls[3][0].instrumentKeys).toEqual(["GOOD"]);
 expect(api.getTrackerPerformance.mock.calls[1][0].snapshotTokens).toEqual(["subset","subset"]);
});

it("does not turn an empty eligible subset into the all-instrument scope",async()=>{
 const api=performanceAPI();const a=page("2020-01-01","2020-01-02"),b=page("2020-01-02","");
 for(const p of [a,b]){p.analyticsInstrumentKeys=["BAD"];p.analyticsExcludedKeys=["BAD"];p.monetaryExcludedKeys=["BAD"];p.performanceSnapshot="original";}
 api.getTrackerHistory.mockReset().mockResolvedValueOnce(a).mockResolvedValueOnce(b);
 const result=await loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn());
 expect(result.partialUnavailable).toBe(true);expect(result.partialPerformance).toBeUndefined();expect(api.getTrackerHistory).toHaveBeenCalledTimes(2);
});

it("loads a persisted seven-year style bundle through the same validators without network pagination",async()=>{
 const pages=[page("2020-01-01","2020-01-02"),page("2020-01-02","")];
 for(const p of pages){p.analyticsInstrumentKeys=["A","B"];p.analyticsExcludedKeys=["B"];p.monetaryExcludedKeys=[];}
 const performance=performanceFixture();
 const growthPages=pages.map(p=>create(GetTrackerHistoryResponseSchema,{...p,instrumentKeys:["A"],analyticsInstrumentKeys:["A"],analyticsExcludedKeys:[]}));
 const chart=create(GetTrackerChartResponseSchema,{portfolio:{pages,performance},growthPortfolio:{pages:growthPages,performance:{...performance,instrumentKeys:["A"]}},cacheHit:true});
 const api={getTrackerChart:vi.fn().mockResolvedValue(chart),getTrackerHistory:vi.fn(),getTrackerPerformance:vi.fn()};
 const result=await loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn());
 expect(result.points).toHaveLength(2);expect(result.excludedKeys).toBeUndefined();expect(result.growthPerformance?.instrumentKeys).toEqual(["A"]);
 expect(api.getTrackerHistory).not.toHaveBeenCalled();expect(api.getTrackerPerformance).not.toHaveBeenCalled();
 chart.portfolio!.pages[1].points[0].date="2020-01-03";
 await expect(loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn())).rejects.toThrow("invalid_history_point");
});
it("polls a durable build with one independent preview and reads the compressed bundle",async()=>{
 const pages=[page("2020-01-01","2020-01-02"),page("2020-01-02","")];
 const chart=create(GetTrackerChartResponseSchema,{portfolio:{pages,performance:performanceFixture()},contributions:{basisKey:"f".repeat(64)}});
 const gzipChart=gzipSync(toBinary(GetTrackerChartResponseSchema,chart));
 const api={getTrackerChart:vi.fn().mockResolvedValueOnce({preparing:true}).mockResolvedValue({gzipChart}),getTrackerHistory:vi.fn().mockResolvedValueOnce({...pages[0],points:pages.flatMap(p=>p.points),nextDate:""}),getTrackerPerformance:vi.fn()};
 vi.stubGlobal("Blob",NodeBlob);
 try{
  const result=await loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn());
  expect(result.points).toHaveLength(2);
  expect(result.contributions?.basisKey).toBe("f".repeat(64));
  expect(api.getTrackerChart.mock.calls[0][0]).toMatchObject({prepare:true,acceptGzip:true,followLatest:false});
  expect(api.getTrackerChart).toHaveBeenCalledTimes(2);
  expect(api.getTrackerHistory).toHaveBeenCalledTimes(1);
  expect(api.getTrackerPerformance).not.toHaveBeenCalled();
 }finally{vi.unstubAllGlobals();}
});
it("cancels the poll when filters change without a new full history read",async()=>{
 const control=new AbortController();
 const api={getTrackerChart:vi.fn().mockResolvedValue({preparing:true}),getTrackerHistory:vi.fn().mockImplementation(async()=>{control.abort();throw new Error("cancel");}),getTrackerPerformance:vi.fn()};
 await expect(loadPortfolioPerformanceHistory(api,scope,control.signal,vi.fn())).rejects.toThrow();
 expect(api.getTrackerChart).toHaveBeenCalledTimes(1);
 expect(api.getTrackerHistory).toHaveBeenCalledTimes(1);
});
it("does not hide a chart error behind legacy pagination",async()=>{
 const api={getTrackerChart:vi.fn().mockRejectedValue(new ConnectError("changed",Code.FailedPrecondition)),getTrackerHistory:vi.fn(),getTrackerPerformance:vi.fn()};
 await expect(loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn())).rejects.toThrow();expect(api.getTrackerHistory).not.toHaveBeenCalled();
 api.getTrackerChart.mockRejectedValue(new ConnectError("old server",Code.Unimplemented));
 api.getTrackerHistory.mockResolvedValueOnce(page("2020-01-01","2020-01-02")).mockResolvedValueOnce(page("2020-01-02",""));
 const out=await loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn());expect(out.points).toHaveLength(2);
});


it("loads validated pages progressively when a cold chart times out on a legacy server",async()=>{
 const api={getTrackerChart:vi.fn().mockRejectedValue(new ConnectError("cold chart",Code.DeadlineExceeded)),getTrackerHistory:vi.fn().mockResolvedValueOnce(page("2020-01-01","2020-01-02")).mockResolvedValueOnce(page("2020-01-02","")),getTrackerPerformance:vi.fn()};
 const progress=vi.fn(),signal=new AbortController().signal;
 const out=await loadPortfolioPerformanceHistory(api,scope,signal,progress);
 expect(api.getTrackerChart.mock.calls[0][1]).toEqual({signal,timeoutMs:20000});
 expect(progress.mock.calls.map(call=>call[0].length)).toEqual([1,2]);
 expect(out.points).toHaveLength(2);
});
it("does not restart pagination when the chart probe is abandoned",async()=>{
 const controller=new AbortController();
 const api={getTrackerChart:vi.fn().mockImplementation(async()=>{controller.abort();throw new ConnectError("deadline",Code.DeadlineExceeded)}),getTrackerHistory:vi.fn(),getTrackerPerformance:vi.fn()};
 await expect(loadPortfolioPerformanceHistory(api,scope,controller.signal,vi.fn())).rejects.toThrow();
 expect(api.getTrackerHistory).not.toHaveBeenCalled();
});

it("keeps monetary and continuous return subsets consistent on paginated fallback",async()=>{
 const api={getTrackerHistory:vi.fn(async(input:any)=>{
   const p=page(input.fromDate,input.fromDate===scope.fromDate?scope.toDate:"");
   const keys=input.instrumentKeys||[];p.instrumentKeys=keys;p.analyticsInstrumentKeys=keys.length?keys:["A","B","C"];p.performanceSnapshot="signed";
   p.monetaryExcludedKeys=keys.length?[]:["C"];p.analyticsExcludedKeys=keys.length===1?[]:["B",...(keys.length?[]:["C"])];return p;
 }),getTrackerPerformance:vi.fn(async(input:any)=>{const p=performanceFixture();p.instrumentKeys=input.instrumentKeys||[];return p;})};
 const result=await loadPortfolioPerformanceHistory(api,scope,new AbortController().signal,vi.fn());
 expect(result.excludedKeys).toEqual(["C"]);expect(result.partialPerformance?.instrumentKeys).toEqual(["A","B"]);expect(result.growthPerformance?.instrumentKeys).toEqual(["A"]);
});
