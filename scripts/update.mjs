// 從 Steam 商店抓目前「原價付費、現在 0 元」的項目，合併 manual.json，寫出 data.json
import fs from 'node:fs';
const UA={'User-Agent':'Mozilla/5.0 (steam-free-games tracker)','Accept-Language':'zh-TW','Cookie':'birthtime=0; wants_mature_content=1; lastagecheckage=1-0-1990'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(url,json){for(let i=0;i<3;i++){try{const r=await fetch(url,{headers:UA});if(r.ok)return json?r.json():r.text();console.log('HTTP',r.status,url)}catch(e){console.log('ERR',e.message,url)}await sleep(3000*(i+1))}throw new Error('fetch failed '+url)}
const read=(f,d)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'))}catch{return d}};
const now=Date.now(),iso=t=>new Date(t).toISOString();
const old=read('data.json',{games:{}}),man=read('manual.json',{games:{},next:[]});
const dec=s=>s.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#0?39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim();
const cut=(s,n=70)=>{s=dec(s||'');return s.length>n?s.slice(0,n-1)+'…':s};

// 以某時區的牆上時間換算 UTC
function zoned(y,mo,d,h,mi,tz){let t=Date.UTC(y,mo,d,h,mi);for(let i=0;i<2;i++){const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric'}).formatToParts(new Date(t)).map(x=>[x.type,+x.value||x.value]));t+=Date.UTC(y,mo,d,h,mi)-Date.UTC(p.year,p.month-1,p.day,p.hour%24,p.minute)}return t}
async function endTime(id){
  const h=await get(`https://store.steampowered.com/app/${id}/?cc=tw&l=english`);
  let m=h.match(/InitDailyDealTimer\(\s*\$DiscountCountdown\s*,\s*(\d{9,})/);if(m)return +m[1]*1000;
  m=h.match(/before\s+(\d{1,2})\s+([A-Z][a-z]{2})\w*,?\s*(\d{4})?\s*@\s*(\d{1,2}):(\d{2})\s*([ap]m)/i);
  if(m){const mo='JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[2])/3;let hr=+m[4]%12+(m[6].toLowerCase()=='pm'?12:0);let y=m[3]?+m[3]:new Date().getUTCFullYear();let t=zoned(y,mo,+m[1],hr,+m[5],'America/Los_Angeles');if(!m[3]&&t<now-864e5)t=zoned(y+1,mo,+m[1],hr,+m[5],'America/Los_Angeles');return t}
  return null}
async function details(id){const j=await get(`https://store.steampowered.com/api/appdetails?appids=${id}&cc=tw&l=tchinese`,1);return j?.[id]?.success?j[id].data:null}

// 1. 搜尋 100% off
const html=[];for(let s=0;s<300;s+=100){const j=await get(`https://store.steampowered.com/search/results/?query&start=${s}&count=100&maxprice=free&specials=1&infinite=1&cc=tw&l=tchinese&ndl=1`,1);html.push(j.results_html||'');if((j.total_count||0)<=s+100)break}
const found=[];
for(const blk of html.join('').split(/<a\s/).slice(1)){
  const app=blk.match(/data-ds-appid="(\d+)"/),pkg=/data-ds-(packageid|bundleid)=/.test(blk);
  const disc=blk.match(/data-discount="(\d+)"/),fin=blk.match(/data-price-final="(\d+)"/);
  if(!app||pkg||!disc||+disc[1]!==100||(fin&&+fin[1]!==0))continue;
  const orig=blk.match(/discount_original_price">([^<]+)</);found.push({id:app[1],orig:orig?dec(orig[1]).replace(/\.00$/,'').replace(/\s/g,''):''})}
console.log('100% off:',found.map(f=>f.id).join(','));
if(!html.join('').includes('search_result_row')&&found.length===0&&!/search_result/.test(html.join(''))){console.log('搜尋結果格式異常，不更新');process.exit(1)}

const games={};
for(const f of found){
  const d=await details(f.id);await sleep(1200);if(!d)continue;
  let note='',kind=d.type==='dlc'?'DLC':'遊戲';
  if(kind==='DLC'&&d.fullgame?.appid){const b=await details(d.fullgame.appid);await sleep(1200);note=`要先擁有主程式 ${b?.name||d.fullgame.name}（${b?.is_free?'免費':'付費'}）`}
  let end=old.games[f.id]?.end&&old.games[f.id].cat==='keep'&&Date.parse(old.games[f.id].end)>now?old.games[f.id].end:null;
  if(!end){try{const t=await endTime(f.id);if(t)end=iso(t)}catch(e){console.log(e.message)}await sleep(1200)}
  games[f.id]={cat:'keep',kind,name:d.name,desc:cut(d.short_description),price:f.orig||d.price_overview?.initial_formatted?.replace(/\s/g,'')||'',end,note,img:d.header_image||''};
}
// 2. 手動清單（快要收費、限時試玩）
for(const [id,g] of Object.entries(man.games||{})){
  const e={...g,id:undefined};delete e.id;
  if(g.cat==='soon'&&(!g.end||Date.parse(g.end)>now)){const d=await details(id);await sleep(1200);
    if(d){e.img=d.header_image||g.img||'';if(d.price_overview&&!d.is_free){e.end=iso(Math.min(now,Date.parse(g.end)||now));e.pastNote=e.pastNote||'已開始收費'}}}
  else if(!e.img){const d=await details(id);await sleep(1200);e.img=d?.header_image||''}
  games[id]=g.cat==='keep'?{...(games[id]||e),...e,img:games[id]?.img||e.img}:e;
  if(g.cat==='keep'&&!found.some(f=>f.id===id))delete games[id];
}
// 3. 先前有、現在消失的永久領取 → 移到已錯過；保留 30 天
for(const [id,g] of Object.entries(old.games||{})){
  if(games[id])continue;const e=Date.parse(g.end);
  if(g.cat==='keep'&&(!e||e>now))g.end=iso(now);
  if(Date.parse(g.end)>now-30*864e5)games[id]=g}
const next=(man.next||[]).filter(x=>!x.at||Date.parse(x.at)>now);
const out={checkedAt:iso(now),games,next};
fs.writeFileSync('data.json',JSON.stringify(out,null,1)+'\n');
console.log('寫入',Object.keys(games).length,'筆');
