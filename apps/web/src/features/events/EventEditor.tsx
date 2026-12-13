import {useState,type FormEvent} from "react";
import {categories,categoryCode,normalizeEvent,type LocalEvent} from "@/lib/events";
import {request,errorText} from "@/lib/http";
import {Dialog} from "../Dialog";
import dynamic from "next/dynamic";
const Picker=dynamic(()=>import("./EventMap").then(m=>m.EventMap),{ssr:false});
export function localTime(iso?:string){
 if(!iso)return "";
 const date=new Date(iso);
 return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
export function EventEditor({event,save,close}:{event?:LocalEvent;save:(item:LocalEvent)=>void;close:()=>void}){
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [point,setPoint]=useState<[number,number]|null>(event?[event.longitude,event.latitude]:null);
 const [manual,setManual]=useState(false);
 async function submit(e:FormEvent<HTMLFormElement>){
 e.preventDefault();if(busy)return;
 const fields=Object.fromEntries(new FormData(e.currentTarget));
 const startsAt=new Date(String(fields.startsAt)),endsAt=new Date(String(fields.endsAt));
 if(!(startsAt.getTime()>Date.now()&&endsAt>startsAt))return setError("Выберите будущее время начала и укажите окончание позже начала.");
 if(!point&&!manual)return setError("Отметьте место на карте.");
 const title=String(fields.title).trim();
 if(title.length<3)return setError("В названии должно быть минимум три символа.");
 const payload={...fields,title,startsAt:startsAt.toISOString(),endsAt:endsAt.toISOString(),capacity:Number(fields.capacity),longitude:manual?Number(fields.longitude):point?.[0],latitude:manual?Number(fields.latitude):point?.[1]};
 setBusy(true);setError("");
 try{const next=normalizeEvent(await request(event?"/events/"+event.id:"/events",event?"PATCH":"POST",payload));if(!next)throw new Error();save(next)}
 catch(err){setError(errorText(err))}finally{setBusy(false)}
 }
 return <Dialog title={event?"Изменить событие":"Создать событие"} close={close}><form className="stack" onSubmit={submit}>
 <label>Название<input name="title" required minLength={3} maxLength={120} defaultValue={event?.title}/></label>
 <div className="pair"><label>Категория<select name="category" defaultValue={event?categoryCode(event.category):"gathering"}>{Object.entries(categories).map(([code,name])=><option value={code} key={code}>{name}</option>)}</select></label>
 <label>Видимость<select name="visibility" defaultValue={event?.visibility==="private"?"Private":"Public"}><option value="Public">Для всех</option><option value="Private">Закрытое</option></select></label></div>
 <div className="pair"><label>Начало<input type="datetime-local" name="startsAt" defaultValue={localTime(event?.startsAt)} required/></label><label>Окончание<input type="datetime-local" name="endsAt" defaultValue={localTime(event?.endsAt)} required/></label></div>
 <label>Количество мест<input type="number" min={Math.max(1,event?.attendees??0)} max={10000} name="capacity" required defaultValue={event?.capacity??20}/></label>
 <label>Место<input name="venue" maxLength={120} defaultValue={event?.venue==="Место уточняется"?"":event?.venue} placeholder="Площадка или адрес"/><small>Место увидят все, кому доступно событие.</small></label>
 {!manual?<div><p className="hint">{point?"Место отмечено. Нажмите на карту, чтобы изменить.":"Отметьте место на карте"}</p><div className="picker"><Picker events={[]} selectedId={null} onSelect={()=>{}} onBoundsChange={()=>{}} onUnavailable={()=>setManual(true)} onPick={setPoint} point={point}/></div><button type="button" className="textbtn" onClick={()=>setManual(true)}>Ввести координаты</button></div>:
 <div className="pair"><label>Широта<input type="number" step="any" min="-90" max="90" name="latitude" defaultValue={point?.[1]} required/></label><label>Долгота<input type="number" step="any" min="-180" max="180" name="longitude" defaultValue={point?.[0]} required/></label></div>}
 <label>Описание<textarea name="description" rows={3} maxLength={5000} defaultValue={event?.description}/></label>
 {error&&<p className="error" role="alert">{error}</p>}
 <button disabled={busy} className="primary">{busy?"Сохраняем…":event?"Сохранить":"Опубликовать"}</button></form></Dialog>
}