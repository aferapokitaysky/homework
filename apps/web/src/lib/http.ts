import {fetchWithCsrf} from "./api";
export const base = (process.env.NEXT_PUBLIC_API_BASE_URL || "/api/v1").replace(/\/$/,"");
export type User = {id:string;displayName:string;email:string;roles:string[]}
export class RequestError extends Error {
 constructor(public status:number, message:string){super(message)}
}
export async function request<T>(path:string,method="GET",body?:unknown,signal?:AbortSignal):Promise<T>{
 const url=base+path;
 const multipart = body instanceof FormData;
 const init: RequestInit = {
   method,
   credentials: "include",
   signal: signal ?? AbortSignal.timeout(15000),
   cache: "no-store",
   headers: {
     Accept: "application/json",
     ...(body !== undefined && !multipart ? { "Content-Type": "application/json" } : {}),
   },
   body: multipart ? body : JSON.stringify(body),
 };
 const response=await (method==="GET"?fetch(url,init):fetchWithCsrf(base,url,init)).catch(()=>{throw new RequestError(0,"Нет связи с сервером. Повторите попытку.")});
 if(!response.ok){
 const problem=await response.json().catch(()=>null);
 const duplicate=problem?.errors?.DuplicateEmail||problem?.errors?.DuplicateUserName;
 const messages:Record<number,string>={400:"Проверьте заполненные поля.",401:"Войдите в аккаунт.",403:"Нет доступа к этому действию.",404:"Запись больше недоступна.",409:"Данные изменились. Обновите страницу.",429:"Слишком много запросов. Попробуйте позже."};
 throw new RequestError(response.status,duplicate?"Этот адрес уже зарегистрирован.":messages[response.status]??"Не удалось выполнить запрос. Попробуйте ещё раз.");
 }
 if(response.status===204)return undefined as T;
 return response.json() as Promise<T>;
}
export function errorText(error:unknown){return error instanceof RequestError?error.message:"Не удалось загрузить данные. Повторите попытку."}
