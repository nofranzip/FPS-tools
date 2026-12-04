"""
Overlays encima del juego: rendimiento (FPS), musica con letra y chat del stream.
Ventanas transparentes al clic, siempre encima. Se ven en juegos en ventana o
"pantalla completa sin bordes" (no en pantalla completa exclusiva).
"""
import ctypes
import os
import threading
import time

import ovstyles as st

IS_WIN = os.name == "nt"
BG = "#15131d"
ACCENT = "#9b8cff"
KEY = "#010101"   # color que se vuelve transparente


def _click_through(widget, on=True):
    if not IS_WIN:
        return
    try:
        hwnd = ctypes.windll.user32.GetParent(widget.winfo_id())
        ex = ctypes.windll.user32.GetWindowLongW(hwnd, -20)
        # WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
        ex |= 0x80000 | 0x80 | 0x08000000
        ex = ex | 0x20 if on else ex & ~0x20
        ctypes.windll.user32.SetWindowLongW(hwnd, -20, ex)
    except Exception:
        pass


# Contenido de ejemplo para cuando mueves un overlay que todavia no tiene nada que mostrar
SAMPLE_SNAP = {"title": "Tu canción", "artist": "Artista", "playing": True, "pos": 40, "dur": 120,
               "line": ("", "Aquí va la letra de lo que suena", "y aquí la siguiente línea"), "art_id": "ejemplo"}
SAMPLE_MSGS = [{"id": 1, "name": "FPSgames", "color": "#9b8cff", "text": "Así se verá tu chat"},
               {"id": 2, "name": "espectador", "color": "#1e90ff", "text": "Arrástralo donde quieras"},
               {"id": 3, "name": "otro_más", "color": "#ff69b4", "text": "GG"}]


class Overlays:
    def __init__(self, app):
        """app debe tener: perf_text(), music_snapshot(), chat_recent(), settings (dict)"""
        self.app = app
        self.show_perf = False
        self.show_music = False
        self.show_chat = False
        self.flash_msg = ""
        self.flash_until = 0
        self.move_req = None     # "chat" | "music" | "fin": pedido desde la ventana de FPSgames
        self.moving = None
        if IS_WIN:
            threading.Thread(target=self._run, daemon=True).start()

    def flash(self, text):
        self.flash_msg, self.flash_until = text, time.time() + 2.5

    def start_move(self, what):
        """Deja arrastrar el chat o la musica a cualquier parte de la pantalla."""
        self.move_req = what if what in ("chat", "music") else "fin"

    def end_move(self):
        self.move_req = "fin"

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

    def _place(self, w, corner, margin=16, free=None):
        w.update_idletasks()
        sw, sh = w.winfo_screenwidth(), w.winfo_screenheight()
        ww, wh = w.winfo_reqwidth(), w.winfo_reqheight()
        if corner == "libre" and free:
            x = max(0, min(sw - ww, int(free[0])))
            y = max(0, min(sh - wh, int(free[1])))
        else:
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

        from PIL import Image, ImageTk

        # --- musica y chat: una imagen dibujada con Pillow (ovstyles) solo cuando cambia algo
        def img_win():
            w = self._win(tk, root, transparent=True)
            lab = tk.Label(w, bg=KEY, bd=0, highlightthickness=0)
            lab.pack()
            return w, lab

        mus, mus_l = img_win()
        chat, chat_l = img_win()
        wins = {"music": mus, "chat": chat}
        art = {"id": None, "img": None}
        drag = {"dx": 0, "dy": 0}

        def show_img(w, lab, pil, style):
            ph = ImageTk.PhotoImage(pil)
            lab.config(image=ph, width=pil.size[0], height=pil.size[1])
            lab.image = ph                       # que no lo borre el recolector
            a_ = 1.0 if self.moving else st.WINDOW_ALPHA.get(style, 0.92)
            if getattr(w, "_alpha", None) != a_:
                w.attributes("-alpha", a_)
                w._alpha = a_

        def load_art(snap):
            aid = snap.get("art_id")
            if aid != art["id"]:
                art["id"] = aid
                art["img"] = None
                p = snap.get("art")
                if p:
                    try:
                        art["img"] = Image.open(p).convert("RGB")
                        art["img"].load()
                    except Exception:
                        art["img"] = None
            return art["img"]

        def place_ov(w, what, mv, default):
            s_ = self.app.settings
            corner = s_.get(what + "_corner", default)
            if not mv:
                self._place(w, corner, free=(s_.get(what + "_x", 0), s_.get(what + "_y", 0)))
            elif getattr(w, "_moved_once", None) != self.move_since:    # al empezar a mover: donde estaba
                w._moved_once = self.move_since
                self._place(w, corner, free=(s_.get(what + "_x", 0) - 4, s_.get(what + "_y", 0) - 4))

        def scale_of(what):
            try:
                return max(0.6, min(2.0, int(self.app.settings.get(what + "_scale", 100) or 100) / 100))
            except (TypeError, ValueError):
                return 1.0

        def on_wheel(e):
            """Mientras lo mueves: la rueda del mouse lo agranda o achica."""
            what = self.moving
            if not what:
                return
            s_ = self.app.settings
            cur = int(s_.get(what + "_scale", 100) or 100)
            s_[what + "_scale"] = max(60, min(200, cur + (10 if e.delta > 0 else -10)))

        # --- arrastrar para mover
        def on_press(e):
            w = e.widget.winfo_toplevel()
            drag["dx"], drag["dy"] = e.x_root - w.winfo_x(), e.y_root - w.winfo_y()

        def on_drag(e):
            w = e.widget.winfo_toplevel()
            w.geometry(f"+{e.x_root - drag['dx']}+{e.y_root - drag['dy']}")

        def finish(save=True):
            what = self.moving
            if not what:
                return
            w = wins[what]
            if save:
                s_ = self.app.settings
                s_[what + "_corner"] = "libre"
                s_[what + "_x"], s_[what + "_y"] = w.winfo_x() + 4, w.winfo_y() + 4   # sin el borde punteado
                try:
                    self.app.cfg.save()
                except Exception:
                    pass
                self.flash("Posición guardada")
            for ev in ("<ButtonPress-1>", "<B1-Motion>", "<Double-Button-1>", "<Button-3>", "<MouseWheel>"):
                for x in (w, w.winfo_children()[0]):
                    x.unbind(ev)
            _click_through(w, True)
            self.moving = None
            last["music"] = last["chat"] = None

        def begin(what):
            if self.moving:
                finish(True)
            self.moving = what
            self.move_since = time.time()
            w = wins[what]
            for x in (w, w.winfo_children()[0]):
                x.bind("<ButtonPress-1>", on_press)
                x.bind("<B1-Motion>", on_drag)
                x.bind("<Double-Button-1>", lambda e: finish(True))
                x.bind("<Button-3>", lambda e: finish(True))
                x.bind("<MouseWheel>", on_wheel)
            _click_through(w, False)
            last["music"] = last["chat"] = None

        # --- indicador de grabacion / clips (siempre visible mientras graba)
        rec = self._win(tk, root, alpha=0.92)
        rec_box = tk.Frame(rec, bg="#1a1214", padx=12, pady=6)
        rec_box.pack()
        rec_dot = tk.Label(rec_box, text="●", font=("Segoe UI", 14, "bold"), fg="#ff3b47", bg="#1a1214")
        rec_dot.pack(side="left")
        rec_lab = tk.Label(rec_box, font=("Segoe UI", 12, "bold"), fg="white", bg="#1a1214")
        rec_lab.pack(side="left", padx=(6, 0))
        blink = {"on": True}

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

            # pedidos de "mover" desde la ventana de FPSgames
            req, self.move_req = self.move_req, None
            if req == "fin":
                finish(True)
            elif req:
                begin(req)
            if self.moving and now - self.move_since > 180:     # se olvido: guardar solo
                finish(True)

            # musica
            mv = self.moving == "music"
            snap = self.app.music_snapshot() if (self.show_music or mv) else None
            if mv and not (snap and snap.get("title")):
                snap = SAMPLE_SNAP
            on = bool(snap and snap.get("title"))
            if on:
                style = s.get("music_style", "compacto")
                key = st.music_key(style, snap) + (mv, s.get("music_corner"), s.get("music_x"), s.get("music_y"),
                                                    s.get("music_scale"))
                if key != last["music"]:
                    last["music"] = key
                    img = st.render_music(style, snap, load_art(snap), scale_of("music"))
                    if mv:
                        img = st.move_frame(img)
                    show_img(mus, mus_l, img, style)
                    place_ov(mus, "music", mv, "arriba-der")
            self._show(mus, on)

            # chat
            mv = self.moving == "chat"
            msgs = self.app.chat_recent() if self.show_chat else None
            on = (self.show_chat and msgs is not None) or mv
            if on:
                style, size = s.get("chat_style", "clasico"), s.get("chat_size", "normal")
                head_txt = self.app.chat_title() if msgs is not None else "TWITCH · tu_canal"
                if mv and not msgs:
                    msgs = SAMPLE_MSGS
                key = st.chat_key(style, size, head_txt, msgs) + (mv, s.get("chat_corner"), s.get("chat_x"), s.get("chat_y"),
                                                                  s.get("chat_scale"))
                if key != last["chat"]:
                    last["chat"] = key
                    img = st.render_chat(style, head_txt, msgs, size, scale_of("chat"))
                    if mv:
                        img = st.move_frame(img)
                    show_img(chat, chat_l, img, style)
                    place_ov(chat, "chat", mv, "abajo-izq")
            self._show(chat, on)

            # grabacion
            rtxt = self.app.rec_text() if s.get("rec_indicator", True) else None
            if rtxt:
                blink["on"] = not blink["on"]
                rec_dot.config(fg="#ff3b47" if blink["on"] or not rtxt.startswith("REC") else "#5a1d22")
                rec_lab.config(text=rtxt)
                self._place(rec, s.get("rec_corner", "abajo-der"), 14)
            self._show(rec, bool(rtxt))

            busy = self.show_perf or self.show_music or self.show_chat or self.moving or rtxt or time.time() < self.flash_until
            root.after(300 if busy else 1000, tick)

        tick()
        root.mainloop()
