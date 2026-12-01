/* TrueCare / TeamFlow — "click a name to see their submitted documents" popup.

   Additive only: never edits the React app's own state or markup. It watches
   for clicks on a contact's name in the Documents table, finds that same
   contact's card in the existing "Submitted from the employee portal" panel
   (the app already renders this — we're just presenting it better), and
   downloads each file through the app's own storage helper so the real,
   already-working access rules run unmodified.

   Matching is email-first via data-tfx-sub-email / data-tfx-sub-name, which
   the panel now writes, with a visible-text fallback so an older CRM build
   still works. Downloads go through window.tfDocs.download when the row
   exposes its storage path, and fall back to clicking the original link
   otherwise. If this script finds nothing it simply does nothing; it cannot
   corrupt app data because it never writes anything.
*/
(function () {
  var PAPERCLIP = "\u{1F4CE}";
  var STYLE_ID = "tfx-docs-modal-style";
  var Z = 999999;

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      "body.tfx-on-docs .pname{cursor:pointer}",
      "body.tfx-on-docs .pname:hover{text-decoration:underline;color:#2563eb}",
      ".tfx-overlay{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:" + Z + ";display:flex;align-items:center;justify-content:center;padding:24px}",
      ".tfx-card{background:#fff;border-radius:16px;max-width:560px;width:100%;max-height:82vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(15,23,42,.25);font-family:inherit}",
      ".tfx-head{display:flex;align-items:center;justify-content:space-between;padding:18px 20px;border-bottom:1px solid #eef2f7}",
      ".tfx-head h3{margin:0;font-size:17px;font-weight:800;color:#0d1b3e}",
      ".tfx-x{border:none;background:transparent;color:#94a3b8;cursor:pointer;padding:6px;border-radius:8px;line-height:0}",
      ".tfx-x:hover{background:#f1f5f9;color:#334155}",
      ".tfx-body{padding:16px 20px;overflow:auto}",
      ".tfx-doc{border:1px solid #e6eaf0;border-radius:12px;padding:13px;margin-bottom:12px;display:flex;align-items:stretch;gap:14px}",
      ".tfx-thumb{flex:0 0 auto;width:96px;border-radius:9px;background:#f4f6fb;border:1px solid #e9edf5;display:flex;align-items:center;justify-content:center;color:#c2cbdb;padding:10px 0}",
      ".tfx-doc-r{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:10px}",
      ".tfx-doc-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}",
      ".tfx-doc-t{font-weight:700;color:#0d1b3e;font-size:14.5px}",
      ".tfx-badge{display:inline-flex;align-items:center;gap:6px;background:#dcfce7;color:#15803d;font-size:11.5px;font-weight:700;border-radius:20px;padding:3px 10px}",
      ".tfx-badge i{width:6px;height:6px;border-radius:50%;background:#16a34a;display:inline-block}",
      ".tfx-fname{font-size:12px;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".tfx-when{font-size:11.5px;color:#94a3b8}",
      ".tfx-ticks{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 4px}",
      ".tfx-tick{background:#dcfce7;color:#15803d;font-size:12px;font-weight:600;border-radius:7px;padding:3px 9px}",
      ".tfx-dl{align-self:flex-start;display:inline-flex;align-items:center;gap:7px;background:#fff;color:#2563eb;border:1px solid #cddffb;border-radius:9px;padding:8px 14px;font-weight:700;font-size:13px;cursor:pointer;white-space:nowrap;font-family:inherit}",
      ".tfx-dl:hover:not([disabled]){background:#eff6ff;border-color:#2563eb}",
      ".tfx-dl[disabled]{color:#94a3b8;border-color:#e2e8f0;cursor:default}",
      ".tfx-empty{color:#64748b;font-size:13.5px;padding:8px 2px}",
      ".tfx-export-btn{border:none;background:transparent;color:#2563eb;cursor:pointer;padding:4px;display:inline-flex;border-radius:6px}",
      ".tfx-export-btn:hover{background:#eff6ff}",
      ".tfx-export-btn[disabled]{color:#cbd5e1;cursor:default}"
    ].join("\n");
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = css;
    document.head.appendChild(s);
  }

  // Keep a body class in sync with "are we on the Documents page" so the
  // pointer-cursor hint only shows where clicking actually does something,
  // and keep the Export-All column enhanced across React re-renders.
  setInterval(function () {
    var title = document.querySelector(".page-title");
    var onDocs = !!(title && title.textContent.trim() === "Documents");
    document.body.classList.toggle("tfx-on-docs", onDocs);
    if (onDocs) enhanceExportColumn();
  }, 400);

  function showToast(msg) {
    var t = document.createElement("div");
    t.textContent = msg;
    t.style.cssText = "position:fixed;bottom:24px;right:24px;background:#0d1b3e;color:#fff;" +
      "padding:11px 16px;border-radius:10px;font-size:13.5px;font-weight:600;" +
      "box-shadow:0 8px 24px rgba(15,23,42,.25);z-index:" + Z + ";max-width:320px";
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }

  var DOWNLOAD_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>';

  var PAGE_SVG = '<svg width="56" height="66" viewBox="0 0 56 66" fill="none" aria-hidden="true">' +
    '<rect x="1" y="1" width="54" height="64" rx="4" fill="#fff" stroke="#dfe5ef"/>' +
    '<g fill="#e3e8f1">' +
    '<rect x="10" y="12" width="36" height="3.4" rx="1.7"/>' +
    '<rect x="10" y="21" width="36" height="3.4" rx="1.7"/>' +
    '<rect x="10" y="30" width="36" height="3.4" rx="1.7"/>' +
    '<rect x="10" y="39" width="36" height="3.4" rx="1.7"/>' +
    '<rect x="10" y="48" width="22" height="3.4" rx="1.7"/>' +
    '</g></svg>';

  /* ---------- reading the Documents table ---------------------------- */

  function findExportAllColumnIndex() {
    var ths = document.querySelectorAll("tr.grouprow th");
    if (!ths.length) return -1;
    var acc = 0;
    for (var i = 0; i < ths.length; i++) {
      var th = ths[i];
      if (th.classList.contains("spacer")) continue;
      var span = parseInt(th.getAttribute("colspan") || "1", 10) || 1;
      if (/export\s*all/i.test(th.textContent || "")) return 5 + acc;
      acc += span;
    }
    return -1;
  }

  function rowContactName(tr) {
    var nameEl = tr.querySelector(".pname");
    if (!nameEl) return "";
    var firstText = nameEl.childNodes.length ? nameEl.childNodes[0] : null;
    return (firstText ? firstText.textContent : nameEl.textContent || "").trim();
  }

  function rowContactEmail(tr) {
    var a = tr.querySelector('.col-contact a[href^="mailto:"]');
    if (a) return (a.textContent || "").trim();
    return "";
  }

  /* ---------- reading the submissions panel --------------------------- */

  function findPortalPanel() {
    var spans = document.querySelectorAll("span");
    for (var i = 0; i < spans.length; i++) {
      if (spans[i].textContent.trim() === "Submitted from the employee portal") {
        var headerRow = spans[i].closest("div");
        return headerRow ? headerRow.parentElement : null;
      }
    }
    return null;
  }

  function cardName(card) {
    var tagged = card.getAttribute && card.getAttribute("data-tfx-sub-name");
    if (tagged) return tagged.trim();
    var nameSpan = card.querySelector(":scope > div > span");
    if (!nameSpan) return "";
    var firstText = nameSpan.childNodes.length ? nameSpan.childNodes[0] : null;
    return (firstText ? firstText.textContent : nameSpan.textContent || "").trim();
  }

  function cardEmail(card) {
    var tagged = card.getAttribute && card.getAttribute("data-tfx-sub-email");
    return tagged ? tagged.trim() : "";
  }

  // Email first — two people can share a display name, and a CRM row and a
  // portal profile often spell the same name differently. Name is the
  // fallback, and the visible-text scan below keeps older builds working.
  function findMatchingCard(panel, name, email) {
    if (!panel) return null;
    var cards = Array.prototype.slice.call(panel.children).slice(1);
    var wantMail = (email || "").trim().toLowerCase();
    var wantName = (name || "").trim().toLowerCase();
    var i;

    if (wantMail) {
      for (i = 0; i < cards.length; i++) {
        if (cardEmail(cards[i]).toLowerCase() === wantMail) return cards[i];
      }
    }
    if (wantName) {
      for (i = 0; i < cards.length; i++) {
        if (cardName(cards[i]).toLowerCase() === wantName) return cards[i];
      }
    }
    if (wantMail) {
      for (i = 0; i < cards.length; i++) {
        if ((cards[i].textContent || "").toLowerCase().indexOf(wantMail) >= 0) return cards[i];
      }
    }
    return null;
  }

  // Rows the panel renders one per file. data-tfx-path is present on every
  // one (empty string when storage was off), which makes it the reliable
  // marker; the paperclip scan is the fallback for an older CRM build.
  function fileRowsIn(card) {
    if (!card) return [];
    var tagged = card.querySelectorAll("[data-tfx-path]");
    if (tagged.length) return Array.prototype.slice.call(tagged);
    var all = card.querySelectorAll("div");
    var rows = [];
    for (var i = 0; i < all.length; i++) {
      var first = all[i].firstElementChild;
      if (first && first.textContent.trim() === PAPERCLIP) rows.push(all[i]);
    }
    return rows;
  }

  function rowPath(row) {
    return (row.getAttribute && row.getAttribute("data-tfx-path")) || "";
  }

  function rowFs(row) {
    return (row.getAttribute && row.getAttribute("data-tfx-fs")) || "";
  }
  function rowFileName(row) {
    return (row.getAttribute && row.getAttribute("data-tfx-name")) || "";
  }
  // Same labels the employee's dropdown and the CRM's own badge use, so
  // "Insurance License Certificate" reads the same everywhere it shows up.
  var DOC_TYPE_LABEL = {
    government_id: "Government-issued ID",
    insurance_license: "Insurance License Certificate",
    eo_certificate: "E&O Certificate",
    ahip: "AHIP Certification",
    pdb: "PDB Form",
    other: "Other document"
  };
  function rowType(row) {
    return (row.getAttribute && row.getAttribute("data-tfx-type")) || "";
  }
  // The panel now writes the employer's OWN column name for this file
  // (data-tfx-label), which is what the columns at the top of the table
  // say. Prefer it: a company that renamed "AHIP Certification" to "FFM
  // Certification" should see their own words here too. The map below is
  // the fallback for an older CRM build that doesn't emit the label.
  function rowLabel(row) {
    return (row.getAttribute && row.getAttribute("data-tfx-label")) || "";
  }
  function rowAt(row) {
    var v = (row.getAttribute && row.getAttribute("data-tfx-at")) || "";
    var n = Number(v);
    return n > 0 ? n : 0;
  }
  function rowWhen(row) {
    var n = rowAt(row);
    if (!n) return "";
    try {
      return new Date(n).toLocaleDateString(undefined,
        { month: "short", day: "numeric", year: "numeric" });
    } catch (e) { return ""; }
  }
  function rowTypeLabel(row, fallback) {
    var own = rowLabel(row);
    if (own) return own;
    var t = rowType(row);
    if (!t) return fallback;
    return DOC_TYPE_LABEL[t] || fallback;
  }
  function rowAction(row) {
    var el = row.children[1] || null;
    return el && (el.tagName === "BUTTON" || el.tagName === "A") ? el : null;
  }
  function rowIsOpenable(row) {
    return !!(rowPath(row) || rowFs(row) || rowAction(row));
  }

  /* ---------- downloading -------------------------------------------- */

  // Saves the file when it can, opens it in a tab when it can't. The blob
  // hop inside window.tfDocs.download needs a CORS rule on the bucket; when
  // that isn't there it already falls back internally, and clicking the
  // panel's own link is the last resort for a row with no storage path.
  function downloadOne(row, btn) {
    var path = rowPath(row);
    var fs = rowFs(row);
    var action = rowAction(row);

    if (fs && window.tfDocs && typeof window.tfDocs.downloadFs === "function") {
      if (btn) btn.disabled = true;
      var resetFs = function () { if (btn) btn.disabled = false; };
      window.tfDocs.downloadFs(fs, rowFileName(row))
        .catch(function () { if (action) action.click(); })
        .then(resetFs, resetFs);
      return true;
    }
    if (path && window.tfDocs && typeof window.tfDocs.download === "function") {
      if (btn) btn.disabled = true;
      var reset = function () { if (btn) btn.disabled = false; };
      window.tfDocs.download(path, rowFileName(row))
        .catch(function () { if (action) action.click(); })
        .then(reset, reset);
      return true;
    }
    if (action) { action.click(); return true; }
    return false;
  }

  function downloadAllFor(name, email, btn) {
    var panel = findPortalPanel();
    var card = panel ? findMatchingCard(panel, name, email) : null;
    var rows = fileRowsIn(card).filter(rowIsOpenable);

    if (!rows.length) {
      showToast(card ? "No downloadable files for " + name + "." : "No documents submitted yet by " + name + ".");
      return;
    }
    btn.disabled = true;
    rows.forEach(function (row, i) {
      setTimeout(function () { downloadOne(row, null); }, i * 250);
    });
    showToast("Downloading " + rows.length + " file" + (rows.length > 1 ? "s" : "") + " for " + name + "\u2026");
    setTimeout(function () { btn.disabled = false; }, rows.length * 250 + 400);
  }

  function enhanceExportColumn() {
    var colIndex = findExportAllColumnIndex();
    if (colIndex < 0) return;
    var rows = document.querySelectorAll(".crm tbody tr");
    rows.forEach(function (tr) {
      var td = tr.children[colIndex];
      if (!td) return;
      // Hide the original (broken) yes/no control without detaching it,
      // so React's own reconciliation of that node is never disturbed.
      Array.prototype.forEach.call(td.children, function (child) {
        if (!child.classList.contains("tfx-export-btn")) child.style.display = "none";
      });
      if (td.querySelector(".tfx-export-btn")) return; // already enhanced
      var btn = document.createElement("button");
      btn.className = "tfx-export-btn";
      btn.type = "button";
      btn.title = "Download all submitted documents for this person";
      btn.innerHTML = DOWNLOAD_SVG;
      btn.addEventListener("click", function () {
        downloadAllFor(rowContactName(tr), rowContactEmail(tr), btn);
      });
      td.appendChild(btn);
    });
  }

  /* ---------- the popup ----------------------------------------------- */

  function closeModal() {
    var ov = document.querySelector(".tfx-overlay");
    if (ov) ov.remove();
    document.removeEventListener("keydown", onEsc);
  }
  function onEsc(e) {
    if (e.key === "Escape") closeModal();
  }

  function openModal(name, card) {
    closeModal();
    var overlay = document.createElement("div");
    overlay.className = "tfx-overlay";
    overlay.addEventListener("mousedown", function (e) {
      if (e.target === overlay) closeModal();
    });

    var box = document.createElement("div");
    box.className = "tfx-card";

    var head = document.createElement("div");
    head.className = "tfx-head";
    var h3 = document.createElement("h3");
    h3.textContent = name + "\u2019s Submitted Documents";
    var xbtn = document.createElement("button");
    xbtn.className = "tfx-x";
    xbtn.setAttribute("aria-label", "Close");
    xbtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    xbtn.addEventListener("click", closeModal);
    head.appendChild(h3);
    head.appendChild(xbtn);

    var body = document.createElement("div");
    body.className = "tfx-body";

    var rows = fileRowsIn(card);
    if (!card) {
      var p1 = document.createElement("div");
      p1.className = "tfx-empty";
      p1.textContent = "No documents submitted yet by " + name + ".";
      body.appendChild(p1);
    } else if (rows.length === 0) {
      /* They sent the checklist but no files. Say that plainly and show
         what they ticked -- a ticked box is a claim about a document, not
         the document, and the two must not read the same here. */
      var p2 = document.createElement("div");
      p2.className = "tfx-empty";
      p2.textContent = "No documents uploaded yet \u2014 this employee sent checklist selections only.";
      body.appendChild(p2);

      /* No early return here: the modal is only attached to the page at the
         bottom of this function, so bailing out early would build the whole
         window and never show it. */
      var ticked = (card.getAttribute("data-tfx-checked") || "").split("|").filter(Boolean);
      if (ticked.length) {
        var wrap = document.createElement("div");
        wrap.className = "tfx-ticks";
        ticked.forEach(function (t) {
          var chip = document.createElement("span");
          chip.className = "tfx-tick";
          chip.textContent = "\u2713 " + t;
          wrap.appendChild(chip);
        });
        body.appendChild(wrap);
        var note = document.createElement("div");
        note.className = "tfx-empty";
        note.textContent = "Ticked on their checklist. Nothing has been uploaded for these yet.";
        body.appendChild(note);
      }
    } else {
      rows.forEach(function (row, i) {
        var canOpen = rowIsOpenable(row);
        var fname = rowFileName(row);

        var doc = document.createElement("div");
        doc.className = "tfx-doc";

        var thumb = document.createElement("div");
        thumb.className = "tfx-thumb";
        thumb.innerHTML = PAGE_SVG;

        var right = document.createElement("div");
        right.className = "tfx-doc-r";

        var top = document.createElement("div");
        top.className = "tfx-doc-top";
        var t = document.createElement("div");
        t.className = "tfx-doc-t";
        t.textContent = rowTypeLabel(row, "Document " + (i + 1));
        var badge = document.createElement("span");
        badge.className = "tfx-badge";
        badge.innerHTML = '<i></i>';
        badge.appendChild(document.createTextNode("Submitted"));
        top.appendChild(t);
        top.appendChild(badge);
        right.appendChild(top);

        if (fname) {
          var fn = document.createElement("div");
          fn.className = "tfx-fname";
          fn.textContent = fname;
          fn.title = fname;
          right.appendChild(fn);
        }

        // When it was sent. An employer checking whether somebody's E&O is
        // current needs the date as much as the filename.
        var sent = rowWhen(row);
        if (sent) {
          var dt = document.createElement("div");
          dt.className = "tfx-when";
          dt.textContent = "Submitted " + sent;
          right.appendChild(dt);
        }

        var dl = document.createElement("button");
        dl.className = "tfx-dl";
        dl.type = "button";
        dl.innerHTML = DOWNLOAD_SVG;
        dl.appendChild(document.createTextNode(canOpen ? "Download" : "Unavailable"));
        if (!canOpen) {
          dl.disabled = true;
          dl.title = "File storage isn't enabled for this document yet.";
        } else {
          dl.addEventListener("click", function () { downloadOne(row, dl); });
        }
        right.appendChild(dl);

        doc.appendChild(thumb);
        doc.appendChild(right);
        body.appendChild(doc);
      });
    }

    box.appendChild(head);
    box.appendChild(body);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onEsc);
  }

  document.addEventListener("click", function (e) {
    var nameEl = e.target.closest && e.target.closest(".pname");
    if (!nameEl) return;
    var panel = findPortalPanel();
    if (!panel) return; // not on the Documents page (or panel not mounted yet)
    var firstText = nameEl.childNodes.length ? nameEl.childNodes[0] : null;
    var name = (firstText ? firstText.textContent : nameEl.textContent || "").trim();
    if (!name) return;
    var tr = nameEl.closest ? nameEl.closest("tr") : null;
    var email = tr ? rowContactEmail(tr) : "";
    var card = findMatchingCard(panel, name, email);
    openModal(name, card);
  });

  injectStyle();
})();
