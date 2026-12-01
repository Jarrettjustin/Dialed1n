# Version 34 — DirectMe tab laid out like the HealthAI app page

Hiring → DirectMe now shows the live DirectMe app in a phone-sized frame (392px wide,
up to 844px tall) on the left, and on the right: About DirectMe, Important, Get the
DirectMe app (Open DirectMe app + Copy app link + install steps) and Need help. The page
scrolls normally; the app scrolls inside the phone. Below 1100px wide the phone stacks
above the cards. Changed: the DMPage component in hiring/employer/index.html and
hiring/d1-hiring-shell.css (v=34). Same sizes/behaviour as .tf-phone in the HealthAI portal.
