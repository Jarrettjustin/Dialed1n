/* Dialed1n public landing page: consent-aware Meta Pixel. */
(() => {
  'use strict';
  const id = '1348924270601807';
  const key = 'd1-meta-consent-v1';
  const pendingKey = 'd1-confirmed-callback-v1';
  let choice = null, started = false;
  const gpc = navigator.globalPrivacyControl === true;
  try { choice = localStorage.getItem(key); } catch (_) {}
  if (gpc) choice = 'deny';
  function enable() {
    if (started || choice !== 'allow') return;
    started = true;
    !function(f,b,e,v,n,t,s)
    {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};
    if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
    n.queue=[];t=b.createElement(e);t.async=!0;
    t.src=v;s=b.getElementsByTagName(e)[0];
    s.parentNode.insertBefore(t,s)}(window, document,'script',
    'https://connect.facebook.net/en_US/fbevents.js');
    fbq('consent', 'grant');
    fbq('set', 'autoConfig', false, id);
    fbq('init', id);
    fbq('trackSingle', id, 'PageView');
  }
  function track(event, custom = false, params = {}) {
    if (choice !== 'allow' || gpc) return false;
    enable();
    window.fbq(custom ? 'trackSingleCustom' : 'trackSingle', id, event, params);
    return true;
  }
  function confirmCallback() {
    if (choice !== 'allow') return;
    try { sessionStorage.setItem(pendingKey, String(Date.now())); }
    catch (_) { track('Lead', false, {lead_type:'callback'}); }
  }
  window.Dialed1nPixel = {track, confirmCallback};
  enable();
  function ready() {
    const banner = document.createElement('aside');
    banner.className = 'd1-pixel-banner';
    banner.setAttribute('aria-label', 'Advertising privacy choices');
    banner.innerHTML = '<p><strong>Privacy choices</strong><br>Allow Meta advertising cookies to help us measure visits and bookings? <a href="/privacy/">Privacy policy</a></p><div><button type="button" data-choice="deny">Decline</button><button type="button" data-choice="allow">Allow</button></div>';
    banner.hidden = choice !== null;
    document.body.append(banner);
    const settings = document.createElement('button');
    settings.type = 'button'; settings.className = 'd1-pixel-settings';
    settings.textContent = 'Advertising privacy settings';
    const footer = document.querySelector('footer');
    if (footer) footer.append(settings);
    const allow = banner.querySelector('[data-choice="allow"]');
    if (gpc) { allow.disabled = true; banner.querySelector('p').textContent = 'Your browser’s Global Privacy Control is enabled. Meta advertising tracking is off.'; }
    settings.addEventListener('click', () => { banner.hidden = false; banner.querySelector('button').focus(); });
    banner.addEventListener('click', e => {
      const next = e.target.dataset.choice;
      if (!next || (gpc && next === 'allow')) return;
      const previous = choice;
      choice = next;
      try { localStorage.setItem(key, choice); } catch (_) {}
      if (choice === 'deny') {
        if (started) { window.fbq('consent','revoke'); }
        for (const cookie of ['_fbp','_fbc']) {
          document.cookie = cookie+'=; Max-Age=0; path=/';
          const domain = location.hostname.split('.').slice(-2).join('.');
          if (domain.includes('.')) document.cookie = cookie+'=; Max-Age=0; path=/; domain=.'+domain;
        }
        try { sessionStorage.removeItem(pendingKey); } catch (_) {}
      } else if (previous !== 'allow') {
        if (started) { window.fbq('consent','grant'); window.fbq('trackSingle',id,'PageView'); }
        else enable();
      }
      banner.hidden = true;
    });
    if (location.pathname.endsWith('/thanks.html')) {
      try {
        const timestamp = Number(sessionStorage.getItem(pendingKey));
        sessionStorage.removeItem(pendingKey);
        if (timestamp > 0 && Date.now()-timestamp >= 0 && Date.now()-timestamp < 300000) track('Lead',false,{lead_type:'callback'});
      } catch (_) {}
    }
    const video = document.getElementById('explainer');
    if (video) {
      const sent = new Set();
      const once = name => { if (!sent.has(name) && track(name,true)) sent.add(name); };
      const progress = () => {
        if (!Number.isFinite(video.duration) || video.duration <= 0) return;
        let seconds = 0;
        for (let i=0;i<video.played.length;i++) seconds += video.played.end(i)-video.played.start(i);
        if (seconds > 0) once('VideoStarted');
        if (seconds >= video.duration * .5) once('Video50Percent');
        if (video.ended && seconds >= video.duration * .95) once('VideoCompleted');
      };
      video.addEventListener('playing', () => once('VideoStarted'));
      video.addEventListener('timeupdate', progress);
      video.addEventListener('ended', progress);
    }
  }
  const bookings = new Set();
  window.addEventListener('message', e => {
    if (e.origin !== 'https://calendly.com' || !e.data || e.data.event !== 'calendly.event_scheduled') return;
    const iframe = document.querySelector('.calendly-inline-widget iframe');
    if (!iframe || e.source !== iframe.contentWindow) return;
    const booking = e.data.payload?.invitee?.uri || e.data.payload?.event?.uri || 'booking';
    if (bookings.has(booking)) return;
    if (track('Schedule',false,{lead_type:'calendly'})) {
      bookings.add(booking);
      track('Lead',false,{lead_type:'calendly'});
    }
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',ready,{once:true});
  else ready();
})();
