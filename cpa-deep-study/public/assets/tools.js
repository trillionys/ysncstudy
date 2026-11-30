/* 문제 풀이 도구: 계산기 + 투명 메모(펜·형광펜·지우개 / 텍스트 상자). window.DeepTools 로 노출 */
(() => {
  "use strict";
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가 */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* 무시 */ } },
  };
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  // ───────────── 계산기 ─────────────
  // 사칙연산·괄호·%(뒤에 붙이면 ÷100)·거듭제곱(^). 부동소수 오차는 유효숫자 12자리로 정리한다.
  function tokenize(s) {
    const t = [];
    const src = s.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/,/g, "");
    for (let i = 0; i < src.length;) {
      const c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      if (/[0-9.]/.test(c)) {
        let j = i; while (j < src.length && /[0-9.]/.test(src[j])) j++;
        const v = src.slice(i, j);
        if ((v.match(/\./g) || []).length > 1) throw new Error("숫자 형식");
        t.push({ k: "n", v: parseFloat(v) }); i = j; continue;
      }
      if ("+-*/^()%".includes(c)) { t.push({ k: "o", v: c }); i++; continue; }
      throw new Error("알 수 없는 문자");
    }
    return t;
  }
  function evaluate(expr) {
    const toks = tokenize(expr);
    let i = 0;
    const peek = () => toks[i], take = () => toks[i++];
    const prim = () => {
      const t = take();
      if (!t) throw new Error("식이 끝남");
      if (t.k === "n") return post(t.v);
      if (t.v === "(") { const v = add(); if (!take() || toks[i - 1].v !== ")") throw new Error("괄호"); return post(v); }
      if (t.v === "-") return -pow();
      if (t.v === "+") return unary();
      throw new Error("식 오류");
    };
    const post = (v) => { while (peek() && peek().v === "%") { take(); v /= 100; } return v; };
    const unary = () => prim();
    const pow = () => { const b = unary(); if (peek() && peek().v === "^") { take(); return Math.pow(b, pow()); } return b; };
    const mul = () => {
      let v = pow();
      while (peek() && (peek().v === "*" || peek().v === "/" || (peek().k === "n") || peek().v === "(")) {
        if (peek().k === "n" || peek().v === "(") { v *= pow(); continue; } // 2(3) 같은 곱셈 생략
        const o = take().v, r = pow();
        if (o === "/" && r === 0) throw new Error("0으로 나눔");
        v = o === "*" ? v * r : v / r;
      }
      return v;
    };
    const add = () => { let v = mul(); while (peek() && (peek().v === "+" || peek().v === "-")) { const o = take().v, r = mul(); v = o === "+" ? v + r : v - r; } return v; };
    const v = add();
    if (i < toks.length) throw new Error("식 오류");
    if (!isFinite(v)) throw new Error("계산 불가");
    return parseFloat(v.toPrecision(12));
  }
  const fmt = (v) => {
    const [a, b] = String(v).includes("e") ? [String(v), ""] : String(v).split(".");
    return (a.includes("e") ? a : Number(a).toLocaleString("en-US")) + (b ? "." + b : "");
  };

  const Calc = (() => {
    let panel = null, expr = "", last = null, hist = store.get("deep.calc.hist", []);
    const keys = ["C", "(", ")", "⌫", "÷", "7", "8", "9", "%", "×", "4", "5", "6", "^", "−", "1", "2", "3", "±", "+", "0", "00", ".", "ANS", "="];
    function build() {
      panel = el("div", "calc", `
        <div class="calc-head" title="끌어서 옮기기"><b>계산기</b><span class="calc-hint">키보드 입력 가능</span><button type="button" class="calc-x" aria-label="계산기 닫기">×</button></div>
        <div class="calc-screen"><div class="calc-expr" aria-label="입력한 식"></div><div class="calc-res" aria-live="polite"></div></div>
        <div class="calc-keys">${keys.map((k) => `<button type="button" data-k="${k}" class="${k === "=" ? "eq" : /[0-9.]|00/.test(k) && k !== "ANS" ? "num" : "op"}">${k}</button>`).join("")}</div>
        <div class="calc-hist" aria-label="계산 기록"></div>`);
      panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "계산기"); panel.tabIndex = -1;
      document.body.appendChild(panel);
      panel.querySelector(".calc-x").addEventListener("click", close);
      panel.querySelector(".calc-keys").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) press(b.dataset.k); });
      panel.querySelector(".calc-hist").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { expr += b.dataset.v; paint(); } });
      panel.addEventListener("keydown", onKey);
      drag(panel, panel.querySelector(".calc-head"));
      const pos = store.get("deep.calc.pos", null);
      if (pos) place(pos.x, pos.y);
      paint();
    }
    function place(x, y) {
      const w = panel.offsetWidth || 260, h = panel.offsetHeight || 360;
      x = Math.min(Math.max(4, x), window.innerWidth - w - 4); y = Math.min(Math.max(4, y), window.innerHeight - h - 4);
      Object.assign(panel.style, { left: x + "px", top: y + "px", right: "auto", bottom: "auto" });
    }
    function drag(box, handle) {
      handle.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button")) return;
        const r = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        handle.setPointerCapture(e.pointerId);
        const mv = (ev) => place(ev.clientX - dx, ev.clientY - dy);
        const up = () => { handle.removeEventListener("pointermove", mv); handle.removeEventListener("pointerup", up); const r2 = box.getBoundingClientRect(); store.set("deep.calc.pos", { x: r2.left, y: r2.top }); };
        handle.addEventListener("pointermove", mv); handle.addEventListener("pointerup", up);
      });
    }
    function onKey(e) {
      const map = { Enter: "=", "=": "=", Backspace: "⌫", Escape: "C", Delete: "C", "*": "×", "/": "÷", "-": "−", "+": "+", "%": "%", "(": "(", ")": ")", ".": ".", "^": "^" };
      if (/^[0-9]$/.test(e.key)) { press(e.key); e.preventDefault(); return; }
      if (map[e.key]) { if (e.key === "Escape" && !expr) { close(); return; } press(map[e.key]); e.preventDefault(); }
    }
    function preview() { try { return expr ? fmt(evaluate(expr)) : ""; } catch { return ""; } }
    function paint() {
      panel.querySelector(".calc-expr").textContent = expr || "0";
      panel.querySelector(".calc-res").textContent = preview() ? "= " + preview() : "";
      panel.querySelector(".calc-hist").innerHTML = hist.slice(0, 4).map((h) => `<button type="button" data-v="${h.v}" title="결과를 식에 넣기">${h.e} = <b>${fmt(h.v)}</b></button>`).join("");
    }
    function press(k) {
      const ops = "+−×÷^";
      if (k === "C") expr = "";
      else if (k === "⌫") expr = expr.slice(0, -1);
      else if (k === "ANS") { if (last != null) expr += String(last); }
      else if (k === "±") { expr = expr ? `−(${expr})` : "−"; }
      else if (k === "=") {
        try {
          const v = evaluate(expr);
          hist.unshift({ e: expr, v }); hist = hist.slice(0, 8); store.set("deep.calc.hist", hist);
          last = v; expr = String(v);
        } catch (err) { panel.querySelector(".calc-res").textContent = "계산할 수 없는 식입니다"; return; }
      } else if (ops.includes(k) && expr === "" && last != null && k !== "−") expr = String(last) + k;
      else expr += k;
      paint();
    }
    function open() { if (!panel) build(); panel.hidden = false; document.body.classList.add("calc-on"); panel.focus({ preventScroll: true }); sync(); }
    function close() { if (panel) panel.hidden = true; document.body.classList.remove("calc-on"); sync(); }
    function toggle() { if (panel && !panel.hidden) close(); else open(); }
    const listeners = new Set();
    function sync() { listeners.forEach((f) => f(isOpen())); }
    const isOpen = () => !!panel && !panel.hidden;
    return { open, close, toggle, isOpen, onChange: (f) => listeners.add(f), evaluate };
  })();

  // ───────────── 투명 메모 ─────────────
  // host(문제 카드) 위에 캔버스와 텍스트 상자 층을 덮는다. 좌표는 host 기준 px 이며 저장 당시 폭(w)으로 비율 조정해 다시 그린다.
  const PENS = { red: "#e03131", blue: "#1c64d9", black: "#1b1f24" };
  function Memo(host, key, onState) {
    const skey = "deep.memo." + key;
    let data = store.get(skey, null) || { w: 0, strokes: [], texts: [] };
    let mode = "off", color = "red", size = 18;
    const undo = [];
    const layer = el("div", "memo-layer");
    const canvas = el("canvas", "memo-canvas");
    const texts = el("div", "memo-texts");
    layer.append(canvas, texts);
    host.appendChild(layer);
    const ctx = canvas.getContext("2d");
    const bar = el("div", "memo-bar", `
      <div class="mb-group" role="group" aria-label="메모 도구">
        <button type="button" data-m="pen" title="펜">✎ 펜</button>
        <button type="button" data-m="hl" title="형광펜">▍형광펜</button>
        <button type="button" data-m="text" title="텍스트 상자: 원하는 곳을 눌러 입력">T 글상자</button>
        <button type="button" data-m="eraser" title="지우개(선 단위)">⌫ 지우개</button>
      </div>
      <div class="mb-group" role="group" aria-label="색">
        ${Object.keys(PENS).map((k) => `<button type="button" class="sw sw-${k}" data-c="${k}" aria-label="${{ red: "빨강", blue: "파랑", black: "검정" }[k]}"></button>`).join("")}
      </div>
      <div class="mb-group mb-size" role="group" aria-label="글자 크기">
        <button type="button" data-s="14">작게</button><button type="button" data-s="18">보통</button><button type="button" data-s="24">크게</button>
      </div>
      <div class="mb-group">
        <button type="button" data-a="undo" title="되돌리기">↶ 되돌리기</button>
        <button type="button" data-a="clear" title="이 문제 메모 모두 지우기">모두 지우기</button>
        <button type="button" data-a="done" class="mb-done">완료</button>
      </div>`);
    bar.hidden = true;
    document.body.appendChild(bar);

    const scale = () => (data.w ? host.clientWidth / data.w : 1);
    const save = () => {
      if (!data.strokes.length && !data.texts.length) store.del(skey); else store.set(skey, data);
      onState && onState(hasContent());
    };
    const snapshot = () => { undo.push(JSON.stringify(data)); if (undo.length > 60) undo.shift(); };
    const hasContent = () => data.strokes.length > 0 || data.texts.some((t) => t.t.trim());

    function fit() {
      const w = host.clientWidth, h = host.scrollHeight, dpr = window.devicePixelRatio || 1;
      if (!data.w) data.w = w;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = w + "px"; canvas.style.height = h + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redraw(); placeTexts();
    }
    function drawStroke(s, k) {
      if (s.pts.length < 1) return;
      ctx.save();
      ctx.lineCap = s.hl ? "butt" : "round"; ctx.lineJoin = "round";
      ctx.strokeStyle = s.hl ? "rgba(255, 214, 0, 0.38)" : PENS[s.c] || s.c;
      ctx.lineWidth = (s.hl ? 16 : 2.6) * k;
      if (s.hl) ctx.globalCompositeOperation = "multiply";
      ctx.beginPath();
      ctx.moveTo(s.pts[0][0] * k, s.pts[0][1] * k);
      if (s.pts.length === 1) ctx.lineTo(s.pts[0][0] * k + 0.1, s.pts[0][1] * k);
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i][0] * k, s.pts[i][1] * k);
      ctx.stroke();
      ctx.restore();
    }
    function redraw() {
      const k = scale();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      data.strokes.forEach((s) => drawStroke(s, k));
    }
    function placeTexts() {
      const k = scale();
      texts.querySelectorAll(".memo-tb").forEach((b) => {
        const t = data.texts[Number(b.dataset.i)];
        if (!t) return;
        Object.assign(b.style, { left: t.x * k + "px", top: t.y * k + "px", fontSize: t.s * Math.min(1, Math.max(0.75, k)) + "px", color: PENS[t.c] || t.c });
      });
    }
    function renderTexts() {
      texts.innerHTML = "";
      data.texts.forEach((t, i) => {
        const b = el("div", "memo-tb");
        b.dataset.i = i;
        const grip = el("span", "tb-grip", "⠿"); grip.title = "끌어서 옮기기"; grip.setAttribute("aria-hidden", "true");
        const body = el("div", "tb-body"); body.contentEditable = "true"; body.spellcheck = false; body.textContent = t.t;
        body.setAttribute("role", "textbox"); body.setAttribute("aria-label", "메모 글상자");
        const del = el("button", "tb-del", "×"); del.type = "button"; del.setAttribute("aria-label", "글상자 삭제");
        b.append(grip, body, del);
        texts.appendChild(b);
        body.addEventListener("focus", () => { b.classList.add("on"); body.dataset.before = JSON.stringify(data); });
        body.addEventListener("input", () => { t.t = body.innerText.replace(/\n$/, ""); save(); });
        body.addEventListener("blur", () => {
          b.classList.remove("on");
          if (!t.t.trim()) { data.texts.splice(i, 1); renderTexts(); save(); }
          else if (body.dataset.before && body.dataset.before !== JSON.stringify(data)) { undo.push(body.dataset.before); }
        });
        body.addEventListener("keydown", (e) => { if (e.key === "Escape") body.blur(); e.stopPropagation(); });
        del.addEventListener("pointerdown", (e) => e.preventDefault());
        del.addEventListener("click", () => { snapshot(); data.texts.splice(i, 1); renderTexts(); save(); });
        grip.addEventListener("pointerdown", (e) => {
          e.preventDefault(); e.stopPropagation();
          snapshot();
          const k = scale(), r = layer.getBoundingClientRect();
          const ox = e.clientX - r.left - t.x * k, oy = e.clientY - r.top - t.y * k;
          grip.setPointerCapture(e.pointerId);
          const mv = (ev) => { t.x = Math.max(0, (ev.clientX - r.left - ox) / k); t.y = Math.max(0, (ev.clientY - r.top - oy) / k); placeTexts(); };
          const up = () => { grip.removeEventListener("pointermove", mv); grip.removeEventListener("pointerup", up); save(); };
          grip.addEventListener("pointermove", mv); grip.addEventListener("pointerup", up);
        });
      });
      placeTexts();
    }

    // 그리기·지우기·글상자 만들기
    let cur = null;
    const pt = (e) => { const r = layer.getBoundingClientRect(), k = scale(); return [(e.clientX - r.left) / k, (e.clientY - r.top) / k]; };
    function eraseAt(p) {
      const k = scale(), r = 12 / k;
      const keep = data.strokes.filter((s) => !s.pts.some(([x, y]) => (x - p[0]) ** 2 + (y - p[1]) ** 2 < r * r));
      if (keep.length !== data.strokes.length) { data.strokes = keep; redraw(); return true; }
      return false;
    }
    layer.addEventListener("pointerdown", (e) => {
      if (mode === "off" || e.button > 0) return;
      if (mode === "text") {
        if (e.target.closest(".memo-tb")) return;
        e.preventDefault();
        snapshot();
        const [x, y] = pt(e);
        data.texts.push({ x, y: Math.max(0, y - size * 0.7), t: "", c: color, s: size });
        renderTexts();
        texts.lastElementChild.querySelector(".tb-body").focus();
        return;
      }
      e.preventDefault();
      layer.setPointerCapture(e.pointerId);
      snapshot();
      if (mode === "eraser") { eraseAt(pt(e)); cur = { erase: true }; return; }
      cur = { c: color, hl: mode === "hl", pts: [pt(e)] };
      data.strokes.push(cur);
      redraw();
    });
    layer.addEventListener("pointermove", (e) => {
      if (!cur) return;
      if (cur.erase) { eraseAt(pt(e)); return; }
      const p = pt(e), l = cur.pts[cur.pts.length - 1];
      if (cur.hl) { cur.pts[1] = [p[0], cur.pts[0][1]]; } // 형광펜은 수평선으로 반듯하게
      else if ((p[0] - l[0]) ** 2 + (p[1] - l[1]) ** 2 > 1.5) cur.pts.push(p);
      redraw();
    });
    const end = () => {
      if (!cur) return;
      if (!cur.erase && cur.pts.length === 1 && cur.hl) data.strokes.pop();
      if (cur.erase && undo.length && undo[undo.length - 1] === JSON.stringify(data)) undo.pop(); // 지운 것이 없으면 기록 안 함
      cur = null; save();
    };
    layer.addEventListener("pointerup", end);
    layer.addEventListener("pointercancel", end);

    function setMode(m) {
      mode = m;
      layer.dataset.mode = m;
      host.classList.toggle("memo-on", m !== "off");
      bar.hidden = m === "off";
      bar.querySelectorAll("[data-m]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === m)));
      bar.querySelector(".mb-size").hidden = m !== "text";
      document.activeElement && document.activeElement.closest && document.activeElement.closest(".memo-tb") && document.activeElement.blur();
      onState && onState(hasContent(), m);
    }
    function setColor(c) { color = c; bar.querySelectorAll("[data-c]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.c === c))); }
    function setSize(s) { size = s; bar.querySelectorAll("[data-s]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.s) === s))); }
    bar.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); }); // 글상자 포커스 유지
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.m) setMode(mode === b.dataset.m ? "off" : b.dataset.m);
      else if (b.dataset.c) {
        setColor(b.dataset.c);
        const f = document.activeElement && document.activeElement.closest(".memo-tb");
        if (f) { const t = data.texts[Number(f.dataset.i)]; t.c = b.dataset.c; placeTexts(); save(); }
      } else if (b.dataset.s) {
        setSize(Number(b.dataset.s));
        const f = document.activeElement && document.activeElement.closest(".memo-tb");
        if (f) { const t = data.texts[Number(f.dataset.i)]; t.s = Number(b.dataset.s); placeTexts(); save(); }
      } else if (b.dataset.a === "undo") { if (undo.length) { data = JSON.parse(undo.pop()); redraw(); renderTexts(); save(); } }
      else if (b.dataset.a === "clear") { if (hasContent() && confirm("이 문제의 메모를 모두 지울까요?")) { snapshot(); data.strokes = []; data.texts = []; redraw(); renderTexts(); save(); } }
      else if (b.dataset.a === "done") setMode("off");
    });

    const ro = new ResizeObserver(() => fit());
    ro.observe(host);
    setColor("red"); setSize(18);
    renderTexts(); fit(); setMode("off");
    return {
      setMode, get mode() { return mode; }, hasContent,
      destroy() { ro.disconnect(); bar.remove(); layer.remove(); document.body.classList.remove("memo-active"); },
    };
  }

  window.DeepTools = { Calc, Memo, evaluate: Calc.evaluate };
})();
