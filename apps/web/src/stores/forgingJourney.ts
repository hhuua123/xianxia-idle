import {create} from 'zustand';
export const useForgingJourney=create<{open:boolean}>(()=>({open:false}));
