const DB=()=>(window.__DB=window.__DB||{}); const L=(window.__L=window.__L||[]);
export const getFirestore=()=>({});
export const doc=(db,...p)=>({kind:"doc",path:p.join("/")});
export const collection=(db,...p)=>({kind:"col",path:p.join("/")});
export const where=(f,op,v)=>({f,op,v}); export const orderBy=()=>null;
export const query=(c,...cs)=>({kind:"query",path:c.path,cs:cs.filter(Boolean)});
export const serverTimestamp=()=>({__ts:Date.now()});
const dsnap=(path)=>{const d=DB()[path];return{exists:()=>!!d,data:()=>d?JSON.parse(JSON.stringify(d)):undefined,id:path.split("/").pop(),ref:{path}}};
const qsnap=(q)=>{const docs=Object.keys(DB()).filter(k=>k.startsWith(q.path+"/")&&k.split("/").length===q.path.split("/").length+1)
  .filter(k=>q.cs.every(c=>c.op!=="=="||DB()[k][c.f]===c.v)).map(dsnap);
  return{docs,size:docs.length,empty:!docs.length,forEach:f=>docs.forEach(f),docChanges:()=>docs.map(d=>({type:"added",doc:d}))}};
const fire=()=>L.forEach(l=>{try{l.cb(l.r.kind==="doc"?dsnap(l.r.path):qsnap(l.r))}catch(e){console.error(e)}});
export async function getDoc(r){return dsnap(r.path)}
export async function getDocs(q){return qsnap(q.kind?q:{path:q.path,cs:[]})}
export async function setDoc(r,data,opt){const db=DB();db[r.path]=opt&&opt.merge?Object.assign({},db[r.path]||{},data):data;(window.__WRITES=window.__WRITES||[]).push({path:r.path,data});setTimeout(fire,0)}
export async function addDoc(c,data){const id="a"+Math.random().toString(36).slice(2);await setDoc({path:c.path+"/"+id},data);return{id}}
export function onSnapshot(r,cb){const l={r:r.kind==="col"?{kind:"query",path:r.path,cs:[]}:r,cb};L.push(l);setTimeout(()=>cb(l.r.kind==="doc"?dsnap(l.r.path):qsnap(l.r)),0);return()=>{const i=L.indexOf(l);if(i>=0)L.splice(i,1)}}
export async function deleteDoc(r){delete DB()[r.path];setTimeout(fire,0)}
export async function updateDoc(r,data){return setDoc(r,data,{merge:true})}
export const arrayUnion=(...a)=>({__union:a});
export function writeBatch(){const ops=[];return{set(r,d,o){ops.push(()=>setDoc(r,d,o))},update(r,d){ops.push(()=>setDoc(r,d,{merge:true}))},delete(r){ops.push(()=>deleteDoc(r))},commit:async()=>{for(const o of ops)await o()}}}
export async function runTransaction(db,fn){return fn({get:getDoc,set:(r,d,o)=>setDoc(r,d,o),update:(r,d)=>setDoc(r,d,{merge:true})})}
