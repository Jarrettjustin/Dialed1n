export const getStorage=()=>({}); export const ref=(s,p)=>({fullPath:p});
export const uploadBytes=async()=>({}); export const getDownloadURL=async()=>"about:blank";
export function uploadBytesResumable(){return{on(){},then(r){return Promise.resolve().then(r)},catch(){}}}
