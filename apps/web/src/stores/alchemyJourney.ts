import {create} from 'zustand';
/** UI-only excursion context; never persisted into character data. */
export const useAlchemyJourney=create<{
 open:boolean; active:boolean; generation:number; epoch:number;
 draft:{tab:string;selected:string;rank:number;batches:number}|null;
}>(()=>({open:false,active:false,generation:0,epoch:0,draft:null}));
