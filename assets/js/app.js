// Phoenix LiveView client with small hooks for export/import/copy/listen.
import {Socket} from "phoenix"
import "phoenix_html"
import {LiveSocket} from "phoenix_live_view"

const Hooks = {}

Hooks.CopyText = {
  mounted() {
    this.el.addEventListener("click", async () => {
      const text = this.el.dataset.text || ""
      if (!text) return
      try { await navigator.clipboard.writeText(text); this.flash("Text copied.") }
      catch (_) { this.flash("Copy failed. Browser blocked clipboard access.") }
    })
  },
  flash(msg) {
    const node = document.querySelector(".feedback") || document.createElement("p")
    if (!node.classList.contains("feedback")) { node.className = "feedback"; document.querySelector(".practice-surface")?.appendChild(node) }
    node.textContent = msg
  }
}

function download(filename, content, type) {
  const blob = new Blob([content], {type})
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

Hooks.ExportText = {
  mounted() {
    this.el.addEventListener("click", () => {
      const raw = this.el.dataset.item
      if (!raw) return
      const item = JSON.parse(raw)
      download(slug(item.title || "memorization") + ".json", JSON.stringify(item, null, 2), "application/json")
    })
  }
}

Hooks.ExportLibrary = {
  mounted() {
    this.el.addEventListener("click", () => {
      const raw = this.el.dataset.items || "[]"
      download("memorize-by-heart-library.json", JSON.stringify({version: 1, exportedAt: new Date().toISOString(), items: JSON.parse(raw)}, null, 2), "application/json")
    })
  }
}

Hooks.ImportLibrary = {
  mounted() {
    this.el.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0]
      if (!file) return
      const text = await file.text()
      this.pushEvent("import", {data: text})
      e.target.value = ""
    })
  }
}

Hooks.ListenChunk = {
  mounted() { this.bind() },
  updated() { this.bind() },
  bind() {
    if (this.bound) return
    this.bound = true
    this.el.addEventListener("click", () => {
      const text = this.el.dataset.text || ""
      if (!text) return
      if (!("speechSynthesis" in window)) {
        const node = document.querySelector(".feedback")
        if (node) node.textContent = "Speech playback is not available in this browser."
        return
      }
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.rate = 0.95
      window.speechSynthesis.speak(u)
    })
  }
}

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "memorization"
}

const csrfToken = document.querySelector("meta[name='csrf-token']").getAttribute("content")
const liveSocket = new LiveSocket("/live", Socket, {
  longPollFallbackMs: 2500,
  params: {_csrf_token: csrfToken},
  hooks: Hooks,
})

liveSocket.connect()
window.liveSocket = liveSocket
