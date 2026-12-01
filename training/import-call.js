/* ===========================================================================
   import-call.js \u2014 "Import Real Call" for the manager portal.

   Turns a real top-agent call into a training scenario:

     1. Import screen   scenario name, call recording, rough transcript
     2. Review screen   editable Agent / Client blocks
     3. Create          converts the blocks into the EXISTING scenario shape
                        (openingScript + steps[]) and opens the EXISTING
                        scenario editor, pre-filled, as a new unsaved draft.

   Nothing in this file writes to Firestore or Storage. Saving and publishing
   happen in the normal editor through Store.saveScenario, which stamps the
   manager's teamId \u2014 so imported scenarios get the same team isolation,
   validation and publish rules as hand-built ones.

   ANALYSIS (step 2): "Analyze Call" sends the recording and the rough
   transcript to two Netlify Functions (netlify/functions/call-import-*),
   which hold the Gemini API key server-side. No key is in this file.

     1. The recording is decoded here in the browser, mixed to mono 8 kHz
        (phone quality) and cut into WAV segments under Netlify's ~4.5 MB
        request limit.
     2. Each segment -> POST /api/call-import/upload -> temporary Gemini file.
     3. POST /api/call-import/analyze with the transcript + file names. The
        server asks Gemini only WHERE each speaker starts (by word number),
        cuts the turns out of the supplied transcript itself, validates
        them, deletes the audio from Gemini and returns [{speaker, text}].
     4. normalizeTurns() checks them again here, then the Review Call screen
        shows them for a human to correct before anything is created.

   Nothing is saved to Firebase until the manager saves in the editor.

   Loaded by manager.html after its main script, and uses its globals
   (render, ed, tab, uid, esc, el, head, blankStep, Store, TCIcon).
   ========================================================================= */
"use strict";

var impReviewObserver = null;
var imp = null;   /* import session; null when the importer is closed */

var IMP_MAX_EXCHANGES = 29;
var IMP_AUDIO_EXT = ["mp3", "wav", "m4a"];

var IMP_API = window.TC_IMPORT_API || "/api/call-import";
var IMP_MAX_FILE_MB = 200;             /* the original recording */
var IMP_MAX_MINUTES = 90;
var IMP_RATE = 8000;                   /* Hz, mono: phone-call quality */
var IMP_SEG_BYTES = 3800000;           /* per upload; Netlify takes ~4.5 MB of binary */
var IMP_UPLOAD_MS = 60000;
var IMP_ANALYZE_MS = 75000;
var IMP_MAX_TX = 100000;               /* transcript characters (~an hour of talk) */

/* --------------------------------------------------------------------- */
/* entry / exit                                                           */
/* --------------------------------------------------------------------- */

var IMP_MODELS = [
  ["gemini-4-argon", "Gemini 4 Argon"], ["gemini-3.1-pro-preview", "Gemini 3.1 Pro (preview)"],
  ["gemini-3.8-flash", "Gemini 3.8 Flash"], ["gemini-3.6-flash", "Gemini 3.6 Flash"],
  ["gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite"], ["gemini-3.1-flash-lite", "Gemini 3.1 Flash-Lite"],
  ["gemini-3-flash-preview", "Gemini 3 Flash (preview)"],
  ["gemini-2.5-pro", "Gemini 2.5 Pro (legacy access)"], ["gemini-2.5-flash", "Gemini 2.5 Flash (legacy access)"]
];
function impPrefKey() {
  var who = (Store.me && Store.me()) || {};
  return "tc-import-model-v12:" + (who.teamId || "") + ":" + (who.id || who.uid || "");
}
function impModelPrefs() {
  try { return JSON.parse(localStorage.getItem(impPrefKey()) || "{}") || {}; } catch(e) { return {}; }
}
function impSaveModelPrefs() {
  try { localStorage.setItem(impPrefKey(), JSON.stringify({model:imp.model, allowFallback:imp.allowFallback})); } catch(e) {}
}
function openImport() {
  imp = { view: "form", title: "", transcript: "", audio: null, audioUrl: "", turns: [], err: "",
          busy: false, run: 0, stage: 0, stageNote: "", fromAi: false, txBusy: false, txStatus: "", txDone: false,
          clientVoice: { enabled: true, voiceName: 'Charon', voiceProfile: 'male60s', model: 'gemini-3.8-flash-tts' },
          model: impModelPrefs().model || "", allowFallback: impModelPrefs().allowFallback === true, models: null, modelStatus: "", usedModels: [],
          ranges: "", duration: 0, fbAgent: "", fbOverall: "", fbOpen: "", fbDraft: null, fbUse: "better" };
  tab = "content";
  render();
  window.scrollTo(0, 0);
}

function closeImport() {
  if (window.TCClientVoice) TCClientVoice.stopPreview();
  if (impReviewObserver) { impReviewObserver.disconnect(); impReviewObserver = null; }
  impStopPlayback();
  if (imp && imp.audioUrl) { try { URL.revokeObjectURL(imp.audioUrl); } catch (e) {} }
  imp = null;
}

/* Only asks when there is something to lose. */
function confirmLeaveImport() {
  var dirty = imp && (imp.title.trim() || imp.transcript.trim() || imp.audio || imp.turns.length || imp.ranges.trim());
  if (dirty && !confirm("Leave Import Real Call? What you entered here is lost.")) return false;
  closeImport();
  return true;
}

function renderImport(main) {
  if (impReviewObserver) { impReviewObserver.disconnect(); impReviewObserver = null; }
  impCaptureReviewState();
  TCWave.stopAll();
  if (imp.view === "review") renderImportReview(main);
  else if (imp.view === "feedback") renderImportFeedback(main);
  else if (imp.view === "analyzing") renderImportAnalyzing(main);
  else if (imp.view === "diag") renderImportDiag(main);
  else if (imp.finish) renderImportFinish(main);
  else renderImportForm(main);
  impRestoreReviewState();
}

/* --------------------------------------------------------------------- */
/* step 1 — import form                                                   */
/* --------------------------------------------------------------------- */

function impErrHtml() {
  if (!imp.err) return "";
  return '<div class="blocker" id="imp-err"><b>' + esc(imp.err.title || "Couldn\u2019t analyze the call") + '</b>' +
    (imp.err.items && imp.err.items.length
      ? '<ul>' + imp.err.items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join("") + '</ul>' : '') +
    (imp.err.text ? '<div>' + esc(imp.err.text) + '</div>' : '') +
    (imp.err.partialUpto ? '<div style="margin-top:10px"><button class="btn sm" id="imp-partial">Review what\u2019s separated so far (up to ' +
      impClock(imp.err.partialUpto) + ')</button></div>' : '') + '</div>';
}

function renderImportForm(main) {
  var a = imp.audio;
  var h = '<div class="create-heading"><div class="hub-eyebrow">CREATE TRAINING CONTENT</div><h1>Create a Training Scenario</h1><p>Upload a real call and let AI turn it into an interactive training experience.</p></div>';

  h += '<div class="body create-layout"><div class="create-form">' +
    '<button class="back" id="imp-back">\u2190 Back to Training Content</button>' +
    impErrHtml() +

    '<div class="panel imp-narrow"><div class="pad">' +

        '<div class="field"><label for="imp-title">Scenario Name <span class="req">*</span></label>' +
          '<input id="imp-title" type="text" maxlength="200" placeholder="e.g. Example 1" value="' +
            esc(imp.title) + '" /></div>' +


        '<div class="field"><label>Call Recording <span class="req">*</span></label>' +
          '<div class="imp-drop' + (a ? " has" : "") + '" id="imp-drop" tabindex="0" role="button" ' +
            'aria-label="Upload call recording">' +
            (a
              ? '<div class="imp-file"><span class="imp-fic">' + TCIcon.speak + '</span>' +
                  '<span class="grow"><span class="nm">' + esc(a.name) + '</span>' +
                  '<span class="sub">' + impSize(a.size) + ' \u00b7 click or drop to replace</span></span>' +
                  '<button class="iconbtn rm" id="imp-rmaudio" title="Remove recording">' + TCIcon.trash + '</button></div>'
              : '<div class="imp-dropmsg"><span class="imp-upic">' + TCIcon.upload + '</span>' +
                  '<b class="imp-dt">Drag &amp; drop an audio file here</b>' +
                  '<span class="imp-browse">or click to browse</span>' +
                  '<span class="imp-small">Supports MP3, WAV, M4A &nbsp; • &nbsp; Max file size: ' + IMP_MAX_FILE_MB + ' MB</span></div>') +
          '</div>' +
          '</div>' +

        '<div class="field"><label for="imp-ranges">Transcript Range (Optional) ⓘ</label>' +
          '<input id="imp-ranges" type="text" maxlength="300" autocomplete="off" placeholder="e.g. 0:00-1:00, 2:00-4:00" value="' +
            esc(imp.ranges) + '"' + (imp.txBusy || imp.busy ? " disabled" : "") + ' />' +
          '<div class="imp-rsum" id="imp-rsum" aria-live="polite">' + impRangesSummaryHtml() + '</div>' +
          '<div class="imp-rangebuilder"><label>Start <input type="text" id="imp-range-start" placeholder="0:00" aria-label="Range start" /></label>' +
            '<label>End <input type="text" id="imp-range-end" placeholder="1:00 or end" aria-label="Range end" /></label>' +
            '<button class="btn blueline sm" id="imp-range-add" type="button">Add time range</button></div>' +
          '<div class="imp-rangeactions"><button class="linkbtn" id="imp-range-example" type="button">Use example: 0–1 and 2–4 minutes</button>' +
            '<button class="linkbtn" id="imp-range-clear" type="button">Whole call</button></div>' +
          '<div id="imp-range-clips" class="imp-clips"></div><div id="imp-range-error" class="help" role="status"></div>' +
          (imp.audioUrl ? '<audio id="imp-player" controls preload="metadata" src="' + esc(imp.audioUrl) + '" style="width:100%;margin-top:12px"></audio>' : '') + '</div>' +

        '<div class="imp-transcript-actions">' +
          '<div class="imp-txrow">' +
            '<button class="btn blueline sm" id="imp-transcribe"' + (imp.txBusy || imp.busy ? " disabled" : "") + '>' +
              TCIcon.mic + (imp.txBusy ? "Transcribing\u2026" : "Transcribe it for me") + '</button>' +
            '<span class="imp-txstatus" id="imp-txstatus" aria-live="polite">' +
              esc(imp.txBusy ? imp.txStatus : imp.txDone ? "Transcribed by AI \u2014 check it, fix anything that\u2019s wrong, then Analyze Call." : "No transcript? Let AI write one from the recording.") + '</span>' +
          '</div>' +
          '<button class="btn lg imp-go" id="imp-analyze"' + (imp.txBusy ? " disabled" : "") + '>' + TCIcon.wand + esc(impButtonLabel()) + '</button>' +
          '<p class="imp-note">AI separates who said what. You&#39;ll review every line before anything is created.</p>' +
          (impDiagEnabled() ? '<button class="btn ghost imp-go" id="imp-diagbtn">Run AI diagnostics</button>' : '') +
        '</div>' +

        '<details class="transcript-disclosure"' + (imp.transcript ? ' open' : '') + '><summary>' + TCIcon.file + 'Transcript (Optional)</summary><div class="field" style="margin-bottom:0"><label class="sr-only" for="imp-tx">Transcript (Optional)</label>' +
          '<textarea id="imp-tx" maxlength="' + IMP_MAX_TX + '" style="min-height:190px" ' +
            'placeholder="Leave blank to transcribe the recording automatically, or paste your own transcript.">' +
            esc(imp.transcript) + '</textarea>' +
          '<div class="imp-count" id="imp-count">' + imp.transcript.length.toLocaleString() + '/' + IMP_MAX_TX.toLocaleString() + '</div>' +
        '</div></details><details class="model-disclosure"><summary>Advanced settings</summary>' + impModelHtml() + '</details>' +

    '</div></div></div>' + managerHowItWorks() + '</div>';

  main.innerHTML = h;

  el("imp-back").onclick = function () { if (confirmLeaveImport()) render(); };
  if (el("imp-partial")) el("imp-partial").onclick = impOpenPartial;
  bindImpModels();
  bindImpRanges();
  el("imp-title").oninput = function () { imp.title = this.value; };
  el("imp-ranges").oninput = function () { imp.ranges = this.value; el("imp-rsum").innerHTML = impRangesSummaryHtml(); impPaintClips(); };
  el("imp-ranges").onchange = impRangesChanged;
  el("imp-tx").oninput = function () {
    imp.transcript = this.value;
    el("imp-rsum").innerHTML = impRangesSummaryHtml();
    el("imp-analyze").innerHTML = TCIcon.wand + esc(impButtonLabel());
    el("imp-count").textContent = this.value.length.toLocaleString() + "/" + IMP_MAX_TX.toLocaleString();
  };

  var drop = el("imp-drop");
  drop.onclick = function (e) {
    if (e.target.closest && e.target.closest("#imp-rmaudio")) return;
    impPickAudio();
  };
  drop.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); impPickAudio(); } };
  drop.ondragover = function (e) { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = function () { drop.classList.remove("over"); };
  drop.ondrop = function (e) {
    e.preventDefault(); drop.classList.remove("over");
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) impSetAudio(f);
  };
  if (el("imp-rmaudio")) el("imp-rmaudio").onclick = function (e) {
    e.stopPropagation();
    if (imp.txBusy || imp.busy) return;
    if (imp.audioUrl) { try { URL.revokeObjectURL(imp.audioUrl); } catch (x) {} }
    imp.audio = null; imp.audioUrl = ""; imp.audioJob = null;
    render();
  };

  el("imp-analyze").onclick = impMainClick;
  el("imp-transcribe").onclick = impTranscribe;
  if (el("imp-diagbtn")) el("imp-diagbtn").onclick = impRunDiag;
}

/* --------------------------------------------------------------------- */
/* step 2 — analyzing                                                     */
/* --------------------------------------------------------------------- */

/* Each stage lights up when the real work reaches it; nothing here is a
   fake timer. The server does speaker detection and turn separation in
   one request, so those two finish together. */
var IMP_STAGES = [
  "Preparing the recording",
  "Uploading audio file",
  "Identifying speakers (Agent vs Client)",
  "Separating conversation turns",
  "Finalizing results"
];

function renderImportAnalyzing(main) {
  var h = head("Import Real Call", "Turn a real top-agent call into a training scenario.", "");
  h += '<div class="body"><div class="panel imp-narrow"><div class="pad imp-anz">' +
    '<h2 class="imp-anzh">Analyzing Call\u2026</h2>' +
    '<p class="imp-anzp">Our AI is listening to your recording and organizing the conversation.</p>' +
    '<ul class="imp-stages" id="imp-stages">' + impStagesHtml() + '</ul>' +
    '<div class="imp-infobox"><span class="imp-infoic">' + TCIcon.info + '</span><div>' +
      'This may take 1\u20133 minutes depending on the length of the call.<br/>' +
      'Keep this page open until it finishes.</div></div>' +
    '<div style="margin-top:16px;text-align:center"><button class="btn ghost" id="imp-cancel">Cancel</button></div>' +
  '</div></div></div>';
  main.innerHTML = h;
  el("imp-cancel").onclick = function () {
    imp.run++;                          /* the running attempt drops its result */
    imp.busy = false; imp.view = "form"; imp.err = "";
    render();
  };
}

function impStagesHtml() {
  return IMP_STAGES.map(function (label, i) {
    var st = i < imp.stage ? "done" : i === imp.stage ? "now" : "todo";
    return '<li class="' + st + '"><span class="dotic">' + (st === "done" ? TCIcon.check : "") + '</span>' +
      '<span>' + esc(label) + (i === imp.stage && imp.stageNote ? ' <em>' + esc(imp.stageNote) + '</em>' : '') + '</span></li>';
  }).join("");
}

function impStage(i, note) {
  imp.stage = i; imp.stageNote = note || "";
  var ul = el("imp-stages");
  if (ul) ul.innerHTML = impStagesHtml();
}

function impPickAudio() {
  if (imp.txBusy || imp.busy) return;
  var input = document.createElement("input");
  input.type = "file";
  input.accept = ".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a";
  input.onchange = function () { var f = input.files && input.files[0]; if (f) impSetAudio(f); };
  input.click();
}

function impSetAudio(f) {
  if (imp.txBusy || imp.busy) return;
  var ext = String(f.name || "").split(".").pop().toLowerCase();
  if (IMP_AUDIO_EXT.indexOf(ext) === -1) {
    imp.err = { title: "Unsupported audio", text: "\u201c" + f.name + "\u201d isn\u2019t an MP3, WAV or M4A file." };
    render();
    return;
  }
  if (f.size > IMP_MAX_FILE_MB * 1048576) {
    imp.err = { title: "Audio too large", text: "\u201c" + f.name + "\u201d is " + impSize(f.size) +
      ". The limit is " + IMP_MAX_FILE_MB + " MB \u2014 export a shorter or compressed (MP3) copy." };
    render();
    return;
  }
  if (imp.audioUrl) { try { URL.revokeObjectURL(imp.audioUrl); } catch (e) {} }
  imp.audioJob = null; imp.turns = [];
  imp.audio = f;
  imp.playerState = null; imp.reviewScroll = 0;
  imp.audioUrl = URL.createObjectURL(f);
  imp.duration = 0;
  impReadDuration(imp, f, imp.audioUrl);
  imp.txDone = false;
  imp.err = "";
  render();
}

function impSize(b) {
  if (!b) return "0 KB";
  return b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
}

/* --------------------------------------------------------------------- */
/* analysis                                                               */
/* --------------------------------------------------------------------- */

function impFail(title, text, items) {
  var e = new Error(text || title);
  e.ui = { title: title, text: text || "", items: items || [] };
  return e;
}

/* Scenario name, recording and transcript are all required. Nothing is
   sent anywhere until all three are there. */
function impMissing() {
  var m = [];
  if (!imp.title.trim()) m.push("Scenario name");
  if (!imp.audio) m.push("Call recording (MP3, WAV or M4A)");
  if (!imp.transcript.trim()) m.push("Rough transcript \u2014 paste one, or click \u201cTranscribe it for me\u201d");
  return m;
}

function impAnalyze() {
  if (imp.busy || imp.txBusy) return;
  var missing = impMissing();
  if (missing.length) {
    imp.err = { title: "Add these before analyzing", items: missing };
    render();
    window.scrollTo(0, 0);
    return;
  }

  /* If the manager cancels or leaves, this attempt's result is dropped. */
  var session = imp, run = ++imp.run;
  function stale() { return imp !== session || session.run !== run; }
  var names = [];
  imp.err = ""; imp.busy = true; imp.view = "analyzing"; imp.stage = 0; imp.stageNote = "";
  render();
  window.scrollTo(0, 0);

  impUploadParts(session, stale, names).then(function () {
    if (stale()) throw impFail("cancelled");
    return impAnalyzeWithRetry(session, stale, names);
  }).then(function (r) {
    if (stale()) return;
    impStage(4);
    impTrackModel(r.model);
    var turns = normalizeTurns(r && r.turns);
    if (!turns.length) throw impFail("The AI\u2019s answer couldn\u2019t be used",
      "It didn\u2019t contain any Agent or Client lines. Click Analyze Call to try again.");
    imp.turns = turns.map(function (t) { return { id: uid("tn_"), speaker: t.speaker, text: t.text, deliveryStyle: t.deliveryStyle || '' }; });
    if (window.TCClientVoice) TCClientVoice.suggestion(session, r.suggestedClientVoice);
    imp.fromAi = true;
    imp.busy = false;
    imp.view = "review";
    render();
    window.scrollTo(0, 0);
  }).catch(function (e) {
    impCleanup(names);
    if (stale()) return;               /* cancelled, or the manager left the importer */
    /* Name, recording and transcript all stay in place for a retry. */
    imp.busy = false; imp.view = "form";
    imp.err = (e && e.ui) || { title: "Couldn\u2019t analyze the call", text: "Something unexpected went wrong. Click Analyze Call to try again." };
    render();
    window.scrollTo(0, 0);
  });
}

/* Prepare + upload the recording; pushes each Gemini file name into names. */
function impUploadParts(session, stale, names) {
  impStage(0, "compressing");
  return impPrepareAudio(session.audio).then(function (segs) {
    var chain = Promise.resolve();
    segs.forEach(function (blob, i) {
      chain = chain.then(function () {
        if (stale()) throw impFail("cancelled");
        impStage(1, segs.length > 1 ? "part " + (i + 1) + " of " + segs.length : "");
        return impPost("/upload", blob, blob.type || "audio/wav", IMP_UPLOAD_MS).then(function (r) { names.push(r.file); });
      });
    });
    return chain;
  });
}

/* The server already retries Google a few times inside one request. If
   Google is still overloaded, the server keeps the uploaded audio and says
   so (retryable), and this tries the whole analysis again, twice more, with
   a pause, before showing an error. */
var IMP_ANALYZE_RETRY_WAIT = [6000, 15000];
function impAnalyzeWithRetry(session, stale, names) {
  var attempt = 0;
  function go() {
    attempt++;
    impStage(2, attempt > 1 ? "Google\u2019s AI was busy \u2014 trying again (" + attempt + " of " + (IMP_ANALYZE_RETRY_WAIT.length + 1) + ")" : "");
    return impPost("/analyze", JSON.stringify({ transcript: session.transcript, files: names, model: session.model, allowFallback: session.allowFallback, keepOnTransient: true }),
                   "application/json", IMP_ANALYZE_MS).catch(function (e) {
      if (!e || !e.retryable || attempt > IMP_ANALYZE_RETRY_WAIT.length || stale()) throw e;
      var wait = IMP_ANALYZE_RETRY_WAIT[attempt - 1];
      impStage(2, "Google\u2019s AI is busy \u2014 waiting " + Math.round(wait / 1000) + " s, then trying again");
      return new Promise(function (r) { setTimeout(r, wait); }).then(function () {
        if (stale()) throw impFail("cancelled");
        return go();
      });
    });
  }
  return go();
}

/* ---------------------------------------------------------------------
   AI diagnostics (temporary troubleshooting).
   Open the manager page with ?diag=1 and a "Run AI diagnostics" button
   appears under Analyze Call. It uploads the chosen recording the normal
   way, then runs tests A-G (netlify/functions/call-import-diagnose.mjs)
   one at a time and shows what Google answered for each. Only statuses,
   timings and counts are shown; the call's content never comes back.
   --------------------------------------------------------------------- */
var IMP_DIAG_TESTS = [
  ["A", "Text only (no audio)"],
  ["B", "Tiny test tone + short transcript"],
  ["C", "First part of your call + transcript"],
  ["D", "All parts + transcript (the real request)"],
  ["E", "D without structured output"],
  ["F", "D without thinking"],
  ["G", "D on the fallback model"]
];

function impDiagEnabled() { return /[?&#]diag\b/.test(location.search + location.hash); }

function impRunDiag() {
  var missing = impMissing();
  if (missing.length) { imp.err = { title: "Add these before running diagnostics", items: missing }; render(); return; }
  var session = imp, run = ++imp.run, names = [];
  function stale() { return imp !== session || session.run !== run; }
  imp.err = ""; imp.busy = true; imp.view = "diag";
  imp.diag = { upload: "Preparing and uploading your recording\u2026", parts: 0, bytes: 0, type: "", rows: [], done: false };
  render();
  impUploadPartsDiag(session, stale, names).then(function () {
    return IMP_DIAG_TESTS.reduce(function (p, t) {
      return p.then(function () {
        if (stale()) throw impFail("cancelled");
        var row = { test: t[0], label: t[1], state: "running" };
        imp.diag.rows.push(row); impDiagPaint();
        return impPost("/diagnose", JSON.stringify({ test: t[0], files: names, transcript: session.transcript, model: session.model }),
                       "application/json", 58000).then(function (r) {
          Object.assign(row, r, { state: r.skipped ? "skipped" : r.pass ? "pass" : "fail" });
        }, function (e) {
          Object.assign(row, { state: "fail", googleMessage: (e && e.ui && (e.ui.title + ": " + e.ui.text)) || "request failed" });
        }).then(impDiagPaint);
      });
    }, Promise.resolve());
  }).catch(function (e) {
    if (!stale()) imp.diag.upload = "Stopped: " + ((e && e.ui && (e.ui.title + " \u2014 " + e.ui.text)) || "upload failed");
  }).then(function () {
    impCleanup(names);
    if (stale()) return;
    imp.busy = false; imp.diag.done = true; impDiagPaint();
  });
}

function impUploadPartsDiag(session, stale, names) {
  return impPrepareAudio(session.audio).then(function (segs) {
    imp.diag.parts = segs.length;
    imp.diag.bytes = segs.reduce(function (a, b) { return a + b.size; }, 0);
    imp.diag.type = segs[0] ? segs[0].type : "";
    var chain = Promise.resolve();
    segs.forEach(function (blob, i) {
      chain = chain.then(function () {
        if (stale()) throw impFail("cancelled");
        imp.diag.upload = "Uploading part " + (i + 1) + " of " + segs.length + "\u2026"; impDiagPaint();
        return impPost("/upload", blob, blob.type || "audio/wav", IMP_UPLOAD_MS).then(function (r) { names.push(r.file); });
      });
    });
    return chain.then(function () { imp.diag.upload = "Uploaded."; impDiagPaint(); });
  });
}

function impDiagText() {
  var d = imp.diag, lines = [
    "Call import diagnostics \u2014 " + new Date().toLocaleString(),
    "Recording: " + (imp.audio ? impSize(imp.audio.size) : "?") + " original \u2192 " + d.parts + " part(s), " +
      impSize(d.bytes) + " total, " + (d.type || "?"),
    "Transcript: " + imp.transcript.length + " characters", ""
  ];
  d.rows.forEach(function (r) {
    lines.push(r.test + ". " + r.label + ": " + r.state.toUpperCase() +
      (r.model ? " | model " + r.model : "") + (r.http ? " | HTTP " + r.http : "") +
      (r.googleStatus ? " " + r.googleStatus : "") + (r.ms ? " | " + (r.ms / 1000).toFixed(1) + " s" : "") +
      (r.finishReason ? " | finish " + r.finishReason : "") + (typeof r.turns === "number" ? " | " + r.turns + " turns" : "") +
      (r.audioParts ? " | " + r.audioParts + " part(s) " + impSize(r.audioBytes) + " " + (r.audioTypes || "") : "") +
      (r.googleMessage ? " | " + r.googleMessage : "") + (r.skipped ? " | " + r.skipped : "") + (r.note ? " | " + r.note : ""));
  });
  return lines.join("\n");
}

function impDiagPaint() {
  if (!imp || imp.view !== "diag") return;
  var box = el("imp-diag");
  if (!box) return render();
  box.textContent = imp.diag.upload + "\n\n" + impDiagText() + (imp.diag.done ? "\n\nDone." : "\n\nRunning\u2026");
  if (el("imp-diag-copy")) el("imp-diag-copy").disabled = !imp.diag.done;
}

function renderImportDiag(main) {
  var h = head("AI diagnostics", "Runs each Gemini test separately and shows what Google answered.", "");
  h += '<div class="body"><div class="panel imp-narrow"><div class="pad">' +
    '<pre class="imp-diag" id="imp-diag"></pre>' +
    '<div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap">' +
      '<button class="btn" id="imp-diag-copy" disabled>Copy report</button>' +
      '<button class="btn ghost" id="imp-diag-back">Back to import</button></div>' +
    '<p class="help">The report contains only test results, status codes, timings and sizes \u2014 no call audio, transcript text or AI answers. Uploaded audio is deleted when the tests finish.</p>' +
  '</div></div></div>';
  main.innerHTML = h;
  impDiagPaint();
  el("imp-diag-copy").onclick = function () {
    var t = impDiagText();
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () {
      el("imp-diag-copy").textContent = "Copied";
    }, function () { window.prompt("Copy the report:", t); });
  };
  el("imp-diag-back").onclick = function () { imp.run++; imp.busy = false; imp.view = "form"; render(); };
}

/* ---------------------------------------------------------------------
   "Transcribe it for me" \u2014 fills the Rough Transcript box from the
   recording, so a call can be imported with no transcript of your own.

   The recording is cut into ~5-minute pieces (each its own small Opus
   file), and up to 3 pieces are transcribed at once by
   /api/call-import/transcribe, so every request stays far inside
   Netlify's 60-second limit however long the call is. The pieces are
   joined in order and put in the box for the manager to check; Analyze
   Call then works exactly as before.
   --------------------------------------------------------------------- */
var IMP_TX_PIECE_SECONDS = 300;
var IMP_TX_PARALLEL = 3;
var IMP_TX_RETRY_WAIT = [5000, 12000];

function impTxStatus(msg) {
  imp.txStatus = msg;
  var s = el("imp-txstatus");
  if (s) s.textContent = msg;
}

/* ---------------------------------------------------------------------
   Audio import, in two phases (v8).

   PHASE 1 - transcribe ALL of it first.
     The call is cut into ~90-second pieces (at a quiet moment when one is
     near), up to 3 are transcribed at once, and the box fills in as they
     finish. When phase 1 is done the whole transcript is in the box and
     stays there, whatever happens next.

   PHASE 2 - separate speakers.
     ~3-minute sections, one after another, each told how the previous one
     ended so Agent/Client stay consistent.

   NO SINGLE REQUEST IS ALLOWED TO RUN LONG. Each server request is capped
   (~22 s), so Netlify never cuts one off. If a piece is slow or Google is
   busy, the browser (no time limit here) waits and asks again; if a piece
   keeps timing out it's split in half and each half is tried on its own.
   Finished pieces and sections are kept, so trying again continues where
   it stopped instead of starting over.
   --------------------------------------------------------------------- */
var IMP_PIECE_SECONDS = 90;
var IMP_MIN_PIECE_SECONDS = 20;
var IMP_UNIT_SECONDS = 180;
var IMP_PIECE_PARALLEL = 3;
var IMP_REQ_MS = 45000;
var IMP_RETRY_WAIT = [3000, 8000, 15000];

function impSameJob(job, file) {
  return !!(job && file && job.key === file.name + "|" + file.size + "|" + file.lastModified && (job.rangesKey || "") === impRangesKey() && (job.model || "") === (imp.model || "") && !!job.allowFallback === !!imp.allowFallback);
}

/* A random-looking file name ("REc45de9f...") makes a poor scenario name. */
function impDefaultTitle(file) {
  var base = String(file.name || "").replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
  if (!base || !/[a-z]{3,}/i.test(base) || /[0-9a-f]{12,}/i.test(base)) {
    return "Imported call \u2013 " + new Date().toLocaleDateString([], { month: "short", day: "numeric" });
  }
  return base.slice(0, 120);
}

function impButtonLabel() {
  var job = imp.audioJob, t = imp.transcript.trim();
  if (job && t === job.transcript && job.transcriptDone) return "Separate Speakers (continue)";
  if (job && t === job.transcript) return "Continue Transcription & Separation";
  if (t) return "Separate Speakers from Transcript";
  return "Transcribe & Separate Speakers";
}

function impMainClick() {
  var job = imp.audioJob;
  if (impSameJob(job, imp.audio) && imp.transcript.trim() === job.transcript) return impAudioImport(false);
  if (imp.transcript.trim()) return impAnalyze();
  return impAudioImport(false);
}

function impTranscribe() {
  if (imp.transcript.trim() && !(imp.audioJob && imp.transcript.trim() === imp.audioJob.transcript) &&
      !confirm("Replace the transcript that's already in the box?")) return;
  if (!(imp.audioJob && imp.transcript.trim() === imp.audioJob.transcript)) imp.audioJob = null;
  impAudioImport(true);
}

/* Show the finished beginning of the transcript in the box while phase 1 runs. */
function impLiveTranscript(job) {
  if (!job.pieces) return "";
  var text = "", lastRange = null;
  for (var i = 0; i < job.pieces.length && job.pieces[i].text !== null; i++) {
    var t = String(job.pieces[i].text || "").replace(/\s+/g, " ").trim();
    if (!t) continue;
    text += (text ? (job.pieces[i].range !== lastRange ? "\n\n" : " ") : "") + t;
    lastRange = job.pieces[i].range;
  }
  var ta = el("imp-tx");
  if (ta) { ta.value = text; var c = el("imp-count"); if (c) c.textContent = text.length.toLocaleString() + "/" + IMP_MAX_TX.toLocaleString(); }
  return text;
}

async function impAudioImport(transcribeOnly) {
  if (imp.busy || imp.txBusy) return;
  if (!imp.audio) { imp.err = { title: "Choose the call recording first", text: "Upload an MP3, WAV or M4A file, then try again." }; render(); window.scrollTo(0, 0); return; }
  var parsedRanges = impParseRanges(imp.ranges, imp.duration);
  if (parsedRanges.error) { imp.err = { title: "Check the times to transcribe", text: parsedRanges.error }; render(); window.scrollTo(0, 0); return; }
  if (!imp.title.trim()) imp.title = impDefaultTitle(imp.audio);
  var session = imp, run = ++imp.run;
  function stale() { return imp !== session || session.run !== run; }
  if (!impSameJob(session.audioJob, session.audio)) {
    session.audioJob = { key: session.audio.name + "|" + session.audio.size + "|" + session.audio.lastModified,
                         model: session.model, allowFallback: session.allowFallback,
                         rangesKey: impRangesKey(), rangesText: imp.ranges, ranges: parsedRanges.ranges, rangeList: [],
                         pieces: null, units: null, transcript: "", transcriptDone: false, mono: null, rate: 0 };
  }
  var job = session.audioJob;
  session.txBusy = true; session.err = ""; session.txStatus = "Preparing the recording\u2026";
  render();
  try {
    /* ---------- phase 1: transcribe everything ---------- */
    if (!job.transcriptDone) {
      if (!job.pieces) {
        var dec = await impDecodeMono(session.audio);
        job.mono = dec.mono; job.rate = dec.rate;
        session.duration = dec.mono.length / dec.rate;
        job.pieces = await impMakePieces(job.mono, job.rate, impRangeSlices(job, job.mono, job.rate));
      }
      await impTranscribeAll(job, stale);
      if (stale()) return;
      var full = impLiveTranscript(job);
      if (full.length > IMP_MAX_TX) throw impFail("Transcript too long", "Split this recording into shorter calls. No words were cut off.");
      job.transcript = full; job.transcriptDone = true; job.mono = null;      /* free the decoded audio */
      session.transcript = full; session.txDone = true;
      if (!full) { job.transcriptDone = false; job.pieces = null; throw impFail("No speech found", "The AI didn\u2019t hear any words in this recording. Check that it\u2019s the right file."); }
      if (transcribeOnly) return;
    }

    /* ---------- phase 2: separate speakers ---------- */
    if (!job.units) job.units = impMakeUnits(job.pieces);
    await impSeparateAll(job, stale);
    if (stale()) return;
    if (session.view === "review" && job.unitsShown) {
      var more = impUnitTurns(job, job.unitsShown);          /* continuing from review: keep edits, add the rest */
      session.turns = session.turns.concat(more.turns); job.unitsShown = more.upto;
    } else {
      var all = impUnitTurns(job, 0);
      if (!all.turns.length) throw impFail("No usable speaker turns", "Your transcript is in the box. Click the button below to try separating again.");
      session.turns = all.turns; job.unitsShown = all.upto;
    }
    session.partial = impPartialInfo(job); session.reviewErr = "";
    session.fromAi = true; session.view = "review";
  } catch (e) {
    if (stale()) return;
    var ui = (e && e.ui) || { title: "Import interrupted", text: "Something unexpected went wrong." };
    if (job.transcriptDone && session.view === "review" && job.units) {
      var got = impUnitTurns(job, job.unitsShown || 0);       /* stopped again while continuing from review */
      session.turns = session.turns.concat(got.turns); job.unitsShown = got.upto;
      session.partial = impPartialInfo(job);
      session.reviewErr = { title: "Separation stopped again at about " + impClock(impSepStoppedAt(job)),
        text: impReason(ui) + " What finished was added above. Continue later, or save as a draft and finish later." };
    } else if (job.transcriptDone) {
      session.transcript = job.transcript;
      session.err = { title: "Your transcript is ready \u2014 speaker separation stopped",
        text: "The full transcript is in the box below and is safe. Separation stopped at about " + impClock(impSepStoppedAt(job)) +
              " \u2014 " + impReason(ui) + " Click \u201cSeparate Speakers (continue)\u201d to pick up from there, or review what\u2019s finished now and save it as a draft." };
      if (job.units && job.units[0] && job.units[0].turns) session.err.partialUpto = impSepStoppedAt(job) || 0.001;
    } else {
      job.transcript = impLiveTranscript(job);
      session.transcript = job.transcript;
      var done = job.pieces ? job.pieces.filter(function (p) { return p.text !== null; }).length : 0;
      session.err = { title: ui.title, text: impReason(ui, true) +
        (done ? " " + done + " of " + job.pieces.length + " pieces are already transcribed and kept (shown in the box). Click the button again to continue; only the rest will be done." : "") };
    }
  } finally {
    if (!stale()) { session.txBusy = false; session.txStatus = ""; render(); if (session.err) window.scrollTo(0, 0); }
  }
}

/* One plain sentence about why it stopped (no nested instructions). */
function impReason(ui, full) {
  var t = String(ui.text || "").replace(/\s*Your recording, name and transcript are still here[^.]*\.?/, "").trim();
  if (full) return t;
  return (ui.title || "it stopped") + (t ? ": " + t : "") + (/[.!?]$/.test(t) ? "" : ".");
}

function impClock(s) { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60); }
function impSepStoppedAt(job) { for (var i = 0; i < (job.units || []).length; i++) if (!job.units[i].turns) return job.units[i].start; return 0; }


/* ---------------------------------------------------------------------
   Only transcribe chosen times (v11).

   "0:00-1:00, 2:00-4:00" -> only those two stretches of the call are cut
   out, transcribed and separated; everything else is skipped. Each stretch
   is handled on its own (pieces and separation sections never span the
   gap), and the review screen marks where each one starts.

   Accepted: m:ss, h:mm:ss, plain minutes ("2-4"), 1m30s / 90s, "end".
   Ranges may be separated by commas, semicolons, new lines or "and".
   --------------------------------------------------------------------- */
function impParseTime(str) {
  var s = String(str || "").trim().toLowerCase(), m;
  if (!s) return NaN;
  if (s === "end") return Infinity;
  if ((m = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(s))) return +m[2] < 60 && +m[3] < 60 ? +m[1] * 3600 + +m[2] * 60 + +m[3] : NaN;
  if ((m = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(s))) return +m[2] < 60 ? +m[1] * 60 + +m[2] : NaN;
  if ((m = /^(\d+(?:\.\d+)?)$/.exec(s))) return +m[1] * 60;                       /* plain number = minutes */
  if ((m = /^(?:(\d+(?:\.\d+)?)\s*m(?:in(?:ute)?s?)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?)?$/.exec(s)) && (m[1] || m[2]))
    return (+m[1] || 0) * 60 + (+m[2] || 0);
  return NaN;
}

function impParseRanges(text, duration) {
  var src = String(text || "").trim();
  if (!src) return { ranges: [], error: "" };
  var parts = src.split(/[,;\n]+|\s+and\s+|\s*&\s*/i).map(function (x) { return x.trim(); }).filter(Boolean);
  if (parts.length > 20) return { ranges: [], error: "That\u2019s more than 20 time ranges. Combine some of them." };
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i], m = /^(.+?)\s*(?:-|\u2013|\u2014|\bto\b|\bthrough\b)\s*(.+)$/i.exec(part);
    if (!m) return { ranges: [], error: "\u201c" + part + "\u201d needs a start and an end, like 2:00-4:00." };
    var a = impParseTime(m[1]), b = impParseTime(m[2]);
    if (isNaN(a) || isNaN(b) || a === Infinity) return { ranges: [], error: "Couldn\u2019t read \u201c" + part + "\u201d. Use minutes:seconds, like 2:00-4:00." };
    if (b <= a) return { ranges: [], error: "In \u201c" + part + "\u201d the end has to be after the start." };
    if (duration && a >= duration) return { ranges: [], error: "\u201c" + part + "\u201d starts after the call ends \u2014 the recording is " + impClock(duration) + " long." };
    out.push({ start: a, end: b });
  }
  out.sort(function (x, y) { return x.start - y.start; });
  var merged = [];
  out.forEach(function (r) {
    var last = merged[merged.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end); else merged.push({ start: r.start, end: r.end });
  });
  return { ranges: merged, error: "" };
}

/* Identifies the chosen times; a change means a new transcription job. */
function impRangesKey() {
  var r = impParseRanges(imp.ranges, 0);
  return r.error ? "!" + imp.ranges.trim() : r.ranges.map(function (x) { return x.start + "-" + x.end; }).join(",");
}

function impJoinList(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }

function impRangesSummaryHtml() {
  var d = imp.duration, r = impParseRanges(imp.ranges, d);
  if (r.error) return '<span class="bad">' + esc(r.error) + '</span>';
  if (!r.ranges.length) return 'Leave blank to transcribe the whole call' + (d ? ' (' + impClock(d) + ')' : '') +
    '. Use minutes:seconds, e.g. <b>0:00-1:00, 2:00-4:00</b>.';
  var total = 0, labels = r.ranges.map(function (x) {
    var e = d ? Math.min(d, x.end) : x.end;
    total += e - x.start;
    return impClock(x.start) + "\u2013" + (e === Infinity ? "end" : impClock(e));
  });
  var pasted = imp.transcript.trim() && !(imp.audioJob && imp.transcript.trim() === imp.audioJob.transcript);
  return '<span class="ok">' + TCIcon.check + '<span>Only ' + esc(impJoinList(labels)) +
      (isFinite(total) ? ' \u2014 ' + impClock(total) + (d ? ' of ' + impClock(d) : '') : '') + ' will be transcribed. The rest is skipped.</span></span>' +
    (pasted ? '<span class="warn">Times are used when the AI transcribes. Clear the transcript box to use them.</span>' : '');
}

/* New times = a new transcription. Ask before throwing away finished work. */
function impRangesChanged() {
  var job = imp.audioJob;
  if (!job || (job.rangesKey || "") === impRangesKey()) return;
  var started = !!(job.pieces && job.pieces.some(function (p) { return p.text !== null; }));
  var boxIsJob = imp.transcript.trim() === job.transcript || (started && !job.transcriptDone);
  if (started && boxIsJob) {
    if (!confirm("Changing the times starts the transcription over, and the transcript in the box will be cleared. Continue?")) {
      imp.ranges = job.rangesText || ""; render(); return;
    }
    imp.transcript = ""; imp.txDone = false;
  }
  imp.audioJob = null;
  render();
}

/* Sample slices for phase 1: the whole call, or only the chosen times. */
function impRangeSlices(job, mono, rate) {
  var dur = mono.length / rate;
  job.rangeList = [];
  if (!job.ranges || !job.ranges.length) return impQuietSlices(mono, rate, IMP_PIECE_SECONDS);
  var out = [];
  job.ranges.forEach(function (r) {
    var a = Math.max(0, r.start), b = Math.min(dur, r.end);
    if (b - a < 0.5) return;
    var ri = job.rangeList.length;
    job.rangeList.push({ start: a, end: b });
    var s0 = Math.round(a * rate), s1 = Math.min(mono.length, Math.round(b * rate));
    impQuietSlices(mono.subarray(s0, s1), rate, IMP_PIECE_SECONDS).forEach(function (sl) { out.push([sl[0] + s0, sl[1] + s0, ri]); });
  });
  if (!out.length) throw impFail("Those times are past the end of the call",
    "This recording is only " + impClock(dur) + " long. Change the times and try again.");
  return out;
}

function impRangeLabel(job, ri) {
  var list = job && job.rangeList;
  if (!list || !list.length || !list[ri || 0]) return "";
  var r = list[ri || 0];
  return (list.length > 1 ? "Part " + ((ri || 0) + 1) + " of " + list.length + " \u00b7 " : "") + impClock(r.start) + "\u2013" + impClock(r.end);
}

/* Call length for the summary under the times box (metadata only). */
function impReadDuration(session, file, url) {
  try {
    var a = new Audio();
    a.preload = "metadata";
    a.onloadedmetadata = function () {
      if (imp !== session || session.audio !== file || !isFinite(a.duration) || !a.duration) return;
      session.duration = a.duration;
      var r = el("imp-rsum");
      if (r) r.innerHTML = impRangesSummaryHtml();
    };
    a.src = url;
  } catch (e) { /* the summary just won't show the length */ }
}

/* Decoded mono audio (kept only during phase 1, for splitting slow pieces). */
function impDecodeMono(file) {
  var Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Off) return Promise.reject(impFail("Browser not supported", "This browser can\u2019t read audio files. Use a current Chrome, Edge or Safari."));
  return file.arrayBuffer().then(function (buf) {
    var ctx = new Off(1, 1, IMP_DECODE_RATE);
    return new Promise(function (res, rej) { var p = ctx.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); });
  }).then(function (audio) {
    if (audio.duration > IMP_MAX_MINUTES * 60) throw impFail("Recording too long", "This call is " + Math.round(audio.duration / 60) + " minutes. The limit is " + IMP_MAX_MINUTES + " minutes \u2014 split it into two calls.");
    if (audio.duration < 1) throw impFail("Recording is empty", "The audio file has no sound in it.");
    var n = audio.length, ch = audio.numberOfChannels, mono = new Float32Array(n);
    for (var c = 0; c < ch; c++) { var d = audio.getChannelData(c); for (var i = 0; i < n; i++) mono[i] += d[i] / ch; }
    return { mono: mono, rate: audio.sampleRate || IMP_DECODE_RATE };
  }, function (e) {
    if (e && e.ui) throw e;
    throw impFail("Couldn\u2019t read the recording", "\u201c" + file.name + "\u201d couldn\u2019t be decoded. Make sure it\u2019s a working MP3, WAV or M4A file.");
  });
}

/* One small audio file per slice: Opus when the browser has it, else WAV. */
async function impMakePieces(mono, rate, slices) {
  var out = [];
  for (var k = 0; k < slices.length; k++) {
    var s0 = slices[k][0], s1 = slices[k][1], samples = mono.subarray(s0, s1), blobs;
    try { blobs = await impOpusParts(samples, rate); } catch (e) { blobs = impWavParts(samples, rate); }
    out.push({ s0: s0, s1: s1, start: s0 / rate, end: s1 / rate, range: slices[k][2] || 0, blob: blobs[0], extra: blobs.slice(1), file: null, text: null, busy: false });
  }
  return out;
}

function impIsTimeout(e) { return !!(e && (e.timedOut || (e.ui && /timed out/i.test(e.ui.title)))); }
function impWait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function impTranscribeAll(job, stale) {
  function status() {
    var done = job.pieces.filter(function (p) { return p.text !== null; }).length;
    var rl = (job.rangeList || []).length;
    impTxStatus("Step 1 of 2 \u2014 transcribing" + (rl ? " the " + rl + " time range" + (rl === 1 ? "" : "s") + " you chose" : "") +
                ": " + done + " of " + job.pieces.length + " pieces done");
  }
  status();
  var halted = false;
  if (!job.parallel) job.parallel = IMP_PIECE_PARALLEL;
  async function worker(slot) {
    for (;;) {
      if (stale()) throw impFail("cancelled");
      if (halted || slot >= job.parallel) return;          /* after a rate limit, only one at a time */
      var p = null;
      for (var i = 0; i < job.pieces.length; i++) if (job.pieces[i].text === null && !job.pieces[i].busy) { p = job.pieces[i]; break; }
      if (!p) return;
      p.busy = true;
      try { await impTxOne(job, p, function () { return stale() || halted; }); }
      catch (e) { halted = true; throw e; }
      finally { p.busy = false; }
      impLiveTranscript(job); status();
    }
  }
  var pool = [];
  for (var k = 0; k < IMP_PIECE_PARALLEL; k++) pool.push(worker(k));
  await Promise.all(pool);
}

/* Transcribe one piece: retry when busy/slow, split in half if it keeps timing out. */
async function impTxOne(job, p, stale) {
  var limits = 0;
  for (var attempt = 0; ; attempt++) {
    try {
      if (!p.file) p.file = (await impPost("/upload", p.blob, p.blob.type || "audio/wav", IMP_UPLOAD_MS)).file;
      var idx = job.pieces.indexOf(p);
      var r = await impPost("/transcribe", JSON.stringify({ file: p.file, part: idx + 1, parts: job.pieces.length, model: job.model, allowFallback: job.allowFallback, keepOnTransient: true }),
                            "application/json", IMP_REQ_MS);
      impTrackModel(r.model);
      p.file = null;                                  /* the server deletes it after a success */
      var extraText = [];
      for (var x = 0; x < p.extra.length; x++) {      /* only if a piece needed >1 file (WAV fallback) */
        var f = (await impPost("/upload", p.extra[x], p.extra[x].type || "audio/wav", IMP_UPLOAD_MS)).file;
        extraText.push((await impPost("/transcribe", JSON.stringify({ file: f, part: idx + 1, parts: job.pieces.length, model: job.model, allowFallback: job.allowFallback }), "application/json", IMP_REQ_MS)).text || "");
      }
      p.text = [r.text || ""].concat(extraText).join(" ").trim();
      return;
    } catch (e) {
      if (stale()) throw impFail("cancelled");
      if (e && e.code === "audio_expired") { p.file = null; continue; }
      if (e && e.rateLimited && limits < 6) {
        limits++; attempt--; job.parallel = 1;
        await impWaitRate(e.retryAfterMs || 30000, "transcribing");
        continue;
      }
      if (!e || !e.retryable) throw e;
      var len = p.end - p.start;
      if (impIsTimeout(e) && attempt >= 1 && job.mono && len >= IMP_MIN_PIECE_SECONDS * 2) {
        if (p.file) impCleanup([p.file]);
        var mid = p.s0 + Math.floor((p.s1 - p.s0) / 2);
        var halves = await impMakePieces(job.mono, job.rate, [[p.s0, mid], [mid, p.s1]]);
        halves.forEach(function (h) { h.range = p.range; });
        job.pieces.splice.apply(job.pieces, [job.pieces.indexOf(p), 1].concat(halves));
        return;                                       /* the workers pick the halves up */
      }
      if (attempt >= IMP_RETRY_WAIT.length) throw e;
      impTxStatus("Google is slow or busy \u2014 retrying a piece (" + (attempt + 1) + " of " + IMP_RETRY_WAIT.length + ")\u2026");
      await impWait(IMP_RETRY_WAIT[attempt]);
    }
  }
}

/* Group consecutive pieces into ~3-minute sections for speaker separation. */
function impMakeUnits(pieces) {
  var units = [], cur = null;
  pieces.forEach(function (p, i) {
    if (!cur || (p.range || 0) !== cur.range || (p.end - cur.start) > IMP_UNIT_SECONDS + 1) { cur = { pieces: [], start: p.start, range: p.range || 0, files: null, turns: null }; units.push(cur); }
    cur.pieces.push(i);
  });
  return units;
}

async function impSeparateAll(job, stale) {
  for (var ui = 0; ui < job.units.length; ui++) {
    var u = job.units[ui];
    if (u.turns) continue;
    impTxStatus("Step 2 of 2 \u2014 separating speakers: section " + (ui + 1) + " of " + job.units.length);
    var text = u.pieces.map(function (i) { return job.pieces[i].text; }).filter(Boolean).join(" ").trim();
    if (!text) { u.turns = []; continue; }
    var prev = null;
    for (var b = ui - 1; b >= 0 && !prev; b--) if (job.units[b].turns && job.units[b].turns.length) prev = job.units[b];
    var context = prev ? prev.turns.slice(-6).map(function (t) { return t.speaker + ": " + t.text; }).join("\n").slice(-3000) : (job.contextSeed || "");
    var res = await impSepOne(job, u, text, context, stale);
    if (res === "split") { ui--; continue; }          /* redo this position with the smaller sections */
  }
}

async function impSepOne(job, u, text, context, stale) {
  var limits = 0;
  for (var attempt = 0; ; attempt++) {
    try {
      if (!u.files) {
        u.files = [];
        for (var k = 0; k < u.pieces.length; k++) {
          var p = job.pieces[u.pieces[k]], blobs = [p.blob].concat(p.extra);
          for (var j = 0; j < blobs.length; j++) u.files.push((await impPost("/upload", blobs[j], blobs[j].type || "audio/wav", IMP_UPLOAD_MS)).file);
        }
      }
      var r = await impPost("/analyze", JSON.stringify({ files: u.files, transcript: text, context: context, model: job.model, allowFallback: job.allowFallback, keepOnTransient: true }),
                            "application/json", IMP_REQ_MS);
      impTrackModel(r.model);
      u.files = null;                                 /* deleted by the server after a success */
      var turns = normalizeTurns(r.turns);
      if (!turns.length) throw impFail("No usable speaker turns", "The AI didn\u2019t return Agent/Client lines for this section.");
      u.turns = turns;
      if (window.TCClientVoice) TCClientVoice.suggestion(imp, r.suggestedClientVoice);
      return "ok";
    } catch (e) {
      if (stale()) throw impFail("cancelled");
      if (e && e.code === "audio_expired") { u.files = null; continue; }
      if (e && e.rateLimited && limits < 6) {
        limits++; attempt--;
        await impWaitRate(e.retryAfterMs || 30000, "separating speakers");
        continue;
      }
      if (!e || !e.retryable) throw e;
      if (impIsTimeout(e) && attempt >= 1 && u.pieces.length > 1) {
        if (u.files) impCleanup(u.files);
        var at = job.units.indexOf(u);
        var singles = u.pieces.map(function (i) { return { pieces: [i], start: job.pieces[i].start, range: job.pieces[i].range || 0, files: null, turns: null }; });
        job.units.splice.apply(job.units, [at, 1].concat(singles));
        return "split";
      }
      if (attempt >= IMP_RETRY_WAIT.length) throw e;
      impTxStatus("Google is slow or busy \u2014 retrying section (" + (attempt + 1) + " of " + IMP_RETRY_WAIT.length + ")\u2026");
      await impWait(IMP_RETRY_WAIT[attempt]);
    }
  }
}


/* ---------------------------------------------------------------------
   Partial results, "save and finish later" (v9).

   - When speaker separation stops partway, the finished sections can be
     reviewed right away (Review what's separated so far). The rest of the
     transcript is shown under them as "Not separated yet", so nothing is
     hidden or lost.
   - Continue separating (from the review screen) adds the new turns at the
     end and keeps every edit already made.
   - Save as draft & finish later saves the separated part as an ordinary
     DRAFT scenario (existing format, existing save) and keeps the
     unseparated text with that draft (Store.saveImportDraft). Later,
     Training Content -> Finish import: choose the same recording again and
     only the missing sections are separated and added to the end of it.
     (The recording itself is never stored online.)
   --------------------------------------------------------------------- */

/* Turns for the finished sections from `from` onward (stops at the first
   unfinished one), and the index it stopped at. */
function impUnitTurns(job, from) {
  var out = [], k = from;
  for (; k < job.units.length && job.units[k].turns; k++) {
    job.units[k].turns.forEach(function (t) {
      out.push({ id: uid("tn_"), speaker: t.speaker, text: t.text, deliveryStyle: t.deliveryStyle || '', section: k + 1, startSeconds: job.units[k].start, endSeconds: impUnitEnd(job, job.units[k]),
                 rangeLabel: impRangeLabel(job, job.units[k].range) });
    });
  }
  return { turns: out, upto: k };
}

function impUnitEnd(job, u) { var p = job.pieces[u.pieces[u.pieces.length - 1]]; return p ? p.end : u.start; }
function impUnitText(job, u) { return u.pieces.map(function (i) { return job.pieces[i].text; }).filter(Boolean).join(" ").trim(); }

function impPartialInfo(job) {
  var rest = job.units.slice(job.unitsShown || 0);
  if (!rest.length) return null;
  return {
    left: rest.length,
    from: rest[0].start,
    to: impUnitEnd(job, rest[rest.length - 1]),
    text: rest.map(function (u) { return impUnitText(job, u); }).filter(Boolean).join(" ")
  };
}

/* From the error box: open the review screen with what's finished. */
function impOpenPartial() {
  var job = imp.audioJob;
  if (!job || !job.units) return;
  var r = impUnitTurns(job, 0);
  imp.turns = r.turns; job.unitsShown = r.upto;
  imp.partial = impPartialInfo(job);
  imp.fromAi = true; imp.err = ""; imp.reviewErr = ""; imp.view = "review";
  render(); window.scrollTo(0, 0);
}

function impPartialBannerHtml() {
  var p = imp.partial;
  if (!p) return "";
  var canContinue = !!(imp.audioJob && imp.audio && !imp.finish);
  return '<div class="imp-partial">' +
    '<div class="grow"><b>Separated up to ' + impClock(p.from) + '</b> \u2014 ' + p.left + ' section' + (p.left === 1 ? "" : "s") +
      ' (' + impClock(p.from) + '\u2013' + impClock(p.to) + ') aren\u2019t separated yet. They\u2019re shown at the bottom, untouched.' +
      '<div class="imp-txstatus" id="imp-txstatus" aria-live="polite">' + esc(imp.txBusy ? imp.txStatus : "") + '</div></div>' +
    '<div class="imp-partial-acts">' +
      (canContinue ? '<button class="btn blueline sm" id="imp-continue"' + (imp.txBusy ? " disabled" : "") + '>Continue separating</button>' : '') +
      '<button class="btn sm" id="imp-savelater"' + (imp.txBusy ? " disabled" : "") + '>Save as draft &amp; finish later</button>' +
    '</div></div>' +
    (imp.reviewErr ? '<div class="blocker"><b>' + esc(imp.reviewErr.title) + '</b><div>' + esc(imp.reviewErr.text) + '</div></div>' : '');
}

function impPartialRestHtml() {
  var p = imp.partial;
  if (!p) return "";
  return '<div class="imp-rest"><div class="imp-rest-h">Not separated yet \u00b7 ' + impClock(p.from) + '\u2013' + impClock(p.to) + '</div>' +
    '<div class="imp-tx">' + esc(p.text || "(no words in this part)") + '</div></div>';
}

function bindPartial() {
  if (el("imp-continue")) el("imp-continue").onclick = function () { imp.reviewErr = ""; impAudioImport(false); };
  if (el("imp-savelater")) el("imp-savelater").onclick = impSavePartialDraft;
}

/* Save the separated part as a draft + keep the rest for later. */
async function impSavePartialDraft() {
  var job = imp.audioJob, conv = turnsToScenario(imp.turns, impConvOpts());
  if (conv.problems.length) { impRerender(); window.scrollTo(0, 0); return; }
  var rest = job ? job.units.slice(job.unitsShown || 0) : [];
  var btn = el("imp-savelater");
  if (btn) { btn.disabled = true; btn.textContent = "Saving\u2026"; }
  var id = Store.newScenarioId();
  try {
    await Store.saveScenario(id, {
      title: imp.title.trim() || impDefaultTitle(imp.audio || { name: "" }), category: "Full call", description: "",
      openingScript: conv.openingScript, status: "draft", clientVoice: imp.clientVoice || {enabled:true,voiceName:'Charon',voiceProfile:'male60s',model:'gemini-3.8-flash-tts'},
      settings: { allowRerecord: true, showScript: true, requireCompletion: true },
      steps: conv.steps
    });
    if (rest.length) {
      await Store.saveImportDraft(id, {
        v: 1,
        audio: { name: imp.audio ? imp.audio.name : "", size: imp.audio ? imp.audio.size : 0, lastModified: imp.audio ? imp.audio.lastModified || 0 : 0 },
        units: rest.map(function (u) { return { start: u.start, end: impUnitEnd(job, u), text: impUnitText(job, u) }; }),
        context: impContextFrom(imp.turns),
        savedAtMs: Date.now()
      });
    }
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = "Save as draft & finish later"; }
    alert("Couldn\u2019t save the draft. Check your connection and try again \u2014 nothing on this screen was lost.");
    return;
  }
  closeImport();
  tab = "content";
  reload().then(function () { editScenario(id); if (ed) { ed.importNote = rest.length
      ? "Saved as a draft. " + rest.length + " section" + (rest.length === 1 ? " is" : "s are") + " still unfinished \u2014 use Finish import in Training Content when you\u2019re ready."
      : "Saved as a draft."; render(); if (ed.clientVoice && ed.clientVoice.enabled && window.TCClientVoice) TCClientVoice.generateAll(ed); } });
}

function impContextFrom(turns) {
  return turns.slice(-6).map(function (t) { return t.speaker + ": " + t.text; }).join("\n").slice(-3000);
}

/* Add new turns to the END of an existing scenario without touching what's
   there: an Agent turn continues the last agent line (or the opening), a
   Client turn starts a new step (or continues a client line that has no
   agent reply yet). */
function impAppendTurns(sc, turns) {
  var opening = sc.openingScript || "", steps = (sc.steps || []).map(function (s) { return Object.assign({}, s); });
  var merged = [];
  turns.forEach(function (t) {
    var text = String(t.text || "").trim();
    if (!text) return;
    var last = merged[merged.length - 1];
    if (last && last.speaker === t.speaker) { last.text += " " + text; if (t.deliveryStyle) last.deliveryStyle = [last.deliveryStyle,t.deliveryStyle].filter(Boolean).join(' Then: ').slice(0,600); } else merged.push({ speaker: t.speaker, text: text, deliveryStyle: t.deliveryStyle || '' });
  });
  var added = 0;
  merged.forEach(function (t) {
    var last = steps[steps.length - 1];
    if (t.speaker === "client") {
      if (last && !String(last.script || "").trim()) { last.caption = (String(last.caption || "").trim() + " " + t.text).trim(); last.deliveryStyle = [last.deliveryStyle,t.deliveryStyle].filter(Boolean).join(' Then: ').slice(0,600); }
      else { var st = blankStep(); st.caption = t.text; st.deliveryStyle = t.deliveryStyle || ''; steps.push(st); added++; }
    } else if (!last) opening = (opening.trim() + " " + t.text).trim();
    else last.script = (String(last.script || "").trim() + " " + t.text).trim();
  });
  return { openingScript: opening, steps: steps, added: added };
}

/* ---- Training Content -> Finish import ---- */
function openImportFinish(id) {
  var sc = find(scenarios, id);
  if (!sc || !sc.importDraft) return;
  openImport();
  imp.title = sc.title || "";
  imp.finish = { id: id, draft: sc.importDraft };
  render();
}

function renderImportFinish(main) {
  var d = imp.finish.draft, a = imp.audio, units = d.units || [];
  var from = units.length ? units[0].start : 0, to = units.length ? units[units.length - 1].end : 0;
  var h = head("Finish Import", "Separate the rest of \u201c" + esc(imp.title) + "\u201d and add it to the draft.", "");
  h += '<div class="body">' +
    '<button class="back" id="imp-back">\u2190 Back to Training Content</button>' +
    impErrHtml() +
    '<div class="panel imp-narrow"><div class="pad">' + impModelHtml() +
      '<div class="imp-partial" style="margin-bottom:16px"><div class="grow"><b>' + units.length + ' section' + (units.length === 1 ? "" : "s") +
        ' left (' + impClock(from) + '\u2013' + impClock(to) + ')</b>. The transcript for them is already saved; only Agent/Client separation is left. ' +
        'The new lines are added to the end of the draft.</div></div>' +
      '<div class="field"><label>Choose the same recording again <span class="req">*</span></label>' +
        '<div class="imp-drop' + (a ? " has" : "") + '" id="imp-drop" tabindex="0" role="button" aria-label="Choose the recording">' +
          (a ? '<div class="imp-file"><span class="imp-fic">' + TCIcon.speak + '</span><span class="grow"><span class="nm">' + esc(a.name) +
               '</span><span class="sub">' + impSize(a.size) + '</span></span></div>'
             : '<div class="imp-dropmsg"><span class="imp-upic">' + TCIcon.upload + '</span><b class="imp-dt">Drop the recording here</b>' +
               '<span class="imp-browse">or click to browse</span>' +
               (d.audio && d.audio.name ? '<span class="imp-small">It was: ' + esc(d.audio.name) + (d.audio.size ? ' (' + impSize(d.audio.size) + ')' : '') + '</span>' : '') + '</div>') +
        '</div><p class="help">The recording isn\u2019t stored online, so it\u2019s needed again to hear who is speaking.</p></div>' +
      '<div class="field"><label>Not separated yet</label><div class="imp-tx imp-rest-box">' + esc(units.map(function (u) { return u.text; }).join(" ")) + '</div></div>' +
      '<div class="imp-txstatus" id="imp-txstatus" aria-live="polite">' + esc(imp.txBusy ? imp.txStatus : "") + '</div>' +
      '<button class="btn lg imp-go" id="imp-finishgo"' + (imp.txBusy ? " disabled" : "") + '>' + TCIcon.wand + 'Separate the rest &amp; add to draft</button>' +
    '</div></div></div>';
  main.innerHTML = h;
  el("imp-back").onclick = function () { if (!imp.txBusy || confirm("Stop and go back? Nothing new is added to the draft.")) { closeImport(); render(); } };
  var drop = el("imp-drop");
  drop.onclick = impPickAudio;
  drop.ondragover = function (e) { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = function () { drop.classList.remove("over"); };
  drop.ondrop = function (e) { e.preventDefault(); var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) impSetAudio(f); };
  bindImpModels();
  el("imp-finishgo").onclick = impFinishDraft;
}

async function impFinishDraft() {
  if (imp.txBusy) return;
  var fin = imp.finish, d = fin.draft, a = imp.audio;
  if (!a) { imp.err = { title: "Choose the recording first", text: "Pick the same call recording you imported before." }; render(); return; }
  if (d.audio && d.audio.name && (a.name !== d.audio.name || (d.audio.size && a.size !== d.audio.size)) &&
      !confirm("This doesn\u2019t look like the same recording (" + d.audio.name + "). Use it anyway?")) return;
  var session = imp, run = ++imp.run;
  function stale() { return imp !== session || session.run !== run; }
  session.txBusy = true; session.err = ""; session.txStatus = "Preparing the recording\u2026"; render();
  var job = null, failure = null;
  try {
    var dec = await impDecodeMono(a);
    var units = d.units || [];
    var slices = units.map(function (u) {
      var s0 = Math.max(0, Math.min(dec.mono.length - 1, Math.round(u.start * dec.rate)));
      return [s0, Math.max(s0 + 1, Math.min(dec.mono.length, Math.round(u.end * dec.rate)))];
    });
    job = { pieces: await impMakePieces(dec.mono, dec.rate, slices), transcriptDone: true, contextSeed: d.context || "", parallel: 1, model: session.model, allowFallback: session.allowFallback };
    job.pieces.forEach(function (p, i) { p.text = units[i].text || ""; p.start = units[i].start; p.end = units[i].end; });
    job.units = units.map(function (u, i) { return { pieces: [i], start: u.start, files: null, turns: null }; });
    if (stale()) return;
    try { await impSeparateAll(job, stale); } catch (e) { failure = e; }
    if (stale()) return;
    var r = impUnitTurns(job, 0);
    if (!r.turns.length) throw failure || impFail("No usable speaker turns", "Try again.");
    var sc = await Store.getScenario(fin.id);
    if (!sc) throw impFail("Draft not found", "The draft may have been deleted.");
    var app = impAppendTurns(sc, r.turns);
    await Store.saveScenario(fin.id, Object.assign({}, sc, { openingScript: app.openingScript, steps: app.steps, status: "draft" }));
    var left = units.slice(r.upto);
    await Store.saveImportDraft(fin.id, left.length ? Object.assign({}, d, { units: left, context: impContextFrom(r.turns), savedAtMs: Date.now() }) : null);
    closeImport(); tab = "content";
    var note = "Added " + r.turns.length + " separated line" + (r.turns.length === 1 ? "" : "s") + " to the end of this draft." +
      (left.length ? " " + left.length + " section" + (left.length === 1 ? " is" : "s are") + " still unfinished (" +
        (failure && failure.ui ? failure.ui.title : "stopped") + ") \u2014 use Finish import again later." : " The import is complete.");
    await reload();
    editScenario(fin.id);
    if (ed) { ed.importNote = note; render(); if (ed.clientVoice && ed.clientVoice.enabled && window.TCClientVoice) TCClientVoice.generateAll(ed); }
  } catch (e) {
    if (stale()) return;
    session.txBusy = false; session.txStatus = "";
    session.err = (e && e.ui) || { title: "Couldn\u2019t finish the import", text: "Nothing was changed in the draft. Try again." };
    render(); window.scrollTo(0, 0);
  }
}

/* Countdown while Google's per-minute limit resets. */
async function impWaitRate(ms, what) {
  var end = Date.now() + ms;
  while (Date.now() < end) {
    impTxStatus("Google\u2019s per-minute limit reached \u2014 waiting " + Math.ceil((end - Date.now()) / 1000) + " s, then continuing " + what + "\u2026");
    await impWait(Math.min(1000, end - Date.now()));
  }
}

/* After a failed attempt, ask the server to delete any audio it already
   received. Best effort: Google also deletes it automatically after 48 h. */
function impCleanup(names) {
  if (!names || !names.length) return;
  impPost("/analyze", JSON.stringify({ cleanup: true, files: names.slice() }), "application/json", 15000)
    .catch(function () {});
}

/* Server call with the manager's Firebase ID token, a timeout, and an error
   the manager can act on. The server never sees the API key from here and
   the browser never sees it at all. */
function impPost(path, body, type, ms) {
  return Store.getIdToken().then(function (token) {
    if (!token) throw impFail("Please sign in again", "Your session ended. Reload the page and sign in.");
    var ac = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ac) ac.abort(); }, ms);
    return fetch(IMP_API + path, {
      method: "POST",
      headers: { "Content-Type": type, "Authorization": "Bearer " + token },
      body: body,
      signal: ac ? ac.signal : undefined
    }).then(function (res) {
      clearTimeout(timer);
      return res.text().then(function (txt) {
        var data = null;
        try { data = JSON.parse(txt); } catch (x) { data = null; }
        if (res.ok && data && data.ok) return data;
        var err = impHttpError(res.status, data);
        /* Google temporarily unavailable (server says so), or Netlify cut the
           request off before the function could answer. */
        err.retryable = !!(data && data.retryable) || (!data && (res.status === 502 || res.status === 504));
        err.timedOut = res.status === 504 || (data && data.code === "ai_timeout");
        err.code = data && data.code;
        err.rateLimited = res.status === 429 || (data && data.code === "ai_rate_limit");
        err.retryAfterMs = data && typeof data.retryAfterMs === "number" ? data.retryAfterMs : 0;
        throw err;
      });
    }, function (err) {
      clearTimeout(timer);
      if (err && err.name === "AbortError") {
        var te = impFail("The analysis timed out", "The server didn\u2019t answer in time. Click Analyze Call to try again. " +
          "If a very long call keeps timing out, split the recording and transcript into two calls.");
        te.retryable = true; te.timedOut = true;
        throw te;
      }
      throw impFail("Network problem", "Couldn\u2019t reach the server. Check your internet connection and try again.");
    });
  });
}

function impHttpError(status, data) {
  var msg = data && typeof data.message === "string" ? data.message : "";
  var code = data && data.code;
  if (status === 404 && !data) return impFail("Call analysis isn\u2019t installed",
    "The server functions weren\u2019t found. Deploy the netlify/functions folder with the site (see STEP2-SETUP.md).");
  if (status === 401) return impFail("Please sign in again", msg || "Your session ended. Reload the page and sign in.");
  if (status === 403) return impFail("Not allowed", msg || "Only managers can import calls.");
  if (status === 413) return impFail("Too large", msg || "The audio or transcript is too large. Split the call into two.");
  if (status === 415) return impFail("Unsupported audio", msg || "Use an MP3, WAV or M4A recording.");
  if (code === "ai_rate_limit") return impFail("Google\u2019s per-minute limit reached",
    (msg || "Your Google API key reached its requests-per-minute limit.") + " If this keeps happening, turn on billing (paid tier) for the Google project behind the key \u2014 the free tier allows only a few requests per minute.");
  if (code === "ai_busy") return impFail("Google\u2019s AI is busy right now",
    msg + " Your recording, name and transcript are still here \u2014 wait a minute and try again.");
  if (status === 504 || code === "ai_timeout") return impFail("A request timed out", msg ||
    "Netlify stopped the request before the AI finished. Click the button again \u2014 finished parts are kept.");
  if (code === "ai_malformed") return impFail("The AI\u2019s answer couldn\u2019t be used", msg);
  if (status === 429) return impFail("AI is busy", msg || "Wait a minute and try again.");
  if (code === "config") return impFail("AI setup problem", msg);
  if (status >= 500 || !data) return impFail("AI service problem", msg || "The analysis failed on the server (" + status + "). Try again.");
  return impFail("Couldn\u2019t analyze the call", msg || "Request failed (" + status + ").");
}

/* ---------------------------------------------------------------------
   Audio preparation.

   Gemini bills and processes audio by LENGTH (about 32 tokens a second),
   not by file size, so compressing doesn't change what the AI has to
   listen to. It does mean far fewer, faster uploads: a 28-minute call is
   ~27 MB (7 parts) as raw 8 kHz WAV, but ~3.4 MB (1 part) as Opus.

     1. Decode the recording in the browser, mixed to mono at 16 kHz.
     2. If the browser has the built-in Opus encoder (WebCodecs; current
        Chrome, Edge and Safari), compress to Opus 16 kbps in an Ogg file,
        a format Gemini accepts. Opus at this rate is clear speech.
     3. Otherwise, or if anything about that fails, fall back to the
        previous method: 8 kHz 16-bit WAV parts. Nothing else changes.
   Each part stays under Netlify's ~4.5 MB request limit.
   --------------------------------------------------------------------- */
var IMP_DECODE_RATE = 16000;
var IMP_OPUS_BPS = 16000;

function impPrepareAudio(file, maxSeconds) {
  var Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Off) return Promise.reject(impFail("Browser not supported", "This browser can\u2019t read audio files. Use a current Chrome, Edge or Safari."));
  return file.arrayBuffer().then(function (buf) {
    var ctx = new Off(1, 1, IMP_DECODE_RATE);
    return new Promise(function (res, rej) {
      var p = ctx.decodeAudioData(buf, res, rej);
      if (p && p.then) p.then(res, rej);
    });
  }).then(function (audio) {
    if (audio.duration > IMP_MAX_MINUTES * 60) {
      throw impFail("Recording too long", "This call is " + Math.round(audio.duration / 60) +
        " minutes. The limit is " + IMP_MAX_MINUTES + " minutes \u2014 split it into two calls.");
    }
    if (audio.duration < 1) throw impFail("Recording is empty", "The audio file has no sound in it.");
    var n = audio.length, ch = audio.numberOfChannels, rate = audio.sampleRate || IMP_DECODE_RATE;
    var mono = new Float32Array(n);
    for (var c = 0; c < ch; c++) {
      var d = audio.getChannelData(c);
      for (var i = 0; i < n; i++) mono[i] += d[i] / ch;
    }
    if (maxSeconds === 180) {
      var slices = impQuietSlices(mono, rate, maxSeconds), parts = [];
      return slices.reduce(function(chain, bounds) {
        return chain.then(function() {
          var samples = mono.subarray(bounds[0], bounds[1]);
          return impOpusParts(samples, rate).catch(function() { return impWavParts(samples, rate); }).then(function(blobs) {
            var offset = bounds[0] / rate;
            blobs.forEach(function(b) { b.startSeconds = offset; parts.push(b); });
          });
        });
      }, Promise.resolve()).then(function() { return parts; });
    }
    return impOpusParts(mono, rate, maxSeconds).catch(function () {
      return impWavParts(mono, rate, maxSeconds); /* no Opus encoder here: previous method */
    });
  }, function (e) {
    if (e && e.ui) throw e;
    throw impFail("Couldn\u2019t read the recording",
      "\u201c" + file.name + "\u201d couldn\u2019t be decoded. Make sure it\u2019s a working MP3, WAV or M4A file.");
  });
}

/* Prefer a quiet 200 ms interval in the last eight seconds of each
   section. Every sample belongs to exactly one section. */
function impQuietSlices(mono, rate, seconds) {
  var slices = [], start = 0, max = Math.floor(seconds * rate), windowSize = Math.max(1, Math.floor(rate * 0.2));
  while (start < mono.length) {
    var end = Math.min(mono.length, start + max);
    if (end < mono.length) {
      var best = Infinity, cut = end;
      for (var p = Math.max(start + max / 2, end - 8 * rate); p + windowSize <= end; p += windowSize) {
        var energy = 0;
        for (var j = p; j < p + windowSize; j++) energy += mono[j] * mono[j];
        energy /= windowSize;
        if (energy < best) { best = energy; cut = p + Math.floor(windowSize / 2); }
      }
      if (best < 0.0004) end = cut;
    }
    slices.push([start, end]); start = end;
  }
  return slices;
}

/* Previous method: 8 kHz mono 16-bit WAV parts. */
function impWavParts(mono, rate, maxSeconds) {
  var step = Math.max(1, Math.round(rate / IMP_RATE)), outRate = Math.round(rate / step);
  var total = Math.floor(mono.length / step);
  var perSeg = Math.floor((IMP_SEG_BYTES - 44) / 2), segs = [];
  if (maxSeconds) perSeg = Math.min(perSeg, maxSeconds * outRate);
  for (var s = 0; s < total; s += perSeg) {
    var len = Math.min(perSeg, total - s), pcm = new Int16Array(len);
    for (var i = 0; i < len; i++) {
      var v = 0;
      for (var k = 0; k < step; k++) v += mono[(s + i) * step + k];
      v = v / step;
      pcm[i] = v >= 1 ? 32767 : v <= -1 ? -32768 : Math.round(v * 32767);
    }
    segs.push(impWav(pcm, outRate));
  }
  return segs;
}

/* Opus 16 kbps in Ogg, split into parts by duration. Rejects (so the
   caller falls back to WAV) if the browser can't do it. */
function impOpusParts(mono, rate, maxSeconds) {
  if (!window.AudioEncoder || !window.AudioData) return Promise.reject(new Error("no-webcodecs"));
  var cfg = { codec: "opus", sampleRate: rate, numberOfChannels: 1, bitrate: IMP_OPUS_BPS };
  return AudioEncoder.isConfigSupported(cfg).then(function (r) {
    if (!r || !r.supported) throw new Error("opus-unsupported");
    /* 90% of the part limit, as seconds of audio at this bitrate. */
    var perSeg = Math.floor(IMP_SEG_BYTES * 0.9 / (IMP_OPUS_BPS / 8)) * rate;
    if (maxSeconds) perSeg = Math.min(perSeg, maxSeconds * rate);
    var starts = [];
    for (var s = 0; s < mono.length; s += perSeg) starts.push(s);
    var parts = [];
    return starts.reduce(function (p, s0) {
      return p.then(function () {
        return impEncodeOpus(mono.subarray(s0, Math.min(mono.length, s0 + perSeg)), rate, cfg).then(function (b) {
          if (b.size > IMP_SEG_BYTES) throw new Error("opus-part-too-big");
          parts.push(b);
        });
      });
    }, Promise.resolve()).then(function () { return parts; });
  });
}

function impEncodeOpus(pcm, rate, cfg) {
  return new Promise(function (resolve, reject) {
    var packets = [], head = null, failed = null;
    var enc = new AudioEncoder({
      output: function (chunk, meta) {
        var d = new Uint8Array(chunk.byteLength);
        chunk.copyTo(d);
        packets.push({ data: d, us: chunk.duration || 20000 });
        var desc = meta && meta.decoderConfig && meta.decoderConfig.description;
        if (desc && !head) head = new Uint8Array(desc.buffer ? desc.buffer.slice(desc.byteOffset || 0, (desc.byteOffset || 0) + desc.byteLength) : desc);
      },
      error: function (e) { failed = e; }
    });
    enc.configure(cfg);
    var i = 0, block = rate;                      /* feed one second at a time */
    function feed() {
      if (failed) { try { enc.close(); } catch (x) {} return reject(failed); }
      var stop = Math.min(pcm.length, i + block * 20);
      for (; i < stop; i += block) {
        var frames = Math.min(block, pcm.length - i);
        var data = new AudioData({ format: "f32", sampleRate: rate, numberOfFrames: frames, numberOfChannels: 1,
                                   timestamp: Math.round(i * 1e6 / rate), data: pcm.slice(i, i + frames) });
        enc.encode(data);
        data.close();
      }
      if (i < pcm.length) return setTimeout(feed, 0);
      enc.flush().then(function () {
        try { enc.close(); } catch (x) {}
        if (failed || !packets.length) return reject(failed || new Error("opus-empty"));
        resolve(impOgg(packets, head, rate));
      }, reject);
    }
    feed();
  });
}

/* ---- minimal Ogg Opus container (RFC 7845) ---- */
var IMP_CRC = (function () {
  var t = new Uint32Array(256);
  for (var i = 0; i < 256; i++) {
    var r = i << 24;
    for (var k = 0; k < 8; k++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
    t[i] = r >>> 0;
  }
  return t;
})();

function impOgg(packets, head, rate) {
  var serial = (Math.random() * 0xffffffff) >>> 0, seq = 0, pages = [];
  var ascii = function (s) { var a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };

  /* OpusHead from the encoder if it gave one, otherwise build it. */
  if (!head || head.length < 19 || String.fromCharCode.apply(null, head.subarray(0, 8)) !== "OpusHead") {
    head = new Uint8Array(19);
    head.set(ascii("OpusHead"), 0);
    var hv = new DataView(head.buffer);
    hv.setUint8(8, 1); hv.setUint8(9, 1); hv.setUint16(10, 312, true);
    hv.setUint32(12, rate, true); hv.setInt16(16, 0, true); hv.setUint8(18, 0);
  }
  var preskip = new DataView(head.buffer, head.byteOffset).getUint16(10, true);
  var vendor = ascii("Dialed1n call import");
  var tags = new Uint8Array(8 + 4 + vendor.length + 4);
  tags.set(ascii("OpusTags"), 0);
  new DataView(tags.buffer).setUint32(8, vendor.length, true);
  tags.set(vendor, 12);

  function page(type, granule, list) {
    var lace = [], size = 0;
    list.forEach(function (p) { var n = p.length; while (n >= 255) { lace.push(255); n -= 255; } lace.push(n); size += p.length; });
    var out = new Uint8Array(27 + lace.length + size), v = new DataView(out.buffer);
    out.set(ascii("OggS"), 0); v.setUint8(4, 0); v.setUint8(5, type);
    v.setUint32(6, granule % 4294967296, true); v.setUint32(10, Math.floor(granule / 4294967296), true);
    v.setUint32(14, serial, true); v.setUint32(18, seq++, true); v.setUint32(22, 0, true);
    v.setUint8(26, lace.length); out.set(lace, 27);
    var o = 27 + lace.length;
    list.forEach(function (p) { out.set(p, o); o += p.length; });
    var crc = 0;
    for (var i = 0; i < out.length; i++) crc = ((crc << 8) ^ IMP_CRC[((crc >>> 24) ^ out[i]) & 0xff]) >>> 0;
    v.setUint32(22, crc, true);
    pages.push(out);
  }

  page(0x02, 0, [head]);
  page(0x00, 0, [tags]);
  var granule = preskip, batch = [], laces = 0;
  packets.forEach(function (p, idx) {
    var need = Math.floor(p.data.length / 255) + 1;
    if (batch.length && (laces + need > 255 || batch.length >= 50)) { page(0x00, granule, batch); batch = []; laces = 0; }
    batch.push(p.data); laces += need;
    granule += Math.round(p.us * 48000 / 1e6);
  });
  page(0x04, granule, batch);
  return new Blob(pages, { type: "audio/ogg" });
}

function impWav(pcm, rate) {
  var b = new ArrayBuffer(44), v = new DataView(b), bytes = pcm.length * 2;
  function str(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
  str(0, "RIFF"); v.setUint32(4, 36 + bytes, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, bytes, true);
  return new Blob([b, pcm.buffer], { type: "audio/wav" });
}

/* Second line of defence after the server: whatever comes back, only
   {speaker: "agent"|"client", text: non-empty string} survives. Anything
   else (unknown speaker, empty line, missing field, wrong type) is dropped.
   Back-to-back blocks from the same speaker are left for turnsToScenario()
   to merge, as before. */
function normalizeTurns(list) {
  if (!Array.isArray(list)) return [];
  var out = [];
  list.forEach(function (t) {
    if (!t || typeof t !== "object") return;
    var sp = String(t.speaker || "").trim().toLowerCase();
    if (sp === "customer" || sp === "caller") sp = "client";
    if (sp !== "agent" && sp !== "client") return;
    if (typeof t.text !== "string") return;
    var text = t.text.trim();
    if (!text) return;
    var clean = { speaker: sp, text: text.slice(0, 20000) };
    if (typeof t.deliveryStyle === 'string') clean.deliveryStyle = t.deliveryStyle.trim().slice(0,600);
    out.push(clean);
  });
  return out.slice(0, 2000);
}

/* --------------------------------------------------------------------- */
/* step 3 — review                                                        */
/* --------------------------------------------------------------------- */

function renderImportReview(main) {
  var conv = turnsToScenario(imp.turns, impConvOpts());
  if (imp.partial) conv.notes = conv.notes.filter(function (n) { return !/ends on a Client line/.test(n); });   /* the rest isn't separated yet */
  var n = imp.turns.length;

  var h = head("Review Call",
    (imp.fromAi ? "AI separated this call into " + n + " speaker turn" + (n === 1 ? "" : "s") + ". "
                : n + " speaker turn" + (n === 1 ? "" : "s") + ". ") +
    "Fix any wrong or missing words, then create a training scenario or give the agent feedback.",
    '<button class="btn blueline lg" id="imp-fb-top">' + TCIcon.edit + 'Give Feedback' + impFbCountHtml() + '</button>' +
    '<button class="btn lg" id="imp-create-top">Create Training Scenario' + TCIcon.arrowR + '</button>');

  h += '<div class="body">' +
    '<button class="back" id="imp-back">\u2190 Back to import</button>' +
    impPartialBannerHtml() +

    impModelReportHtml() +
    (window.TCClientVoice ? TCClientVoice.importHtml(imp) : '') +
    '<div class="imp-review-tools"><button class="btn blueline sm" id="imp-swapall">Swap all Agent / Client labels</button><button class="btn blueline sm" id="imp-copy">Copy labeled transcript</button><span id="imp-copy-status" aria-live="polite"></span></div>' +
    '<div class="imp-banner"><b>Becomes an introduction + ' + conv.steps.length + ' exchange' +
      (conv.steps.length === 1 ? "" : "s") + '</b>' +
      '<span class="imp-mock">' + (imp.fromAi ? "AI result \u2014 check every line" : "Edited") + '</span></div>' +

    (conv.problems.length
      ? '<div class="blocker"><b>Fix before creating the scenario</b><ul>' +
          conv.problems.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join("") + '</ul></div>'
      : '') +
    (conv.notes.length
      ? '<div class="imp-notes"><ul>' +
          conv.notes.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join("") + '</ul></div>'
      : '') +

    '<div class="imp-review-workspace">' +
    impReviewPlayerHtml() +
    '<section class="panel imp-review-transcript" aria-labelledby="imp-separated-title">' +
      '<header><h3 id="imp-separated-title">Separated transcript</h3>' +
      '<p>Scroll to read and edit each Agent / Client turn. Times refer to recording sections.</p></header>' +
      '<div id="imp-turn-scroll" class="imp-turn-scroll" role="region" aria-label="Editable separated transcript" tabindex="0">';

  if (!n) h += '<div class="panel"><div class="empty">No turns. Click Add Turn to start with the Agent.</div></div>';
  var lastRange = "";
  imp.turns.forEach(function (t, i) {
    if (t.rangeLabel && t.rangeLabel !== lastRange) { h += impRangeDivider(t.rangeLabel); lastRange = t.rangeLabel; }
    h += turnHtml(t, i);
  });
  h += impPartialRestHtml();

  h += '</div></section><div class="imp-bottom">' +
      '<button class="btn blueline" id="imp-addturn">' + TCIcon.plus + 'Add Turn</button>' +
      '<span class="spacer"></span>' +
      '<button class="btn blueline lg" id="imp-fb">' + TCIcon.edit + 'Give Feedback' + impFbCountHtml() + '</button>' +
      '<button class="btn lg" id="imp-create">Create Training Scenario' + TCIcon.arrowR + '</button>' +
    '</div>' + impFbUseHtml() +
    '</div><div class="imp-review-reference">' +

    '<div class="panel"><header><h3>How this becomes a scenario</h3></header><div class="pad imp-map">' +
      '<p><b>First Agent turn</b> \u2192 agent introduction (new hire speaks first)</p>' +
      '<p><b>Each Client turn</b> \u2192 customer response for the next step</p>' +
      '<p><b>The Agent turn after it</b> \u2192 agent reply for that step</p>' +
      '<p class="help" style="margin-top:10px">Back-to-back turns from the same speaker are joined into one. ' +
        'Max ' + IMP_MAX_EXCHANGES + ' exchanges after the introduction.</p>' +
    '</div></div>' +

    (imp.transcript.trim()
      ? '<div class="panel" style="margin-top:16px"><header><h3>Your rough transcript</h3></header>' +
          '<div class="pad"><div class="imp-tx">' + esc(imp.transcript) + '</div></div></div>'
      : '') +

    '</div></div>';

  main.innerHTML = h;
  bindImportReview();
  if (window.TCClientVoice) TCClientVoice.bindImport(imp);
}

function turnHtml(t, i) {
  var isA = t.speaker === "agent", id = esc(t.id);
  var sectionTime = typeof t.startSeconds === "number" ? impClock(t.startSeconds) +
    (typeof t.endSeconds === "number" ? "–" + impClock(t.endSeconds) : "") : "";
  return '<article class="imp-card imp-review-row ' + (isA ? "agent" : "client") + '" data-card="' + id + '">' +
    '<div class="imp-turn-meta imp-ctop"><b>' + (isA ? "Agent" : "Client") + '</b>' +
      '<span class="imp-num">Turn ' + (i + 1) + '</span>' +
      (sectionTime ? '<span class="imp-section-time" title="Recording section, not exact word timing">' + esc(sectionTime) + '</span>' : '') +
      (t.section ? '<span class="imp-num">Section ' + t.section + '</span>' : '') +
      (isA && impHasFb(t) ? '<span class="imp-fbtag">Feedback added</span>' : '') +
    '</div><div class="imp-cbody">' +
      '<textarea class="imp-text" data-ttext="' + id + '" aria-label="' + (isA ? 'Agent' : 'Client') + ' turn ' + (i + 1) + '" rows="2" placeholder="' +
        (isA ? "What the agent said" : "What the client said") + '">' + esc(t.text) + '</textarea>' +
      (!isA && window.TCClientVoice ? '<label class="cv-turn-style">Delivery / emotion<input type="text" maxlength="600" data-voice-style="' + id + '" value="' + esc(t.deliveryStyle || '') + '" placeholder="Natural conversational delivery" /></label>' : '') +
    '</div><div class="imp-row-actions">' +
      '<button class="btn blueline sm" data-tedit="' + id + '">' + TCIcon.edit + 'Edit text</button>' +
      (typeof t.startSeconds === "number" ? '<button class="btn blueline sm" data-listen="' + id + '">' + TCIcon.speak + 'Listen to section</button>' : '') +
      (!isA && window.TCClientVoice ? '<button class="btn blueline sm" data-voice-preview="' + id + '">Play AI voice</button>' : '') +
      '<button class="btn blueline sm" data-swap="' + id + '">⇄ Change to ' + (isA ? 'Client' : 'Agent') + '</button>' +
      '<details class="imp-row-more"><summary>More actions</summary><div>' +
        (isA ? '<button class="linkbtn imp-row-feedback" data-feedback="' + id + '">Add / edit feedback</button>' : '') +
        '<button class="linkbtn" data-tsplit="' + id + '">Split at cursor</button>' +
        '<button class="linkbtn" data-tins="' + id + '">Insert turn below</button>' +
        '<div class="imp-row-moves"><button class="btn ghost sm" data-tmove="up" data-t="' + id + '"' + (i === 0 ? ' disabled' : '') + '>↑ Up</button>' +
        '<button class="btn ghost sm" data-tmove="down" data-t="' + id + '"' + (i === imp.turns.length - 1 ? ' disabled' : '') + '>↓ Down</button></div>' +
        '<button class="btn danger sm" data-tdel="' + id + '">' + TCIcon.trash + 'Delete</button>' +
      '</div></details>' +
    '</div></article>';
}

function bindImportReview() {
  el("imp-swapall").onclick = function() { imp.turns.forEach(function(t) { t.speaker = t.speaker === "agent" ? "client" : "agent"; }); impRerender(); };
  el("imp-copy").onclick = async function() {
    var text = imp.turns.map(function(t) { return (t.speaker === "agent" ? "Agent" : "Client") + ": " + t.text; }).join("\n\n");
    try { await navigator.clipboard.writeText(text); el("imp-copy-status").textContent = "Copied"; }
    catch(e) { el("imp-copy-status").textContent = "Clipboard unavailable. Select and copy the text manually."; }
  };
  bindImpListen();
  document.querySelectorAll("[data-feedback]").forEach(function(b) { b.onclick = function() {
    imp.view = "feedback"; impFbOpenLine(b.getAttribute("data-feedback"));
  }; });
  document.querySelectorAll("[data-tsplit]").forEach(function(b) { b.onclick = function() {
    var id = b.getAttribute("data-tsplit"), i = impIndex(id), ta = document.querySelector('[data-ttext="' + id + '"]');
    if (i < 0 || !ta) return;
    var at = ta.selectionStart, t = imp.turns[i];
    if (!t.text.slice(0, at).trim() || !t.text.slice(at).trim()) { ta.focus(); return; }
    var added = Object.assign({}, t, { id: uid("tn_"), speaker: t.speaker === "agent" ? "client" : "agent", text: t.text.slice(at).trim() });
    delete added.fb;
    t.text = t.text.slice(0, at).trim(); imp.turns.splice(i + 1, 0, added); impRerender(added.id);
  }; });
  el("imp-back").onclick = function () { imp.view = "form"; render(); };
  el("imp-create").onclick = createFromImport;
  el("imp-create-top").onclick = createFromImport;
  el("imp-fb").onclick = el("imp-fb-top").onclick = openImportFeedback;
  bindFbUse();
  bindPartial();

  /* Typing writes to state without re-rendering, so the caret stays put. */
  Array.prototype.forEach.call(document.querySelectorAll("[data-ttext]"), function (x) {
    impGrow(x);
    x.onfocus = x.onblur = function () { impGrow(x); };
    x.oninput = function () { var t = find(imp.turns, x.getAttribute("data-ttext")); if (t) t.text = x.value; impGrow(x); };
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-tedit]"), function (b) {
    b.onclick = function () {
      var ta = document.querySelector('[data-ttext="' + b.getAttribute("data-tedit") + '"]');
      if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
    };
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-swap]"), function (b) {
    b.onclick = function () {
      var t = find(imp.turns, b.getAttribute("data-swap"));
      if (t) { t.speaker = t.speaker === "agent" ? "client" : "agent"; impRerender(); }
    };
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-tmove]"), function (b) {
    b.onclick = function () {
      var i = impIndex(b.getAttribute("data-t"));
      var j = b.getAttribute("data-tmove") === "up" ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= imp.turns.length) return;
      var x = imp.turns[i]; imp.turns[i] = imp.turns[j]; imp.turns[j] = x;
      impRerender();
    };
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-tins]"), function (b) {
    b.onclick = function () {
      var i = impIndex(b.getAttribute("data-tins"));
      var t = Object.assign({}, imp.turns[i], { id: uid("tn_"), speaker: imp.turns[i].speaker === "agent" ? "client" : "agent", text: "" });
      delete t.fb;
      imp.turns.splice(i + 1, 0, t);
      impRerender(t.id);
    };
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-tdel]"), function (b) {
    b.onclick = function () {
      var i = impIndex(b.getAttribute("data-tdel"));
      if (i < 0) return;
      if (imp.turns[i].text.trim() && !confirm("Delete this turn?")) return;
      imp.turns.splice(i, 1);
      impRerender();
    };
  });
  el("imp-addturn").onclick = function () {
    var last = imp.turns[imp.turns.length - 1];
    var t = { id: uid("tn_"), speaker: last && last.speaker === "agent" ? "client" : "agent", text: "" };
    imp.turns.push(t);
    impRerender(t.id);
  };
}

/* Text boxes grow with their text so each turn reads like the mockup card. */
function impGrow(ta) {
  ta.style.height = "auto";
  ta.style.height = Math.max(46, ta.scrollHeight + 2) + "px";
}

function impIndex(id) {
  for (var i = 0; i < imp.turns.length; i++) if (imp.turns[i].id === id) return i;
  return -1;
}

/* Re-render without jumping to the top; optionally focus a new turn. */
function impRerender(focusId) {
  var y = window.scrollY;
  impCaptureReviewState();
  render();
  window.scrollTo(0, y);
  if (focusId) {
    var ta = document.querySelector('[data-ttext="' + focusId + '"]');
    if (ta) {
      ta.focus({preventScroll:true});
      var pane = el('imp-turn-scroll');
      if (pane) {
        var target = ta.closest('.imp-card').getBoundingClientRect(), viewport = pane.getBoundingClientRect();
        if (target.top < viewport.top || target.bottom > viewport.bottom) pane.scrollTop += target.top - viewport.top - 12;
      } else ta.scrollIntoView({ block: "center" });
    }
  }
}

/* --------------------------------------------------------------------- */
/* conversion — turns -> existing scenario shape                          */
/* --------------------------------------------------------------------- */

/* Pure function: [{speaker, text}] -> {openingScript, steps, problems, notes}.

     Agent A, Client B, Agent C, Client D, Agent E
       -> openingScript: A
          steps: [{caption: B, script: C}, {caption: D, script: E}]

   Empty blocks are skipped. Back-to-back blocks from the same speaker are
   joined with a space (an agent who talks twice in a row is still one
   reply). Steps are built with blankStep(), the same constructor the editor
   uses, so they carry every field the editor and store expect. */
function turnsToScenario(turns, opts) {
  var merged = [];
  var joined = 0;
  var useBetter = !!(opts && opts.useBetter);
  (turns || []).forEach(function (t) {
    var said = String(t.text || "").trim();
    if (!said) return;
    /* Manager feedback on an agent line (v11): either the better line
       becomes the script and the original goes in the coaching note, or
       the original stays and the better line goes in the coaching note. */
    var fb = t.speaker === "agent" && t.fb && String(t.fb.better || "").trim() ? t.fb : null;
    var text = fb && useBetter ? String(fb.better).trim() : said;
    var coach = fb ? (useBetter ? "On the real call the agent said: \u201c" + said + "\u201d"
                                : "Better: \u201c" + String(fb.better).trim() + "\u201d") +
                     (String(fb.why || "").trim() ? " Why: " + String(fb.why).trim() : "") : "";
    var last = merged[merged.length - 1];
    if (last && last.speaker === t.speaker) { last.text += " " + text; joined++; if (coach) last.coach.push(coach); if (t.deliveryStyle) last.styles.push(t.deliveryStyle); }
    else merged.push({ speaker: t.speaker, text: text, coach: coach ? [coach] : [], styles: t.deliveryStyle ? [t.deliveryStyle] : [] });
  });

  var out = { openingScript: "", steps: [], problems: [], notes: [] };

  if (!merged.length) { out.problems.push("There are no lines to import. Add at least one Agent block."); return out; }
  if (merged[0].speaker !== "agent") {
    out.problems.push("The call has to start with the Agent \u2014 the new hire speaks first. " +
      "Change the first block to Agent or delete it.");
    return out;
  }

  out.openingScript = merged[0].text;
  var cur = null;
  for (var i = 1; i < merged.length; i++) {
    if (merged[i].speaker === "client") {
      cur = blankStep();
      cur.caption = merged[i].text;
      cur.deliveryStyle = merged[i].styles.join(' Then: ').slice(0,600);
      out.steps.push(cur);
    } else if (cur) {
      cur.script = merged[i].text;
      if (merged[i].coach.length) cur.coach = merged[i].coach.join(" | ").replace(/\s+/g, " ");
    } else {
      /* Can't happen after the merge above (agent, client, agent...), but
         never crash on odd input: an agent line with no client line before
         it just continues the introduction. */
      out.openingScript += " " + merged[i].text;
    }
  }

  // The existing schema has no introduction coaching field; keep it in
  // the first exchange's internal note, explicitly labelled.
  if (out.steps.length && merged[0].coach.length) out.steps[0].coach =
    "Introduction coaching: " + merged[0].coach.join(" | ") + (out.steps[0].coach ? " | " + out.steps[0].coach : "");
  if (!out.steps.length) out.problems.push("Add at least one Client block after the agent introduction.");
  if (out.steps.length > IMP_MAX_EXCHANGES) {
    out.problems.push("That\u2019s " + out.steps.length + " exchanges. Scenarios hold at most " +
      IMP_MAX_EXCHANGES + " after the introduction \u2014 delete some, or split the call into two scenarios.");
  }
  if (joined) out.notes.push(joined + " back-to-back block" + (joined === 1 ? " from the same speaker will be" : "s from the same speaker will be") +
    " joined into one line.");
  var last = out.steps[out.steps.length - 1];
  if (last && !last.script) out.notes.push("The call ends on a Client line, so the last step has no agent reply. " +
    "You can fill it in the editor (it\u2019s required before publishing).");
  return out;
}

function createFromImport() {
  /* Unseparated sections left: keep them with the draft instead of dropping them. */
  if (imp.partial && imp.partial.left) {
    if (!confirm("The last " + imp.partial.left + " section" + (imp.partial.left === 1 ? " isn't" : "s aren't") +
        " separated yet. Save what's here as a draft and keep the rest to finish later?")) return;
    return impSavePartialDraft();
  }
  var conv = turnsToScenario(imp.turns, impConvOpts());
  if (conv.problems.length) {
    if (imp.view !== "review") { imp.view = "review"; render(); } else impRerender();
    window.scrollTo(0, 0); return;
  }

  /* Same object newScenario() builds, pre-filled. From here on it is an
     ordinary new scenario in the ordinary editor. */
  ed = { id: Store.newScenarioId(), isNew: true, imported: true,
         title: imp.title.trim(), category: "Full call",
         description: "", openingScript: conv.openingScript, status: "draft",
         settings: { allowRerecord: true, showScript: true, requireCompletion: true },
         steps: conv.steps, clientVoice: imp.clientVoice || {enabled:true,voiceName:'Charon',voiceProfile:'male60s',model:'gemini-3.8-flash-tts'} };
  edNew = []; edStale = []; edBlockers = null;
  closeImport();
  tab = "content";
  render();
  window.scrollTo(0, 0);
  if (ed.clientVoice.enabled && window.TCClientVoice) TCClientVoice.generateAll(ed);
}

/* ---------------------------------------------------------------------
   Give Feedback (v11).

   After review, the manager clicks any Agent line and writes what the
   agent should have said instead (plus an optional "why"). The feedback
   lives on the turn (t.fb = {better, why}) and is:
     - shared as a feedback sheet: Copy, Download (.html) or Print / PDF;
     - carried into a training scenario if one is created: either the
       better lines become the scripts (original in the coaching note), or
       the original stays and the better line goes in the coaching note.
   Nothing here writes to Firebase; it stays on this screen until it is
   copied, downloaded, printed or turned into a scenario.
   --------------------------------------------------------------------- */
function impHasFb(t) { return !!(t && t.speaker === "agent" && t.fb && String(t.fb.better || "").trim()); }
function impFbCount() { return imp.turns.filter(impHasFb).length; }
function impFbCountHtml() { var n = impFbCount(); return n ? ' <span class="imp-fbcount">' + n + '</span>' : ''; }
function impConvOpts() { return { useBetter: imp.fbUse !== "original" }; }

function impRangeDivider(label) {
  return '<div class="imp-rangediv"><span>' + TCIcon.clock + esc(label) + '</span></div>';
}

function impFbUseHtml() {
  if (!impFbCount()) return "";
  var b = imp.fbUse !== "original";
  return '<div class="imp-fbuse"><b>When you create the training scenario:</b>' +
    '<label><input type="radio" name="fbuse" value="better"' + (b ? " checked" : "") + ' /><span>Trainees practice your better lines ' +
      '<em>(what was said on the call goes in the coaching note)</em></span></label>' +
    '<label><input type="radio" name="fbuse" value="original"' + (b ? "" : " checked") + ' /><span>Keep what was said on the call ' +
      '<em>(your better lines go in the coaching note)</em></span></label></div>';
}

function bindFbUse() {
  Array.prototype.forEach.call(document.querySelectorAll('input[name="fbuse"]'), function (r) {
    r.onchange = function () { if (r.checked) imp.fbUse = r.value; };
  });
}

function openImportFeedback() {
  imp.view = "feedback"; imp.fbOpen = ""; imp.fbDraft = null;
  render(); window.scrollTo(0, 0);
}

/* Keep whatever is typed in an open editor (switching lines, leaving, exporting). */
function impFbCommit() {
  if (!imp.fbOpen || !imp.fbDraft) return;
  var t = find(imp.turns, imp.fbOpen);
  if (t) {
    var better = String(imp.fbDraft.better || "").trim(), why = String(imp.fbDraft.why || "").trim();
    if (better) t.fb = { better: better, why: why };
    else if (!why) delete t.fb;
  }
  imp.fbOpen = ""; imp.fbDraft = null;
}

function impFbOpenLine(id) {
  if (imp.fbOpen === id) return;
  impFbCommit();
  var t = find(imp.turns, id);
  if (!t) return;
  imp.fbOpen = id;
  imp.fbDraft = { better: t.fb ? t.fb.better : "", why: t.fb ? t.fb.why || "" : "" };
  impRerender();
  var ta = el("fb-better");
  if (ta) { ta.focus(); impGrow(ta); var box = ta.closest(".fb-line"); if (box) box.scrollIntoView({ block: "nearest" }); }
}

function renderImportFeedback(main) {
  var n = impFbCount(), agentNo = 0, lastRange = "";
  var h = head("Give Feedback",
    "Click any Agent line and write what they should have said instead.",
    '<button class="btn lg" id="fb-create-top">Create Training Scenario' + TCIcon.arrowR + '</button>');

  h += '<div class="body">' +
    '<button class="back" id="fb-back">\u2190 Back to review</button>' +
    '<div class="edcols"><div>' +
      '<div class="panel"><div class="pad fb-meta">' +
        '<div class="field" style="margin:0"><label for="fb-agent">Agent on this call</label>' +
          '<input id="fb-agent" type="text" maxlength="120" placeholder="Agent\u2019s name" value="' + esc(imp.fbAgent) + '" /></div>' +
        '<div class="fb-call"><span class="fb-k">Call</span><b>' + esc(imp.title || "Imported call") + '</b></div>' +
      '</div></div>' +
      '<div class="fb-convo">';

  imp.turns.forEach(function (t) {
    if (!String(t.text || "").trim()) return;
    if (t.rangeLabel && t.rangeLabel !== lastRange) { h += impRangeDivider(t.rangeLabel); lastRange = t.rangeLabel; }
    if (t.speaker !== "agent") {
      h += '<div class="fb-line client"><div class="fb-who">Client</div><div class="fb-said">' + esc(t.text) + '</div></div>';
      return;
    }
    agentNo++;
    var id = esc(t.id), open = imp.fbOpen === t.id, has = impHasFb(t);
    if (open) {
      var d = imp.fbDraft || { better: "", why: "" };
      h += '<div class="fb-line agent open" data-fbline="' + id + '">' +
        '<div class="fb-who">Agent \u00b7 line ' + agentNo + '</div>' +
        '<div class="fb-said">' + esc(t.text) + '</div>' +
        (typeof t.startSeconds === "number" ? '<button class="linkbtn" data-listen="' + id + '">Listen to section</button>' : '') +
        '<div class="fb-edit">' +
          '<div class="fb-elabel"><label for="fb-better">What they should have said instead</label>' +
            '<button class="linkbtn" id="fb-copysaid" type="button">Start from their words</button></div>' +
          '<textarea id="fb-better" rows="3" maxlength="4000" placeholder="Write the line the way you\u2019d want it said">' + esc(d.better) + '</textarea>' +
          '<label for="fb-why">Why (optional)</label>' +
          '<input id="fb-why" type="text" maxlength="500" placeholder="e.g. Ask before you assume, and keep it shorter" value="' + esc(d.why) + '" />' +
          '<div class="fb-eacts">' +
            '<button class="btn sm" id="fb-save" type="button">Keep feedback</button>' +
            '<button class="btn ghost sm" id="fb-cancel" type="button">Cancel</button>' +
            '<span class="spacer"></span>' +
            (has ? '<button class="btn danger sm" id="fb-remove" type="button">' + TCIcon.trash + 'Remove</button>' : '') +
          '</div></div></div>';
      return;
    }
    h += '<div class="fb-line agent' + (has ? " has" : "") + '" data-fbline="' + id + '" role="button" tabindex="0" ' +
        'aria-label="' + (has ? "Edit feedback on agent line " : "Give feedback on agent line ") + agentNo + '">' +
      '<div class="fb-who">Agent \u00b7 line ' + agentNo + '<span class="spacer"></span>' +
        '<span class="fb-hint">' + TCIcon.edit + (has ? "Edit feedback" : "Give feedback") + '</span></div>' +
      '<div class="fb-said' + (has ? " struck" : "") + '">' + esc(t.text) + '</div>' +
      (has ? '<div class="fb-better"><b>Better:</b> ' + esc(t.fb.better) +
               (t.fb.why ? '<div class="fb-why"><b>Why:</b> ' + esc(t.fb.why) + '</div>' : '') + '</div>' : '') +
    '</div>';
  });
  if (!agentNo) h += '<div class="panel"><div class="empty">There are no Agent lines. Go back to review and mark who is the Agent.</div></div>';

  h += '</div>' +
      '<div class="panel" style="margin-top:16px"><header><h3>Overall feedback (optional)</h3></header><div class="pad">' +
        '<textarea id="fb-overall" rows="3" maxlength="4000" placeholder="What went well, and the one or two things to work on">' + esc(imp.fbOverall) + '</textarea>' +
      '</div></div>' +
    '</div><div>' + impModelReportHtml() +
      (imp.audioUrl ? '<div class="panel fb-side" style="margin-bottom:16px"><header><h3>Listen while coaching</h3></header><div class="pad">' +
        '<audio id="imp-player" controls preload="metadata" src="' + esc(imp.audioUrl) + '" style="width:100%"></audio>' +
        '<p class="help">Open an Agent line, then listen to its section. Playback stops at the section end.</p></div></div>' : '') +
      '<div class="panel fb-side"><header><h3>Share this feedback</h3></header><div class="pad">' +
        '<p class="fb-n"><b id="fb-n">' + n + '</b> line' + (n === 1 ? "" : "s") + ' with feedback</p>' +
        '<button class="btn blueline fb-sbtn" id="fb-copy">Copy feedback</button>' +
        '<button class="btn blueline fb-sbtn" id="fb-download">' + TCIcon.down + 'Download feedback</button>' +
        '<button class="btn blueline fb-sbtn" id="fb-print">' + TCIcon.file + 'Print / Save as PDF</button>' +
        '<div class="fb-status" id="fb-status" aria-live="polite"></div>' +
        '<p class="help">Includes the call\u2019s words, so share it only with the agent and your team. Nothing is saved until you copy, download or print it.</p>' +
      '</div></div>' +

      '<div class="panel fb-side" style="margin-top:16px"><header><h3>Training scenario</h3></header><div class="pad">' +
        (n ? impFbUseHtml() : '<p class="help" style="margin-top:0">Feedback you add here is put into the scenario\u2019s coaching notes.</p>') +
        '<button class="btn fb-sbtn" id="fb-create">Create Training Scenario' + TCIcon.arrowR + '</button>' +
      '</div></div>' +

    '</div></div></div>';

  main.innerHTML = h;
  bindImportFeedback();
}

function bindImportFeedback() {
  bindImpListen();
  el("fb-back").onclick = function () { impFbCommit(); imp.view = "review"; render(); window.scrollTo(0, 0); };
  el("fb-agent").oninput = function () { imp.fbAgent = this.value; };
  el("fb-overall").oninput = function () { imp.fbOverall = this.value; impGrow(this); };
  impGrow(el("fb-overall"));
  el("fb-create").onclick = el("fb-create-top").onclick = function () { impFbCommit(); createFromImport(); };
  el("fb-copy").onclick = impFbCopy;
  el("fb-download").onclick = impFbDownload;
  el("fb-print").onclick = impFbPrint;
  bindFbUse();

  Array.prototype.forEach.call(document.querySelectorAll(".fb-line.agent:not(.open)"), function (b) {
    b.onclick = function () { impFbOpenLine(b.getAttribute("data-fbline")); };
    b.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); impFbOpenLine(b.getAttribute("data-fbline")); } };
  });

  var ta = el("fb-better");
  if (!ta) return;
  impGrow(ta);
  ta.oninput = function () { imp.fbDraft.better = ta.value; impGrow(ta); };
  el("fb-why").oninput = function () { imp.fbDraft.why = this.value; };
  function keys(e) {
    if (e.key === "Escape") { e.preventDefault(); el("fb-cancel").click(); }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); el("fb-save").click(); }
  }
  ta.onkeydown = keys; el("fb-why").onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); el("fb-save").click(); } else keys(e); };
  el("fb-copysaid").onclick = function () {
    var t = find(imp.turns, imp.fbOpen);
    if (!t) return;
    if (ta.value.trim() && !confirm("Replace what you\u2019ve written with the agent\u2019s words?")) return;
    ta.value = imp.fbDraft.better = t.text; impGrow(ta); ta.focus();
  };
  el("fb-save").onclick = function () {
    if (!String(imp.fbDraft.better || "").trim()) { ta.focus(); ta.classList.add("bad"); return; }
    impFbCommit(); impRerender();
  };
  el("fb-cancel").onclick = function () { imp.fbOpen = ""; imp.fbDraft = null; impRerender(); };
  if (el("fb-remove")) el("fb-remove").onclick = function () {
    var t = find(imp.turns, imp.fbOpen);
    if (t) delete t.fb;
    imp.fbOpen = ""; imp.fbDraft = null; impRerender();
  };
}

/* ---- the feedback sheet ---- */
function impFbItems() {
  var out = [], n = 0;
  imp.turns.forEach(function (t) {
    if (t.speaker !== "agent" || !String(t.text || "").trim()) return;
    n++;
    if (impHasFb(t)) out.push({ line: n, said: String(t.text).trim(), better: String(t.fb.better).trim(), why: String(t.fb.why || "").trim(), when: t.rangeLabel || "" });
  });
  return out;
}

function impFbMeta() {
  var who = (Store.me && Store.me()) || me || {};
  return {
    call: imp.title.trim() || "Imported call",
    agent: imp.fbAgent.trim(),
    by: who.name || "",
    date: new Date().toLocaleDateString([], { year: "numeric", month: "long", day: "numeric" })
  };
}

function impFbStatus(msg) { var s = el("fb-status"); if (s) s.textContent = msg; }

function impFbReady() {
  impFbCommit();
  if (imp.view === "feedback") impRerender();
  if (impFbCount() || imp.fbOverall.trim()) return true;
  impFbStatus("Click an Agent line and add feedback first.");
  return false;
}

function impFbText() {
  var m = impFbMeta(), items = impFbItems(), L = [];
  L.push("CALL FEEDBACK \u2014 " + m.call);
  L.push((m.agent ? "Agent: " + m.agent + " \u00b7 " : "") + (m.by ? "Reviewed by " + m.by + " \u00b7 " : "") + m.date);
  if (imp.fbOverall.trim()) { L.push(""); L.push("Overall: " + imp.fbOverall.trim()); }
  items.forEach(function (it, i) {
    L.push("");
    L.push((i + 1) + ". " + (it.when ? "[" + it.when + "] " : "") + "You said: \u201c" + it.said + "\u201d");
    L.push("   Better: \u201c" + it.better + "\u201d");
    if (it.why) L.push("   Why: " + it.why);
  });
  return L.join("\n");
}

async function impFbCopy() {
  if (!impFbReady()) return;
  try { await navigator.clipboard.writeText(impFbText()); impFbStatus("Copied. Paste it into a message or email."); }
  catch (e) { impFbStatus("Copy isn\u2019t allowed here \u2014 use Download instead."); }
}

function impFbDocHtml(forPrint) {
  var m = impFbMeta(), items = impFbItems(), lastRange = "", n = 0;
  function e(x) { return esc(String(x || "")); }
  var convo = "";
  imp.turns.forEach(function (t) {
    if (!String(t.text || "").trim()) return;
    if (t.rangeLabel && t.rangeLabel !== lastRange) { convo += '<div class="rng">' + e(t.rangeLabel) + '</div>'; lastRange = t.rangeLabel; }
    var a = t.speaker === "agent";
    if (a) n++;
    convo += '<div class="ln ' + (a ? "ag" : "cl") + (impHasFb(t) ? " fb" : "") + '"><div class="who">' + (a ? "Agent \u00b7 line " + n : "Client") + '</div>' +
      '<div>' + e(t.text) + '</div>' +
      (impHasFb(t) ? '<div class="bt"><b>Better:</b> ' + e(t.fb.better) + (t.fb.why ? '<br/><b>Why:</b> ' + e(t.fb.why) : '') + '</div>' : '') + '</div>';
  });
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>' +
    '<title>Call feedback \u2013 ' + e(m.call) + '</title><style>' +
    'body{font:15px/1.55 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;background:#fff;margin:0;padding:32px 20px}' +
    '.w{max-width:760px;margin:0 auto}h1{font-size:24px;margin:0 0 4px;letter-spacing:-.3px}h2{font-size:16px;margin:30px 0 12px;padding-bottom:6px;border-bottom:1px solid #e2e8f0}' +
    '.meta{color:#64748b;font-size:13.5px}.ov{background:#f1f5f9;border-radius:10px;padding:12px 14px;margin-top:16px;white-space:pre-wrap}' +
    'ol{padding-left:22px;margin:0}li{margin:0 0 16px;page-break-inside:avoid}.said{color:#475569}.said s{color:#94a3b8}' +
    '.k{display:inline-block;min-width:70px;font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:#64748b}' +
    '.better{background:#ecfdf5;border-left:3px solid #16a34a;padding:7px 10px;border-radius:0 8px 8px 0;margin-top:5px}.better .k{color:#15803d}' +
    '.why{font-size:13.5px;color:#475569;margin-top:4px}.when{font-size:12px;color:#94a3b8}' +
    '.ln{padding:8px 12px;border-radius:10px;margin-bottom:8px;page-break-inside:avoid}.ln .who{font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;margin-bottom:2px}' +
    '.ag{background:#eff6ff}.ag .who{color:#1e40af}.cl{background:#f8fafc;border:1px solid #e2e8f0}.cl .who{color:#166534}' +
    '.ln.fb{border:1.5px solid #86efac}.bt{margin-top:6px;padding-top:6px;border-top:1px dashed #bbf7d0;color:#14532d}' +
    '.rng{font-size:12px;font-weight:700;color:#64748b;margin:16px 0 8px}@media print{body{padding:0}}' +
    '</style></head><body><div class="w">' +
    '<h1>Call feedback</h1>' +
    '<div class="meta">' + e(m.call) + (m.agent ? ' \u00b7 Agent: <b>' + e(m.agent) + '</b>' : '') + (m.by ? ' \u00b7 Reviewed by ' + e(m.by) : '') + ' \u00b7 ' + e(m.date) + '</div>' +
    (imp.fbOverall.trim() ? '<div class="ov"><b>Overall:</b> ' + e(imp.fbOverall.trim()) + '</div>' : '') +
    (items.length ? '<h2>Lines to improve (' + items.length + ')</h2><ol>' + items.map(function (it) {
      return '<li>' + (it.when ? '<div class="when">' + e(it.when) + ' \u00b7 Agent line ' + it.line + '</div>' : '<div class="when">Agent line ' + it.line + '</div>') +
        '<div class="said"><span class="k">You said</span> \u201c' + e(it.said) + '\u201d</div>' +
        '<div class="better"><span class="k">Better</span> \u201c' + e(it.better) + '\u201d</div>' +
        (it.why ? '<div class="why"><b>Why:</b> ' + e(it.why) + '</div>' : '') + '</li>';
    }).join("") + '</ol>' : '') +
    '<h2>Full conversation</h2>' + convo +
    '</div>' + (forPrint ? '<script>window.onload=function(){setTimeout(function(){window.print()},150)}<\/script>' : '') +
    '</body></html>';
}

function impFbFileName() {
  var m = impFbMeta();
  var base = ("Call feedback - " + (m.agent || m.call) + " - " + new Date().toISOString().slice(0, 10)).replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim();
  return base.slice(0, 120) + ".html";
}

function impFbDownload() {
  if (!impFbReady()) return;
  var url = URL.createObjectURL(new Blob([impFbDocHtml(false)], { type: "text/html" }));
  var a = document.createElement("a");
  a.href = url; a.download = impFbFileName();
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  impFbStatus("Downloaded. Open it in any browser, or attach it to an email.");
}

function impFbPrint() {
  if (!impFbReady()) return;
  var w = window.open("", "_blank");
  if (!w) { impFbStatus("Your browser blocked the print window. Allow pop-ups, or use Download."); return; }
  w.document.open(); w.document.write(impFbDocHtml(true)); w.document.close();
  impFbStatus("Opened the print window. Choose \u201cSave as PDF\u201d there to make a PDF.");
}

/* v12: model selection, clip builder and bounded section playback. */
function impModelHtml() {
  var locked = imp.busy || imp.txBusy;
  var choices = imp.models || IMP_MODELS.map(function(m) { return {id:m[0],label:m[1]}; });
  var options = '<option value="">Site default' + (imp.defaultModel ? ' (' + esc(imp.defaultModel) + ')' : '') + '</option>';
  if (imp.model && !choices.some(function(m) { return m.id === imp.model; })) options += '<option value="' + esc(imp.model) + '" selected>' + esc(imp.model) + '</option>';
  choices.forEach(function(m) {
    options += '<option value="' + esc(m.id) + '"' + (m.id === imp.model ? ' selected' : '') +
      (m.available === false ? ' disabled' : '') + '>' + esc(m.label) + (m.available === false ? ' — not listed for this key' : '') + '</option>';
  });
  return '<div class="field imp-model"><label for="imp-model">Gemini model</label><div class="imp-modelrow">' +
    '<select id="imp-model"' + (locked ? ' disabled' : '') + '>' + options + '</select>' +
    '<button class="btn blueline sm" id="imp-model-refresh" type="button"' + (locked || imp.modelsBusy ? ' disabled' : '') + '>Refresh models</button></div>' +
    '<p class="help">Uses your existing API key. This model handles transcription and speaker separation. Argon / Pro may take longer; Flash is a faster option.</p>' +
    '<label class="imp-fallback"><input id="imp-fallback" type="checkbox"' + (imp.allowFallback ? ' checked' : '') + (locked ? ' disabled' : '') +
      ' />Allow the site’s backup model if this model is busy</label>' +
    '<p class="help" id="imp-model-status" aria-live="polite">' + esc(imp.modelStatus || 'Refresh to check models listed for your key. Model access and billing are controlled by Google.') + '</p></div>';
}
function bindImpModels() {
  el('imp-model').onchange = function() { impChangeModel(this.value, el('imp-fallback').checked); };
  el('imp-fallback').onchange = function() { impChangeModel(el('imp-model').value, this.checked); };
  el('imp-model-refresh').onclick = impRefreshModels;
}
function impChangeModel(model, fallback) {
  var job = imp.audioJob;
  if (job && job.pieces && !confirm('Changing models starts a new import. The AI transcript, separated lines and feedback in this review will be cleared. Continue?')) { render(); return; }
  if (job) {
    if (imp.transcript.trim() === job.transcript) imp.transcript = '';
    imp.audioJob = null; imp.txDone = false; imp.turns = []; imp.partial = null; imp.usedModels = [];
  }
  imp.model = model; imp.allowFallback = fallback; impSaveModelPrefs(); render();
}
async function impRefreshModels() {
  if (imp.modelsBusy || imp.busy || imp.txBusy) return;
  var session = imp;
  session.modelsBusy = true; session.modelStatus = 'Checking models with your existing key…'; render();
  try {
    var r = await impPost('/models', '{}', 'application/json', 45000);
    if (imp !== session) return;
    if (!Array.isArray(r.models)) throw new Error('Invalid model list');
    session.models = r.models.filter(function(m) { return m && typeof m.id === 'string' && typeof m.label === 'string'; });
    session.defaultModel = r.defaultModel || '';
    session.modelStatus = 'Model list refreshed. Unlisted choices are disabled. Quotas or billing may still limit access.';
  } catch(e) {
    if (imp !== session) return;
    session.modelStatus = 'Could not refresh. You can still choose a preset. ' + (e.ui ? e.ui.text || e.ui.title : 'Try again after deploying the updated functions.');
  } finally {
    session.modelsBusy = false;
    if (imp === session && session.view === 'form') render();
  }
}
function impTrackModel(model) {
  if (!imp || !model) return;
  imp.usedModels = imp.usedModels || [];
  if (imp.usedModels.indexOf(model) < 0) imp.usedModels.push(model);
}
function impModelReportHtml() {
  return imp.usedModels && imp.usedModels.length ? '<p class="imp-modelreport">Models used: ' + esc(imp.usedModels.join(', ')) + '</p>' : '';
}
function impApplyRanges(value) {
  var checked = impParseRanges(value, imp.duration);
  if (checked.error) { el('imp-range-error').textContent = checked.error; return; }
  imp.ranges = value;
  el('imp-ranges').value = value;
  el('imp-rsum').innerHTML = impRangesSummaryHtml();
  el('imp-range-error').textContent = '';
  impPaintClips();
  impRangesChanged();
}
function bindImpRanges() {
  el('imp-range-add').onclick = function() {
    var a = el('imp-range-start').value.trim(), b = el('imp-range-end').value.trim();
    if (!a || !b) { el('imp-range-error').textContent = 'Enter both a start and an end time.'; return; }
    impApplyRanges((imp.ranges.trim() ? imp.ranges.trim() + ', ' : '') + a + '-' + b);
  };
  el('imp-range-example').onclick = function() { impApplyRanges('0:00-1:00, 2:00-4:00'); };
  el('imp-range-clear').onclick = function() { impApplyRanges(''); };
  ['imp-range-start','imp-range-end'].forEach(function(id) { el(id).onkeydown = function(e) { if (e.key === 'Enter') { e.preventDefault(); el('imp-range-add').click(); } }; });
  document.querySelectorAll('.imp-rangebuilder input, .imp-rangebuilder button, .imp-rangeactions button').forEach(function(b) { b.disabled = !!(imp.txBusy || imp.busy); });
  impPaintClips();
}
function impPaintClips() {
  var box = el('imp-range-clips'); if (!box) return;
  var parsed = impParseRanges(imp.ranges, imp.duration);
  box.innerHTML = parsed.error ? '' : parsed.ranges.map(function(r, i) {
    return '<div class="imp-clip"><b>Clip ' + (i + 1) + '</b><span>' + impClock(r.start) + '–' +
      (r.end === Infinity ? 'end' : impClock(imp.duration ? Math.min(r.end, imp.duration) : r.end)) + '</span>' +
      (imp.audioUrl ? '<button class="linkbtn" data-clip-play="' + i + '" type="button">Play clip</button>' : '') +
      '<button class="linkbtn" data-clip-remove="' + i + '" type="button"' + (imp.txBusy || imp.busy ? ' disabled' : '') + '>Remove</button></div>';
  }).join('');
  box.querySelectorAll('[data-clip-play]').forEach(function(b) { b.onclick = function() {
    var r = parsed.ranges[+b.getAttribute('data-clip-play')]; impPlaySection(r.start, r.end);
  }; });
  box.querySelectorAll('[data-clip-remove]').forEach(function(b) { b.onclick = function() {
    var ranges = parsed.ranges.filter(function(r,i) { return i !== +b.getAttribute('data-clip-remove'); });
    impApplyRanges(ranges.map(function(r) { return impClock(r.start) + '-' + (r.end === Infinity ? 'end' : impClock(r.end)); }).join(', '));
  }; });
}
function impStopPlayback() {
  var player = document.getElementById && document.getElementById('imp-player');
  if (player) { player.pause(); player.ontimeupdate = null; }
}
function impPlaySection(start, end) {
  var player = el('imp-player');
  if (!player) return;
  impBoundSection(player, end);
  player.currentTime = start;
  player.play().catch(function() {});
}
function bindImpListen() {
  document.querySelectorAll('[data-listen]').forEach(function(b) { b.onclick = function(e) {
    e.stopPropagation();
    var t = find(imp.turns, b.getAttribute('data-listen'));
    if (t) impPlaySection(t.startSeconds, t.endSeconds);
  }; });
}


/* v13: an independent editable transcript, with recording controls above it. */
function impReviewPlayerHtml() {
  if (!imp.audioUrl) return '';
  return '<section class="panel imp-player-dock" aria-label="Call recording player">' +
    '<header><h3>Call recording</h3></header><div class="pad">' +
    '<div class="imp-player-main"><audio id="imp-player" controls preload="metadata" src="' + esc(imp.audioUrl) + '"></audio>' +
      '<div class="imp-seek-buttons"><button class="btn blueline sm" type="button" data-imp-seek="-10">↶ Back 10s</button>' +
      '<button class="btn blueline sm" type="button" data-imp-seek="10">↷ Forward 10s</button></div></div>' +
    '<div class="imp-player-tools"><label>Speed <select id="imp-playback-rate" aria-label="Playback speed">' +
      [0.75,1,1.25,1.5,2].map(function(rate) { return '<option value="' + rate + '"' + (rate === 1 ? ' selected' : '') + '>' + rate + '×</option>'; }).join('') +
      '</select></label><span class="imp-player-filename">' + esc(imp.audio ? imp.audio.name : '') + '</span></div></div></section>';
}
function impCaptureReviewState() {
  if (!imp || !document.getElementById) return;
  var scroll = el('imp-turn-scroll');
  if (scroll) imp.reviewScroll = scroll.scrollTop;
  var player = el('imp-player');
  if (!player || player.getAttribute('data-imp-captured') === '1') return;
  imp.playerState = { url: player.getAttribute('src'), time: player.currentTime || 0, rate: player.playbackRate || 1,
    volume: player.volume, muted: player.muted, playing: !player.paused && !player.ended, sectionEnd: player.impSectionEnd };
  player.setAttribute('data-imp-captured', '1');
  player.pause();
}
function impRestoreReviewState() {
  if (!imp) return;
  var scroll = el('imp-turn-scroll');
  if (scroll) {
    scroll.scrollTop = imp.reviewScroll || 0;
    if (typeof ResizeObserver !== 'undefined') {
      var width = scroll.clientWidth;
      impReviewObserver = new ResizeObserver(function() {
        if (scroll.clientWidth === width) return;
        width = scroll.clientWidth;
        var at = scroll.scrollTop;
        scroll.querySelectorAll('[data-ttext]').forEach(impGrow);
        scroll.scrollTop = at;
      });
      impReviewObserver.observe(scroll);
    }
  }
  var player = el('imp-player');
  if (!player) return;
  var session = imp, state = imp.playerState;
  function restore() {
    if (imp !== session || el('imp-player') !== player || !state || state.url !== session.audioUrl) return;
    player.currentTime = isFinite(player.duration) ? Math.min(state.time, player.duration) : state.time;
    player.playbackRate = state.rate;
    if (typeof state.volume === 'number') player.volume = state.volume;
    player.muted = !!state.muted;
    var speed = el('imp-playback-rate'); if (speed) speed.value = String(state.rate);
    if (typeof state.sectionEnd === 'number') impBoundSection(player, state.sectionEnd);
    if (state.playing) player.play().catch(function() {});
  }
  if (player.readyState >= 1) restore(); else player.addEventListener('loadedmetadata', restore, {once:true});
  document.querySelectorAll('[data-imp-seek]').forEach(function(button) { button.onclick = function() {
    var next = Math.max(0, (player.currentTime || 0) + Number(button.getAttribute('data-imp-seek')));
    // Explicit seeking exits section-only playback, so the full timeline is usable.
    player.ontimeupdate = null; delete player.impSectionEnd;
    player.currentTime = isFinite(player.duration) ? Math.min(next, player.duration) : next;
  }; });
  var rate = el('imp-playback-rate');
  if (rate) rate.onchange = function() { player.playbackRate = Number(rate.value); };
}
function impBoundSection(player, end) {
  player.impSectionEnd = end;
  player.ontimeupdate = function() {
    if (isFinite(end) && player.currentTime >= end) { player.pause(); player.ontimeupdate = null; delete player.impSectionEnd; }
  };
}
