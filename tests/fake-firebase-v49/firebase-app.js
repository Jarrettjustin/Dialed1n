let apps=[];export function initializeApp(c,n){const a={options:c,name:n||"[DEFAULT]"};apps.push(a);return a}
export function getApps(){return apps} export function getApp(){return apps[0]} export function deleteApp(){return Promise.resolve()}
