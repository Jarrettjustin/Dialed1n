import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const home=readFileSync('index.html','utf8');
const landing=readFileSync('landing/index.html','utf8');
const urls={first:'https://res.cloudinary.com/q4xhjiqi/video/upload/v1796094221/Homepage_1.mp4',second:'https://res.cloudinary.com/q4xhjiqi/video/upload/v1796094312/Homepage_2.mp4',landing:'https://res.cloudinary.com/q4xhjiqi/video/upload/v1796094298/Landing_page.mp4'};
for (const [id,url] of [['intro-video',urls.first],['walkthrough-video',urls.second]]) {
 const tag=home.match(new RegExp(`<video id="${id}"[^>]*>`))[0];
 assert.ok(tag.includes(`src="${url}"`));
 for(const attr of ['autoplay','muted','loop','playsinline','preload="metadata"']) assert.ok(tag.includes(attr));
 assert.ok(home.includes(`href="${url}"`));
}
assert.ok(landing.includes(`<source src="${urls.landing}"`));
assert.ok(landing.includes(`href="${urls.landing}"`));
assert.match(landing,/<video[^>]*controls[^>]*playsinline[^>]*preload="metadata"/);
assert.match(home,/video\.currentTime = 0/);
assert.match(home,/video\.muted = false/);
assert.ok(!readdirSync('assets').some(name=>name.endsWith('.mp4')));
console.log('Cloudinary media: all three exact URLs, fallback links, inline playback, autoplay and local MP4 removal passed');
