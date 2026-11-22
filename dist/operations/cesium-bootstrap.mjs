// A classic deferred script runs before Cesium, without inline JavaScript.
(()=>{
  const value=document.documentElement.dataset.operationsBase||'';
  const base=value==='/'?'':value;
  if(base!==''&&!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(base))throw new TypeError('Invalid operations base path.');
  globalThis.CESIUM_BASE_URL=base+'/vendor/cesium/';
})();
