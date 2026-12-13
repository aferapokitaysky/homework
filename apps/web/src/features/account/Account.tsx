import {useEffect,useState,type FormEvent} from "react";
import {base,request,errorText,RequestError,type User} from "@/lib/http";
import {categories} from "@/lib/events";
import {Dialog} from "../Dialog";
import {SocialRelationships} from "./SocialRelationships";

type Props={close:()=>void;onUser:(user:User|null)=>void}
export function Auth({close,onUser,initialError=""}:Props & {initialError?:string}){
 const [register,setRegister]=useState(false);
 const [google,setGoogle]=useState(false);
 const [error,setError]=useState(initialError);
 const [busy,setBusy]=useState(false);
 useEffect(()=>{request<{google:boolean}>("/auth/providers").then(p=>setGoogle(p.google)).catch(()=>setGoogle(false))},[]);
 async function submit(e:FormEvent<HTMLFormElement>){
 e.preventDefault();if(busy)return;
 const fields=Object.fromEntries(new FormData(e.currentTarget));
 if(register && !/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(String(fields.password)))return setError("Добавьте цифру, заглавную и строчную латинские буквы.");
 setBusy(true);setError("");
 try{const result=await request<{user:User}>(register?"/auth/register":"/auth/login","POST",fields);onUser(result.user)}
 catch(err){setError(err instanceof RequestError&&err.status===401?"Неверный email или пароль.":errorText(err))}finally{setBusy(false)}
 }
 return <Dialog close={close} title={register?"Создать аккаунт":"Войти в Поруч"}>
 {google&&<a className="quiet" href={base+"/auth/google"}>Продолжить с Google</a>}
 <form className="stack" onSubmit={submit}>
 {register&&<label>Имя<input name="displayName" autoComplete="name" required minLength={2} maxLength={80} pattern={".*\\S.*"}/></label>}
 <label>Email<input name="email" type="email" autoComplete="email" maxLength={256} required/></label>
 <label>Пароль<input name="password" type="password" autoComplete={register?"new-password":"current-password"} minLength={register?12:1} maxLength={128} required/>{register&&<small>От 12 символов, включая цифру и латинские буквы обоих регистров.</small>}</label>
 {error&&<p className="error" role="alert">{error}</p>}
 <button className="primary" disabled={busy}>{busy?"Подождите…":register?"Зарегистрироваться":"Войти"}</button>
 </form><button className="textbtn" disabled={busy} onClick={()=>{setRegister(!register);setError("")}}>{register?"Уже есть аккаунт? Войти":"Создать аккаунт"}</button></Dialog>
}
export function Profile({user,close,onUser}:Props&{user:User}){
 const [interests,setInterests]=useState<string[]|null>(null);
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 useEffect(()=>{request<{interests:string[]}>("/me/profile").then(p=>setInterests(p.interests)).catch(err=>setError(errorText(err)))},[]);
 async function save(form?:HTMLFormElement){
 if(busy)return;setBusy(true);setError("");
 try{if(!form){await request("/auth/logout","POST");onUser(null);return}
 const displayName=String(new FormData(form).get("name")).trim();
 if(displayName.length<2)return setError("Введите имя из двух или более символов.");
 await request("/me/profile","PATCH",{displayName,interests});onUser({...user,displayName})
 }catch(err){setError(errorText(err))}finally{setBusy(false)}}
 return <Dialog close={close} title="Профиль"><p>{user.email}</p>
 <form className="stack" onSubmit={e=>{e.preventDefault();void save(e.currentTarget)}}>
 <label>Имя<input name="name" required minLength={2} maxLength={80} defaultValue={user.displayName}/></label>
 {interests&&<fieldset><legend>Интересы для рекомендаций</legend><div className="choices">{Object.entries(categories).map(([code,label])=><label key={code}><input type="checkbox" checked={interests.includes(code)} onChange={e=>setInterests(e.target.checked?[...interests,code]:interests.filter(i=>i!==code))}/>{label}</label>)}</div></fieldset>}
 {error&&<p className="error" role="alert">{error}</p>}
 <button disabled={!interests||busy} className="primary">Сохранить</button></form>
 <button className="quiet" disabled={busy} onClick={()=>void save()}>Выйти из аккаунта</button>
 <SocialRelationships userId={user.id}/>
 </Dialog>
}
