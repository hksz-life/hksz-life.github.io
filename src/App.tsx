import {type ComponentType,useEffect,useMemo,useRef,useState} from 'react';
import type {Map} from 'maplibre-gl';
import type {FeatureCollection} from 'geojson';
import {Search,Sun,Moon,Heart,ArrowLeft,X,ArrowUpRight,MapPin,Check,ChevronRight,ChevronDown,TrainFront,Maximize2,Route as RouteIcon,LocateFixed,Stamp,BookOpen} from 'lucide-react';
import MapView from './MapView';
import PlacePhoto from './PlacePhoto';
import {TransportDetails} from './Transport';
import {climbLabels,distanceKm} from './recommend';
import type {Area,City,Place,Route,Records,Coord,MetroStation} from './types';
import {categories,categoryColor,routeCategory} from './categories';

const KEY='hk-wandering.records.v1';
const SHORT_CAT:Record<string,string>={
 城市街巷:'街巷',山海之间:'山海',小店闲逛:'小店',高楼与海港:'海港',离岛慢游:'离岛',历史建筑:'古迹',
};
const HKSZ_BOUNDS:[number,number,number,number]=[113.84,22.18,114.55,22.66];
const HKSZ_CENTER:Coord=[114.11,22.41];
const SEARCH_SUGGESTIONS=['中环','蛇口','大坑','南头','西九','华侨城'];
const HK_LINE_ORDER=['港岛线','荃湾线','观塘线','东铁线','屯马线','东涌线','将军澳线','南港岛线','机场快线','迪士尼线'];
const emptyRecords:Records={favorites:[],visits:{},completed:{},checkins:{}};

function readRecords():{value:Records;error:string}{
 try{
  const s=localStorage.getItem(KEY);
  if(!s)return {value:emptyRecords,error:''};
  const v=JSON.parse(s);
  if(!Array.isArray(v.favorites)||!v.favorites.every((x:unknown)=>typeof x==='string')||!v.visits||!v.completed||typeof v.visits!=='object'||typeof v.completed!=='object')throw Error();
  const strMap=(x:unknown)=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,string>:{};
  return {value:{favorites:v.favorites,visits:v.visits,completed:v.completed,checkins:strMap(v.checkins)},error:''};
 }catch{
  return {value:emptyRecords,error:'本地记录无法读取；本次改动暂不覆盖原记录。'};
 }
}

function stayLabel(p:Place){
 return p.visitGuide.kind==='transport'?'交通接驳':`${p.visitGuide.minutes[0]}–${p.visitGuide.minutes[1]} 分钟`;
}

const initial=readRecords();

export default function App(){
 const todayStr=useMemo(()=>new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),[]);
 const [routeBundle,setRouteBundle]=useState<{areas:Area[];places:Place[];routes:Route[]}|null>(null);
 const [metroData,setMetroData]=useState<FeatureCollection|null>(null);
 const [dark,setDark]=useState(false);
 const [query,setQuery]=useState('');
 const [view,setView]=useState<'route'|'place'|'saved'|'metro'|null>(null);
 const [routeId,setRouteId]=useState('');
 const [placeId,setPlaceId]=useState('');
 const [selectedMetro,setSelectedMetro]=useState<MetroStation|null>(null);
 const [showRoutes,setShowRoutes]=useState(false);
 const [showMetro,setShowMetro]=useState(false);
 const [routeCats,setRouteCats]=useState<string[]|null>(null);
 const [metroLines,setMetroLines]=useState<string[]|null>(null);
 const [openMenu,setOpenMenu]=useState<'routes'|'metro'|null>(null);
 const [savedTab,setSavedTab]=useState<'fav'|'done'>('fav');
 const [records,setRecords]=useState<Records>(initial.value);
 const [notice,setNotice]=useState(initial.error);
 const map=useRef<Map|null>(null);
 const layerRef=useRef<HTMLDivElement|null>(null);
 const mountedRef=useRef(true);
 const routesReqRef=useRef<Promise<void>|null>(null);
 const metroReqRef=useRef<Promise<void>|null>(null);
 const deepLinkRef=useRef<{route:string}>((()=>{
  const p=new URLSearchParams(window.location.search);
  return {route:p.get('route')??''};
 })());

 function fetchJson<T>(file:string,fallback?:T):Promise<T>{
  return fetch(`${import.meta.env.BASE_URL}data/${file}`).then(r=>{
   if(!r.ok){
    if(fallback!==undefined)return fallback;
    throw Error(file);
   }
   return r.json();
  });
 }
 function ensureRoutesLoaded(){
  if(routeBundle||routesReqRef.current)return;
  routesReqRef.current=Promise.all([
   fetchJson<Area[]>('areas.json'),
   fetchJson<{features:{properties:Place}[]}>('places.geojson'),
   fetchJson<Route[]>('routes.json'),
  ]).then(([areas,places,routes])=>{
   if(!mountedRef.current)return;
   setRouteBundle({
    areas,
    places:places.features.map(f=>f.properties),
    routes,
   });
  }).catch(()=>{
   routesReqRef.current=null;
   if(mountedRef.current)setNotice('路线与站点资料暂时无法加载，请重试。');
  });
 }
 function ensureMetroLoaded(){
  if(metroData||metroReqRef.current)return;
  metroReqRef.current=fetchJson<FeatureCollection|null>('metro.geojson',null)
   .then(m=>{if(mountedRef.current&&m&&m.type==='FeatureCollection')setMetroData(m);})
   .catch(()=>{metroReqRef.current=null;});
 }

 useEffect(()=>{
  mountedRef.current=true;
  if(deepLinkRef.current.route)ensureRoutesLoaded();
  return()=>{mountedRef.current=false;};
 },[]);

 useEffect(()=>{
  if(showRoutes||openMenu==='routes'||view==='saved'||view==='metro'||view==='route'||view==='place'||query.trim().length>0)ensureRoutesLoaded();
 },[showRoutes,openMenu,view,query]);
 useEffect(()=>{
  if(showMetro||openMenu==='metro')ensureMetroLoaded();
 },[showMetro,openMenu]);

 useEffect(()=>{
  const rid=deepLinkRef.current.route;
  if(!rid||!routeBundle)return;
  deepLinkRef.current.route='';
  const match=routeBundle.routes.find(r=>r.id===rid);
  if(match)selectRoute(match);
 },[routeBundle]);

 useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light';},[dark]);
 useEffect(()=>{document.querySelector('.panel-content')?.scrollTo(0,0);},[view,routeId,placeId]);
 useEffect(()=>{if(notice!=='已保存在这台设备')return;const timer=setTimeout(()=>setNotice(''),3500);return()=>clearTimeout(timer);},[notice]);
 useEffect(()=>{
  if(!openMenu)return;
  const onDown=(e:PointerEvent)=>{if(openMenu&&!layerRef.current?.contains(e.target as Node))setOpenMenu(null);};
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpenMenu(null);};
  window.addEventListener('pointerdown',onDown);
  window.addEventListener('keydown',onKey);
  return()=>{window.removeEventListener('pointerdown',onDown);window.removeEventListener('keydown',onKey);};
 },[openMenu]);

 const areas=routeBundle?.areas??[],places=routeBundle?.places??[],routes=routeBundle?.routes??[];

 const route=routes.find(r=>r.id===routeId),area=areas.find(a=>a.id===route?.areaId),place=places.find(p=>p.id===placeId);
 const activeRoute=view==='route'||view==='place'?route:undefined;
 const areaRoutes=useMemo(()=>route?routes.filter(r=>r.areaId===route.areaId):[],[routes,route]);

 function save(next:Records){
  setRecords(next);
  if(initial.error){setNotice(initial.error);return;}
  try{localStorage.setItem(KEY,JSON.stringify(next));setNotice('已保存在这台设备');}
  catch{setNotice('浏览器无法保存，记录仅在当前页面有效。');}
 }
 function favorite(id:string){
  save({...records,favorites:records.favorites.includes(id)?records.favorites.filter(i=>i!==id):[...records.favorites,id]});
 }
 function toggleCheckin(id:string){
  const next={...(records.checkins??{})};
  if(next[id])delete next[id];
  else next[id]=todayStr;
  save({...records,checkins:next});
 }
 function toggleDone(r:Route){
  const completed={...records.completed};
  const visits={...records.visits};
  if(completed[r.id]){
   delete completed[r.id];
   if(!routes.some(x=>x.areaId===r.areaId&&x.id!==r.id&&completed[x.id]))delete visits[r.areaId];
  }else{
   completed[r.id]=todayStr;
   visits[r.areaId]=todayStr;
  }
  save({...records,completed,visits});
 }
 function fly(coord:Coord,zoom=15){
  const mobile=window.innerWidth<700;
  map.current?.flyTo({center:coord,zoom,offset:mobile?[0,-window.innerHeight*.16]:[195,0],duration:700,essential:false});
 }
 function fit(a:Area){
  map.current?.fitBounds(a.bounds,{padding:window.innerWidth<700?{top:140,bottom:window.innerHeight*.48,left:40,right:40}:{top:90,bottom:80,left:430,right:80},maxZoom:15,duration:700});
 }
 function close(){
  setView(null);setPlaceId('');setRouteId('');setSelectedMetro(null);
 }
 function selectRoute(r:Route){
  setRouteId(r.id);setPlaceId('');setSelectedMetro(null);
  setShowRoutes(true);setQuery('');setView('route');
  const a=areas.find(x=>x.id===r.areaId);
  if(a)fit(a);
 }
 function selectArea(a:Area){
  const first=routes.find(r=>r.areaId===a.id);
  if(first){selectRoute(first);return;}
  fit(a);
 }
 function selectPlace(p:Place,fromRoute=false){
  if(!fromRoute)setRouteId('');
  setPlaceId(p.id);setSelectedMetro(null);
  setQuery('');setView('place');fly(p.coordinates);
 }
 function selectMetroStation(s:MetroStation){
  if(metroLines?.length===0)setMetroLines(null);
  setRouteId('');setPlaceId('');setSelectedMetro(s);
  setShowMetro(true);setQuery('');setView('metro');fly(s.coordinates,Math.max(map.current?.getZoom()??14,14.2));
 }

 const itemLabel=(id:string)=>places.find(p=>p.id===id)?.nameZh??routes.find(r=>r.id===id)?.title??'';
 const favButton=(id:string)=>{
  const saved=records.favorites.includes(id);
  const label=itemLabel(id);
  return (
   <button className={`action-pill ${saved?'is-saved':''}`} onClick={()=>favorite(id)} aria-label={`${saved?'取消收藏':'收藏'}${label}`}>
    <Heart size={14} fill={saved?'currentColor':'none'}/><span>{saved?'已收藏':'收藏'}</span>
   </button>
  );
 };
 const placeActions=(id:string)=>{
  const label=itemLabel(id);
  const checked=!!records.checkins?.[id];
  return (
   <>
    {favButton(id)}
    <button className={`action-pill ${checked?'is-checkin':''}`} aria-pressed={checked} aria-label={`${checked?'取消打卡':'打卡'}${label}`} onClick={()=>toggleCheckin(id)}>
     <Stamp size={14}/><span>{checked?'已打卡':'打卡'}</span>
    </button>
   </>
  );
 };

 const routeRow=(r:Route,meta?:string)=>{
  const climb=r.climbLevel??'moderate';
  const visitLabel=r.visitMinutes<=120?'2 小时':r.visitMinutes<=300?'半天':'一天';
  const color=categoryColor(routeCategory(r,''),dark);
  return (
   <button className="list-row clean-row" key={r.id} onClick={()=>selectRoute(r)}>
    <i className="row-dot" style={{background:color}}/>
    <span className="row-body">
     <strong>{r.title}{records.completed[r.id]?' · 已走过':''}</strong>
     <small>{((r.distance??0)/1000).toFixed(1)} km · 步行 {r.walkingMinutes??0} 分钟 · {meta||climbLabels[climb]}</small>
    </span>
    <span className="row-end">
     <em>{visitLabel}</em>
     <ChevronRight size={14}/>
    </span>
   </button>
  );
 };

 const qLower=query.trim().toLowerCase();
 const searchResults=qLower?(()=>{
  const c=map.current?.getCenter();
  const center:Coord=c?[c.lng,c.lat]:HKSZ_CENTER;
  return [
   ...routes.map(r=>({id:r.id,city:r.city??'hk' as City,name:r.title,en:(areas.find(a=>a.id===r.areaId)?.nameEn??'')+' '+r.categories.join(' '),coord:areas.find(a=>a.id===r.areaId)?.coordinates,type:'route' as const,obj:r})),
   ...places.map(p=>({id:p.id,city:p.city??'hk' as City,name:p.nameZh,en:p.nameEn??'',coord:p.coordinates,type:'place' as const,obj:p})),
  ].filter(x=>(x.name+x.en).toLowerCase().includes(qLower)).sort((a,b)=>(a.coord?distanceKm(center,a.coord):1e9)-(b.coord?distanceKm(center,b.coord):1e9)).slice(0,10);
 })():[];

 const {hkMetroLines,szMetroLines,allMetroLines}=useMemo(()=>{
  const seen=new Set<string>();
  const hk:{name:string;color:string}[]=[];
  const sz:{name:string;color:string}[]=[];
  for(const f of metroData?.features??[]){
   const pr=f.properties;
   if(!pr||pr.kind!=='line')continue;
   const name=String(pr.name??'');
   if(!name||seen.has(name))continue;
   seen.add(name);
   const item={name,color:String(pr.color??'#167a74')};
   if(pr.city==='sz')sz.push(item);
   else hk.push(item);
  }
  hk.sort((a,b)=>{
   const ia=HK_LINE_ORDER.indexOf(a.name),ib=HK_LINE_ORDER.indexOf(b.name);
   return (ia<0?99:ia)-(ib<0?99:ib);
  });
  sz.sort((a,b)=>{
   const na=Number.parseInt(a.name,10),nb=Number.parseInt(b.name,10);
   if(!Number.isNaN(na)&&!Number.isNaN(nb)&&na!==nb)return na-nb;
   return a.name.localeCompare(b.name,'zh-Hans-CN');
  });
  return {hkMetroLines:hk,szMetroLines:sz,allMetroLines:[...hk,...sz]};
 },[metroData]);
 const allRouteCatNames=useMemo(()=>categories.map(c=>c.name as string),[]);
 const allMetroLineNames=useMemo(()=>allMetroLines.map(l=>l.name),[allMetroLines]);
 const activeRouteCats=useMemo(()=>routeCats===null?allRouteCatNames:routeCats,[routeCats,allRouteCatNames]);
 const activeMetroLines=useMemo(()=>metroLines===null?allMetroLineNames:metroLines,[metroLines,allMetroLineNames]);
 const showRoutesEffective=showRoutes&&activeRouteCats.length>0;
 const showMetroEffective=showMetro&&(metroData?activeMetroLines.length>0:true);

 function toggleLayerCat(name:string,allNames:string[],visible:boolean,selected:string[]|null,setSelected:(v:string[]|null)=>void,setVisible:(v:boolean)=>void){
  if(!visible){setSelected([name]);setVisible(true);return;}
  const cur=selected===null?allNames:selected;
  const next=cur.includes(name)?cur.filter(x=>x!==name):[...cur,name];
  setSelected(next.length===allNames.length?null:next);
  setVisible(next.length>0);
 }
 const routeBtnLabel=!showRoutesEffective||routeCats===null?'线路':routeCats.length===1?`线路 · ${SHORT_CAT[routeCats[0]]??routeCats[0].slice(0,2)}`:`线路 · ${routeCats.length}`;
 const metroBtnLabel=!showMetroEffective||metroLines===null?'地铁':metroLines.length===1?`地铁 · ${metroLines[0]}`:`地铁 · ${metroLines.length}`;
 const layerControls:{key:'routes'|'metro';label:string;allLabel:string;caretAria:string;menuAria:string;icon:ComponentType<{size?:number}>;visible:boolean;effective:boolean;selected:string[]|null;allNames:string[];activeNames:string[];setVisible:(v:boolean)=>void;setSelected:(v:string[]|null)=>void;items:{name:string;color:string;icon:ComponentType<{size?:number}>}[]}[]=[
  {key:'routes',label:routeBtnLabel,allLabel:'全部线路',caretAria:'细分线路类别',menuAria:'线路类别细分',icon:RouteIcon,visible:showRoutes,effective:showRoutesEffective,selected:routeCats,allNames:allRouteCatNames,activeNames:activeRouteCats,setVisible:setShowRoutes,setSelected:setRouteCats,items:categories.map(({name,icon})=>({name,color:categoryColor(name,dark),icon}))},
  {key:'metro',label:metroBtnLabel,allLabel:'全部地铁',caretAria:'细分地铁线路',menuAria:'地铁线路细分',icon:TrainFront,visible:showMetro,effective:showMetroEffective,selected:metroLines,allNames:allMetroLineNames,activeNames:activeMetroLines,setVisible:setShowMetro,setSelected:setMetroLines,items:allMetroLines.map(({name,color})=>({name,color,icon:TrainFront}))},
 ];

 const favItems=useMemo(()=>{
  const list:{id:string;kind:'route'|'place';city:City;title:string;cat:string;sub:string;obj:Route|Place}[]=[];
  for(const r of routes)if(records.favorites.includes(r.id))list.push({id:r.id,kind:'route',city:r.city??'hk',title:r.title,cat:r.categories[0]??'路线',sub:`路线 · ${((r.distance??0)/1000).toFixed(1)} km`,obj:r});
  for(const p of places)if(records.favorites.includes(p.id))list.push({id:p.id,kind:'place',city:p.city??'hk',title:p.nameZh,cat:p.categories[0]??'站点',sub:`站点 · ${stayLabel(p)}`,obj:p});
  return list;
 },[routes,places,records.favorites]);
 const completedRoutes=useMemo(()=>routes.filter(r=>records.completed[r.id]),[routes,records.completed]);
 const spotFootprints=useMemo(()=>{
  const list:{id:string;kind:'place';city:City;title:string;cat:string;sub:string;obj:Place}[]=[];
  const tag=(id:string)=>records.checkins?.[id]?`打卡 ${records.checkins[id]}`:'';
  for(const p of places){const sub=tag(p.id);if(sub)list.push({id:p.id,kind:'place',city:p.city??'hk',title:p.nameZh,cat:p.categories[0]??'站点',sub,obj:p});}
  return list;
 },[places,records.checkins]);
 const footprintCount=completedRoutes.length+spotFootprints.length;

 const metroNearbyRoutes=selectedMetro?routes.map(r=>{const a=areas.find(x=>x.id===r.areaId);return a?{r,km:distanceKm(selectedMetro.coordinates,a.coordinates)}:null;}).filter((x):x is {r:Route;km:number}=>!!x).sort((a,b)=>a.km-b.km).slice(0,4):[];

 return (
  <main className="app">
   <MapView
    cityName="港深"
    routes={routes}
    onRoute={selectRoute}
    dark={dark}
    areas={areas}
    places={places}
    category=""
    activeArea={undefined}
    selectedPlace={place}
    route={activeRoute}
    panel={!!view}
    visits={records.visits}
    onArea={selectArea}
    onPlace={p=>selectPlace(p,!!activeRoute)}
    onReady={m=>{map.current=m;}}
    showRoutes={showRoutesEffective}
    routeCats={routeCats}
    showMetro={showMetroEffective}
    metroLines={metroLines}
    metroData={metroData}
    selectedMetro={selectedMetro}
    onMetroStation={selectMetroStation}
   />

   <div className="top-hud">
    <header className="topbar">
     <div className="search-wrap">
      <Search size={14}/>
      <input aria-label="搜索路线或站点" maxLength={80} value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索港深路线或站点…"/>
      {query&&<button aria-label="清空搜索" onClick={()=>setQuery('')}><X size={13}/></button>}
      {query&&(
       <div className="search-results">
        {searchResults.length?searchResults.map(x=>(
         <button key={x.type+x.id} onClick={()=>x.type==='route'?selectRoute(x.obj as Route):selectPlace(x.obj as Place)}>
          <MapPin size={15}/>
          <span>{x.name}<small>{x.city==='sz'?'深圳':'香港'} · {x.type==='route'?'路线':'站点'}</small></span>
          <ChevronRight size={14}/>
         </button>
        )):(
         <div className="search-empty">
          <p>无匹配结果，可试试：</p>
          <div className="search-suggestions">{SEARCH_SUGGESTIONS.map(k=><button key={k} className="chip" onClick={()=>setQuery(k)}>{k}</button>)}</div>
         </div>
        )}
       </div>
      )}
     </div>
    </header>

    <div className="layer-bar" ref={layerRef} role="group" aria-label="地图显示开关">
     <div className="layer-track">
      {layerControls.map(({key,label,allLabel,caretAria,menuAria,icon:MainIcon,visible,effective,selected,allNames,activeNames,setVisible,setSelected,items})=>(
       <div className={`layer-split ${effective?'active':''}`} key={key}>
        <button className="layer-main" aria-pressed={effective} onClick={()=>{if(effective)setVisible(false);else{if(selected?.length===0)setSelected(null);setVisible(true);}}}><MainIcon size={13}/><span>{label}</span></button>
        <button className={`layer-caret ${openMenu===key?'open':''}`} aria-label={caretAria} aria-expanded={openMenu===key} onClick={()=>setOpenMenu(m=>m===key?null:key)}><ChevronDown size={12}/></button>
        {openMenu===key&&(
         <div className="layer-menu" role="menu" aria-label={menuAria}>
          <button className={`layer-all-btn ${effective&&selected===null?'on':''}`} role="menuitemcheckbox" aria-checked={effective&&selected===null} onClick={()=>{if(effective&&selected===null)setVisible(false);else{setSelected(null);setVisible(true);}}}>
           <span className="layer-orb" style={effective&&selected===null?{color:'var(--accent)'}:undefined}><MainIcon size={12}/></span><span>{allLabel}</span>
          </button>
          <div className="layer-sep"/>
          {key==='metro'?(
           items.length===0?<p className="layer-loading">正在加载地铁线路…</p>:(
            <>
             {hkMetroLines.length>0&&(
              <>
               <div className="layer-subhead"><span>香港港铁</span><small>{hkMetroLines.length}</small></div>
               <div className="layer-grid">
                {hkMetroLines.map(({name,color})=>{
                 const on=visible&&activeNames.includes(name);
                 return (
                  <button className={`layer-chip-btn ${on?'on':''}`} key={name} style={on?{color}:undefined} role="menuitemcheckbox" aria-checked={on} onClick={()=>toggleLayerCat(name,allNames,visible,selected,setSelected,setVisible)}>
                   <span className="layer-orb"><TrainFront size={12}/></span><span>{name}</span>
                  </button>
                 );
                })}
               </div>
              </>
             )}
             {szMetroLines.length>0&&(
              <>
               <div className="layer-sep"/>
               <div className="layer-subhead"><span>深圳地铁</span><small>{szMetroLines.length}</small></div>
               <div className="layer-grid">
                {szMetroLines.map(({name,color})=>{
                 const on=visible&&activeNames.includes(name);
                 return (
                  <button className={`layer-chip-btn ${on?'on':''}`} key={name} style={on?{color}:undefined} role="menuitemcheckbox" aria-checked={on} onClick={()=>toggleLayerCat(name,allNames,visible,selected,setSelected,setVisible)}>
                   <span className="layer-orb"><TrainFront size={12}/></span><span>{name}</span>
                  </button>
                 );
                })}
               </div>
              </>
             )}
            </>
           )
          ):(
           <div className="layer-grid">
            {items.map(({name,color,icon:ItemIcon})=>{
             const on=visible&&activeNames.includes(name);
             return (
              <button className={`layer-chip-btn ${on?'on':''}`} key={name} style={on?{color}:undefined} role="menuitemcheckbox" aria-checked={on} onClick={()=>toggleLayerCat(name,allNames,visible,selected,setSelected,setVisible)}>
               <span className="layer-orb"><ItemIcon size={12}/></span><span>{name}</span>
              </button>
             );
            })}
           </div>
          )}
         </div>
        )}
       </div>
      ))}
     </div>
    </div>

    <div className="topbar-tools" role="group" aria-label="快捷工具">
     <a className="icon-button" href="./guide.html" aria-label="港深文字目录" title="港深文字目录"><BookOpen size={15}/></a>
     <button className={`icon-button ${view==='saved'?'active':''}`} aria-label="收藏与足迹" title="收藏与足迹" aria-pressed={view==='saved'} onClick={()=>{if(view==='saved')close();else{close();setView('saved');}}}><Heart size={15} fill={view==='saved'?'currentColor':'none'}/></button>
     <button className="icon-button" aria-label="查看港深全域" title="查看港深全域" onClick={()=>{close();map.current?.fitBounds(HKSZ_BOUNDS,{padding:50,duration:800});}}><LocateFixed size={15}/></button>
     <button className="icon-button" aria-label={dark?'切换浅色地图':'切换深色地图'} title={dark?'浅色底图':'深色底图'} onClick={()=>setDark(!dark)}>{dark?<Sun size={15}/>:<Moon size={15}/>}</button>
    </div>
   </div>

   {view&&(
    <aside className={`panel panel-${view}`} aria-label="漫游面板">
     <div className="panel-handle"/>
     <div className="panel-top">
      {view==='saved'?(
       <span className="panel-title">收藏与足迹</span>
      ):view==='place'&&route?(
       <button className="back-button" onClick={()=>{setPlaceId('');setView('route');}}><ArrowLeft size={14}/><span>返回路线</span></button>
      ):(
       <span className="panel-detail-label">{{route:'路线详情',place:'站点详情',metro:'地铁站点'}[view]}</span>
      )}
      <div className="panel-top-right">
       {view==='place'&&route&&<span className="panel-detail-label">站点详情</span>}
       <button className="panel-close" aria-label="关闭面板" title="关闭" onClick={close}><X size={15}/></button>
      </div>
     </div>

     <div className="panel-content">
      {view==='route'&&route&&(()=>{
       const climb=route.climbLevel??'moderate';
       const visitLabel=route.visitMinutes<=120?'约 2 小时':route.visitMinutes<=300?'约半天':'约一天';
       const primaryCat=routeCategory(route,'');
       const catColor=categoryColor(primaryCat,dark);
       return (
        <>
         {areaRoutes.length>1&&(
          <div className="panel-tabs sub-tabs">
           {areaRoutes.map(r=>(
            <button key={r.id} className={r.id===route.id?'active':''} onClick={()=>selectRoute(r)}>{r.title}</button>
           ))}
          </div>
         )}
         {primaryCat&&<span className="detail-badge" style={{color:catColor}}><i style={{background:catColor}}/>{primaryCat}</span>}
         <h1>{route.title}</h1>
         <p className="lead">{route.description}</p>
         <div className="stat-strip">
          <div><strong>{route.distance===null?'—':`${(route.distance/1000).toFixed(1)} km`}</strong><span>步行 {route.walkingMinutes??0} 分</span></div>
          <div><strong>{visitLabel}</strong><span>建议游玩</span></div>
          <div><strong>{climbLabels[climb]}</strong><span>坡度难度</span></div>
         </div>
         <div className="detail-actions">
          {favButton(route.id)}
          <button className={`action-pill ${records.completed[route.id]?'is-done':''}`} onClick={()=>toggleDone(route)}>
           <Check size={14}/><span>{records.completed[route.id]?'已走过':'标记走过'}</span>
          </button>
          {area&&<button className="action-pill" onClick={()=>fit(area)}><Maximize2 size={13}/><span>全域</span></button>}
         </div>
         <h2 className="section-label">沿途 {route.placeIds.length} 站</h2>
         <ol className="route-stops clean-stops">
          {route.placeIds.map((id,i)=>{
           const p=places.find(x=>x.id===id);
           if(!p)return null;
           const node=route.transportNodes.find(n=>n.stopIndex===i&&n.exitOrStop);
           return (
            <li key={`${id}-${i}`}>
             <button onClick={()=>selectPlace(p,true)}>
              <span className="stop-number">{i+1}</span>
              <span className="stop-title"><strong>{p.nameZh}</strong></span>
              <small className="stop-side-meta">{node?.exitOrStop||stayLabel(p)}</small>
              <ChevronRight size={14}/>
             </button>
            </li>
           );
          })}
         </ol>
         <details className="transit-drawer">
          <summary>交通指引与注意事项</summary>
          <div className="transit-drawer-body">
           <p>{route.transport}</p>
           {route.climbNote&&<p className="muted">{route.climbNote}</p>}
           {route.busDistance&&<p className="info-card">城巴 260 · 巴士段约 {(route.busDistance/1000).toFixed(1)} km（浅水湾泳滩站 → 赤柱村站）</p>}
           <p className="muted">{route.notes}</p>
           <TransportDetails route={route} places={places} onPlace={p=>selectPlace(p,true)}/>
          </div>
         </details>
        </>
       );
      })()}

      {view==='place'&&place&&(
       <>
        <span className="detail-badge"><MapPin size={11}/>{stayLabel(place)}</span>
        <h1>{place.nameZh}</h1>
        {place.nameEn&&<p className="detail-sub">{place.nameEn}</p>}
        <PlacePhoto key={place.id} place={place} onLocate={c=>fly(c??place.coordinates,16)} routePosition={route?`第 ${route.placeIds.indexOf(place.id)+1} / ${route.placeIds.length} 站`:undefined}/>
        <p className="lead">{place.description}</p>
        <div className="detail-actions">
         {placeActions(place.id)}
         <a className="action-pill" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.nameZh+(place.city==='sz'?' 深圳':' 香港'))}`} target="_blank" rel="noreferrer"><ArrowUpRight size={14}/><span>导航</span></a>
        </div>
        <h2 className="section-label">看点</h2>
        <ul className="sight-highlights">{place.visitGuide.highlights.map(item=><li key={item}>{item}</li>)}</ul>
       </>
      )}

      {view==='saved'&&(()=>{
       const spotRow=(x:{id:string;kind:'route'|'place';city:City;title:string;cat:string;sub:string;obj:Route|Place})=>(
        <button className="list-row clean-row" key={x.id} onClick={()=>selectPlace(x.obj as Place)}>
         <span className="spot-icon" style={{color:'var(--accent)'}}><MapPin size={15}/></span>
         <span className="row-body"><strong>{x.title}</strong><small>{x.city==='sz'?'深圳':'香港'} · {x.sub}</small></span>
         <span className="row-end"><ChevronRight size={14}/></span>
        </button>
       );
       return (
        <>
         <div className="panel-tabs sub-tabs">
          <button className={savedTab==='fav'?'active':''} onClick={()=>setSavedTab('fav')}>收藏 · {favItems.length}</button>
          <button className={savedTab==='done'?'active':''} onClick={()=>setSavedTab('done')}>足迹 · {footprintCount}</button>
         </div>
         <div className="clean-list">
          {savedTab==='fav'?(
           favItems.length?favItems.map(x=>x.kind==='route'?routeRow(x.obj as Route):spotRow(x)):<p className="empty">暂无收藏，浏览路线或站点时可点击收藏。</p>
          ):(
           footprintCount?(
            <>
             {completedRoutes.map(r=>routeRow(r,`走过 ${records.completed[r.id]}`))}
             {spotFootprints.map(spotRow)}
            </>
           ):<p className="empty">暂无足迹，在路线或站点页点击「标记走过」「打卡」即可记录。</p>
          )}
         </div>
        </>
       );
      })()}

      {view==='metro'&&selectedMetro&&(
       <>
        <span className="detail-badge" style={{color:selectedMetro.color}}><TrainFront size={12}/>{selectedMetro.city==='sz'?'深圳地铁':'香港港铁'}{selectedMetro.interchange?' · 换乘':''}</span>
        <h1>{selectedMetro.name}站</h1>
        <p className="detail-sub">{selectedMetro.lineLabel}</p>
        <h2 className="section-label">附近路线</h2>
        <div className="clean-list">{metroNearbyRoutes.map(({r,km})=>routeRow(r,`距 ${km.toFixed(1)} km`))}</div>
       </>
      )}
     </div>
    </aside>
   )}

   {(showRoutesEffective||showMetroEffective)&&(
    <div className="map-legend legend" aria-label="地图图例">
     {showRoutesEffective&&<><i className="walk-line" style={activeRoute?{borderColor:categoryColor(routeCategory(activeRoute,''),dark)}:undefined}/><span>步行</span>
     <i className="bus-line" style={activeRoute?.busDistance?{borderColor:categoryColor(routeCategory(activeRoute,''),dark)}:undefined}/><span>{activeRoute?.busDistance?'城巴 260':'巴士'}</span>
     <i className="ferry-line"/><span>渡轮</span></>}
     {showMetroEffective&&<><i className="metro-swatch"/><span>地铁</span></>}
    </div>
   )}

   {notice&&(
    <div className="toast" role="status">
     <span>{notice}</span>
     <button aria-label="关闭提示" onClick={()=>setNotice('')}><X size={15}/></button>
    </div>
   )}
  </main>
 );
}
