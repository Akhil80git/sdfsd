import type { DeviceProfile } from '../shared/devices.ts';

export interface FetchedDocument {
  html: string;
  finalUrl: string;
}

const MAX_HTML_CHARS = 4_000_000;
const FETCH_TIMEOUT_MS = 10_000;

const cache = new Map<string, Promise<FetchedDocument | null>>();

export function clearHtmlCache(): void {
  cache.clear();
}

async function fetchHtmlOnce(url: string, bustCache: boolean): Promise<FetchedDocument | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: bustCache ? 'no-store' : 'default',
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml+xml')
    ) {
      return null;
    }

    const html = await response.text();
    if (!html || html.length > MAX_HTML_CHARS) {
      return null;
    }

    const finalUrl = response.url && /^https?:\/\//i.test(response.url) ? response.url : url;
    return { html, finalUrl };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function fetchClientHtml(url: string, reloadKey: number): Promise<FetchedDocument | null> {
  const cacheKey = `${reloadKey}:${url}`;
  const existing = cache.get(cacheKey);
  if (existing) {
    return existing;
  }

  if (cache.size > 40) {
    cache.clear();
  }

  const pending = fetchHtmlOnce(url, reloadKey > 1).then((result) => {
    if (!result) {
      cache.delete(cacheKey);
    }
    return result;
  });

  cache.set(cacheKey, pending);
  return pending;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildSandboxedHtml(params: {
  html: string;
  finalUrl: string;
  session: string;
  profile: DeviceProfile;
  parentOrigin: string;
}): string {
  const { html, finalUrl, session, profile, parentOrigin } = params;
  const targetOrigin = new URL(finalUrl).origin;

  const config = safeJsonForScript({
    currentUrl: finalUrl,
    targetOrigin,
    parentOrigin,
    session,
    width: profile.width,
    height: profile.height,
    dpr: profile.dpr,
    maxTouchPoints: profile.maxTouchPoints,
    platform: profile.platform,
    userAgent: profile.userAgent,
  });

  const bridgeScript = `<script>(function(){var C=${config};
function loadBucket(){try{if(window.name&&window.name.charAt(0)==='{'){var p=JSON.parse(window.name);if(p&&p.__sv===C.session&&p.l&&p.s&&typeof p.l==='object'&&typeof p.s==='object'){return p;}}}catch(_){}return{__sv:C.session,l:{},s:{}};}
var bucket=loadBucket();
function saveBucket(){try{var raw=JSON.stringify(bucket);if(raw.length<=1500000){window.name=raw;}}catch(_){}}
function makeStorage(slot){return{get length(){return Object.keys(bucket[slot]).length;},clear:function(){bucket[slot]={};saveBucket();},getItem:function(k){var key=String(k);return Object.prototype.hasOwnProperty.call(bucket[slot],key)?bucket[slot][key]:null;},key:function(i){var ks=Object.keys(bucket[slot]);return i>=0&&i<ks.length?ks[i]:null;},removeItem:function(k){delete bucket[slot][String(k)];saveBucket();},setItem:function(k,v){bucket[slot][String(k)]=String(v);saveBucket();}};}
try{var _tl='__sv_tl';window.localStorage.setItem(_tl,'1');window.localStorage.removeItem(_tl);}catch(e){try{Object.defineProperty(window,'localStorage',{value:makeStorage('l'),configurable:true});}catch(_){}}
try{var _ts='__sv_ts';window.sessionStorage.setItem(_ts,'1');window.sessionStorage.removeItem(_ts);}catch(e){try{Object.defineProperty(window,'sessionStorage',{value:makeStorage('s'),configurable:true});}catch(_){}}
var cookieMap=Object.create(null);
try{void document.cookie;}catch(e){try{Object.defineProperty(document,'cookie',{configurable:true,get:function(){return Object.keys(cookieMap).map(function(k){return k+'='+cookieMap[k];}).join('; ');},set:function(v){var pair=String(v).split(';')[0]||'';var idx=pair.indexOf('=');if(idx<=0)return;var name=pair.slice(0,idx).trim();var val=pair.slice(idx+1).trim();if(/max-age\\s*=\\s*0/i.test(String(v))){delete cookieMap[name];return;}cookieMap[name]=val;}});}catch(_){}}
try{if(window.crypto&&typeof window.crypto.randomUUID!=='function'&&typeof window.crypto.getRandomValues==='function'){window.crypto.randomUUID=function(){var b=new Uint8Array(16);window.crypto.getRandomValues(b);b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;var h=Array.prototype.map.call(b,function(x){return(x+256).toString(16).slice(1);}).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);};}}catch(_){}
try{Object.defineProperty(Navigator.prototype,'userAgent',{get:function(){return C.userAgent;},configurable:true});}catch(_){}
try{Object.defineProperty(Navigator.prototype,'platform',{get:function(){return C.platform;},configurable:true});}catch(_){}
try{Object.defineProperty(Navigator.prototype,'maxTouchPoints',{get:function(){return C.maxTouchPoints;},configurable:true});}catch(_){}
try{Object.defineProperty(window,'devicePixelRatio',{get:function(){return C.dpr;},configurable:true});}catch(_){}
try{Object.defineProperty(window.screen,'width',{get:function(){return C.width;},configurable:true});Object.defineProperty(window.screen,'availWidth',{get:function(){return C.width;},configurable:true});Object.defineProperty(window.screen,'height',{get:function(){return C.height;},configurable:true});Object.defineProperty(window.screen,'availHeight',{get:function(){return C.height;},configurable:true});}catch(_){}
function resolveHttp(raw){try{var u=new URL(String(raw),C.currentUrl);if(u.protocol!=='http:'&&u.protocol!=='https:')return null;return u;}catch(_){return null;}}
var hStack=[{state:null,url:C.currentUrl}];
var hIdx=0;
try{Object.defineProperty(window.history,'state',{configurable:true,get:function(){return hStack[hIdx]?hStack[hIdx].state:null;}});}catch(_){}
try{Object.defineProperty(window.history,'length',{configurable:true,get:function(){return hStack.length;}});}catch(_){}
if(window.history){window.history.pushState=function(state,title,url){var nextHref=C.currentUrl;if(url!==undefined&&url!==null&&url!==''){var next=resolveHttp(url);if(next&&next.origin===C.targetOrigin){nextHref=next.href;}}hStack=hStack.slice(0,hIdx+1);hStack.push({state:state===undefined?null:state,url:nextHref});hIdx=hStack.length-1;C.currentUrl=nextHref;};window.history.replaceState=function(state,title,url){var nextHref=C.currentUrl;if(url!==undefined&&url!==null&&url!==''){var next=resolveHttp(url);if(next&&next.origin===C.targetOrigin){nextHref=next.href;}}hStack[hIdx]={state:state===undefined?null:state,url:nextHref};C.currentUrl=nextHref;};window.history.go=function(delta){var step=Number(delta)||0;if(step===0){try{window.parent.postMessage({type:'splitview:reload',session:C.session},C.parentOrigin);}catch(_){}return;}var target=hIdx+step;if(target>=0&&target<hStack.length){hIdx=target;var entry=hStack[hIdx];C.currentUrl=entry.url;var fire=function(){try{window.dispatchEvent(new PopStateEvent('popstate',{state:entry.state}));}catch(_){var ev=document.createEvent('Event');ev.initEvent('popstate',false,false);window.dispatchEvent(ev);}};if(typeof queueMicrotask==='function'){queueMicrotask(fire);}else{setTimeout(fire,0);}}};window.history.back=function(){window.history.go(-1);};window.history.forward=function(){window.history.go(1);};}
document.addEventListener('click',function(e){if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;var el=e.target;while(el&&el.tagName!=='A'){el=el.parentElement;}if(!el)return;var href=el.getAttribute('href');if(!href||href.charAt(0)==='#'||href.indexOf('javascript:')===0||href.indexOf('mailto:')===0||href.indexOf('tel:')===0||el.hasAttribute('download'))return;var next=resolveHttp(href);if(!next)return;e.preventDefault();try{window.parent.postMessage({type:'splitview:link',session:C.session,url:next.href},C.parentOrigin);}catch(_){}},false);
})();</script>`;

  const cleaned = html
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?\s*(?:content-security-policy|x-frame-options|refresh)\s*["']?[^>]*>/gi, '')
    .replace(/<base[^>]*>/gi, '');

  const injection = `<base href="${escapeHtmlAttr(finalUrl)}" />${bridgeScript}`;
  if (/<head(?:\s[^>]*)?>/i.test(cleaned)) {
    return cleaned.replace(/<head(?:\s[^>]*)?>/i, (tag) => `${tag}${injection}`);
  }
  if (/<html(?:\s[^>]*)?>/i.test(cleaned)) {
    return cleaned.replace(/<html(?:\s[^>]*)?>/i, (tag) => `${tag}<head>${injection}</head>`);
  }
  return `<!doctype html><html><head>${injection}</head><body>${cleaned}</body></html>`;
}
