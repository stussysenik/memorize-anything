(() => {
  const STORAGE_KEY = "memorize-by-heart-mvp:v1";
  const SAMPLE = {
    id: makeId(),
    title: "The Road Not Taken (opening)",
    body: "Two roads diverged in a yellow wood,\nAnd sorry I could not travel both\nAnd be one traveler, long I stood\nAnd looked down one as far as I could\nTo where it bent in the undergrowth;",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    progress: 0,
    knownChunks: [],
  };

  const state = {
    items: [],
    activeId: null,
    mode: "reveal",
    chunkSize: 4,
    chunkIndex: 0,
    hidden: new Set(),
    revealed: new Set(),
    typing: "",
    status: "Saved locally",
  };

  const els = {
    form: document.getElementById("text-form"),
    title: document.getElementById("title-input"),
    body: document.getElementById("body-input"),
    stats: document.getElementById("text-stats"),
    saveState: document.getElementById("save-state"),
    library: document.getElementById("library-list"),
    libraryCount: document.getElementById("library-count"),
    activeTitle: document.getElementById("active-title"),
    progressValue: document.getElementById("progress-value"),
    progressBar: document.getElementById("progress-bar"),
    progressTrack: document.querySelector(".progress-track"),
    practice: document.getElementById("practice-content"),
    chunkIndicator: document.getElementById("chunk-indicator"),
    chunkLabel: document.getElementById("chunk-label"),
    chunkSize: document.getElementById("chunk-size"),
    chunkValue: document.getElementById("chunk-value"),
    prev: document.getElementById("prev-chunk"),
    next: document.getElementById("next-chunk"),
    shuffle: document.getElementById("shuffle-blanks"),
    mark: document.getElementById("mark-known"),
    newText: document.getElementById("new-text"),
    copy: document.getElementById("copy-text"),
    exportText: document.getElementById("export-text"),
    exportLibrary: document.getElementById("export-library"),
    importLibrary: document.getElementById("import-library"),
    typeArea: document.getElementById("type-area"),
    typeInput: document.getElementById("type-input"),
    typeResult: document.getElementById("type-result"),
    checkType: document.getElementById("check-type"),
    feedback: document.getElementById("feedback"),
    modeButtons: Array.from(document.querySelectorAll("[data-mode]")),
  };

  function makeId() {
    return "t_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        state.items = [SAMPLE];
        state.activeId = SAMPLE.id;
        save();
        return;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.items) || parsed.items.length === 0) {
        state.items = [SAMPLE];
        state.activeId = SAMPLE.id;
        return;
      }
      state.items = parsed.items.map(normalizeItem);
      state.activeId = parsed.activeId && state.items.some((i) => i.id === parsed.activeId)
        ? parsed.activeId
        : state.items[0].id;
      state.mode = parsed.mode || "reveal";
      state.chunkSize = clamp(Number(parsed.chunkSize) || 4, 1, 12);
    } catch {
      state.items = [SAMPLE];
      state.activeId = SAMPLE.id;
      state.status = "Local data was reset";
    }
  }

  function normalizeItem(item) {
    return {
      id: typeof item.id === "string" ? item.id : makeId(),
      title: String(item.title || "Untitled").slice(0, 120),
      body: String(item.body || ""),
      createdAt: Number(item.createdAt) || Date.now(),
      updatedAt: Number(item.updatedAt) || Date.now(),
      progress: clamp(Number(item.progress) || 0, 0, 100),
      knownChunks: Array.isArray(item.knownChunks) ? item.knownChunks.filter((n) => Number.isInteger(n) && n >= 0) : [],
    };
  }

  function save() {
    const payload = {
      version: 1,
      activeId: state.activeId,
      mode: state.mode,
      chunkSize: state.chunkSize,
      items: state.items,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }

  function activeItem() {
    return state.items.find((item) => item.id === state.activeId) || null;
  }

  function words(text) {
    const matches = text.match(/\S+/g);
    return matches ? matches.length : 0;
  }

  function lines(text) {
    const trimmed = text.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\n+/).length;
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function tokenize(text) {
    const tokens = [];
    const re = /(\S+|\s+)/g;
    let match;
    let index = 0;
    while ((match = re.exec(text)) !== null) {
      const value = match[0];
      const isWord = !/^\s+$/.test(value);
      tokens.push({ value, isWord, index: isWord ? index++ : -1 });
    }
    return { tokens, wordCount: index };
  }

  function chunkCount(wordCount, size) {
    return wordCount === 0 ? 0 : Math.ceil(wordCount / size);
  }

  function currentRange(item) {
    const { wordCount } = tokenize(item.body);
    const total = chunkCount(wordCount, state.chunkSize);
    const safeIndex = clamp(state.chunkIndex, 0, Math.max(0, total - 1));
    state.chunkIndex = safeIndex;
    const start = safeIndex * state.chunkSize;
    const end = Math.min(wordCount, start + state.chunkSize);
    return { start, end, total, wordCount };
  }

  function setStatus(message) {
    state.status = message;
    els.saveState.textContent = message;
  }

  function setFeedback(message, good) {
    els.feedback.textContent = message;
    els.feedback.className = "feedback" + (good ? " is-good" : "");
  }

  function updateEditorStats() {
    const body = els.body.value;
    els.stats.textContent = `${words(body)} words · ${lines(body)} lines`;
  }

  function renderLibrary() {
    els.library.innerHTML = "";
    els.libraryCount.textContent = `${state.items.length} ${state.items.length === 1 ? "text" : "texts"}`;
    if (state.items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "No texts yet. Save one to begin.";
      els.library.appendChild(empty);
      return;
    }
    const sorted = [...state.items].sort((a, b) => b.updatedAt - a.updatedAt);
    for (const item of sorted) {
      const row = document.createElement("div");
      row.className = "library-item" + (item.id === state.activeId ? " is-active" : "");
      row.tabIndex = 0;
      row.setAttribute("role", "button");
      row.dataset.id = item.id;

      const main = document.createElement("div");
      const title = document.createElement("span");
      title.className = "library-title";
      title.textContent = item.title || "Untitled";
      const meta = document.createElement("span");
      meta.className = "library-meta";
      meta.textContent = `${words(item.body)} words · ${item.progress}% learned`;
      main.appendChild(title);
      main.appendChild(meta);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "library-delete";
      del.textContent = "Delete";
      del.dataset.action = "delete";
      del.dataset.id = item.id;

      row.appendChild(main);
      row.appendChild(del);
      els.library.appendChild(row);
    }
  }
  function syncActiveToEditor() {
    const item = activeItem();
    if (!item) {
      els.title.value = "";
      els.body.value = "";
      updateEditorStats();
      return;
    }
    els.title.value = item.title;
    els.body.value = item.body;
    updateEditorStats();
  }

  function setActive(id) {
    if (!state.items.some((i) => i.id === id)) return;
    state.activeId = id;
    state.chunkIndex = 0;
    state.hidden = new Set();
    state.revealed = new Set();
    els.typeInput.value = "";
    els.typeResult.textContent = "Type the section, then check it.";
    setFeedback("", false);
    syncActiveToEditor();
    render();
    save();
  }

  function setMode(mode) {
    state.mode = mode;
    if (mode !== "type") {
      els.typeInput.value = "";
      els.typeResult.textContent = "Type the section, then check it.";
    }
    if (mode === "speak") {
      ensureSpeechSelection();
    } else {
      setFeedback("", false);
    }
    render();
    save();
  }

  function updateProgress(item) {
    const { wordCount } = tokenize(item.body);
    const total = chunkCount(wordCount, state.chunkSize);
    const known = new Set(item.knownChunks.filter((n) => n >= 0 && n < total));
    item.knownChunks = Array.from(known).sort((a, b) => a - b);
    item.progress = total === 0 ? 0 : Math.round((known.size / total) * 100);
  }

  function markCurrentKnown() {
    const item = activeItem();
    if (!item) return;
    const { total } = currentRange(item);
    if (total === 0) return;
    const known = new Set(item.knownChunks);
    if (known.has(state.chunkIndex)) {
      known.delete(state.chunkIndex);
      setFeedback("Section marked as not learned.", false);
    } else {
      known.add(state.chunkIndex);
      setFeedback("Section marked as learned.", true);
    }
    item.knownChunks = Array.from(known);
    item.updatedAt = Date.now();
    updateProgress(item);
    save();
    render();
  }

  function buildBlanks(item) {
    const { start, end } = currentRange(item);
    const pool = [];
    for (let i = start; i < end; i++) pool.push(i);
    const hideCount = Math.max(1, Math.ceil(pool.length * 0.45));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    state.hidden = new Set(pool.slice(0, hideCount));
    state.revealed = new Set();
  }

  function ensureSpeechSelection() {
    const item = activeItem();
    if (!item) return;
    const { start, end } = currentRange(item);
    const inRange = Array.from(state.hidden).every((i) => i >= start && i < end);
    if (state.hidden.size === 0 || !inRange) {
      buildBlanks(item);
    }
  }

  function renderPractice() {
    const item = activeItem();
    els.modeButtons.forEach((button) => {
      const on = button.dataset.mode === state.mode;
      button.classList.toggle("is-active", on);
      button.setAttribute("aria-checked", String(on));
      button.setAttribute("role", "radio");
    });
    els.chunkSize.value = String(state.chunkSize);
    els.chunkValue.textContent = String(state.chunkSize);

    if (!item) {
      els.activeTitle.textContent = "No text selected";
      els.practice.innerHTML = '<p class="empty-state">Save a text to start practicing.</p>';
      els.chunkIndicator.textContent = "Section 0 of 0";
      els.progressValue.textContent = "0%";
      els.progressBar.style.width = "0%";
      els.progressTrack.setAttribute("aria-valuenow", "0");
      els.typeArea.hidden = true;
      return;
    }

    const { tokens, wordCount } = tokenize(item.body);
    const { start, end, total } = currentRange(item);
    updateProgress(item);

    els.activeTitle.textContent = item.title || "Untitled";
    els.chunkIndicator.textContent = total === 0 ? "No words yet" : `Section ${state.chunkIndex + 1} of ${total}`;
    els.progressValue.textContent = `${item.progress}%`;
    els.progressBar.style.width = `${item.progress}%`;
    els.progressTrack.setAttribute("aria-valuenow", String(item.progress));
    els.chunkLabel.textContent = "Words at a time";
    els.shuffle.style.display = (state.mode === "blanks" || state.mode === "speak") ? "inline-flex" : "none";
    els.typeArea.hidden = state.mode !== "type";

    if (wordCount === 0) {
      els.practice.innerHTML = '<p class="empty-state">This text is empty. Add some words to practice.</p>';
      return;
    }

    if ((state.mode === "blanks" || state.mode === "speak") && state.hidden.size === 0) {
      buildBlanks(item);
    }

    const frag = document.createDocumentFragment();
    for (const token of tokens) {
      if (!token.isWord) {
        frag.appendChild(document.createTextNode(token.value));
        continue;
      }
      const span = document.createElement("span");
      span.className = "word";
      span.textContent = token.value;
      span.dataset.index = String(token.index);

      const inCurrent = token.index >= start && token.index < end;
      const beforeCurrent = token.index < start;
      const afterCurrent = token.index >= end;

      if (state.mode === "reveal") {
        if (afterCurrent) span.classList.add("is-hidden");
        if (inCurrent) span.classList.add("is-active");
      } else if (state.mode === "first") {
        if (inCurrent || afterCurrent) span.textContent = firstLetterMask(token.value);
        if (inCurrent) span.classList.add("is-active");
      } else if (state.mode === "blanks") {
        if (inCurrent && state.hidden.has(token.index) && !state.revealed.has(token.index)) {
          span.classList.add("is-hidden");
        } else if (inCurrent && state.hidden.has(token.index)) {
          span.classList.add("is-revealed");
        }
        if (afterCurrent) span.classList.add("is-hidden");
        if (inCurrent) span.classList.add("is-active");
      } else if (state.mode === "type") {
        if (inCurrent) {
          span.classList.add("is-gap");
          span.textContent = "_____";
        } else if (afterCurrent) {
          span.classList.add("is-hidden");
        }
      } else if (state.mode === "speak") {
        if (inCurrent && state.hidden.has(token.index) && !state.revealed.has(token.index)) {
          span.classList.add("is-hidden");
        } else if (inCurrent && state.hidden.has(token.index)) {
          span.classList.add("is-revealed");
        } else if (afterCurrent) {
          span.classList.add("is-hidden");
        }
        if (inCurrent) span.classList.add("is-active");
      }

      if (beforeCurrent) {
        span.classList.add("is-past");
      }

      frag.appendChild(span);
    }

    els.practice.innerHTML = "";
    els.practice.appendChild(frag);
  }

  function firstLetterMask(value) {
    const chars = Array.from(value);
    let seenLetter = false;
    return chars.map((ch) => {
      if (/[A-Za-z0-9À-ÖØ-öø-ÿ]/.test(ch)) {
        if (!seenLetter) {
          seenLetter = true;
          return ch;
        }
        return "•";
      }
      return ch;
    }).join("");
  }
  function render() {
    renderLibrary();
    renderPractice();
    els.saveState.textContent = state.status;
  }

  function upsertFromEditor() {
    const title = els.title.value.trim() || "Untitled";
    const body = els.body.value.replace(/\r\n/g, "\n").trim();
    if (!body) {
      setFeedback("Add some text before saving.", false);
      els.body.focus();
      return null;
    }
    const existing = activeItem();
    if (existing) {
      existing.title = title;
      existing.body = body;
      existing.updatedAt = Date.now();
      updateProgress(existing);
      setStatus("Saved locally");
      save();
      render();
      return existing;
    }
    const item = normalizeItem({ id: makeId(), title, body, createdAt: Date.now(), updatedAt: Date.now(), knownChunks: [] });
    state.items.push(item);
    state.activeId = item.id;
    updateProgress(item);
    setStatus("Saved locally");
    save();
    render();
    return item;
  }

  function createNew() {
    els.title.value = "";
    els.body.value = "";
    state.activeId = null;
    state.chunkIndex = 0;
    state.hidden = new Set();
    state.revealed = new Set();
    updateEditorStats();
    setStatus("New draft");
    setFeedback("Write a title and text, then save.", false);
    render();
  }

  function deleteItem(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    const ok = window.confirm(`Delete "${item.title}"?`);
    if (!ok) return;
    state.items = state.items.filter((i) => i.id !== id);
    if (state.activeId === id) {
      state.activeId = state.items[0] ? state.items[0].id : null;
      state.chunkIndex = 0;
      state.hidden = new Set();
      state.revealed = new Set();
      syncActiveToEditor();
    }
    setStatus("Deleted");
    save();
    render();
  }

  function moveChunk(delta) {
    const item = activeItem();
    if (!item) return;
    const { total } = currentRange(item);
    if (total === 0) return;
    state.chunkIndex = clamp(state.chunkIndex + delta, 0, total - 1);
    state.revealed = new Set();
    state.hidden = new Set();
    if (state.mode === "blanks" || state.mode === "speak") buildBlanks(item);
    setFeedback("", false);
    render();
    save();
  }

  function currentChunkText(item) {
    const { tokens } = tokenize(item.body);
    const { start, end } = currentRange(item);
    return tokens.filter((t) => t.isWord && t.index >= start && t.index < end).map((t) => t.value).join(" ");
  }

  function normalizeForCompare(text) {
    return text
      .toLowerCase()
      .replace(/[’']/g, "")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function checkTyped() {
    const item = activeItem();
    if (!item) return;
    const expected = normalizeForCompare(currentChunkText(item));
    const got = normalizeForCompare(els.typeInput.value);
    if (!got) {
      els.typeResult.textContent = "Type the section, then check it.";
      setFeedback("Nothing to check yet.", false);
      return;
    }
    if (expected === got) {
      els.typeResult.textContent = "Exact match.";
      setFeedback("Exact match. Move to the next section.", true);
      const known = new Set(item.knownChunks);
      known.add(state.chunkIndex);
      item.knownChunks = Array.from(known);
      item.updatedAt = Date.now();
      updateProgress(item);
      save();
      render();
      return;
    }
    const expectedWords = expected.split(" ").filter(Boolean);
    const gotWords = new Set(got.split(" ").filter(Boolean));
    let hit = 0;
    for (const w of expectedWords) if (gotWords.has(w)) hit++;
    const score = expectedWords.length ? Math.round((hit / expectedWords.length) * 100) : 0;
    els.typeResult.textContent = `Close: ${score}% of words matched.`;
    setFeedback("Not exact yet. Check the missing words and try again.", false);
  }

  function revealClickedWord(target) {
    const index = Number(target.dataset.index);
    if (!Number.isInteger(index)) return;
    if (state.mode === "reveal") {
      if (target.classList.contains("is-hidden")) {
        target.classList.remove("is-hidden");
        target.classList.add("is-revealed");
      } else if (target.classList.contains("is-revealed")) {
        target.classList.add("is-hidden");
        target.classList.remove("is-revealed");
      }
      return;
    }
    if ((state.mode === "blanks" || state.mode === "speak") && state.hidden.has(index)) {
      if (state.revealed.has(index)) state.revealed.delete(index);
      else state.revealed.add(index);
      renderPractice();
    }
  }

  async function copyCurrent() {
    const item = activeItem();
    if (!item) return;
    try {
      await navigator.clipboard.writeText(item.body);
      setFeedback("Text copied.", true);
    } catch {
      setFeedback("Copy failed. Your browser blocked clipboard access.", false);
    }
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportActive() {
    const item = activeItem();
    if (!item) return;
    download(slug(item.title) + ".json", JSON.stringify(item, null, 2), "application/json");
    setFeedback("Text exported.", true);
  }

  function exportLibrary() {
    download("memorize-by-heart-library.json", JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), items: state.items }, null, 2), "application/json");
    setFeedback("Library exported.", true);
  }

  function slug(value) {
    return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "memorization";
  }

  async function importLibrary(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const incoming = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : parsed && parsed.body ? [parsed] : [];
      if (incoming.length === 0) {
        setFeedback("No texts found in that file.", false);
        return;
      }
      const existingIds = new Set(state.items.map((i) => i.id));
      let added = 0;
      for (const raw of incoming) {
        const item = normalizeItem(raw);
        if (existingIds.has(item.id)) item.id = makeId();
        if (!item.body.trim()) continue;
        state.items.push(item);
        existingIds.add(item.id);
        added += 1;
      }
      if (added === 0) {
        setFeedback("Import file had no usable text.", false);
        return;
      }
      if (!state.activeId) state.activeId = state.items[0].id;
      save();
      render();
      syncActiveToEditor();
      setFeedback(`Imported ${added} ${added === 1 ? "text" : "texts"}.`, true);
    } catch {
      setFeedback("Import failed. Use a JSON export from this app.", false);
    } finally {
      els.importLibrary.value = "";
    }
  }

  function speakCurrent() {
    const item = activeItem();
    if (!item) return;
    const text = currentChunkText(item);
    if (!text) return;
    if (!("speechSynthesis" in window)) {
      setFeedback("Speech playback is not available in this browser.", false);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
    setFeedback("Playing the current section.", true);
  }

  function startDictation() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setFeedback("Speech input is not available in this browser. Try Chrome.", false);
      return;
    }
    const item = activeItem();
    if (!item) return;
    const recognition = new SpeechRecognition();
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setFeedback("Listening. Say the current section.", false);
    recognition.onresult = (event) => {
      const transcript = event.results && event.results[0] && event.results[0][0] ? event.results[0][0].transcript : "";
      els.typeInput.value = transcript;
      state.mode = "type";
      render();
      save();
      checkTyped();
      setFeedback("Speech captured. Review the match below.", true);
    };
    recognition.onerror = () => {
      setFeedback("Speech input could not be completed.", false);
    };
    recognition.start();
  }
  function bind() {
    els.form.addEventListener("submit", (event) => {
      event.preventDefault();
      const item = upsertFromEditor();
      if (item) {
        if (state.activeId !== item.id) state.activeId = item.id;
        state.chunkIndex = clamp(state.chunkIndex, 0, Math.max(0, chunkCount(words(item.body), state.chunkSize) - 1));
        setFeedback("Text saved.", true);
      }
    });

    els.title.addEventListener("input", () => { setStatus("Unsaved changes"); });
    els.body.addEventListener("input", () => { updateEditorStats(); setStatus("Unsaved changes"); });

    els.newText.addEventListener("click", createNew);

    els.library.addEventListener("click", (event) => {
      const deleteButton = event.target.closest("[data-action='delete']");
      if (deleteButton) {
        deleteItem(deleteButton.dataset.id);
        return;
      }
      const row = event.target.closest(".library-item");
      if (row && row.dataset.id) setActive(row.dataset.id);
    });

    els.library.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const row = event.target.closest(".library-item");
      if (!row || !row.dataset.id) return;
      if (event.target.closest("[data-action='delete']")) return;
      event.preventDefault();
      setActive(row.dataset.id);
    });

    els.modeButtons.forEach((button) => {
      button.addEventListener("click", () => setMode(button.dataset.mode));
    });

    els.chunkSize.addEventListener("input", () => {
      state.chunkSize = clamp(Number(els.chunkSize.value) || 4, 1, 12);
      els.chunkValue.textContent = String(state.chunkSize);
      const item = activeItem();
      if (item) {
        item.knownChunks = [];
        item.progress = 0;
        state.chunkIndex = 0;
        state.hidden = new Set();
        state.revealed = new Set();
        updateProgress(item);
      }
      setFeedback("Section size changed. Progress was reset for this text.", false);
      render();
      save();
    });

    els.prev.addEventListener("click", () => moveChunk(-1));
    els.next.addEventListener("click", () => moveChunk(1));
    els.shuffle.addEventListener("click", () => {
      const item = activeItem();
      if (!item) return;
      buildBlanks(item);
      renderPractice();
      setFeedback("New blanks ready.", false);
    });

    els.mark.addEventListener("click", markCurrentKnown);
    els.copy.addEventListener("click", copyCurrent);
    els.exportText.addEventListener("click", exportActive);
    els.exportLibrary.addEventListener("click", exportLibrary);
    els.importLibrary.addEventListener("change", (event) => {
      const file = event.target.files && event.target.files[0];
      importLibrary(file);
    });

    els.practice.addEventListener("click", (event) => {
      const word = event.target.closest(".word");
      if (word) revealClickedWord(word);
    });

    els.checkType.addEventListener("click", checkTyped);
    els.typeInput.addEventListener("input", () => {
      els.typeResult.textContent = "Type the section, then check it.";
    });

    document.addEventListener("keydown", (event) => {
      if (event.target.matches("input, textarea")) return;
      if (event.key === "ArrowRight") { event.preventDefault(); moveChunk(1); }
      if (event.key === "ArrowLeft") { event.preventDefault(); moveChunk(-1); }
    });
  }

  function addSpeakControls() {
    const wrap = document.querySelector(".practice-controls .button-row");
    const listen = document.createElement("button");
    listen.type = "button";
    listen.className = "button button-secondary";
    listen.id = "listen-chunk";
    listen.textContent = "Listen";
    listen.style.display = "none";
    listen.addEventListener("click", speakCurrent);

    const dictate = document.createElement("button");
    dictate.type = "button";
    dictate.className = "button button-secondary";
    dictate.id = "dictate-chunk";
    dictate.textContent = "Try speaking";
    dictate.style.display = "none";
    dictate.addEventListener("click", startDictation);

    wrap.appendChild(listen);
    wrap.appendChild(dictate);

    const originalRenderPractice = renderPractice;
    renderPractice = function patchedRenderPractice() {
      originalRenderPractice();
      const speak = state.mode === "speak";
      listen.style.display = speak ? "inline-flex" : "none";
      dictate.style.display = speak ? "inline-flex" : "none";
      if (speak && !els.feedback.textContent) {
        setFeedback("Listen, then try to say the section. Use Try speaking to check with your microphone.", false);
      }
    };
  }

  function init() {
    load();
    bind();
    addSpeakControls();
    syncActiveToEditor();
    updateEditorStats();
    els.chunkSize.value = String(state.chunkSize);
    render();
    save();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
