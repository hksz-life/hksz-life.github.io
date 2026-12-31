import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Map,NavigationControl,ScaleControl,setWorkerUrl,type GeoJSONSource,type MapLayerMouseEvent} from 'maplibre-gl';
import type {FeatureCollection} from 'geojson';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {Camera,MapPin} from 'lucide-react';
import {TransportIcon,roleLabels} from './Transport';
import {categoryColor,routeCategory} from './categories';
import {mapStyle} from './style';
import type {Area,Place,Route,Coord,MetroStation} from './types';
setWorkerUrl(workerUrl);
interface Props {cityName?:string;dark:boolean;routes:Route[];onRoute:(r:Route)=>void;areas:Area[];places:Place[];category:string;activeArea?:Area;selectedPlace?:Place;route?:Route;panel:boolean;visits:Record<string,string>;onArea:(a:Area)=>void;onPlace:(p:Place)=>void;onReady:(m:Map)=>void;location?:Coord;showRoutes?:boolean;routeCats?:string[]|null;showMetro?:boolean;metroLines?:string[]|null;metroData?:FeatureCollection|null;selectedMetro?:MetroStation|null;onMetroStation?:(s:MetroStation)=>void;onMapClick?:()=>void}

function createArrowImage(){
 const size=24,c=document.createElement('canvas');
 c.width=size;c.height=size;
 const ctx=c.getContext('2d');
 if(!ctx)return null;
 ctx.translate(size/2,size/2);
 ctx.beginPath();
 ctx.moveTo(-4,-5);
 ctx.lineTo(4,0);
 ctx.lineTo(-4,5);
 ctx.lineJoin='round';
 ctx.lineCap='round';
 ctx.lineWidth=4.2;
 ctx.strokeStyle='#152e32';
 ctx.stroke();
 ctx.lineWidth=2.2;
 ctx.strokeStyle='#fffef8';
 ctx.stroke();
 return ctx.getImageData(0,0,size,size);
}

export default function MapView(p:Props){
 const container=useRef<HTMLDivElement>(null),markersRef=useRef<HTMLDivElement>(null),map=useRef<Map|null>(null);
 const [,render]=useState(0);
 const [loaded,setLoaded]=useState(false),[failed,setFailed]=useState(false),[retry,setRetry]=useState(0);
 const latest=useRef(p);latest.current=p;
 const appliedTheme=useRef(p.dark);

 const syncDOMMarkers=()=>{
  const m=map.current,root=markersRef.current;
  if(!m||!root)return;
  for(const el of root.children as HTMLCollectionOf<HTMLElement>){
   const lng=Number(el.dataset.lng),lat=Number(el.dataset.lat);
   if(!Number.isFinite(lng)||!Number.isFinite(lat))continue;
   const pt=m.project([lng,lat]);
   const x=Math.round(pt.x),y=Math.round(pt.y);
   const ay=el.dataset.anchor==='bottom'?'-100%':el.dataset.anchor==='cam'?'-135%':'-50%';
   el.style.transform=`translate3d(${x}px,${y}px,0) translate(-50%,${ay})`;
  }
 };

 useEffect(()=>{
  if(!container.current)return;
  let disposed=false;let m:Map;
  try{m=new Map({container:container.current,style:mapStyle(latest.current.dark),center:[114.11,22.41],zoom:10.35,minZoom:8,maxZoom:19,attributionControl:{compact:true}});}catch{setFailed(true);return;}
  map.current=m;latest.current.onReady(m);
  m.addControl(new NavigationControl({visualizePitch:true}),'bottom-right');
  m.addControl(new ScaleControl({maxWidth:100}),'bottom-left');
  const update=()=>{if(!disposed)render(v=>v+1);};
  m.on('move',syncDOMMarkers);
  m.on('resize',syncDOMMarkers);
  m.on('moveend',update);
  m.on('load',()=>{if(!disposed){setLoaded(true);setFailed(false);update();syncDOMMarkers();}});
  m.on('error',()=>{if(!disposed&&!m.isStyleLoaded())setFailed(true);});
  m.on('idle',()=>{if(!disposed&&m.areTilesLoaded()){setLoaded(true);setFailed(false);}});
  const timeout=setTimeout(()=>{if(!disposed&&!m.loaded())setFailed(true);},18000);
  return()=>{disposed=true;clearTimeout(timeout);m.off('move',syncDOMMarkers);m.off('resize',syncDOMMarkers);m.off('moveend',update);m.remove();map.current=null;};
 },[retry]);

 useEffect(()=>{const m=map.current;if(!m||appliedTheme.current===p.dark)return;appliedTheme.current=p.dark;m.setStyle(mapStyle(p.dark));const onStyle=()=>{render(x=>x+1);syncDOMMarkers();};m.once('style.load',onStyle);return()=>{m.off('style.load',onStyle);};},[p.dark]);

 useEffect(()=>{
  const m=map.current;if(!m)return;
  const draw=()=>{
   const showR=p.showRoutes!==false;
   const vis=showR?'visible':'none';
   const focused=p.route?.id??(p.selectedPlace?p.routes.find(r=>r.placeIds.includes(p.selectedPlace!.id))?.id:undefined);
   const visible=p.routes.filter(r=>(r.status==='network-checked'||r.id===focused)&&(!p.activeArea||r.areaId===p.activeArea.id)&&(!p.category||r.categories.includes(p.category))&&(!p.routeCats||r.id===focused||r.categories.some(c=>p.routeCats!.includes(c))));
   const features=visible.sort((a,b)=>Number(a.id===focused)-Number(b.id===focused)).flatMap(r=>{
    const matchCat=p.category||(p.routeCats?.length?r.categories.find(c=>p.routeCats!.includes(c)):'')||'';
    return r.geometry.features.map(f=>({...f,properties:{...f.properties,routeId:r.id,color:categoryColor(routeCategory(r,matchCat),p.dark),selected:r.id===focused,dimmed:!!focused&&r.id!==focused}}));
   });
   const data={type:'FeatureCollection' as const,features};
   if(!m.hasImage('route-arrow')){
    const img=createArrowImage();
    if(img)m.addImage('route-arrow',img);
   }
   const routeLayerIds=['route-halo','route-walk','route-bus','route-ferry','route-metro','route-arrows','route-hit'] as const;
   if(m.getSource('walk-route')){
    (m.getSource('walk-route') as GeoJSONSource).setData(data);
    for(const lid of routeLayerIds)if(m.getLayer(lid))m.setLayoutProperty(lid,'visibility',vis);
    for(const mode of ['walk','bus','ferry','metro'])if(m.getLayer(`route-${mode}`))m.setPaintProperty(`route-${mode}`,'line-color',['get','color']);
    if(m.getLayer('route-halo'))m.setPaintProperty('route-halo','line-color',p.dark?'#152e32':'#fffef8');
    return;
   }
   m.addSource('walk-route',{type:'geojson',data,attribution:'路线：<a href="https://data.gov.hk/en-data/dataset/hk-td-tis_23-routes-fares-geojson">© 香港特区政府 运输署 / DATA.GOV.HK</a>'});
   m.addLayer({id:'route-halo',type:'line',source:'walk-route',layout:{'line-cap':'round','line-join':'round',visibility:vis},paint:{'line-color':p.dark?'#152e32':'#fffef8','line-width':['case',['get','selected'],9,6],'line-opacity':['case',['get','dimmed'],0.25,0.8]}});
   for(const [mode,dash] of [['walk',null],['bus',[3,2]],['ferry',[1,2]],['metro',[4,1,1,1]]] as const){
    m.addLayer({id:`route-${mode}`,type:'line',source:'walk-route',filter:['==',['get','mode'],mode],layout:{'line-cap':'round','line-join':'round',visibility:vis},paint:{'line-color':['get','color'],'line-width':['case',['get','selected'],5,3.5],'line-opacity':['case',['get','dimmed'],0.22,['get','selected'],1,0.75],...(dash?{'line-dasharray':[...dash]}:{})}});
   }
   m.addLayer({id:'route-arrows',type:'symbol',source:'walk-route',filter:['==',['get','selected'],true],layout:{'symbol-placement':'line','symbol-spacing':90,'icon-image':'route-arrow','icon-size':0.85,'icon-allow-overlap':true,'icon-ignore-placement':true,'icon-rotation-alignment':'map',visibility:vis},paint:{'icon-opacity':0.95}});
   m.addLayer({id:'route-hit',type:'line',source:'walk-route',layout:{visibility:vis},paint:{'line-color':'#167a74','line-width':24,'line-opacity':0}});
  };
  const pick=(e:MapLayerMouseEvent)=>{
   const topLayers=['metro-station-dot','metro-station-label'].filter(id=>!!m.getLayer(id));
   if(topLayers.length&&m.queryRenderedFeatures(e.point,{layers:topLayers}).length)return;
   const features=e.features??[];const feature=features.find(f=>f.properties.selected)??features[0];const route=latest.current.routes.find(r=>r.id===feature?.properties.routeId);if(route)latest.current.onRoute(route);
  };
  const enter=()=>{m.getCanvas().style.cursor='pointer';};const leave=()=>{m.getCanvas().style.cursor='';};
  if(m.getSource('walk-route')||m.isStyleLoaded())draw();m.on('style.load',draw);m.on('click','route-hit',pick);m.on('mouseenter','route-hit',enter);m.on('mouseleave','route-hit',leave);
  return()=>{m.off('style.load',draw);m.off('click','route-hit',pick);m.off('mouseenter','route-hit',enter);m.off('mouseleave','route-hit',leave);};
 },[p.route,p.routes,p.category,p.activeArea,p.selectedPlace,p.showRoutes,p.routeCats,p.dark,loaded,retry]);

 const onMetroRef=useRef(p.onMetroStation);
 onMetroRef.current=p.onMetroStation;
 useEffect(()=>{
  const m=map.current,metroData=p.metroData;if(!m||!metroData)return;
  const layerIds=['metro-casing','metro-line','metro-station-dot','metro-station-label'] as const;
  const drawMetro=()=>{
   const vis=p.showMetro?'visible':'none';
   const halo=p.dark?'#12262a':'#fffef8';
   const labelColor=p.dark?'#e3efef':'#1b3539';
   const lines=p.metroLines;
   const filteredMetroData:FeatureCollection=lines==null?metroData:{
    type:'FeatureCollection',
    features:metroData.features.filter(f=>{
     const pr=f.properties??{};
     if(pr.kind==='line')return lines.includes(String(pr.name??''));
     if(pr.kind==='station')return String(pr.lineLabel??'').split(' / ').some(ln=>lines.includes(ln));
     return false;
    }),
   };
   const src=m.getSource('metro') as GeoJSONSource|undefined;
   if(src){
    src.setData(filteredMetroData);
    for(const id of layerIds)if(m.getLayer(id))m.setLayoutProperty(id,'visibility',vis);
    if(m.getLayer('metro-casing'))m.setPaintProperty('metro-casing','line-color',halo);
    if(m.getLayer('metro-station-dot'))m.setPaintProperty('metro-station-dot','circle-stroke-color',['case',['get','interchange'],labelColor,['get','color']]);
    if(m.getLayer('metro-station-label')){
     m.setPaintProperty('metro-station-label','text-color',labelColor);
     m.setPaintProperty('metro-station-label','text-halo-color',halo);
    }
    return;
   }
   m.addSource('metro',{type:'geojson',data:filteredMetroData});
   const beforeId=m.getLayer('route-halo')?'route-halo':undefined;
   m.addLayer({id:'metro-casing',type:'line',source:'metro',filter:['==',['get','kind'],'line'],layout:{'line-cap':'round','line-join':'round',visibility:vis},paint:{'line-color':halo,'line-width':['interpolate',['linear'],['zoom'],10,2.8,13,4.2,16,5.5],'line-opacity':0.85}},beforeId);
   m.addLayer({id:'metro-line',type:'line',source:'metro',filter:['==',['get','kind'],'line'],layout:{'line-cap':'round','line-join':'round',visibility:vis},paint:{'line-color':['get','color'],'line-width':['interpolate',['linear'],['zoom'],10,1.5,13,2.5,16,3.4],'line-opacity':0.82}},beforeId);
   m.addLayer({id:'metro-station-dot',type:'circle',source:'metro',filter:['==',['get','kind'],'station'],minzoom:10.5,layout:{visibility:vis},paint:{'circle-radius':['interpolate',['linear'],['zoom'],10.5,['case',['get','interchange'],3.6,2.6],13,['case',['get','interchange'],5.2,3.8],16,['case',['get','interchange'],7,5.2]],'circle-color':'#ffffff','circle-stroke-width':['case',['get','interchange'],2.2,1.8],'circle-stroke-color':['case',['get','interchange'],labelColor,['get','color']],'circle-opacity':0.98}},beforeId);
   m.addLayer({id:'metro-station-label',type:'symbol',source:'metro',filter:['==',['get','kind'],'station'],minzoom:11.8,layout:{visibility:vis,'symbol-sort-key':['case',['get','interchange'],0,1],'text-field':['get','name'],'text-font':['Noto Sans Regular'],'text-size':['interpolate',['linear'],['zoom'],11.8,10.5,14,12,16,13.5],'text-offset':[0,0.85],'text-anchor':'top','text-optional':true},paint:{'text-color':labelColor,'text-halo-color':halo,'text-halo-width':1.8}});
  };
  const pickStation=(e:MapLayerMouseEvent)=>{
   const f=e.features?.[0];if(!f||!onMetroRef.current)return;
   const pr=f.properties??{};
   const coords=(f.geometry&&f.geometry.type==='Point'?f.geometry.coordinates:[e.lngLat.lng,e.lngLat.lat]) as Coord;
   onMetroRef.current({name:String(pr.name??''),city:pr.city==='sz'?'sz':'hk',color:String(pr.color??'#167a74'),interchange:Boolean(pr.interchange),lineLabel:String(pr.lineLabel??''),coordinates:coords});
  };
  const enterStation=()=>{m.getCanvas().style.cursor='pointer';};
  const leaveStation=()=>{m.getCanvas().style.cursor='';};
  if(m.getSource('metro')||m.isStyleLoaded())drawMetro();
  m.on('style.load',drawMetro);
  for(const lid of ['metro-station-dot','metro-station-label'] as const){
   m.on('click',lid,pickStation);m.on('mouseenter',lid,enterStation);m.on('mouseleave',lid,leaveStation);
  }
  return()=>{
   m.off('style.load',drawMetro);
   for(const lid of ['metro-station-dot','metro-station-label'] as const){
    m.off('click',lid,pickStation);m.off('mouseenter',lid,enterStation);m.off('mouseleave',lid,leaveStation);
   }
  };
 },[p.metroData,p.showMetro,p.metroLines,p.dark,loaded,retry]);

 const onMapClickRef=useRef(p.onMapClick);
 onMapClickRef.current=p.onMapClick;
 useEffect(()=>{
  const m=map.current;if(!m)return;
  const onBgClick=(e:MapLayerMouseEvent)=>{
   if(!onMapClickRef.current)return;
   const hitLayers=['metro-station-dot','metro-station-label','route-hit'].filter(id=>!!m.getLayer(id));
   if(hitLayers.length&&m.queryRenderedFeatures(e.point,{layers:hitLayers}).length)return;
   onMapClickRef.current();
  };
  m.on('click',onBgClick);
  return()=>{m.off('click',onBgClick);};
 },[loaded,retry]);

 const m=map.current;
 const transport=p.route?.transportNodes??[];
 const stopIndicesByPlace:Record<string,number[]>={};
 (p.route?.placeIds??[]).forEach((id,idx)=>{(stopIndicesByPlace[id]??=[]).push(idx+1);});
 const shown=transport.filter((n,i)=>transport.findIndex(t=>t.placeId===n.placeId)===i).map(n=>{
  const place=p.places.find(x=>x.id===n.placeId);if(!place)return null;
  const roles=transport.filter(t=>t.placeId===n.placeId).map(t=>t.role);
  const isStart=roles.includes('start'),isEnd=roles.includes('end');
  const label=isStart&&isEnd?'起 · 终':roleLabels[n.role];
  const orderText=(stopIndicesByPlace[n.placeId]??[]).join('/');
  const kind=isStart&&isEnd?'is-loop':isStart?'is-start':isEnd?'is-end':'';
  return {node:n,place,label,orderText,endpoint:isStart||isEnd,kind};
 }).filter(n=>n!==null);

 const transportIds=new Set(shown.map(n=>n.place.id));
 const sightStops=(p.route?.placeIds??[]).filter((id,i,arr)=>arr.indexOf(id)===i&&!transportIds.has(id)).map(id=>{
  const place=p.places.find(x=>x.id===id);
  return place?{place,orderText:(stopIndicesByPlace[id]??[]).join('/')}:null;
 }).filter(x=>x!==null);

 const showRoutePins=p.showRoutes!==false||!!p.selectedPlace;
 const camCoord=showRoutePins&&p.selectedPlace?.photo?.locationKind==='camera-verified'?p.selectedPlace.photo.cameraCoordinates:undefined;

 useLayoutEffect(syncDOMMarkers);

 const posStyle=(c:Coord,ay='-50%')=>{
  if(!m)return undefined;
  const pt=m.project(c);
  const x=Math.round(pt.x),y=Math.round(pt.y);
  return {transform:`translate3d(${x}px,${y}px,0) translate(-50%,${ay})`};
 };

 return <>
  <div className="map-canvas" ref={container} aria-label={`${p.cityName??'港深'}互动地图`}/>
  <div className="map-markers" ref={markersRef} aria-label="路线交通节点与编号站点">
   {m&&showRoutePins&&sightStops.filter(s=>s.place.id!==p.selectedPlace?.id).map(({place,orderText})=>(
    <button key={`stop-${place.id}`} className="stop-pin" data-lng={place.coordinates[0]} data-lat={place.coordinates[1]} style={posStyle(place.coordinates)} title={`第 ${orderText} 站 · ${place.nameZh}`} aria-label={`第 ${orderText} 站：${place.nameZh}`} onClick={()=>p.onPlace(place)}>
     <b>{orderText}</b>
    </button>
   ))}
   {m&&showRoutePins&&shown.filter(n=>n.place.id!==p.selectedPlace?.id).map(({node,place,label,orderText,endpoint,kind})=>(
    <button key={place.id} className={`transport-marker ${endpoint?'endpoint':''} ${kind}`} data-lng={place.coordinates[0]} data-lat={place.coordinates[1]} style={posStyle(place.coordinates)} title={`第 ${orderText} 站 · ${label} · ${place.nameZh} · ${node.service}`} aria-label={`第 ${orderText} 站 ${label}：${place.nameZh}，${node.service}`} onClick={()=>p.onPlace(place)}>
     <span className="tm-orb"><TransportIcon mode={node.mode}/></span>
     <b>{label}</b>
    </button>
   ))}
   {m&&showRoutePins&&p.selectedPlace&&(
    <button className="selected-place-pin" data-lng={p.selectedPlace.coordinates[0]} data-lat={p.selectedPlace.coordinates[1]} data-anchor="bottom" style={posStyle(p.selectedPlace.coordinates,'-100%')} onClick={()=>p.onPlace(p.selectedPlace!)} aria-label={`当前地点：${p.selectedPlace.nameZh}`}>
     <MapPin size={17}/>
     <span>{stopIndicesByPlace[p.selectedPlace.id]?.length?`${stopIndicesByPlace[p.selectedPlace.id].join('/')}. `:''}{p.selectedPlace.nameZh}</span>
    </button>
   )}
   {m&&camCoord&&(
    <button className="camera-pin" data-lng={camCoord[0]} data-lat={camCoord[1]} data-anchor="cam" style={posStyle(camCoord,'-135%')} title={`已核实拍摄机位（距景点约 ${p.selectedPlace?.photo?.cameraDistanceMeters??0} 米）`} aria-label="已核实拍摄机位" onClick={()=>m.flyTo({center:camCoord,zoom:Math.max(m.getZoom(),16.5),duration:500})}>
     <Camera size={13}/>
     <span>机位</span>
    </button>
   )}
   {m&&p.location&&<i className="location-dot" data-lng={p.location[0]} data-lat={p.location[1]} style={posStyle(p.location)}/>}
   {m&&p.showMetro&&p.selectedMetro&&<i className="selected-metro-pin" data-lng={p.selectedMetro.coordinates[0]} data-lat={p.selectedMetro.coordinates[1]} style={{...posStyle(p.selectedMetro.coordinates),borderColor:p.selectedMetro.color}}/>}
  </div>
  {(!loaded||failed)&&<div className="map-status" role="status">{failed?<>地图资源未完整加载 <button onClick={()=>{setFailed(false);setLoaded(false);setRetry(x=>x+1);}}>重试地图</button></>:`正在展开${p.cityName??'港深'}地图…`}</div>}
 </>;
}
