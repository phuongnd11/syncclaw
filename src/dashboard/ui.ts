/**
 * The dashboard single-page UI, embedded as a string so `tsc` builds it with
 * no asset-copy step. Vanilla JS, no external requests (CSP-friendly): a chat
 * interface with live SSE streaming, an <mcwidget> renderer, a session-history
 * browser with full transcript replay, and per-session agent selection.
 */
export const INDEX_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>SyncClaw</title>
<style>
  :root { color-scheme: dark; --bg:#0f1115; --panel:#171a21; --panel2:#1e222b;
    --border:#2a2f3a; --text:#e6e9ef; --dim:#8b93a3; --accent:#6ea8fe; --accent2:#7ee0b8; }
  * { box-sizing: border-box; }
  body { margin:0; font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
    background:var(--bg); color:var(--text); height:100vh; display:flex; }
  aside { width:270px; border-right:1px solid var(--border); background:var(--panel);
    display:flex; flex-direction:column; min-width:270px; }
  aside header { padding:14px 16px; font-weight:700; letter-spacing:.3px; border-bottom:1px solid var(--border);
    display:flex; align-items:center; justify-content:space-between; }
  aside header small { color:var(--dim); font-weight:400; }
  #gear { background:none; border:none; font-size:18px; cursor:pointer; padding:0; line-height:1; }
  .overlay { position:fixed; inset:0; background:rgba(0,0,0,.55); display:none; align-items:center;
    justify-content:center; z-index:20; }
  .overlay.show { display:flex; }
  .modal { background:var(--panel); border:1px solid var(--border); border-radius:14px; padding:20px;
    width:440px; max-width:92vw; max-height:90vh; overflow:auto; }
  .modal h3 { margin:0 0 6px; } .modal .sub { color:var(--dim); font-size:12px; margin-bottom:10px; }
  .modal label { display:block; font-size:12px; color:var(--dim); margin:12px 0 4px; }
  .modal input, .modal select { width:100%; }
  .modal .chk { display:flex; align-items:center; gap:8px; margin-top:12px; }
  .modal .chk input { width:auto; }
  .modal hr { border:none; border-top:1px solid var(--border); margin:16px 0; }
  .modal .row { display:flex; gap:10px; justify-content:flex-end; margin-top:18px; }
  .hint { font-size:12px; color:var(--dim); margin-top:6px; }
  .newrow { padding:10px 12px; display:flex; gap:8px; border-bottom:1px solid var(--border); }
  select, button, input, textarea { font:inherit; color:var(--text); background:var(--panel2);
    border:1px solid var(--border); border-radius:8px; padding:8px 10px; }
  button { cursor:pointer; }
  button.primary { background:var(--accent); color:#08131f; border-color:var(--accent); font-weight:600; }
  .sessions { overflow:auto; flex:1; }
  .s-item { padding:10px 14px; border-bottom:1px solid var(--border); cursor:pointer; }
  .s-item:hover { background:var(--panel2); }
  .s-item.active { background:var(--panel2); border-left:3px solid var(--accent); }
  .s-item .t { font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .s-item .m { color:var(--dim); font-size:12px; display:flex; gap:8px; }
  .badge { font-size:11px; padding:1px 6px; border-radius:6px; background:#232838; color:var(--dim); }
  main { flex:1; display:flex; flex-direction:column; min-width:0; }
  .transcript { flex:1; overflow:auto; padding:20px; display:flex; flex-direction:column; gap:14px; }
  .msg { max-width:820px; }
  .msg .who { font-size:12px; color:var(--dim); margin-bottom:3px; }
  .bubble { background:var(--panel); border:1px solid var(--border); border-radius:12px; padding:12px 14px; }
  .msg.user .bubble { background:#1b2740; border-color:#2c3f63; }
  .msg.event .bubble { background:#20261d; border-color:#3a4a2c; color:var(--accent2); }
  .msg.system .bubble { background:#2a1d1d; border-color:#4a2c2c; }
  .think { color:var(--dim); font-style:italic; font-size:13px; white-space:pre-wrap; margin-bottom:8px;
    border-left:2px solid var(--border); padding-left:10px; }
  pre { background:#0b0d12; border:1px solid var(--border); border-radius:8px; padding:10px; overflow:auto; }
  code { background:#0b0d12; padding:1px 5px; border-radius:5px; }
  pre code { background:none; padding:0; }
  table.mdtable { border-collapse:collapse; margin:8px 0; font-size:13px; }
  table.mdtable th, table.mdtable td { border:1px solid var(--border); padding:6px 12px; text-align:left; }
  table.mdtable th { background:var(--panel2); font-weight:600; }
  .widget .wb table.mdtable { margin:0; }
  .widget { border:1px solid var(--accent); border-radius:10px; margin:8px 0; overflow:hidden; }
  .widget .wh { background:#12233b; color:var(--accent); padding:6px 12px; font-weight:600; font-size:12px; }
  .widget .wb { padding:10px 12px; }
  .composer { border-top:1px solid var(--border); padding:12px; display:flex; gap:10px; background:var(--panel); }
  .composer textarea { flex:1; resize:none; height:52px; }
  .empty { margin:auto; color:var(--dim); text-align:center; }
  .sbar { border-bottom:1px solid var(--border); background:var(--panel); padding:8px 16px;
    display:flex; align-items:center; gap:8px; font-size:13px; color:var(--dim); }
  .sbar select { padding:4px 8px; }
  .tasks { border-top:1px solid var(--border); max-height:160px; overflow:auto; padding:8px 14px; background:var(--panel); }
  .tasks h4 { margin:4px 0; color:var(--dim); font-size:12px; text-transform:uppercase; letter-spacing:.4px; }
  .task { font-size:13px; color:var(--dim); }
</style>
</head>
<body>
<aside>
  <header><span>🐾 SyncClaw <small>local-first</small></span><button id="gear" title="LLM provider settings">⚙</button></header>
  <div class="newrow">
    <select id="agent" title="Agent for new sessions"></select>
    <button class="primary" id="new">New</button>
  </div>
  <div class="sessions" id="sessions"></div>
  <div class="tasks"><h4>Extracted tasks</h4><div id="tasks"></div></div>
</aside>
<main>
  <div class="sbar" id="sbar" style="display:none"></div>
  <div class="transcript" id="transcript"><div class="empty" id="empty">Pick or start a session.</div></div>
  <div class="composer">
    <textarea id="input" placeholder="Message SyncClaw… (Enter to send)"></textarea>
    <button class="primary" id="send">Send</button>
  </div>
</main>
<div class="overlay" id="overlay">
  <div class="modal">
    <h3>LLM provider</h3>
    <div class="sub">Stored locally in your SyncClaw database. Applies on the next message — no restart.</div>
    <label>Provider</label>
    <select id="set-provider"><option value="anthropic">Anthropic (Claude)</option></select>
    <label>API key</label>
    <input id="set-key" type="password" autocomplete="off" />
    <div class="hint" id="key-hint"></div>
    <label class="chk"><input type="checkbox" id="set-clear" /> Clear saved key (use ambient credential / env)</label>
    <label>Model</label>
    <input id="set-model" placeholder="claude-opus-4-8" />
    <label>Effort</label>
    <select id="set-effort"></select>
    <hr />
    <div class="sub">Long-term memory (local Ollama embeddings)</div>
    <label>Ollama host</label>
    <input id="set-ohost" placeholder="http://127.0.0.1:11434" />
    <label>Ollama embed model</label>
    <input id="set-omodel" placeholder="nomic-embed-text" />
    <div class="row">
      <button id="set-cancel">Cancel</button>
      <button class="primary" id="set-save">Save</button>
    </div>
  </div>
</div>
<script>
"use strict";
var state = { sessionId:null, es:null, current:null };

function api(path, opts){ return fetch(path, opts).then(function(r){ return r.json(); }); }
function el(id){ return document.getElementById(id); }

function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

// mcwidget-aware, markdown-lite renderer. Extract widgets first, then render
// the remaining text so widget markup survives the HTML-escaping pass.
function render(raw){
  var widgets = [], i = 0;
  var text = String(raw).replace(/<mcwidget([^>]*)>([\s\S]*?)<\/mcwidget>/gi, function(_, attrs, inner){
    var type = (attrs.match(/type="([^"]*)"/) || [,"note"])[1];
    var title = (attrs.match(/title="([^"]*)"/) || [,type])[1];
    var body;
    if (type === "tasks") {
      var items = inner.split("\n").map(function(l){ return l.replace(/^[-*\d.\s\[\]]+/, "").trim(); }).filter(Boolean);
      body = "<ul>" + items.map(function(t){ return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>";
    } else if (type === "code") {
      body = "<pre><code>" + esc(inner.replace(/^\s*\n|\n\s*$/g,"")) + "</code></pre>";
    } else {
      body = md(inner.trim());
    }
    var html = '<div class="widget"><div class="wh">' + esc(title) + '</div><div class="wb">' + body + "</div></div>";
    var token = "@@W" + (i++) + "@@";
    widgets.push({ token: token, html: html });
    return token;
  });
  var out = md(text);
  widgets.forEach(function(w){ out = out.split(w.token).join(w.html); });
  return out;
}

function md(s){
  s = esc(s);
  // Build backtick chars at runtime so the surrounding String.raw template
  // stays intact (a literal backtick here would terminate it and strip escapes).
  var BT = String.fromCharCode(96);
  // Stash block-level HTML (code blocks, tables) behind tokens so the later
  // newline -> <br> pass doesn't corrupt them.
  var stash = [], k = 0;
  function keep(html){ var t = "@@M" + (k++) + "@@"; stash.push({ t:t, html:html }); return t; }

  var fence = new RegExp(BT + BT + BT + "([\\s\\S]*?)" + BT + BT + BT, "g");
  s = s.replace(fence, function(_, c){ return keep("<pre><code>" + c + "</code></pre>"); });

  // Markdown tables: a header row, a |---|---| separator, then body rows.
  var lines = s.split("\n"), res = [], i = 0;
  function isRow(l){ return l.indexOf("|") !== -1; }
  function isSep(l){ return /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(l); }
  while (i < lines.length){
    if (isRow(lines[i]) && i+1 < lines.length && isSep(lines[i+1])){
      var blk = [lines[i]], j = i + 2;
      while (j < lines.length && isRow(lines[j])){ blk.push(lines[j]); j++; }
      res.push(keep(tableHtml(blk)));
      i = j;
    } else { res.push(lines[i]); i++; }
  }
  s = res.join("\n");

  var inline = new RegExp(BT + "([^" + BT + "]+)" + BT, "g");
  s = s.replace(inline, "<code>$1</code>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\n/g, "<br>");
  stash.forEach(function(x){ s = s.split(x.t).join(x.html); });
  return s;
}

function tableHtml(rows){
  function cells(line){
    return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(function(c){ return c.trim(); });
  }
  var head = cells(rows[0]);
  var thead = "<tr>" + head.map(function(c){ return "<th>" + c + "</th>"; }).join("") + "</tr>";
  var tbody = rows.slice(1).map(function(r){
    return "<tr>" + cells(r).map(function(c){ return "<td>" + c + "</td>"; }).join("") + "</tr>";
  }).join("");
  return "<table class=\"mdtable\"><thead>" + thead + "</thead><tbody>" + tbody + "</tbody></table>";
}

function loadAgents(){
  return api("/api/agents").then(function(d){
    state.agents = d.agents;
    el("agent").innerHTML = d.agents.map(function(a){
      return '<option value="' + a + '"' + (a===d.default?" selected":"") + ">" + a + "</option>";
    }).join("");
  });
}

// Per-session agent switcher, so you can flip an existing chat (e.g. echo -> claude).
function renderSbar(session){
  var opts = (state.agents || []).map(function(a){
    return '<option value="' + a + '"' + (a===session.agent?" selected":"") + ">" + a + "</option>";
  }).join("");
  var bar = el("sbar");
  bar.style.display = "flex";
  bar.innerHTML = 'Agent: <select id="sagent">' + opts + "</select>" +
    '<span class="badge">' + session.type + "</span>";
  el("sagent").onchange = function(){
    api("/api/sessions/" + session.id + "/agent", { method:"POST",
      headers:{"content-type":"application/json"}, body:JSON.stringify({agent: el("sagent").value}) })
      .then(function(){ loadSessions(); });
  };
}

function loadSessions(){
  api("/api/sessions").then(function(d){
    el("sessions").innerHTML = d.sessions.map(function(s){
      var active = s.id===state.sessionId ? " active" : "";
      return '<div class="s-item' + active + '" data-id="' + s.id + '">' +
        '<div class="t">' + esc(s.title) + "</div>" +
        '<div class="m"><span class="badge">' + s.type + '</span><span class="badge">' + s.agent + '</span>' +
        '<span>' + s.status + "</span></div></div>";
    }).join("");
    Array.prototype.forEach.call(document.querySelectorAll(".s-item"), function(node){
      node.onclick = function(){ selectSession(node.getAttribute("data-id")); };
    });
  });
}

function loadTasks(){
  api("/api/tasks").then(function(d){
    el("tasks").innerHTML = d.tasks.length
      ? d.tasks.map(function(t){ return '<div class="task">[' + t.status + "] " + esc(t.title) + "</div>"; }).join("")
      : '<div class="task">none yet</div>';
  });
}

function addBubble(role, html){
  var empty = el("empty"); if (empty) empty.remove();
  var wrap = document.createElement("div");
  wrap.className = "msg " + role;
  var who = role==="user"?"you":role==="assistant"?"syncclaw":role;
  wrap.innerHTML = '<div class="who">' + who + '</div><div class="bubble">' + html + "</div>";
  el("transcript").appendChild(wrap);
  el("transcript").scrollTop = el("transcript").scrollHeight;
  return wrap;
}

function selectSession(id){
  state.sessionId = id;
  if (state.es) { state.es.close(); state.es = null; }
  loadSessions();
  api("/api/sessions/" + id).then(function(d){
    renderSbar(d.session);
    el("transcript").innerHTML = "";
    d.messages.forEach(function(m){
      if (m.role==="tool") return;
      addBubble(m.role, render(m.content));
    });
    openStream(id);
  });
}

// Live SSE: thinking is dimmed, text accumulates into one assistant bubble.
function openStream(id){
  state.es = new EventSource("/api/stream/" + id);
  state.es.onmessage = function(ev){
    var e = JSON.parse(ev.data);
    if (e.type==="thinking"){
      ensureCurrent();
      state.current.think += e.text;
      state.current.node.querySelector(".think").textContent = state.current.think;
    } else if (e.type==="text"){
      ensureCurrent();
      state.current.text += e.text;
      state.current.node.querySelector(".body").innerHTML = render(state.current.text);
      el("transcript").scrollTop = el("transcript").scrollHeight;
    } else if (e.type==="tool_use"){
      addBubble("event", "→ tool: " + esc(e.name));
    } else if (e.type==="tool_result"){
      addBubble("event", "✓ " + esc(e.name) + ": " + render(String(e.output).slice(0,400)));
    } else if (e.type==="done"){
      state.current = null;
      loadSessions(); loadTasks();
    } else if (e.type==="error"){
      addBubble("system", "Error: " + esc(e.message));
      state.current = null;
    }
  };
}

function ensureCurrent(){
  if (state.current) return;
  var node = addBubble("assistant", '<div class="think" style="display:none"></div><div class="body"></div>');
  var think = node.querySelector(".think");
  // reveal the thinking block lazily once it has content
  var obs = new MutationObserver(function(){ if (think.textContent) think.style.display=""; });
  obs.observe(think, { childList:true, characterData:true, subtree:true });
  state.current = { node: node, text:"", think:"" };
}

function actuallySend(v){
  el("input").value = "";
  addBubble("user", render(v));
  api("/api/sessions/" + state.sessionId + "/message", {
    method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({content:v})
  });
}

function send(){
  var v = el("input").value.trim();
  if (!v) return;
  // No session yet? Create one, then send once its stream is open.
  if (!state.sessionId){
    api("/api/sessions", { method:"POST", headers:{"content-type":"application/json"},
      body:JSON.stringify({agent: el("agent").value}) }).then(function(d){
      selectSession(d.session.id);
      setTimeout(function(){ actuallySend(v); }, 200);
    });
    return;
  }
  actuallySend(v);
}

el("new").onclick = function(){
  api("/api/sessions", { method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({agent: el("agent").value}) }).then(function(d){
    selectSession(d.session.id);
  });
};
el("send").onclick = send;
el("input").addEventListener("keydown", function(e){
  if (e.key==="Enter" && !e.shiftKey){ e.preventDefault(); send(); }
});

// --- Settings modal ---
function loadSettings(){
  api("/api/settings").then(function(d){
    var s = d.settings;
    el("set-model").value = s.model;
    el("set-ohost").value = s.ollamaHost;
    el("set-omodel").value = s.ollamaEmbedModel;
    el("set-effort").innerHTML = d.efforts.map(function(e){
      return '<option value="' + e + '"' + (e===s.effort?" selected":"") + ">" + e + "</option>";
    }).join("");
    el("set-key").value = "";
    el("set-clear").checked = false;
    el("set-key").placeholder = s.apiKeyPresent
      ? "saved key ····" + s.apiKeyLast4
      : (s.envKeyPresent ? "using ambient credential (env / ant profile)" : "sk-ant-…");
    el("key-hint").textContent = s.apiKeyPresent
      ? "A key is saved locally. Leave blank to keep it, or type a new one to replace it."
      : (s.envKeyPresent
          ? "Using a credential from the environment. Enter a key here to override it."
          : "No credential yet — the echo agent runs until you add one.");
  });
}
function openSettings(){ loadSettings(); el("overlay").classList.add("show"); }
function closeSettings(){ el("overlay").classList.remove("show"); }
function saveSettings(){
  var body = {
    model: el("set-model").value.trim(),
    effort: el("set-effort").value,
    ollamaHost: el("set-ohost").value.trim(),
    ollamaEmbedModel: el("set-omodel").value.trim()
  };
  var key = el("set-key").value;
  if (el("set-clear").checked) body.apiKey = "";   // explicit clear wins
  else if (key) body.apiKey = key;                 // only send when typed
  api("/api/settings", { method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify(body) }).then(function(){
    closeSettings();
    loadAgents(); // default agent may now be claude
  });
}
el("gear").onclick = openSettings;
el("set-cancel").onclick = closeSettings;
el("set-save").onclick = saveSettings;
el("overlay").onclick = function(e){ if (e.target === el("overlay")) closeSettings(); };
document.addEventListener("keydown", function(e){ if (e.key==="Escape") closeSettings(); });

loadAgents(); loadSessions(); loadTasks();
setInterval(loadTasks, 8000);
</script>
</body>
</html>`;
