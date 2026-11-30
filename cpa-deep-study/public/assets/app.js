/* CPA 심화 학습 — 정적 SPA (해시 라우팅). 데이터: /data/*.json (tools/build.py 가 생성) */
(() => {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CIRCLE = ["", "①", "②", "③", "④", "⑤"];
  const LEVEL = { 2: "기출 수준", 3: "고난도" };

  // ── 저장(이 브라우저에만) ──
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  };
  const progress = () => store.get("deep.progress", {});
  function saveResult(id, chosen, ok) {
    const p = progress();
    const prev = p[id] || { n: 0, c: 0 };
    p[id] = { last: chosen, ok, n: prev.n + 1, c: prev.c + (ok ? 1 : 0), at: Date.now() };
    store.set("deep.progress", p);
  }

  // ── 테마 ──
  const applyTheme = (t) => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; };
  applyTheme(store.get("deep.theme", null));
  $(".theme").addEventListener("click", () => {
    const dark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    applyTheme(next); store.set("deep.theme", next);
  });

  // ── 데이터 ──
  const cache = {};
  const fetchJson = (u) => (cache[u] ||= fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); }));
  let S = null; // structure
  let QS = null; // questions
  const groups = {}; // g → {concepts, byId, terms(sorted)}
  const conceptGroup = {}; // cid → g

  async function boot() {
    [S, QS] = await Promise.all([fetchJson("/data/structure.json"), fetchJson("/data/questions.json")]);
    $("#foot-v").textContent = `개념 출처: CPA Concept Lab 콘텐츠 v${S.contentVersion} · 상법 조문: ${S.lawVersion}`;
  }
  async function loadGroup(g) {
    if (groups[g]) return groups[g];
    const d = await fetchJson(`/data/concepts-${g}.json`);
    const byId = {};
    d.concepts.forEach((c) => { byId[c.id] = c; conceptGroup[c.id] = g; });
    const terms = Object.keys(d.terms).sort((a, b) => b.length - a.length).map((t) => [t, d.terms[t]]);
    return (groups[g] = { concepts: d.concepts, byId, terms });
  }
  const chapterTitle = (id) => (S.chapters.find((c) => c.id === id) || {}).t || id;
  const packName = (id) => (S.packs.find((p) => p.id === id) || {}).name || id;
  const groupName = (g) => (S.groups.find((x) => x.id === g) || {}).name || g;
  const groupOfPack = (p) => S.groups.find((x) => x.packs.includes(p)).id;

  // ── 문장 렌더링: 세그먼트 → HTML (명시 연결 + 개념 이름 자동 연결 + 형광펜·번호) ──
  function autoLink(text, G, prefer) {
    if (!G || text.length < 3) return esc(text);
    const hits = [];
    const taken = new Array(text.length).fill(false);
    for (const [term, ids] of G.terms) {
      if (term.length > text.length) continue;
      let from = 0;
      while (true) {
        const i = text.indexOf(term, from);
        if (i < 0) break;
        let free = true;
        for (let k = i; k < i + term.length; k++) if (taken[k]) { free = false; break; }
        if (free) {
          for (let k = i; k < i + term.length; k++) taken[k] = true;
          const id = ids.find((x) => prefer && prefer.has(x)) || ids[0];
          hits.push([i, term.length, id, ids.length > 1 ? ids : null]);
        }
        from = i + term.length;
      }
    }
    if (!hits.length) return esc(text);
    hits.sort((a, b) => a[0] - b[0]);
    let out = "", pos = 0;
    for (const [i, len, id, alts] of hits) {
      out += esc(text.slice(pos, i));
      out += `<button type="button" class="term" data-cid="${id}"${alts ? ` data-alts="${alts.join(",")}"` : ""}>${esc(text.slice(i, i + len))}</button>`;
      pos = i + len;
    }
    return out + esc(text.slice(pos));
  }
  function segHtml(g, G, prefer) {
    if (g.cid) return `<button type="button" class="term explicit" data-cid="${esc(g.cid)}">${esc(g.t)}</button>`;
    return autoLink(g.t, G, prefer).replace(/\n/g, "<br>");
  }
  function render(segs, G, prefer) {
    // 같은 형광펜(같은 단계 묶음)이 이어지는 구간을 하나의 mark 로 묶고 끝에 단계 번호를 단다
    let out = "";
    for (let i = 0; i < segs.length;) {
      const hl = segs[i].hl;
      if (!hl) { out += segHtml(segs[i], G, prefer); i++; continue; }
      const key = hl.join(",");
      let inner = "";
      while (i < segs.length && segs[i].hl && segs[i].hl.join(",") === key) { inner += segHtml(segs[i], G, prefer); i++; }
      const badges = hl.map((n) => `<span class="num s${n}">${n}</span>`).join("");
      out += `<mark class="hl s${hl[0]}" data-steps="${key}">${inner}<sup class="badge" aria-label="풀이 ${key}단계">${badges}</sup></mark>`;
    }
    return out;
  }

  // ── 개념 창 ──
  const drawer = $("#drawer"), scrim = $("#scrim");
  const dHist = [];
  async function openConcept(cid, push = true) {
    const g = conceptGroup[cid] || (await findGroupOf(cid));
    if (!g) return;
    const G = await loadGroup(g);
    const c = G.byId[cid];
    if (!c) return;
    if (push) dHist.push(cid);
    $(".d-title", drawer).textContent = c.n;
    $(".d-back", drawer).hidden = dHist.length < 2;
    $("#drawer-body").innerHTML = conceptHtml(c, G, true);
    $("#drawer-body").scrollTop = 0;
    drawer.classList.add("open"); drawer.setAttribute("aria-hidden", "false"); scrim.hidden = false;
    $(".d-close", drawer).focus({ preventScroll: true });
  }
  async function findGroupOf(cid) {
    for (const g of S.groups.map((x) => x.id)) { const G = await loadGroup(g); if (G.byId[cid]) return g; }
    return null;
  }
  function closeDrawer() { drawer.classList.remove("open"); drawer.setAttribute("aria-hidden", "true"); scrim.hidden = true; dHist.length = 0; }
  $(".d-close", drawer).addEventListener("click", closeDrawer);
  scrim.addEventListener("click", closeDrawer);
  $(".d-back", drawer).addEventListener("click", () => { dHist.pop(); const prev = dHist[dHist.length - 1]; if (prev) openConcept(prev, false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && drawer.classList.contains("open")) closeDrawer(); });

  function conceptHtml(c, G, inDrawer) {
    const qs = (QS.byConcept[c.id] || []);
    const secs = (c.secs || []).filter((s) => s.ty !== "DEFINITION").map((s, i) => `
      <details class="dsec"${i < 2 ? " open" : ""}><summary>${esc(s.ti)}</summary>
        ${s.b ? `<p>${autoLink(s.b, G, new Set([c.id]))}</p>` : ""}
        ${(s.f || []).map((f) => `<div class="formula">${esc(f)}</div>`).join("")}
        ${s.j ? `<table class="je"><thead><tr><th>차변</th><th>대변</th><th>금액</th></tr></thead><tbody>${s.j.map((l) => `<tr><td>${esc(l.dr)}</td><td>${esc(l.cr)}</td><td>${esc(l.amount)}</td></tr>`).join("")}</tbody></table>` : ""}
      </details>`).join("");
    const rel = (c.rel || []).filter((r) => G.byId[r]).map((r) => `<button type="button" class="chip" data-cid="${r}">${esc(G.byId[r].n)}</button>`).join("");
    return `
      ${inDrawer ? `<h2>${esc(c.n)}</h2>` : `<h1>${esc(c.n)}</h1>`}
      ${c.en ? `<p class="en">${esc(c.en)}</p>` : ""}
      <p class="qhead"><span class="pill">${esc(packName(c.p))}</span><span>${esc(chapterTitle(c.ch))}</span>${c.arts ? `<span>${esc(c.arts.join(" "))}</span>` : ""}</p>
      <h3>정의</h3><p>${autoLink(c.d, G, new Set([c.id]))}</p>
      <h3>간단 요약</h3><div class="summary">${autoLink(c.sum, G, new Set([c.id]))}</div>
      ${c.rv ? `<p class="review"><b>확인 필요</b> · ${esc(c.rv)}</p>` : ""}
      ${secs ? `<h3>상세 학습</h3>${secs}` : ""}
      ${rel ? `<h3>관련 개념</h3><div class="rel">${rel}</div>` : ""}
      ${qs.length ? `<h3>이 개념을 쓰는 심화 문제</h3><ul class="qlist">${qs.map((id) => qLink(QS.questions.find((q) => q.id === id))).join("")}</ul>` : ""}
      ${c.std ? `<p class="refs">기준: ${esc(c.std)}</p>` : ""}
      ${inDrawer ? `<p><a class="btn small" href="#/c/${c.id}">개념 페이지로 열기</a></p>` : ""}`;
  }

  // 화면 어디서든 개념 단어·칩 클릭 → 개념 창
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-cid]");
    if (!t) return;
    e.preventDefault();
    openConcept(t.dataset.cid);
  });

  // ── 화면들 ──
  const main = $("#main");
  function setNav(k) { document.querySelectorAll(".nav a").forEach((a) => (a.dataset.nav === k ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"))); }

  function home() {
    setNav("");
    const cards = S.groups.map((g) => {
      const n = S.counts[g.id];
      return `<section class="card subj"><h3>${esc(g.name)}</h3>
        <div class="n">개념 ${n.concepts.toLocaleString()}개 · 심화 문제 ${n.questions}개</div>
        <div class="row"><a class="btn primary" href="#/q?g=${g.id}">문제 풀기</a><a class="btn" href="#/c?g=${g.id}">개념 보기</a></div></section>`;
    }).join("");
    main.innerHTML = `<div class="hero"><h1>CPA 심화 학습</h1><p class="sub">회계학·재무관리·상법 개념 전체와 기출 수준 심화 문제를 단계별 해설로 공부합니다.</p></div>
      <div class="grid3">${cards}</div>
      <section class="card howto"><b>이렇게 쓰세요</b><ol>
        <li>문제 속 밑줄 단어를 누르면 그 개념 설명이 바로 열립니다.</li>
        <li>답을 고르고 <b>정답 확인</b>을 누르면 해설이 열립니다. 풀이는 1, 2, 3 순서대로 적혀 있습니다.</li>
        <li>해설이 열리면 문제 본문에 풀이 단계별 색 형광펜과 번호가 표시됩니다. 풀이 단계를 누르면 그 단계에서 볼 곳만 강조됩니다.</li>
        <li>해설 위의 <b>사용된 개념</b>에서 이 문제를 푸는 데 필요한 개념을 한 번에 볼 수 있습니다.</li>
        <li>문제마다 <b>계산기</b>와 <b>투명 메모</b>를 쓸 수 있습니다. 메모는 펜·형광펜으로 쓰거나, <b>글상자</b>를 고른 뒤 원하는 곳을 눌러 바로 타이핑합니다.</li>
        <li><b>오답</b> 메뉴에서 단원별로 틀린 문제만 다시 풀 수 있습니다.</li>
      </ol><p class="hint">풀이 기록은 이 브라우저에만 저장됩니다.</p></section>`;
  }

  function params() { const q = location.hash.split("?")[1] || ""; return Object.fromEntries(new URLSearchParams(q)); }
  function qLink(q) {
    if (!q) return "";
    const p = progress()[q.id];
    const st = p ? (p.ok ? `<span class="status ok">정답</span>` : `<span class="status bad">오답</span>`) : `<span class="status new">안 푼 문제</span>`;
    return `<li class="card qitem"><a href="#/q/${q.id}"><span class="id">${q.id}</span><span><span class="ttl">${esc(q.title || "")}</span><br><span class="meta"><span class="pill${q.lv === 3 ? " lv3" : ""}">${LEVEL[q.lv]}</span>${esc(groupName(q.g))} · ${esc(chapterTitle(q.ch))}${q.calc ? " · 계산" : ""}</span></span>${st}</a></li>`;
  }
  function filtered(p) {
    const pr = progress();
    return QS.questions.filter((q) => (!p.g || q.g === p.g) && (!p.ch || q.ch === p.ch) && (!p.lv || String(q.lv) === p.lv)
      && (!p.st || (p.st === "new" ? !pr[q.id] : p.st === "bad" ? pr[q.id] && !pr[q.id].ok : pr[q.id] && pr[q.id].ok)));
  }

  function qList() {
    setNav("q");
    const p = params();
    const list = filtered(p);
    sessionStorage.setItem("deep.list", JSON.stringify(list.map((q) => q.id)));
    sessionStorage.removeItem("deep.session");
    const chs = [...new Set(QS.questions.filter((q) => !p.g || q.g === p.g).map((q) => q.ch))];
    const link = (o) => "#/q?" + new URLSearchParams(Object.fromEntries(Object.entries({ ...p, ...o }).filter(([, v]) => v))).toString();
    const pr = progress();
    const solved = list.filter((q) => pr[q.id]).length, right = list.filter((q) => pr[q.id] && pr[q.id].ok).length;
    main.innerHTML = `<h1>심화 문제</h1>
      <div class="tabs" role="tablist">${[["", "전체"], ...S.groups.map((g) => [g.id, g.name])].map(([id, n]) => `<a class="tab" role="tab" aria-selected="${(p.g || "") === id}" href="${link({ g: id, ch: "" })}">${esc(n)}</a>`).join("")}</div>
      <div class="filters">
        <select aria-label="단원" id="f-ch"><option value="">모든 단원</option>${chs.map((c) => `<option value="${c}"${p.ch === c ? " selected" : ""}>${esc(chapterTitle(c))}</option>`).join("")}</select>
        <select aria-label="난이도" id="f-lv"><option value="">모든 난이도</option><option value="2"${p.lv === "2" ? " selected" : ""}>기출 수준</option><option value="3"${p.lv === "3" ? " selected" : ""}>고난도</option></select>
        <select aria-label="풀이 상태" id="f-st"><option value="">모든 문제</option><option value="new"${p.st === "new" ? " selected" : ""}>안 푼 문제</option><option value="bad"${p.st === "bad" ? " selected" : ""}>틀린 문제</option><option value="ok"${p.st === "ok" ? " selected" : ""}>맞힌 문제</option></select>
      </div>
      <p class="sub">${list.length}문제 · 푼 문제 ${solved} · 정답 ${right}${(() => {
        const w = wrongIds(QS.questions.filter((q) => (!p.g || q.g === p.g) && (!p.ch || q.ch === p.ch)));
        return w.length ? ` <button type="button" class="btn small" id="go-wrong">${p.ch ? "이 단원" : "이 목록"} 오답만 풀기 (${w.length})</button>` : "";
      })()}</p>
      ${list.length ? `<ul class="qlist">${list.map(qLink).join("")}</ul>` : `<p class="empty">조건에 맞는 문제가 없습니다.</p>`}`;
    ["ch", "lv", "st"].forEach((k) => $(`#f-${k}`).addEventListener("change", (e) => { location.hash = link({ [k]: e.target.value }); }));
    const gw = $("#go-wrong");
    if (gw) gw.addEventListener("click", () => {
      const ids = wrongIds(QS.questions.filter((q) => (!p.g || q.g === p.g) && (!p.ch || q.ch === p.ch)));
      startSession(ids, p.ch ? `${groupName(QS.questions.find((q) => q.id === ids[0]).g)} · ${chapterTitle(p.ch)}` : p.g ? groupName(p.g) : "전체");
    });
  }

  async function qView(id) {
    setNav("q");
    const q = QS.questions.find((x) => x.id === id);
    if (!q) { main.innerHTML = `<p class="empty">문제를 찾을 수 없습니다. <a href="#/q">문제 목록</a></p>`; return; }
    const G = await loadGroup(q.g);
    const prefer = new Set(q.used);
    const session = JSON.parse(sessionStorage.getItem("deep.session") || "null");
    const inSession = session && session.ids.includes(id);
    const ids = inSession ? session.ids : JSON.parse(sessionStorage.getItem("deep.list") || "null") || QS.questions.map((x) => x.id);
    const at = ids.indexOf(id);
    const prev = at > 0 ? ids[at - 1] : null, next = at >= 0 && at < ids.length - 1 ? ids[at + 1] : null;
    const data = q.data ? `<div class="tblwrap"><table class="datatbl"><thead><tr>${q.data[0].map((c) => `<th>${render(c, G, prefer)}</th>`).join("")}</tr></thead><tbody>${q.data.slice(1).map((r) => `<tr>${r.map((c) => `<td>${render(c, G, prefer)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : "";
    main.innerHTML = `
      <p class="qhead"><a href="#/q?g=${q.g}">${esc(groupName(q.g))}</a><span>·</span><a href="#/q?g=${q.g}&ch=${q.ch}">${esc(chapterTitle(q.ch))}</a><span class="pill${q.lv === 3 ? " lv3" : ""}">${LEVEL[q.lv]}</span><span class="id">${q.id}</span></p>
      ${inSession ? `<div class="sessbar" role="status"><b>오답 학습</b> ${esc(session.title)} · ${at + 1} / ${ids.length}<a class="btn small" href="#/w">오답 노트</a></div>` : ""}
      <h1>${esc(q.title || "문제")}</h1>
      <div class="qtools" role="toolbar" aria-label="풀이 도구">
        <button type="button" class="tbtn" id="t-calc" aria-pressed="false">🧮 계산기</button>
        <button type="button" class="tbtn" id="t-memo" aria-pressed="false">✎ 메모</button>
        <span class="memo-flag" id="memo-flag" hidden>이 문제에 메모가 있습니다</span>
      </div>
      <article class="card qbox" id="qbox">
        <p class="stem">${render(q.stem, G, prefer)}</p>
        ${data}
        <ol class="choices" role="radiogroup" aria-label="보기">${q.choices.map((c, i) => `
          <li><label class="choice" data-i="${i + 1}"><input type="radio" name="ans" value="${i + 1}"><span class="no">${i + 1}</span><span class="ct">${render(c, G, prefer)}</span></label></li>`).join("")}
        </ol>
        <div class="actions"><button class="btn primary" id="check" type="button" disabled>정답 확인</button><button class="btn" id="peek" type="button">해설만 보기</button></div>
        <div id="verdict"></div>
      </article>
      <section id="sol"></section>
      <nav class="pager">${prev ? `<a class="btn" href="#/q/${prev}">‹ 이전 문제</a>` : "<span></span>"}<a class="btn" href="${inSession ? "#/w" : "#/q"}">${inSession ? "오답 노트" : "목록"}</a>${next ? `<a class="btn" href="#/q/${next}">다음 문제 ›</a>` : inSession ? `<a class="btn primary" href="#/w">오답 학습 끝</a>` : "<span></span>"}</nav>`;
    const box = $("#qbox");
    let chosen = null;
    // 풀이 도구: 계산기(화면 전체에서 하나), 투명 메모(문제마다 따로 저장)
    const tCalc = $("#t-calc"), tMemo = $("#t-memo");
    tCalc.setAttribute("aria-pressed", String(DeepTools.Calc.isOpen()));
    tCalc.addEventListener("click", () => DeepTools.Calc.toggle());
    memo = DeepTools.Memo(box, q.id, (has, mode) => {
      $("#memo-flag").hidden = !has;
      if (mode !== undefined) { tMemo.setAttribute("aria-pressed", String(mode !== "off")); tMemo.textContent = mode !== "off" ? "✎ 메모 끝내기" : "✎ 메모"; }
    });
    $("#memo-flag").hidden = !memo.hasContent();
    tMemo.addEventListener("click", () => memo.setMode(memo.mode === "off" ? "pen" : "off"));
    box.addEventListener("change", (e) => {
      if (!e.target.matches('input[name="ans"]') || box.classList.contains("done")) return;
      chosen = Number(e.target.value);
      box.querySelectorAll(".choice").forEach((l) => l.classList.toggle("sel", Number(l.dataset.i) === chosen));
      $("#check").disabled = false;
    });
    // 보기 안의 개념 단어를 누르면 보기 선택 대신 개념 창만 연다
    box.addEventListener("click", (e) => { if (e.target.closest(".term") && e.target.closest(".choice")) e.preventDefault(); }, true);
    $("#check").addEventListener("click", () => { if (chosen) finish(chosen); });
    $("#peek").addEventListener("click", () => finish(null));
    function finish(choice) {
      box.classList.add("done", "reveal");
      box.querySelectorAll("input").forEach((i) => (i.disabled = true));
      box.querySelectorAll(".choice").forEach((l) => {
        const i = Number(l.dataset.i);
        if (i === q.a) l.classList.add("right"); else if (i === choice) l.classList.add("wrong");
      });
      $("#check").disabled = true; $("#peek").disabled = true;
      if (choice != null) {
        const ok = choice === q.a;
        saveResult(q.id, choice, ok);
        const out = inSession && ok ? " 오답 목록에서 빠졌습니다." : "";
        $("#verdict").innerHTML = `<div class="verdict ${ok ? "ok" : "bad"}" role="status">${ok ? "정답입니다." + out : `오답입니다. 정답은 ${CIRCLE[q.a]}번입니다.`}</div>`;
      } else {
        $("#verdict").innerHTML = `<div class="verdict ok" role="status">정답은 ${CIRCLE[q.a]}번입니다.</div>`;
      }
      solution(q, G, prefer);
    }
  }

  function solution(q, G, prefer) {
    const chips = (ids) => ids.filter((c) => G.byId[c]).map((c) => `<button type="button" class="chip" data-cid="${c}">${esc(G.byId[c].n)}<span class="cid">${c}</span></button>`).join("");
    $("#sol").innerHTML = `<div class="card sol">
      <h2>해설</h2>
      <p class="hint">문제 본문의 색 형광펜과 번호는 아래 풀이 단계와 같은 번호입니다. 단계를 누르면 그 단계에서 볼 곳만 강조됩니다.</p>
      <h3>사용된 개념</h3><div class="used">${chips(q.used)}</div>
      <ol class="steps">${q.steps.map((s) => `
        <li class="step" data-n="${s.n}" tabindex="0" aria-label="풀이 ${s.n}단계: ${esc(s.t)}">
          <span class="big num s${s.n}">${s.n}</span>
          <div><h3>${esc(s.t)}</h3><p>${render(s.b, G, prefer)}</p>${s.c.length ? `<div class="sc">${chips(s.c)}</div>` : ""}</div>
        </li>`).join("")}</ol>
      ${q.refs.length ? `<p class="refs">근거: ${q.refs.map(esc).join(" · ")}</p>` : ""}
    </div>`;
    const box = $("#qbox");
    const focus = (n) => {
      const same = box.dataset.focus === String(n);
      document.querySelectorAll(".step").forEach((s) => s.classList.toggle("on", !same && s.dataset.n === String(n)));
      if (same) { delete box.dataset.focus; box.querySelectorAll("mark.hl").forEach((m) => m.classList.remove("on")); return; }
      box.dataset.focus = n;
      let first = null;
      box.querySelectorAll("mark.hl").forEach((m) => {
        const on = m.dataset.steps.split(",").includes(String(n));
        m.classList.toggle("on", on);
        if (on && !first) first = m;
      });
      if (first && first.getBoundingClientRect().top < 60) first.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    document.querySelectorAll(".step").forEach((el) => {
      el.addEventListener("click", (e) => { if (!e.target.closest("[data-cid]")) focus(el.dataset.n); });
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); focus(el.dataset.n); } });
    });
  }

  // ── 오답 노트 ──
  // 마지막 풀이가 오답인 문제 = 현재 오답. 다시 풀어 맞히면 빠진다(기록은 남음).
  function wrongIds(list) { const pr = progress(); return list.filter((q) => pr[q.id] && !pr[q.id].ok).map((q) => q.id); }
  function startSession(ids, title) {
    if (!ids.length) return;
    sessionStorage.setItem("deep.session", JSON.stringify({ title, ids }));
    location.hash = `#/q/${ids[0]}`;
  }
  function wrongPage() {
    setNav("w");
    const pr = progress();
    const cur = QS.questions.filter((q) => pr[q.id] && !pr[q.id].ok);
    const fixed = QS.questions.filter((q) => pr[q.id] && pr[q.id].ok && pr[q.id].n > pr[q.id].c);
    const groupsHtml = S.groups.map((g) => {
      const qs = QS.questions.filter((q) => q.g === g.id);
      const order = S.chapters.map((c) => c.id);
      const chs = [...new Set(qs.map((q) => q.ch))].sort((x, y) => order.indexOf(x) - order.indexOf(y));
      const rows = chs.map((ch) => {
        const inCh = qs.filter((q) => q.ch === ch);
        const w = wrongIds(inCh), solved = inCh.filter((q) => pr[q.id]).length;
        return `<tr><th scope="row"><a href="#/q?g=${g.id}&ch=${ch}">${esc(chapterTitle(ch))}</a></th><td>${solved} / ${inCh.length}</td><td class="${w.length ? "wc" : ""}">${w.length}</td>
          <td>${w.length ? `<button type="button" class="btn small primary" data-start="${g.id}|${ch}">오답 풀기</button>` : `<span class="muted">—</span>`}</td></tr>`;
      }).join("");
      const gw = wrongIds(qs);
      return `<section class="card wsec"><div class="wsec-h"><h2>${esc(g.name)}</h2>${gw.length ? `<button type="button" class="btn small" data-start="${g.id}|">${esc(g.name)} 오답 전체 (${gw.length})</button>` : ""}</div>
        <div class="tblwrap"><table class="datatbl wtbl"><thead><tr><th>단원</th><th>푼 문제</th><th>현재 오답</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
    }).join("");
    main.innerHTML = `<h1>오답 노트</h1>
      <p class="sub">현재 오답 ${cur.length}문제 · 다시 풀어 맞힌 문제 ${fixed.length}문제. 단원을 골라 틀린 문제만 다시 풀 수 있습니다. 다시 맞히면 오답에서 빠집니다.</p>
      ${cur.length ? "" : `<p class="card empty">아직 오답이 없습니다. <a href="#/q">문제 풀러 가기</a></p>`}
      ${groupsHtml}
      ${fixed.length ? `<h2>다시 맞힌 문제</h2><ul class="qlist">${fixed.map(qLink).join("")}</ul>` : ""}`;
    main.querySelectorAll("[data-start]").forEach((b) => b.addEventListener("click", () => {
      const [g, ch] = b.dataset.start.split("|");
      const ids = wrongIds(QS.questions.filter((q) => q.g === g && (!ch || q.ch === ch)));
      startSession(ids, ch ? `${groupName(g)} · ${chapterTitle(ch)}` : `${groupName(g)} 전체`);
    }));
  }

  async function cList() {
    setNav("c");
    const p = params();
    const g = p.g || "ACC";
    const G = await loadGroup(g);
    const packs = S.groups.find((x) => x.id === g).packs;
    const chs = S.chapters.filter((c) => packs.includes(c.p));
    const qtext = (p.s || "").trim();
    let list = G.concepts;
    if (p.ch) list = list.filter((c) => c.ch === p.ch);
    if (qtext) {
      const k = qtext.toLowerCase();
      list = G.concepts.filter((c) => c.n.toLowerCase().includes(k) || c.en.toLowerCase().includes(k) || c.id.toLowerCase() === k)
        .concat(G.concepts.filter((c) => !(c.n.toLowerCase().includes(k) || c.en.toLowerCase().includes(k)) && c.d.includes(qtext)));
    }
    const secT = Object.fromEntries(S.sections.map((s) => [s.id, s.t]));
    const link = (o) => "#/c?" + new URLSearchParams(Object.fromEntries(Object.entries({ g, ...p, ...o }).filter(([, v]) => v))).toString();
    let lastSec = null;
    const items = (qtext || p.ch ? list : list.slice(0, 0)).map((c) => {
      const head = !qtext && c.sec !== lastSec ? `<li class="secgroup">${esc(secT[c.sec] || "")}</li>` : "";
      lastSec = c.sec;
      return `${head}<li class="card"><a href="#/c/${c.id}"><span class="cn">${esc(c.n)}</span> <span class="id">${c.id}</span><br><span class="cs">${esc(c.d)}</span></a></li>`;
    }).join("");
    main.innerHTML = `<h1>개념</h1>
      <div class="tabs" role="tablist">${S.groups.map((x) => `<a class="tab" role="tab" aria-selected="${x.id === g}" href="#/c?g=${x.id}">${esc(x.name)} ${S.counts[x.id].concepts}</a>`).join("")}</div>
      <div class="filters"><input type="search" id="f-s" placeholder="개념 이름·영문·정의로 찾기" value="${esc(qtext)}" aria-label="개념 검색"></div>
      <div class="clayout">
        <nav class="card ctree" aria-label="단원">${packs.map((pk) => `<div class="pk">${esc(packName(pk))}</div>${chs.filter((c) => c.p === pk).map((c) => `<button type="button" data-ch="${c.id}" aria-current="${p.ch === c.id}">${esc(c.t)}</button>`).join("")}`).join("")}</nav>
        <div>${qtext ? `<p class="sub">‘${esc(qtext)}’ 검색 결과 ${list.length}개</p>` : p.ch ? `<p class="sub">${esc(chapterTitle(p.ch))} · ${list.length}개</p>` : `<p class="sub">왼쪽에서 단원을 고르거나 검색하세요. ${esc(groupName(g))} 개념 ${G.concepts.length}개.</p>`}
          <ul class="clist">${items}</ul></div>
      </div>`;
    main.querySelectorAll(".ctree button").forEach((b) => b.addEventListener("click", () => { location.hash = link({ ch: b.dataset.ch, s: "" }); }));
    let t;
    $("#f-s").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { history.replaceState(null, "", link({ s: e.target.value, ch: "" })); cList().then(() => { const i = $("#f-s"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 250); });
  }

  async function cView(id) {
    setNav("c");
    const g = await findGroupOf(id);
    if (!g) { main.innerHTML = `<p class="empty">개념을 찾을 수 없습니다. <a href="#/c">개념 목록</a></p>`; return; }
    const G = await loadGroup(g);
    const c = G.byId[id];
    main.innerHTML = `<p class="qhead"><a href="#/c?g=${g}">${esc(groupName(g))}</a><span>·</span><a href="#/c?g=${g}&ch=${c.ch}">${esc(chapterTitle(c.ch))}</a></p><article class="card cpage">${conceptHtml(c, G, false)}</article>`;
  }

  let memo = null;
  async function route() {
    closeDrawer();
    if (memo) { memo.destroy(); memo = null; }
    const h = location.hash.replace(/^#/, "") || "/";
    const path = h.split("?")[0];
    try {
      if (path === "/") home();
      else if (path === "/q") qList();
      else if (path.startsWith("/q/")) await qView(decodeURIComponent(path.slice(3)));
      else if (path === "/w") wrongPage();
      else if (path === "/c") await cList();
      else if (path.startsWith("/c/")) await cView(decodeURIComponent(path.slice(3)));
      else home();
    } catch (e) {
      main.innerHTML = `<p class="empty">화면을 불러오지 못했습니다. 새로고침해 주세요.</p>`;
      console.error(e);
    }
    if (!path.startsWith("/c") || !params().s) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
  }

  if (window.DeepTools) DeepTools.Calc.onChange((open) => { const b = $("#t-calc"); if (b) b.setAttribute("aria-pressed", String(open)); });
  boot().then(() => { window.addEventListener("hashchange", route); route(); })
    .catch(() => { main.innerHTML = `<p class="empty">데이터를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.</p>`; });
})();
