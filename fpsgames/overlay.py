"""
Overlays encima del juego: rendimiento (FPS), musica con letra y chat del stream.
Ventanas transparentes al clic, siempre encima. Se ven en juegos en ventana o
"pantalla completa sin bordes" (no en pantalla completa exclusiva).
"""
import ctypes
import os
import threading
import time

IS_WIN = os.name == "nt"
BG = "#15131d"
ACCENT = "#9b8cff"
KEY = "#010101"   # color que se vuelve transparente


def _click_through(widget):
    if not IS_WIN:
        return
    try:
        hwnd = ctypes.windll.user32.GetParent(widget.winfo_id())
        ex = ctypes.windll.user32.GetWindowLongW(hwnd, -20)
        # WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
        ctypes.windll.user32.SetWindowLongW(hwnd, -20, ex | 0x20 | 0x80000 | 0x80 | 0x08000000)
    except Exception:
        pass


class Overlays:
    def __init__(self, app):
        """app debe tener: perf_text(), music_snapshot(), chat_recent(), settings (dict)"""
        self.app = app
        self.show_perf = False
        self.show_music = False
        self.show_chat = False
        self.flash_msg = ""
        self.flash_until = 0
        if IS_WIN:
            threading.Thread(target=self._run, daemon=True).start()

    def flash(self, text):
        self.flash_msg, self.flash_until = text, time.time() + 2.5

    # ------------------------------------------------------------------
    def _win(self, tk, root, alpha=None, transparent=False):
        w = tk.Toplevel(root)
        w.overrideredirect(True)
        w.attributes("-topmost", True)
        if transparent:
            w.configure(bg=KEY)
            w.attributes("-transparentcolor", KEY)
        else:
            w.configure(bg=BG)
        if alpha:
            w.attributes("-alpha", alpha)
        w.withdraw()
        w.update_idletasks()
        _click_through(w)
        return w

    def _place(self, w, corner, margin=16):
        w.update_idletasks()
        sw, sh = w.winfo_screenwidth(), w.winfo_screenheight()
        ww, wh = w.winfo_reqwidth(), w.winfo_reqheight()
        x = margin if "izq" in corner else sw - ww - margin
        y = margin if "arriba" in corner else sh - wh - margin - 40
        w.geometry(f"+{x}+{y}")

    @staticmethod
    def _show(w, on):
        if on and w.state() == "withdrawn":
            w.deiconify()
        elif not on and w.state() != "withdrawn":
            w.withdraw()
        if on:
            w.attributes("-topmost", True)

    def _run(self):
        import tkinter as tk
        root = tk.Tk()
        root.withdraw()

        # --- rendimiento
        perf = self._win(tk, root, transparent=True)
        perf_l = tk.Label(perf, font=("Consolas", 12, "bold"), fg="#b6f09c", bg=KEY, justify="left")
        perf_l.pack(anchor="w")
        flash_l = tk.Label(perf, font=("Segoe UI", 11, "bold"), fg="white", bg="#3a2f7a", padx=10, pady=4)

        # --- musica
        mus = self._win(tk, root, alpha=0.9)
        box = tk.Frame(mus, bg=BG, padx=14, pady=10, highlightthickness=0)
        box.pack(fill="both")
        head = tk.Frame(box, bg=BG)
        head.pack(fill="x")
        tk.Label(head, text="♪", font=("Segoe UI", 18, "bold"), fg=ACCENT, bg=BG).pack(side="left", padx=(0, 8))
        names = tk.Frame(head, bg=BG)
        names.pack(side="left", fill="x")
        m_title = tk.Label(names, font=("Segoe UI", 11, "bold"), fg="white", bg=BG, anchor="w")
        m_title.pack(anchor="w")
        m_artist = tk.Label(names, font=("Segoe UI", 9), fg="#a9a6b8", bg=BG, anchor="w")
        m_artist.pack(anchor="w")
        m_prev = tk.Label(box, font=("Segoe UI", 10), fg="#6f6b80", bg=BG, wraplength=360, justify="left", anchor="w")
        m_cur = tk.Label(box, font=("Segoe UI", 14, "bold"), fg="white", bg=BG, wraplength=360, justify="left", anchor="w")
        m_next = tk.Label(box, font=("Segoe UI", 10), fg="#8c889e", bg=BG, wraplength=360, justify="left", anchor="w")
        for l in (m_prev, m_cur, m_next):
            l.pack(anchor="w", fill="x", pady=(6 if l is m_prev else 1, 0))

        # --- indicador de grabacion / clips (siempre visible mientras graba)
        rec = self._win(tk, root, alpha=0.92)
        rec_box = tk.Frame(rec, bg="#1a1214", padx=12, pady=6)
        rec_box.pack()
        rec_dot = tk.Label(rec_box, text="●", font=("Segoe UI", 14, "bold"), fg="#ff3b47", bg="#1a1214")
        rec_dot.pack(side="left")
        rec_lab = tk.Label(rec_box, font=("Segoe UI", 12, "bold"), fg="white", bg="#1a1214")
        rec_lab.pack(side="left", padx=(6, 0))
        blink = {"on": True}

        # --- chat
        chat = self._win(tk, root, alpha=0.88)
        c_head = tk.Label(chat, font=("Segoe UI", 9, "bold"), fg=ACCENT, bg=BG, anchor="w", padx=12, pady=6)
        c_head.pack(fill="x")
        c_txt = tk.Text(chat, width=40, height=10, bg=BG, fg="white", bd=0, highlightthickness=0,
                        font=("Segoe UI", 10), wrap="word", padx=12, pady=4, spacing3=4, cursor="arrow")
        c_txt.pack()
        colors = {}

        last = {"music": None, "chat": None}

        def tick():
            s = self.app.settings
            now = time.time()
            # rendimiento + avisos
            flashing = now < self.flash_until
            if self.show_perf or flashing:
                perf_l.config(text=self.app.perf_text() if self.show_perf else "")
                if flashing:
                    flash_l.config(text=self.flash_msg)
                    flash_l.pack(anchor="w", pady=(4, 0))
                else:
                    flash_l.pack_forget()
                self._place(perf, s.get("perf_corner", "arriba-izq"), 10)
            self._show(perf, self.show_perf or flashing)

            # musica
            snap = self.app.music_snapshot() if self.show_music else None
            on = bool(snap and snap.get("title"))
            if on:
                line = snap.get("line")
                key = (snap["title"], snap.get("artist"), line, snap.get("plain"))
                if key != last["music"]:
                    last["music"] = key
                    m_title.config(text=snap["title"][:48])
                    m_artist.config(text=(snap.get("artist") or "")[:48])
                    if line:
                        m_prev.config(text=line[0])
                        m_cur.config(text=line[1] or "♪ ♪ ♪")
                        m_next.config(text=line[2])
                    else:
                        m_prev.config(text="")
                        m_cur.config(text="")
                        m_next.config(text="Instrumental" if snap.get("instrumental") else
                                      "Letra sin sincronizar" if snap.get("plain") else "Buscando letra…")
                    self._place(mus, s.get("music_corner", "arriba-der"))
            self._show(mus, on)

            # chat
            msgs = self.app.chat_recent() if self.show_chat else None
            on = self.show_chat and msgs is not None
            if on:
                head_txt = self.app.chat_title()
                key = (head_txt, tuple(m["id"] or m["t"] for m in msgs))
                if key != last["chat"]:
                    last["chat"] = key
                    c_head.config(text=head_txt)
                    c_txt.config(state="normal")
                    c_txt.delete("1.0", "end")
                    for m in msgs:
                        col = m["color"]
                        if col not in colors:
                            colors[col] = f"c{len(colors)}"
                            c_txt.tag_configure(colors[col], foreground=col, font=("Segoe UI", 10, "bold"))
                        c_txt.insert("end", m["name"], colors[col])
                        c_txt.insert("end", "  " + m["text"] + "\n")
                    if not msgs:
                        c_txt.insert("end", "Esperando mensajes…\n")
                    c_txt.config(state="disabled", height=max(3, min(12, sum(1 + len(m["text"]) // 42 for m in msgs))))
                    self._place(chat, s.get("chat_corner", "abajo-izq"))
            self._show(chat, on)

            # grabacion
            rtxt = self.app.rec_text() if s.get("rec_indicator", True) else None
            if rtxt:
                blink["on"] = not blink["on"]
                rec_dot.config(fg="#ff3b47" if blink["on"] or not rtxt.startswith("REC") else "#5a1d22")
                rec_lab.config(text=rtxt)
                self._place(rec, s.get("rec_corner", "abajo-der"), 14)
            self._show(rec, bool(rtxt))

            busy = self.show_perf or self.show_music or self.show_chat or rtxt or time.time() < self.flash_until
            root.after(300 if busy else 1000, tick)

        tick()
        root.mainloop()
