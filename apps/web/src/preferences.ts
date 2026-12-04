import { create } from 'zustand'
import { persist,createJSONStorage } from 'zustand/middleware'
type Theme='light'|'dark'|'system'
type Prefs={theme:Theme;favorites:string[];recent:string[];remember:boolean;
 themeSet:(theme:Theme)=>void; favorite:(id:string)=>void; visit:(id:string)=>void; setRemember:(value:boolean)=>void; clear:()=>void}
export const usePrefs=create<Prefs>()(persist((set)=>({theme:'system',favorites:[],recent:[],remember:true,
 themeSet:(theme)=>set({theme}),favorite:(id)=>set(s=>({favorites:s.favorites.includes(id)?s.favorites.filter(x=>x!==id):[id,...s.favorites]})),
 visit:(id)=>set(s=>s.remember?{recent:[id,...s.recent.filter(x=>x!==id)].slice(0,24)}:{}),
 setRemember:(remember)=>set(s=>({remember,recent:remember?s.recent:[]})),clear:()=>set({recent:[]})
}),{name:'paperclip-preferences-v1',storage:createJSONStorage(()=>localStorage),partialize:({theme,favorites,recent,remember})=>({theme,favorites,recent,remember})}))
