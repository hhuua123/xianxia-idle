import {create} from 'zustand';
export const useTrialJourney=create<{forbiddenOpen:boolean}>(()=>({forbiddenOpen:false}));
