# Manager header and sidebar scroll fix

The manager header now stays pinned to the top of the viewport. The desktop sidebar stays attached to it, eliminating the gap that appeared when the header scrolled away. On phones, the compact navigation remains pinned directly below the header.

Updated the manager CSS URL to v28 to refresh cached styles. Employee pages are unchanged.

Verified in the browser: the hub header stays at y=0 and the sidebar at y=104 after scrolling 457px, with a zero-pixel gap. On the upload page, the header and full-height sidebar both stay at y=0 after scrolling to the bottom.

Deploy the full folder to the same existing Netlify site using the existing deployment workflow.
