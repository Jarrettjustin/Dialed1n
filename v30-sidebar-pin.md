# Version 30 — header and sidebar pinned

Manager (training/manager.html) and employee (training/index.html) pages: the header and
the Training / Hiring sidebar are now fixed to the window instead of the page, so they
never slide, detach or leave a gap however far you scroll (desktop and tablet). Phones
keep the compact top bar. All signed-in pages also turn off the Mac "rubber-band" bounce
(overscroll-behavior), which was what pulled the header and sidebar out of place when
scrolling past the top or bottom. Same idea as the earlier ChatGPT sidebar fix, applied to
the combined v29 site. CSS only: training/manager-portal.css, training/employee-portal.css,
portal/d1-nav.css (cache version v=30).
