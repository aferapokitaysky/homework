import {useEffect,useRef,type ReactNode} from "react";
import {X} from "lucide-react";
export function Dialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[]);
 return <dialog ref={ref} onCancel={close} aria-label={title} onClick={e=>{if(e.target===e.currentTarget)close()}}><section className="sheet"><header className="flex items-center justify-between gap-4"><h2>{title}</h2><button className="iconbtn" onClick={close} aria-label="Закрыть"><X/></button></header>{children}</section></dialog>
}