import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { getDeviceProfile } from './src/shared/devices.ts';
import type { DeviceProfile } from './src/shared/devices.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const MAX_REDIRECTS = 6;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const MAX_SESSIONS = 200;
const MAX_COOKIES_PER_SESSION = 150;
const SESSION_TTL_MS = 30 * 60 * 1000;
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const HOST_HEADER_RE = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 1800;
const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const SAFE_CORS_HEADERS_RE = /^[a-zA-Z0-9,\s_-]{1,512}$/;
const FORWARDED_HEADER_ALLOWLIST = new Set([
  'accept',
  'accept-language',
  'authorization',
  'cache-control',
  'content-type',
  'if-modified-since',
  'if-none-match',
  'pragma',
  'range',
  'x-requested-with',
]);

interface StoredCookie {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  secure: boolean;
  expiresAt: number | null;
}

interface SessionJar {
  cookies: Map<string, StoredCookie>;
  lastUsed: number;
}

const sessionJars = new Map<string, SessionJar>();
const rateCounters = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(clientIp: string): boolean {
  const now = Date.now();
  if (rateCounters.size > 2000) {
    for (const [key, entry] of rateCounters.entries()) {
      if (entry.resetAt <= now) {
        rateCounters.delete(key);
      }
    }
  }
  const existing = rateCounters.get(clientIp);
  if (!existing || existing.resetAt <= now) {
    rateCounters.set(clientIp, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (existing.count >= RATE_MAX_REQUESTS) {
    return false;
  }
  existing.count += 1;
  return true;
}

function getOrCreateJar(sessionId: string): SessionJar {
  const now = Date.now();
  let jar = sessionJars.get(sessionId);
  if (jar) {
    jar.lastUsed = now;
    return jar;
  }

  if (sessionJars.size >= MAX_SESSIONS) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [key, value] of sessionJars.entries()) {
      if (now - value.lastUsed > SESSION_TTL_MS) {
        sessionJars.delete(key);
      } else if (value.lastUsed < oldestTime) {
        oldestTime = value.lastUsed;
        oldestKey = key;
      }
    }
    if (sessionJars.size >= MAX_SESSIONS && oldestKey) {
      sessionJars.delete(oldestKey);
    }
  }

  jar = { cookies: new Map(), lastUsed: now };
  sessionJars.set(sessionId, jar);
  return jar;
}

function domainMatches(hostname: string, cookieDomain: string, hostOnly: boolean): boolean {
  const host = hostname.toLowerCase();
  const domain = cookieDomain.toLowerCase();
  if (hostOnly) {
    return host === domain;
  }
  return host === domain || host.endsWith(`.${domain}`);
}

function pathMatches(requestPath: string, cookiePath: string): boolean {
  if (requestPath === cookiePath) return true;
  if (!requestPath.startsWith(cookiePath)) return false;
  return cookiePath.endsWith('/') || requestPath[cookiePath.length] === '/';
}

function buildCookieHeader(jar: SessionJar, targetUrl: URL): string {
  const now = Date.now();
  const pairs: string[] = [];
  const isHttps = targetUrl.protocol === 'https:';
  for (const [key, cookie] of jar.cookies.entries()) {
    if (cookie.expiresAt !== null && cookie.expiresAt <= now) {
      jar.cookies.delete(key);
      continue;
    }
    if (cookie.secure && !isHttps) continue;
    if (!domainMatches(targetUrl.hostname, cookie.domain, cookie.hostOnly)) continue;
    if (!pathMatches(targetUrl.pathname || '/', cookie.path)) continue;
    pairs.push(`${cookie.name}=${cookie.value}`);
  }
  return pairs.join('; ');
}

function storeSetCookies(jar: SessionJar, headers: Headers, targetUrl: URL): void {
  const rawList =
    typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : [];

  for (const raw of rawList) {
    const parts = raw.split(';').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) continue;
    const eqIndex = parts[0].indexOf('=');
    if (eqIndex <= 0) continue;
    const name = parts[0].slice(0, eqIndex).trim();
    const value = parts[0].slice(eqIndex + 1).trim();
    if (!name || name.length > 256 || value.length > 4096) continue;

    let domain = targetUrl.hostname.toLowerCase();
    let hostOnly = true;
    let cookiePath = targetUrl.pathname.includes('/')
      ? targetUrl.pathname.slice(0, targetUrl.pathname.lastIndexOf('/') + 1) || '/'
      : '/';
    let secure = false;
    let expiresAt: number | null = null;

    for (const attr of parts.slice(1)) {
      const idx = attr.indexOf('=');
      const attrName = (idx === -1 ? attr : attr.slice(0, idx)).trim().toLowerCase();
      const attrVal = idx === -1 ? '' : attr.slice(idx + 1).trim();

      if (attrName === 'domain' && attrVal) {
        const cleaned = attrVal.replace(/^\.+/, '').toLowerCase();
        if (cleaned && domainMatches(targetUrl.hostname, cleaned, false)) {
          domain = cleaned;
          hostOnly = false;
        }
      } else if (attrName === 'path' && attrVal.startsWith('/')) {
        cookiePath = attrVal;
      } else if (attrName === 'secure') {
        secure = true;
      } else if (attrName === 'max-age') {
        const seconds = Number(attrVal);
        if (Number.isFinite(seconds)) {
          expiresAt = Date.now() + seconds * 1000;
        }
      } else if (attrName === 'expires' && expiresAt === null) {
        const parsed = Date.parse(attrVal);
        if (Number.isFinite(parsed)) {
          expiresAt = parsed;
        }
      }
    }

    const storageKey = `${domain}|${cookiePath}|${name}`;
    if (expiresAt !== null && expiresAt <= Date.now()) {
      jar.cookies.delete(storageKey);
      continue;
    }
    if (jar.cookies.size >= MAX_COOKIES_PER_SESSION && !jar.cookies.has(storageKey)) {
      const firstKey = jar.cookies.keys().next().value;
      if (firstKey) jar.cookies.delete(firstKey);
    }
    jar.cookies.set(storageKey, {
      name,
      value,
      domain,
      hostOnly,
      path: cookiePath,
      secure,
      expiresAt,
    });
  }
}

function ipv4ToInt(ip: string): number | null {
  const octets = ip.split('.');
  if (octets.length !== 4) return null;
  let result = 0;
  for (const part of octets) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    result = ((result << 8) | n) >>> 0;
  }
  return result;
}

function isBlockedIpv4(ip: string): boolean {
  const num = ipv4ToInt(ip);
  if (num === null) return true;
  const a = (num >>> 24) & 0xff;
  const b = (num >>> 16) & 0xff;
  const c = (num >>> 8) & 0xff;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const version = net.isIP(ip);
  if (version === 4) {
    return isBlockedIpv4(ip);
  }
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice(7);
      if (net.isIPv4(mapped)) return isBlockedIpv4(mapped);
      return true;
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // unique local fc00::/7
    if (/^fe[89ab]/.test(ip)) return true; // link-local fe80::/10
    if (ip.startsWith('ff')) return true; // multicast ff00::/8
    if (ip.startsWith('100::')) return true; // discard prefix
    if (ip.startsWith('2001:db8:')) return true; // documentation
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  if (!rawUrl || rawUrl.length > 2048) {
    throw new Error('INVALID_URL');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('INVALID_URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('INVALID_PROTOCOL');
  }
  if (parsed.username || parsed.password) {
    throw new Error('INVALID_CREDENTIALS');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata' ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('BLOCKED_HOST');
  }

  if (net.isIP(host) !== 0) {
    if (isBlockedIp(host)) {
      throw new Error('BLOCKED_HOST');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length) {
    throw new Error('DNS_FAILED');
  }
  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error('BLOCKED_HOST');
    }
  }
  return parsed;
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

function getProxyOrigin(req: Request): string {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : req.protocol === 'https' ? 'https' : 'http';
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`)
    .split(',')[0]
    .trim();
  const host = HOST_HEADER_RE.test(rawHost) ? rawHost : `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function buildInjectedHead(
  finalUrl: string,
  proxyOrigin: string,
  sessionId: string,
  profile: DeviceProfile,
  width: number,
  height: number,
): string {
  const targetOrigin = new URL(finalUrl).origin;
  const config = safeJsonForScript({
    currentUrl: finalUrl,
    targetOrigin,
    proxyBase: `${proxyOrigin}/api/proxy`,
    parentOrigin: proxyOrigin,
    session: sessionId,
    profile: profile.id,
    width,
    height,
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
function toProxy(raw,isXhr){var s=String(raw||'');if(s.indexOf(C.proxyBase)===0)return s;var u=resolveHttp(s);if(!u)return null;return C.proxyBase+'?url='+encodeURIComponent(u.href)+'&session='+encodeURIComponent(C.session)+'&profile='+encodeURIComponent(C.profile)+'&w='+C.width+'&h='+C.height+(isXhr?'&xhr=1':'');}
function shouldProxyUrl(raw){var s=String(raw||'');if(!s||s.indexOf(C.proxyBase)===0||s.indexOf('data:')===0||s.indexOf('blob:')===0)return false;var u=resolveHttp(s);return !!(u&&u.origin===C.targetOrigin);}
function notify(u){try{window.parent.postMessage({type:'splitview:navigate',session:C.session,url:u},C.parentOrigin);}catch(_){}}
notify(C.currentUrl);
var hStack=[{state:null,url:C.currentUrl}];
var hIdx=0;
var origBack=window.history&&window.history.back?window.history.back.bind(window.history):null;
var origForward=window.history&&window.history.forward?window.history.forward.bind(window.history):null;
var origPush=window.history&&window.history.pushState?window.history.pushState.bind(window.history):null;
var origReplace=window.history&&window.history.replaceState?window.history.replaceState.bind(window.history):null;
try{Object.defineProperty(window.history,'state',{configurable:true,get:function(){return hStack[hIdx]?hStack[hIdx].state:null;}});}catch(_){}
try{Object.defineProperty(window.history,'length',{configurable:true,get:function(){return hStack.length;}});}catch(_){}
if(window.history){window.history.pushState=function(state,title,url){var nextHref=C.currentUrl;if(url!==undefined&&url!==null&&url!==''){var next=resolveHttp(url);if(next&&next.origin===C.targetOrigin){nextHref=next.href;}}hStack=hStack.slice(0,hIdx+1);hStack.push({state:state===undefined?null:state,url:nextHref});hIdx=hStack.length-1;C.currentUrl=nextHref;notify(C.currentUrl);if(origPush){try{origPush(state,title,url);}catch(_){}}};window.history.replaceState=function(state,title,url){var nextHref=C.currentUrl;if(url!==undefined&&url!==null&&url!==''){var next=resolveHttp(url);if(next&&next.origin===C.targetOrigin){nextHref=next.href;}}hStack[hIdx]={state:state===undefined?null:state,url:nextHref};C.currentUrl=nextHref;notify(C.currentUrl);if(origReplace){try{origReplace(state,title,url);}catch(_){}}};window.history.go=function(delta){var step=Number(delta)||0;if(step===0){window.location.reload();return;}var target=hIdx+step;if(target>=0&&target<hStack.length){hIdx=target;var entry=hStack[hIdx];C.currentUrl=entry.url;notify(C.currentUrl);var fire=function(){try{window.dispatchEvent(new PopStateEvent('popstate',{state:entry.state}));}catch(_){var ev=document.createEvent('Event');ev.initEvent('popstate',false,false);window.dispatchEvent(ev);}};if(typeof queueMicrotask==='function'){queueMicrotask(fire);}else{setTimeout(fire,0);}return;}if(step<0&&origBack){origBack();}else if(step>0&&origForward){origForward();}};window.history.back=function(){window.history.go(-1);};window.history.forward=function(){window.history.go(1);};}
var nativeFetch=window.fetch?window.fetch.bind(window):null;
if(nativeFetch){window.fetch=function(input,init){try{var isReq=typeof Request!=='undefined'&&input instanceof Request;var rawUrl=isReq?input.url:String(input);if(shouldProxyUrl(rawUrl)){var proxied=toProxy(rawUrl,true);if(proxied){var opts=init?Object.assign({},init):{};opts.credentials='omit';if(isReq){if(!opts.method)opts.method=input.method;if(!opts.headers)opts.headers=input.headers;if(opts.body===undefined&&input.method!=='GET'&&input.method!=='HEAD'){return input.clone().arrayBuffer().then(function(buf){opts.body=buf;return nativeFetch(proxied,opts);});}}return nativeFetch(proxied,opts);}}var resolved=resolveHttp(rawUrl);var method=String((init&&init.method)||(isReq?input.method:'GET')).toUpperCase();if(resolved&&rawUrl.indexOf(C.proxyBase)!==0&&(method==='GET'||method==='HEAD')){return nativeFetch(input,init).catch(function(err){if(err&&err.name==='AbortError')throw err;var fallback=toProxy(resolved.href,true);if(!fallback)throw err;var fOpts=init?Object.assign({},init):{};fOpts.credentials='omit';return nativeFetch(fallback,fOpts);});}}catch(_){}return nativeFetch(input,init);};}
if(typeof XMLHttpRequest!=='undefined'){var origOpen=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(method,url){var args=Array.prototype.slice.call(arguments);if(shouldProxyUrl(url)){var proxied=toProxy(url,true);if(proxied){args[1]=proxied;this.__svProxied=true;}}return origOpen.apply(this,args);};var origCred=Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype,'withCredentials');if(origCred&&origCred.set){Object.defineProperty(XMLHttpRequest.prototype,'withCredentials',{configurable:true,get:function(){return this.__svProxied?false:origCred.get.call(this);},set:function(v){if(!this.__svProxied){origCred.set.call(this,v);}}});}}
if(typeof EventSource!=='undefined'){var OrigES=EventSource;window.EventSource=function(url,cfg){var nextUrl=shouldProxyUrl(url)?(toProxy(url,true)||url):url;return new OrigES(nextUrl,cfg&&shouldProxyUrl(url)?Object.assign({},cfg,{withCredentials:false}):cfg);};window.EventSource.prototype=OrigES.prototype;}
if(navigator&&typeof navigator.sendBeacon==='function'){var origBeacon=navigator.sendBeacon.bind(navigator);navigator.sendBeacon=function(url,data){if(shouldProxyUrl(url)){var proxied=toProxy(url,true);if(proxied)return origBeacon(proxied,data);}return origBeacon(url,data);};}
document.addEventListener('click',function(e){if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;var el=e.target;while(el&&el.tagName!=='A'){el=el.parentElement;}if(!el)return;var href=el.getAttribute('href');if(!href||href.charAt(0)==='#'||href.indexOf('javascript:')===0||href.indexOf('mailto:')===0||href.indexOf('tel:')===0||el.hasAttribute('download'))return;var next=toProxy(href,false);if(!next)return;e.preventDefault();window.location.href=next;},false);
document.addEventListener('submit',function(e){if(e.defaultPrevented)return;var form=e.target;if(!form||form.tagName!=='FORM')return;var rawAction=form.getAttribute('action');if(!rawAction&&!form.hasAttribute('method'))return;var resolved=resolveHttp(rawAction||C.currentUrl);if(!resolved)return;var method=(form.getAttribute('method')||'get').toLowerCase();var fd=new FormData(form);if(method==='get'){var params=new URLSearchParams(resolved.search);fd.forEach(function(v,k){if(typeof v==='string')params.set(k,v);});resolved.search=params.toString();var next=toProxy(resolved.href,false);if(next){e.preventDefault();window.location.href=next;}}else{var actionProxy=toProxy(resolved.href,false);if(actionProxy){form.setAttribute('action',actionProxy);form.setAttribute('target','_self');}}},false);
})();</script>`;

  return `<base href="${escapeHtmlAttr(finalUrl)}" />${bridgeScript}`;
}

function rewriteHtml(
  html: string,
  finalUrl: string,
  proxyOrigin: string,
  sessionId: string,
  profile: DeviceProfile,
  width: number,
  height: number,
): string {
  // Strip document-level CSP / frame-options meta tags that block rendering inside preview.
  let cleaned = html
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?\s*(?:content-security-policy|x-frame-options)\s*["']?[^>]*>/gi, '')
    .replace(/<base[^>]*>/gi, '');

  // Route meta refresh tags back through the isolated device proxy.
  cleaned = cleaned.replace(
    /(<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["']\s*\d+\s*;\s*url=)([^"'>\s]+)(["'][^>]*>)/gi,
    (_match, prefix: string, rawTarget: string, suffix: string) => {
      try {
        const resolved = new URL(rawTarget, finalUrl);
        if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
          const proxied = `${proxyOrigin}/api/proxy?url=${encodeURIComponent(resolved.href)}&session=${encodeURIComponent(sessionId)}&profile=${encodeURIComponent(profile.id)}&w=${width}&h=${height}`;
          return `${prefix}${escapeHtmlAttr(proxied)}${suffix}`;
        }
      } catch {
        // Drop malformed refresh URL below.
      }
      return '';
    },
  );

  const injection = buildInjectedHead(finalUrl, proxyOrigin, sessionId, profile, width, height);
  if (/<head(?:\s[^>]*)?>/i.test(cleaned)) {
    return cleaned.replace(/<head(?:\s[^>]*)?>/i, (tag) => `${tag}${injection}`);
  }
  if (/<html(?:\s[^>]*)?>/i.test(cleaned)) {
    return cleaned.replace(/<html(?:\s[^>]*)?>/i, (tag) => `${tag}<head>${injection}</head>`);
  }
  return `<!doctype html><html><head>${injection}</head><body>${cleaned}</body></html>`;
}

function renderStatusHtml(statusCode: number): string {
  const safeCode = Number.isInteger(statusCode) && statusCode >= 400 && statusCode <= 599 ? statusCode : 502;
  return `<!doctype html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><style>html,body{height:100%;margin:0;display:flex;align-items:center;justify-content:center;background:#000;color:#737373;font-family:ui-monospace,SFMono-Regular,monospace;}button{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:10px;border:1px solid #262626;background:#0a0a0b;color:#fff;cursor:pointer;margin-top:12px;}button:hover{background:#171717;}.box{display:flex;flex-direction:column;align-items:center;font-size:14px;letter-spacing:0.04em;}</style></head><body><div class="box"><span>${safeCode}</span><button type="button" onclick="window.location.reload()" aria-label="Reload">&#x21bb;</button></div></body></html>`;
}

async function readLimitedBody(response: globalThis.Response, maxBytes: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) {
    return Buffer.alloc(0);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('RESPONSE_TOO_LARGE');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

function setProxyCorsHeaders(req: Request, res: Response): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
  const requested = typeof req.headers['access-control-request-headers'] === 'string'
    ? req.headers['access-control-request-headers'].trim()
    : '';
  res.setHeader(
    'Access-Control-Allow-Headers',
    SAFE_CORS_HEADERS_RE.test(requested)
      ? requested
      : 'Content-Type, Accept, Authorization, X-Requested-With',
  );
  res.setHeader('Access-Control-Expose-Headers', 'Content-Type, X-Final-Url');
  res.setHeader('Access-Control-Max-Age', '600');
}

async function handleProxy(req: Request, res: Response): Promise<void> {
  setProxyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const isXhr = req.query.xhr === '1';

  if (!checkRateLimit(clientIp)) {
    if (isXhr) {
      res.status(429).json({ error: 'Too many requests' });
    } else {
      res.status(429).type('html').send(renderStatusHtml(429));
    }
    return;
  }

  const rawMethod = req.method.toUpperCase();
  if (!ALLOWED_METHODS.has(rawMethod)) {
    res.status(405).end();
    return;
  }

  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const rawSession = typeof req.query.session === 'string' ? req.query.session.trim() : '';
  const rawProfile = typeof req.query.profile === 'string' ? req.query.profile.trim() : '';
  const sessionId = SESSION_ID_RE.test(rawSession) ? rawSession : 'default_session';
  const profile = getDeviceProfile(rawProfile);

  const reqW = Number(req.query.w);
  const reqH = Number(req.query.h);
  const width = Number.isFinite(reqW) && reqW >= 240 && reqW <= 2560 ? Math.round(reqW) : profile.width;
  const height = Number.isFinite(reqH) && reqH >= 240 && reqH <= 2560 ? Math.round(reqH) : profile.height;

  let currentUrl: URL;
  try {
    currentUrl = await assertSafeExternalUrl(rawUrl);
  } catch {
    if (isXhr) {
      res.status(400).json({ error: 'Blocked or invalid URL' });
    } else {
      res.status(400).type('html').send(renderStatusHtml(400));
    }
    return;
  }

  const jar = getOrCreateJar(sessionId);
  const hasBodyMethod = rawMethod !== 'GET' && rawMethod !== 'HEAD';
  let currentMethod = rawMethod;
  let currentBody: Buffer | undefined =
    hasBodyMethod && Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : undefined;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  try {
    let upstream: globalThis.Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const headers = new Headers();

      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value !== 'string') continue;
        const lower = key.toLowerCase();
        const isSafeCustom =
          lower.startsWith('x-') &&
          !lower.startsWith('x-forwarded-') &&
          lower !== 'x-real-ip';
        if (lower === 'authorization' && !isXhr) continue;
        if (lower === 'content-type' && (currentMethod === 'GET' || currentMethod === 'HEAD')) continue;
        if (FORWARDED_HEADER_ALLOWLIST.has(lower) || isSafeCustom) {
          headers.set(key, value);
        }
      }

      headers.set('User-Agent', profile.userAgent);
      if (!headers.has('Accept')) {
        headers.set(
          'Accept',
          isXhr
            ? 'application/json, text/plain, */*'
            : 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        );
      }
      if (!headers.has('Accept-Language')) {
        headers.set('Accept-Language', 'en-US,en;q=0.9');
      }
      if (!isXhr) {
        headers.set('Upgrade-Insecure-Requests', '1');
      }
      headers.set('Sec-CH-UA-Mobile', profile.kind === 'mobile' ? '?1' : '?0');
      headers.set('Sec-CH-UA-Platform', profile.secChUaPlatform);
      if (currentMethod !== 'GET' && currentMethod !== 'HEAD') {
        headers.set('Origin', currentUrl.origin);
        headers.set('Referer', currentUrl.href);
      } else if (isXhr) {
        headers.set('Referer', currentUrl.origin + '/');
      }

      const cookieHeader = buildCookieHeader(jar, currentUrl);
      if (cookieHeader) {
        headers.set('Cookie', cookieHeader);
      } else {
        headers.delete('Cookie');
      }

      upstream = await fetch(currentUrl.href, {
        method: currentMethod,
        headers,
        body:
          currentMethod !== 'GET' && currentMethod !== 'HEAD' && currentBody
            ? new Uint8Array(currentBody)
            : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      storeSetCookies(jar, upstream.headers, currentUrl);

      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        if (!location) break;
        if (hop === MAX_REDIRECTS) {
          res.status(508).type('html').send(renderStatusHtml(508));
          return;
        }
        const nextUrl = new URL(location, currentUrl);
        currentUrl = await assertSafeExternalUrl(nextUrl.href);
        if (upstream.status === 303 || ((upstream.status === 301 || upstream.status === 302) && currentMethod === 'POST')) {
          currentMethod = 'GET';
          currentBody = undefined;
          headers.delete('Content-Type');
        }
        continue;
      }

      break;
    }

    if (!upstream) {
      if (isXhr) {
        res.status(502).json({ error: 'Upstream unavailable' });
      } else {
        res.status(502).type('html').send(renderStatusHtml(502));
      }
      return;
    }

    const contentType = upstream.headers.get('content-type') || (isXhr ? 'application/octet-stream' : 'text/html; charset=utf-8');
    const lowerType = contentType.toLowerCase();
    const isEventStream = lowerType.includes('text/event-stream');
    const isHtml =
      !isXhr &&
      (lowerType.includes('text/html') || lowerType.includes('application/xhtml+xml'));

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Final-Url', currentUrl.href);
    res.setHeader(
      'Content-Security-Policy',
      'sandbox allow-scripts allow-forms allow-popups allow-modals allow-presentation',
    );

    if (isEventStream && upstream.body) {
      clearTimeout(timeout);
      res.status(upstream.status);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done || res.writableEnded) break;
          if (value) res.write(Buffer.from(value));
        }
      } finally {
        reader.cancel().catch(() => {});
        if (!res.writableEnded) res.end();
      }
      return;
    }

    const bodyBuffer = await readLimitedBody(upstream, MAX_RESPONSE_BYTES);

    if (isHtml) {
      const proxyOrigin = getProxyOrigin(req);
      const htmlText = bodyBuffer.toString('utf-8');
      const rewritten = rewriteHtml(htmlText, currentUrl.href, proxyOrigin, sessionId, profile, width, height);
      res.status(upstream.status).setHeader('Content-Type', 'text/html; charset=utf-8').send(rewritten);
      return;
    }

    res.status(upstream.status).setHeader('Content-Type', contentType).send(bodyBuffer);
  } catch (err) {
    if (res.writableEnded) return;
    const code =
      err instanceof Error && err.message === 'RESPONSE_TOO_LARGE'
        ? 413
        : err instanceof Error && err.name === 'AbortError'
          ? 504
          : 502;
    if (isXhr) {
      res.status(code).json({ error: 'Proxy request failed' });
    } else {
      res.status(code).type('html').send(renderStatusHtml(code));
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    '/api/proxy',
    (req, res, next) => {
      if (req.path === '/clear') {
        express.json({ limit: '4kb' })(req, res, next);
        return;
      }
      if (req.method === 'OPTIONS') {
        next();
        return;
      }
      express.raw({ type: '*/*', limit: '2mb' })(req, res, next);
    },
  );

  app.all('/api/proxy', handleProxy);

  app.post('/api/proxy/clear', (req: Request, res: Response) => {
    const session = typeof req.body?.session === 'string' ? req.body.session.trim() : '';
    if (!SESSION_ID_RE.test(session)) {
      res.status(400).json({ ok: false });
      return;
    }
    sessionJars.delete(session);
    res.json({ ok: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
